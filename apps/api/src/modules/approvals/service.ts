import crypto from 'node:crypto';
import { and, desc, eq, lte, sql } from 'drizzle-orm';
import {
  ERROR_CODES,
  PERMISSIONS,
  type ApprovalStepDef,
  type CreateApprovalChainInput,
} from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import {
  approvalChains,
  approvals,
  attendanceDays,
  delegations,
  employees,
  leaveRequests,
  regularizationRequests,
  users,
} from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { hasAnyPermission, scopedWhere, type TenantContext } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { appendLedgerEntry } from '../leave/ledger.js';
import { dispatchWebhookEvent, emitNotification } from '../notifications/service.js';

export interface ResolvedApprovalStep {
  order: number;
  approver_rule: string;
  mode: 'any' | 'all';
  sla_hours: number;
  escalate_to_rule?: string;
  approver_user_ids: string[];
  approvals_by: Record<string, { decision: string; decided_at: string; comment?: string }>;
  decision: 'approved' | 'rejected' | 'changes_requested' | null;
  decided_by: string | null;
  decided_at: string | null;
  comment: string | null;
}

type DbExec = Pick<AppDb, 'select' | 'insert' | 'update'>;

async function findUserIdForEmployee(
  exec: DbExec,
  orgId: string,
  employeeId: string | null | undefined,
): Promise<string | null> {
  if (!employeeId) return null;
  const rows = await exec
    .select({ id: users.id })
    .from(users)
    .where(scopedWhere(users, orgId, eq(users.employeeId, employeeId), eq(users.status, 'active')))
    .limit(1);
  return rows[0]?.id ?? null;
}

async function findHrAdminUserIds(exec: DbExec, orgId: string): Promise<string[]> {
  const rows = await exec
    .select({ id: users.id, roles: users.roles })
    .from(users)
    .where(scopedWhere(users, orgId, eq(users.status, 'active')));
  return rows
    .filter((u) => u.roles.includes('hr_admin') || u.roles.includes('org_admin'))
    .map((u) => u.id);
}

async function resolveRuleToUserIds(
  exec: DbExec,
  orgId: string,
  requesterEmployeeId: string,
  requesterUserId: string | null,
  rule: string,
  specificUserId?: string,
): Promise<{ userIds: string[]; effectiveRule: string }> {
  const empRows = await exec
    .select({ id: employees.id, managerId: employees.managerId })
    .from(employees)
    .where(scopedWhere(employees, orgId, eq(employees.id, requesterEmployeeId)))
    .limit(1);
  const emp = empRows[0];

  let candidateIds: string[] = [];
  let effectiveRule = rule;

  if (rule === 'direct_manager') {
    const mgrUserId = await findUserIdForEmployee(exec, orgId, emp?.managerId);
    if (mgrUserId && mgrUserId !== requesterUserId) {
      candidateIds = [mgrUserId];
    } else {
      // Escalate to skip_level_manager if missing or self-approval
      effectiveRule = 'skip_level_manager';
    }
  }

  if (effectiveRule === 'skip_level_manager') {
    if (emp?.managerId) {
      const mgrRows = await exec
        .select({ managerId: employees.managerId })
        .from(employees)
        .where(scopedWhere(employees, orgId, eq(employees.id, emp.managerId)))
        .limit(1);
      const skipUserId = await findUserIdForEmployee(exec, orgId, mgrRows[0]?.managerId);
      if (skipUserId && skipUserId !== requesterUserId) {
        candidateIds = [skipUserId];
      }
    }
    if (candidateIds.length === 0) {
      effectiveRule = 'role:hr_admin';
    }
  }

  if (effectiveRule === 'specific_user' && specificUserId) {
    if (specificUserId !== requesterUserId) {
      candidateIds = [specificUserId];
    } else {
      effectiveRule = 'role:hr_admin';
    }
  }

  if (effectiveRule === 'role:hr_admin') {
    const hrIds = await findHrAdminUserIds(exec, orgId);
    const nonSelf = hrIds.filter((id) => id !== requesterUserId);
    candidateIds = nonSelf.length > 0 ? nonSelf : hrIds;
  }

  return { userIds: Array.from(new Set(candidateIds)), effectiveRule };
}

export async function createApprovalChain(
  db: AppDb,
  ctx: TenantContext,
  input: CreateApprovalChainInput,
) {
  const id = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(approvalChains).values({
      id,
      orgId: ctx.orgId,
      name: input.name,
      requestType: input.request_type,
      conditions: input.conditions,
      autoApproveRules: input.auto_approve_rules,
      steps: input.steps,
      createdBy: ctx.actorId,
      updatedBy: ctx.actorId,
    });
    await recordAudit(
      db,
      auditInputFromContext(ctx, 'approval_chain.create', 'approval_chain', id, null, input),
      tx,
    );
  });
  return { id, ...input };
}

export interface StartApprovalParams {
  orgId: string;
  requestType: string;
  requestId: string;
  requesterEmployeeId: string;
  requesterUserId: string | null;
  extraSteps?: ApprovalStepDef[];
  contextMetadata?: { days_count?: number; backdated?: boolean };
}

export async function startApprovalWorkflow(
  db: AppDb,
  tx: DbExec,
  params: StartApprovalParams,
) {
  const chains = await tx
    .select()
    .from(approvalChains)
    .where(scopedWhere(approvalChains, params.orgId, eq(approvalChains.requestType, params.requestType)));

  const matchedChain = chains[0];
  const baseSteps: ApprovalStepDef[] = matchedChain
    ? (matchedChain.steps as unknown as ApprovalStepDef[])
    : [
        {
          order: 1,
          approver_rule: 'direct_manager',
          mode: 'any',
          sla_hours: 24,
          escalate_to_rule: 'role:hr_admin',
        },
      ];

  const mergedDefs = [...baseSteps];
  if (params.extraSteps) {
    let maxOrder = mergedDefs.reduce((m, s) => Math.max(m, s.order), 0);
    for (const s of params.extraSteps) {
      maxOrder += 1;
      mergedDefs.push({ ...s, order: maxOrder });
    }
  }

  // Check auto-approve rules
  const autoRules = (matchedChain?.autoApproveRules ?? {}) as { max_days?: number };
  const autoApprove =
    typeof autoRules.max_days === 'number' &&
    params.contextMetadata?.days_count !== undefined &&
    params.contextMetadata.days_count <= autoRules.max_days &&
    !params.contextMetadata.backdated;

  const resolvedSteps: ResolvedApprovalStep[] = [];
  for (const def of mergedDefs.sort((a, b) => a.order - b.order)) {
    const resolved = await resolveRuleToUserIds(
      tx,
      params.orgId,
      params.requesterEmployeeId,
      params.requesterUserId,
      def.approver_rule,
      def.specific_user_id,
    );
    resolvedSteps.push({
      order: def.order,
      approver_rule: resolved.effectiveRule,
      mode: def.mode,
      sla_hours: def.sla_hours,
      escalate_to_rule: def.escalate_to_rule,
      approver_user_ids: resolved.userIds,
      approvals_by: {},
      decision: autoApprove ? 'approved' : null,
      decided_by: autoApprove ? 'system' : null,
      decided_at: autoApprove ? new Date().toISOString() : null,
      comment: autoApprove ? 'Auto-approved by policy rule' : null,
    });
  }

  const firstSlaHours = resolvedSteps[0]?.sla_hours ?? 24;
  const dueAt = new Date(Date.now() + firstSlaHours * 3600 * 1000);
  const approvalId = crypto.randomUUID();
  const initialStatus = autoApprove ? 'approved' : 'pending';

  await tx.insert(approvals).values({
    id: approvalId,
    orgId: params.orgId,
    requestType: params.requestType,
    requestId: params.requestId,
    requesterEmployeeId: params.requesterEmployeeId,
    requesterUserId: params.requesterUserId,
    chainId: matchedChain?.id ?? null,
    status: initialStatus,
    currentStep: autoApprove ? resolvedSteps.length : 1,
    steps: resolvedSteps as unknown as Array<Record<string, unknown>>,
    dueAt,
  });

  if (!autoApprove && resolvedSteps[0]) {
    for (const uid of resolvedSteps[0].approver_user_ids) {
      await emitNotification(
        db,
        params.orgId,
        uid,
        'approval.required',
        'Approval required',
        `A ${params.requestType.replace('_', ' ')} request requires your review.`,
        `/approvals/${approvalId}`,
      );
    }
  }

  return { id: approvalId, status: initialStatus, steps: resolvedSteps, autoApproved: autoApprove };
}

async function getDelegatedOriginalUserIds(
  exec: DbExec,
  orgId: string,
  delegateUserId: string,
  requestType: string,
): Promise<Set<string>> {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await exec
    .select()
    .from(delegations)
    .where(scopedWhere(delegations, orgId, eq(delegations.toUserId, delegateUserId)));

  const fromIds = new Set<string>();
  for (const d of rows) {
    if (d.startDate <= today && d.endDate >= today && d.requestTypes.includes(requestType)) {
      fromIds.add(d.fromUserId);
    }
  }
  return fromIds;
}

export async function finalizeTargetRequest(
  db: AppDb,
  tx: DbExec,
  orgId: string,
  requestType: string,
  requestId: string,
  outcome: 'approved' | 'rejected' | 'withdrawn',
  actorId: string | null,
) {
  if (requestType === 'leave') {
    const lrRows = await tx
      .select()
      .from(leaveRequests)
      .where(and(eq(leaveRequests.orgId, orgId), eq(leaveRequests.id, requestId)))
      .limit(1);
    const lr = lrRows[0];
    if (!lr) return;

    const days = Number(lr.days);
    const today = new Date().toISOString().slice(0, 10);

    await tx
      .update(leaveRequests)
      .set({
        status: outcome,
        decidedAt: new Date(),
        updatedAt: new Date(),
        updatedBy: actorId,
      })
      .where(and(eq(leaveRequests.orgId, orgId), eq(leaveRequests.id, lr.id)));

    // Release pending reservation
    await appendLedgerEntry(tx, {
      orgId,
      employeeId: lr.employeeId,
      leaveTypeId: lr.leaveTypeId,
      entryType: 'reservation_release',
      amount: days,
      effectiveDate: today,
      referenceType: 'leave_request',
      referenceId: lr.id,
      note: `Reservation released (${outcome})`,
      createdBy: actorId,
    });

    if (outcome === 'approved') {
      await appendLedgerEntry(tx, {
        orgId,
        employeeId: lr.employeeId,
        leaveTypeId: lr.leaveTypeId,
        entryType: 'deduction',
        amount: -days,
        effectiveDate: lr.startDate,
        referenceType: 'leave_request',
        referenceId: lr.id,
        note: `Leave approved (${lr.startDate} to ${lr.endDate})`,
        createdBy: actorId,
      });
    }

    const empUserId = await findUserIdForEmployee(tx, orgId, lr.employeeId);
    if (empUserId) {
      await emitNotification(
        db,
        orgId,
        empUserId,
        `leave.${outcome}`,
        `Leave request ${outcome}`,
        `Your leave request (${lr.startDate} to ${lr.endDate}, ${days} days) was ${outcome}.`,
        `/leave/${lr.id}`,
      );
    }

    await dispatchWebhookEvent(db, orgId, `leave.${outcome}`, {
      leave_request_id: lr.id,
      employee_id: lr.employeeId,
      status: outcome,
    });
  } else if (requestType === 'attendance_regularization') {
    const regRows = await tx
      .select()
      .from(regularizationRequests)
      .where(and(eq(regularizationRequests.orgId, orgId), eq(regularizationRequests.id, requestId)))
      .limit(1);
    const reg = regRows[0];
    if (!reg) return;

    await tx
      .update(regularizationRequests)
      .set({ status: outcome })
      .where(and(eq(regularizationRequests.orgId, orgId), eq(regularizationRequests.id, reg.id)));

    if (outcome === 'approved') {
      const inDt = new Date(`${reg.date}T${reg.requestedIn}:00Z`);
      const outDt = new Date(`${reg.date}T${reg.requestedOut}:00Z`);
      const workedMinutes = Math.max(0, Math.round((outDt.getTime() - inDt.getTime()) / 60000));

      const existingDay = await tx
        .select({ id: attendanceDays.id })
        .from(attendanceDays)
        .where(
          and(
            eq(attendanceDays.orgId, orgId),
            eq(attendanceDays.employeeId, reg.employeeId),
            eq(attendanceDays.workDate, reg.date),
          ),
        )
        .limit(1);

      if (existingDay[0]) {
        await tx
          .update(attendanceDays)
          .set({
            checkInAt: inDt,
            checkOutAt: outDt,
            workedMinutes,
            status: 'present',
            flags: [],
            regularizationId: reg.id,
            updatedAt: new Date(),
          })
          .where(eq(attendanceDays.id, existingDay[0].id));
      } else {
        await tx.insert(attendanceDays).values({
          id: crypto.randomUUID(),
          orgId,
          employeeId: reg.employeeId,
          workDate: reg.date,
          checkInAt: inDt,
          checkOutAt: outDt,
          workedMinutes,
          status: 'present',
          flags: [],
          regularizationId: reg.id,
        });
      }
    }
  }
}

export async function actOnApproval(
  db: AppDb,
  ctx: TenantContext,
  approvalId: string,
  action: 'approve' | 'reject' | 'request_changes' | 'delegate',
  payload: { comment?: string; to_user_id?: string },
) {
  if (!ctx.actorId) throw Errors.unauthorized();

  const rows = await db
    .select()
    .from(approvals)
    .where(and(eq(approvals.orgId, ctx.orgId), eq(approvals.id, approvalId)))
    .limit(1);
  const approval = rows[0];
  if (!approval) throw Errors.notFound('Approval not found');

  if (approval.status !== 'pending') {
    throw Errors.unprocessable(
      `Approval is in "${approval.status}" state and cannot be actioned`,
      ERROR_CODES.APPROVAL_NOT_ACTIONABLE,
    );
  }

  // Block self-approval explicitly (PRD §3.6 AP-7)
  if (
    action === 'approve' &&
    ((approval.requesterUserId && approval.requesterUserId === ctx.actorId) ||
      (ctx.employeeId && approval.requesterEmployeeId === ctx.employeeId))
  ) {
    throw Errors.unprocessable('Self-approval is not permitted', ERROR_CODES.SELF_APPROVAL_BLOCKED);
  }

  const steps = approval.steps as unknown as ResolvedApprovalStep[];
  const stepIdx = approval.currentStep - 1;
  const currentStep = steps[stepIdx];
  if (!currentStep) {
    throw Errors.unprocessable('Invalid approval step state', ERROR_CODES.APPROVAL_NOT_ACTIONABLE);
  }

  const delegatedFrom = await getDelegatedOriginalUserIds(
    db,
    ctx.orgId,
    ctx.actorId,
    approval.requestType,
  );
  const isAssigned = currentStep.approver_user_ids.includes(ctx.actorId);
  const isDelegate = currentStep.approver_user_ids.some((uid) => delegatedFrom.has(uid));
  const isHrOverride = hasAnyPermission(ctx, [
    PERMISSIONS.APPROVAL_ACT_ALL,
    PERMISSIONS.LEAVE_REQUEST_APPROVE_ALL,
  ]);

  if (!isAssigned && !isDelegate && !isHrOverride) {
    throw Errors.forbidden('You are not an authorized approver for this step');
  }

  if (action === 'delegate') {
    if (!payload.to_user_id) throw Errors.badRequest('to_user_id is required');
    if (payload.to_user_id === approval.requesterUserId) {
      throw Errors.unprocessable('Cannot delegate approval to the requester', ERROR_CODES.SELF_APPROVAL_BLOCKED);
    }
    if (!currentStep.approver_user_ids.includes(payload.to_user_id)) {
      currentStep.approver_user_ids.push(payload.to_user_id);
    }
    await db.transaction(async (tx) => {
      await tx
        .update(approvals)
        .set({ steps: steps as unknown as Array<Record<string, unknown>>, updatedAt: new Date() })
        .where(eq(approvals.id, approval.id));
      await recordAudit(
        db,
        auditInputFromContext(ctx, 'approval.delegate', 'approval', approval.id, null, {
          to_user_id: payload.to_user_id,
          step: approval.currentStep,
        }),
        tx,
      );
    });
    return { id: approval.id, status: approval.status, delegated_to: payload.to_user_id };
  }

  const nowIso = new Date().toISOString();
  let newApprovalStatus: 'pending' | 'approved' | 'rejected' | 'changes_requested' = 'pending';
  let nextStepNumber = approval.currentStep;

  if (action === 'reject' || action === 'request_changes') {
    currentStep.decision = action === 'reject' ? 'rejected' : 'changes_requested';
    currentStep.decided_by = ctx.actorId;
    currentStep.decided_at = nowIso;
    currentStep.comment = payload.comment ?? null;
    newApprovalStatus = action === 'reject' ? 'rejected' : 'changes_requested';
  } else {
    currentStep.approvals_by[ctx.actorId] = {
      decision: 'approved',
      decided_at: nowIso,
      comment: payload.comment,
    };

    const allApproved =
      currentStep.mode === 'any' ||
      currentStep.approver_user_ids.every((uid) => Boolean(currentStep.approvals_by[uid]));

    if (allApproved) {
      currentStep.decision = 'approved';
      currentStep.decided_by = ctx.actorId;
      currentStep.decided_at = nowIso;
      currentStep.comment = payload.comment ?? null;

      if (approval.currentStep >= steps.length) {
        newApprovalStatus = 'approved';
      } else {
        nextStepNumber = approval.currentStep + 1;
      }
    }
  }

  await db.transaction(async (tx) => {
    await tx
      .update(approvals)
      .set({
        status: newApprovalStatus,
        currentStep: nextStepNumber,
        steps: steps as unknown as Array<Record<string, unknown>>,
        updatedAt: new Date(),
      })
      .where(and(eq(approvals.orgId, ctx.orgId), eq(approvals.id, approval.id)));

    if (newApprovalStatus === 'approved' || newApprovalStatus === 'rejected') {
      await finalizeTargetRequest(
        db,
        tx,
        ctx.orgId,
        approval.requestType,
        approval.requestId,
        newApprovalStatus,
        ctx.actorId,
      );
    }

    await recordAudit(
      db,
      auditInputFromContext(
        ctx,
        `approval.${action}`,
        'approval',
        approval.id,
        { status: approval.status, current_step: approval.currentStep },
        { status: newApprovalStatus, current_step: nextStepNumber, comment: payload.comment ?? null },
      ),
      tx,
    );
  });

  return {
    id: approval.id,
    status: newApprovalStatus,
    current_step: nextStepNumber,
  };
}

export async function listApprovalsForUser(
  db: AppDb,
  ctx: TenantContext,
  query: { assigned_to: 'me' | 'all'; status?: string; request_type?: string; page: number; limit: number },
) {
  const conditions = [eq(approvals.orgId, ctx.orgId)];
  if (query.status) conditions.push(eq(approvals.status, query.status));
  if (query.request_type) conditions.push(eq(approvals.requestType, query.request_type));

  const rows = await db
    .select()
    .from(approvals)
    .where(and(...conditions))
    .orderBy(desc(approvals.createdAt));

  let filtered = rows;
  if (query.assigned_to === 'me' && ctx.actorId) {
    const delegatedMap = new Map<string, Set<string>>();
    for (const r of rows) {
      if (!delegatedMap.has(r.requestType)) {
        delegatedMap.set(
          r.requestType,
          await getDelegatedOriginalUserIds(db, ctx.orgId, ctx.actorId, r.requestType),
        );
      }
    }

    filtered = rows.filter((r) => {
      const steps = r.steps as unknown as ResolvedApprovalStep[];
      const step = steps[r.currentStep - 1];
      if (!step) return false;
      const delegatedFrom = delegatedMap.get(r.requestType) ?? new Set();
      return (
        step.approver_user_ids.includes(ctx.actorId!) ||
        step.approver_user_ids.some((uid) => delegatedFrom.has(uid))
      );
    });
  } else if (
    !hasAnyPermission(ctx, [PERMISSIONS.APPROVAL_ACT_ALL, PERMISSIONS.APPROVAL_CHAIN_MANAGE])
  ) {
    // Non-admins querying assigned_to=all are still restricted to approvals they are part of or requested
    filtered = rows.filter((r) => {
      if (r.requesterUserId === ctx.actorId) return true;
      const steps = r.steps as unknown as ResolvedApprovalStep[];
      return steps.some((s) => ctx.actorId && s.approver_user_ids.includes(ctx.actorId));
    });
  }

  const total = filtered.length;
  const offset = (query.page - 1) * query.limit;
  const pageRows = filtered.slice(offset, offset + query.limit).map((r) => ({
    id: r.id,
    request_type: r.requestType,
    request_id: r.requestId,
    requester_employee_id: r.requesterEmployeeId,
    status: r.status,
    current_step: r.currentStep,
    due_at: r.dueAt ? r.dueAt.toISOString() : null,
    steps: r.steps,
    created_at: r.createdAt.toISOString(),
  }));

  return { rows: pageRows, total };
}

export async function runSlaEscalationForOrg(db: AppDb, orgId: string): Promise<number> {
  const now = new Date();
  const overdue = await db
    .select()
    .from(approvals)
    .where(and(eq(approvals.orgId, orgId), eq(approvals.status, 'pending'), lte(approvals.dueAt, now)));

  let escalated = 0;
  for (const apr of overdue) {
    if (!apr.requesterEmployeeId) continue;
    const steps = apr.steps as unknown as ResolvedApprovalStep[];
    const step = steps[apr.currentStep - 1];
    if (!step) continue;

    const escalateRule = step.escalate_to_rule ?? 'role:hr_admin';
    const nextApprovers = await resolveRuleToUserIds(
      db,
      orgId,
      apr.requesterEmployeeId,
      apr.requesterUserId,
      escalateRule,
    );

    step.approver_user_ids = Array.from(
      new Set([...step.approver_user_ids, ...nextApprovers.userIds]),
    );

    const nextDue = new Date(Date.now() + step.sla_hours * 3600 * 1000);
    await db
      .update(approvals)
      .set({
        steps: steps as unknown as Array<Record<string, unknown>>,
        dueAt: nextDue,
        updatedAt: new Date(),
      })
      .where(eq(approvals.id, apr.id));

    for (const uid of nextApprovers.userIds) {
      await emitNotification(
        db,
        orgId,
        uid,
        'approval.required',
        'Escalated approval SLA breached',
        `Approval ${apr.id} exceeded SLA and was escalated to you.`,
        `/approvals/${apr.id}`,
      );
    }

    await recordAudit(db, {
      orgId,
      actorId: null,
      actorType: 'system',
      action: 'approval.sla_escalated',
      entityType: 'approval',
      entityId: apr.id,
      after: { escalated_to: nextApprovers.userIds },
      requestId: `job_sla_${sql.raw('now')}`,
    });
    escalated += 1;
  }

  return escalated;
}
