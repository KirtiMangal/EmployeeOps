import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { PERMISSIONS, type CreateLeaveRequestInput, type CreateLeaveTypeInput, type DecideLeaveRequestInput, type ListLeaveRequestsQuery } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { employees, leaveLedger, leaveRequests, leaveTypes, organizations } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { requireAnyPermission, requirePermission, scopedWhere, type TenantContext } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { getReportingSubtreeIds } from '../employees/visibility.js';

function workingDays(start: string, end: string, workWeek: number[]): number {
  let count = 0;
  const current = new Date(`${start}T00:00:00.000Z`);
  const last = new Date(`${end}T00:00:00.000Z`);
  while (current <= last) {
    if (workWeek.includes(current.getUTCDay())) count += 1;
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return count;
}

export async function listLeaveTypes(db: AppDb, ctx: TenantContext) {
  requireAnyPermission(ctx, [PERMISSIONS.LEAVE_REQUEST_CREATE, PERMISSIONS.LEAVE_POLICY_MANAGE]);
  return db.select({ id: leaveTypes.id, code: leaveTypes.code, name: leaveTypes.name, annual_allowance_days: leaveTypes.annualAllowanceDays })
    .from(leaveTypes).where(and(eq(leaveTypes.orgId, ctx.orgId), eq(leaveTypes.active, true))).orderBy(leaveTypes.name);
}

export async function createLeaveType(db: AppDb, ctx: TenantContext, input: CreateLeaveTypeInput) {
  requirePermission(ctx, PERMISSIONS.LEAVE_POLICY_MANAGE);
  const id = crypto.randomUUID();
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx.insert(leaveTypes).values({
        id, orgId: ctx.orgId, code: input.code.toLowerCase(), name: input.name,
        annualAllowanceDays: input.annual_allowance_days, createdBy: ctx.actorId,
      }).returning();
      await recordAudit(db, auditInputFromContext(ctx, 'leave.type.create', 'leave_type', id, null, {
        code: input.code.toLowerCase(), name: input.name, annual_allowance_days: input.annual_allowance_days,
      }), tx);
      return created;
    });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw Errors.conflict('A leave type with this code already exists');
    throw error;
  }
}

export async function createLeaveRequest(db: AppDb, ctx: TenantContext, input: CreateLeaveRequestInput) {
  requirePermission(ctx, PERMISSIONS.LEAVE_REQUEST_CREATE);
  if (!ctx.employeeId) throw Errors.forbidden('The account is not linked to an employee record');
  const employeeId = ctx.employeeId;
  const leaveYear = Number(input.start_date.slice(0, 4));
  if (Number(input.end_date.slice(0, 4)) !== leaveYear) throw Errors.unprocessable('A leave request cannot cross calendar years; submit separate requests for each year');
  return db.transaction(async (tx) => {
    // Serialize requests for one employee so concurrent submissions cannot exceed balance or overlap.
    const [employee] = await tx.select({ managerId: employees.managerId }).from(employees)
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId))).for('update').limit(1);
    if (!employee) throw Errors.notFound('Employee record not found');
    const [leaveType] = await tx.select().from(leaveTypes)
      .where(and(eq(leaveTypes.orgId, ctx.orgId), eq(leaveTypes.id, input.leave_type_id), eq(leaveTypes.active, true))).limit(1);
    if (!leaveType) throw Errors.notFound('Leave type not found');
    const [org] = await tx.select({ workWeek: organizations.workWeek }).from(organizations).where(eq(organizations.id, ctx.orgId)).limit(1);
    const days = workingDays(input.start_date, input.end_date, org?.workWeek ?? [1, 2, 3, 4, 5]);
    if (days < 1) throw Errors.unprocessable('The selected dates contain no working days');
    const overlap = await tx.select({ id: leaveRequests.id }).from(leaveRequests).where(and(
      eq(leaveRequests.orgId, ctx.orgId), eq(leaveRequests.employeeId, employeeId),
      inArray(leaveRequests.status, ['pending', 'approved']),
      lte(leaveRequests.startDate, input.end_date), gte(leaveRequests.endDate, input.start_date),
    )).limit(1);
    if (overlap.length) throw Errors.conflict('These dates overlap an existing pending or approved request');
    const [ledger] = await tx.select({ total: sql<number>`coalesce(sum(${leaveLedger.deltaDays}), 0)::int` }).from(leaveLedger).where(and(
      eq(leaveLedger.orgId, ctx.orgId), eq(leaveLedger.employeeId, employeeId), eq(leaveLedger.leaveTypeId, leaveType.id), eq(leaveLedger.leaveYear, leaveYear),
    ));
    const [pending] = await tx.select({ total: sql<number>`coalesce(sum(${leaveRequests.days}), 0)::int` }).from(leaveRequests).where(and(
      eq(leaveRequests.orgId, ctx.orgId), eq(leaveRequests.employeeId, employeeId), eq(leaveRequests.leaveTypeId, leaveType.id), eq(leaveRequests.leaveYear, leaveYear), eq(leaveRequests.status, 'pending'),
    ));
    const available = leaveType.annualAllowanceDays + Number(ledger?.total ?? 0) - Number(pending?.total ?? 0);
    if (days > available) throw Errors.unprocessable(`This request exceeds the available ${leaveType.name} balance (${Math.max(0, available)} days)`);
    const id = crypto.randomUUID();
    const [created] = await tx.insert(leaveRequests).values({
      id, orgId: ctx.orgId, employeeId, leaveTypeId: leaveType.id, leaveYear,
      startDate: input.start_date, endDate: input.end_date, days, reason: input.reason,
      approverEmployeeId: employee.managerId,
    }).returning();
    await recordAudit(db, auditInputFromContext(ctx, 'leave.request.create', 'leave_request', id, null, {
      leave_type_id: leaveType.id, start_date: input.start_date, end_date: input.end_date, days,
    }), tx);
    return created;
  });
}

export async function listLeaveRequests(db: AppDb, ctx: TenantContext, query: ListLeaveRequestsQuery) {
  requireAnyPermission(ctx, [PERMISSIONS.LEAVE_REQUEST_READ_SELF, PERMISSIONS.LEAVE_REQUEST_READ_TEAM, PERMISSIONS.LEAVE_REQUEST_READ_ALL]);
  let scope: 'ALL' | Set<string> = 'ALL';
  if (!ctx.permissions.has(PERMISSIONS.LEAVE_REQUEST_READ_ALL)) {
    scope = new Set<string>();
    if (ctx.employeeId && ctx.permissions.has(PERMISSIONS.LEAVE_REQUEST_READ_SELF)) scope.add(ctx.employeeId);
    if (ctx.employeeId && ctx.permissions.has(PERMISSIONS.LEAVE_REQUEST_READ_TEAM)) {
      scope.add(ctx.employeeId);
      for (const id of await getReportingSubtreeIds(db, ctx.orgId, ctx.employeeId)) scope.add(id);
    }
  }
  if (scope !== 'ALL' && scope.size === 0) return { data: [], meta: { page: query.page, limit: query.limit, total: 0 } };
  const filters = [
    query.status ? eq(leaveRequests.status, query.status) : undefined,
    query.year ? eq(leaveRequests.leaveYear, query.year) : undefined,
    scope !== 'ALL' ? inArray(leaveRequests.employeeId, Array.from(scope)) : undefined,
  ].filter((condition): condition is NonNullable<typeof condition> => Boolean(condition));
  const where = scopedWhere(leaveRequests, ctx.orgId, ...filters);
  const [rows, counts] = await Promise.all([
    db.select({ id: leaveRequests.id, employee_id: leaveRequests.employeeId, employee_name: sql<string>`${employees.firstName} || ' ' || ${employees.lastName}`,
      leave_type_id: leaveRequests.leaveTypeId, leave_type: leaveTypes.name, leave_year: leaveRequests.leaveYear, start_date: leaveRequests.startDate,
      end_date: leaveRequests.endDate, days: leaveRequests.days, reason: leaveRequests.reason, status: leaveRequests.status,
      approver_employee_id: leaveRequests.approverEmployeeId, decision_reason: leaveRequests.decisionReason,
      submitted_at: leaveRequests.submittedAt, decided_at: leaveRequests.decidedAt })
      .from(leaveRequests).innerJoin(employees, and(eq(employees.id, leaveRequests.employeeId), eq(employees.orgId, ctx.orgId)))
      .innerJoin(leaveTypes, and(eq(leaveTypes.id, leaveRequests.leaveTypeId), eq(leaveTypes.orgId, ctx.orgId)))
      .where(where).orderBy(desc(leaveRequests.submittedAt)).limit(query.limit).offset((query.page - 1) * query.limit),
    db.select({ total: sql<number>`count(*)::int` }).from(leaveRequests).where(where),
  ]);
  return { data: rows, meta: { page: query.page, limit: query.limit, total: Number(counts[0]?.total ?? 0) } };
}

export async function getLeaveBalances(db: AppDb, ctx: TenantContext, year = new Date().getFullYear()) {
  requireAnyPermission(ctx, [PERMISSIONS.LEAVE_REQUEST_READ_SELF, PERMISSIONS.LEAVE_REQUEST_READ_ALL]);
  if (!ctx.employeeId) throw Errors.forbidden('The account is not linked to an employee record');
  const [types, ledger] = await Promise.all([
    db.select({ id: leaveTypes.id, code: leaveTypes.code, name: leaveTypes.name, allowance: leaveTypes.annualAllowanceDays })
      .from(leaveTypes).where(and(eq(leaveTypes.orgId, ctx.orgId), eq(leaveTypes.active, true))),
    db.select({ leaveTypeId: leaveLedger.leaveTypeId, total: sql<number>`coalesce(sum(${leaveLedger.deltaDays}), 0)::int` })
      .from(leaveLedger).where(and(eq(leaveLedger.orgId, ctx.orgId), eq(leaveLedger.employeeId, ctx.employeeId), eq(leaveLedger.leaveYear, year))).groupBy(leaveLedger.leaveTypeId),
  ]);
  const pendingRows = await db.select({ leaveTypeId: leaveRequests.leaveTypeId, total: sql<number>`coalesce(sum(${leaveRequests.days}), 0)::int` })
    .from(leaveRequests).where(and(eq(leaveRequests.orgId, ctx.orgId), eq(leaveRequests.employeeId, ctx.employeeId), eq(leaveRequests.leaveYear, year), eq(leaveRequests.status, 'pending'))).groupBy(leaveRequests.leaveTypeId);
  return types.map((type) => {
    const used = Number(ledger.find((row) => row.leaveTypeId === type.id)?.total ?? 0);
    const pending = Number(pendingRows.find((row) => row.leaveTypeId === type.id)?.total ?? 0);
    return { leave_type_id: type.id, code: type.code, name: type.name, year, annual_allowance_days: type.allowance,
      balance_days: type.allowance + used, pending_days: pending, available_after_pending_days: type.allowance + used - pending };
  });
}

export async function decideLeaveRequest(db: AppDb, ctx: TenantContext, requestId: string, input: DecideLeaveRequestInput) {
  const canApproveAll = ctx.permissions.has(PERMISSIONS.LEAVE_REQUEST_APPROVE_ALL);
  if (!canApproveAll) requirePermission(ctx, PERMISSIONS.LEAVE_REQUEST_APPROVE_TEAM);
  if (!ctx.employeeId && !canApproveAll) throw Errors.forbidden();
  return db.transaction(async (tx) => {
    const [request] = await tx.select().from(leaveRequests).where(and(eq(leaveRequests.orgId, ctx.orgId), eq(leaveRequests.id, requestId))).for('update').limit(1);
    if (!request) throw Errors.notFound('Leave request not found');
    if (request.status !== 'pending') throw Errors.conflict('This request has already been decided');
    if (ctx.employeeId && request.employeeId === ctx.employeeId) throw Errors.forbidden('You cannot approve or reject your own leave request');
    if (!canApproveAll) {
      const subtree = await getReportingSubtreeIds(db, ctx.orgId, ctx.employeeId!);
      if (!subtree.includes(request.employeeId)) throw Errors.forbidden('This request is outside your reporting scope');
    }
    // Serialize balance checks across the employee's separate pending requests.
    const [employee] = await tx.select({ id: employees.id }).from(employees)
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, request.employeeId))).for('update').limit(1);
    if (!employee) throw Errors.notFound('Employee record not found');
    let leaveTypeName = '';
    if (input.action === 'approve') {
      const [type] = await tx.select().from(leaveTypes).where(and(eq(leaveTypes.orgId, ctx.orgId), eq(leaveTypes.id, request.leaveTypeId))).limit(1);
      if (!type) throw Errors.notFound('Leave type not found');
      const [ledger] = await tx.select({ total: sql<number>`coalesce(sum(${leaveLedger.deltaDays}), 0)::int` }).from(leaveLedger).where(and(
        eq(leaveLedger.orgId, ctx.orgId), eq(leaveLedger.employeeId, request.employeeId), eq(leaveLedger.leaveTypeId, type.id), eq(leaveLedger.leaveYear, request.leaveYear),
      ));
      if (type.annualAllowanceDays + Number(ledger?.total ?? 0) < request.days) throw Errors.conflict('The employee no longer has enough leave balance');
      await tx.insert(leaveLedger).values({ id: crypto.randomUUID(), orgId: ctx.orgId, employeeId: request.employeeId,
        leaveTypeId: request.leaveTypeId, requestId: request.id, entryType: 'approval_deduction', deltaDays: -request.days,
        leaveYear: request.leaveYear,
        note: `Approved leave request ${request.id}`, createdBy: ctx.actorId });
      leaveTypeName = type.name;
    }
    const status = input.action === 'approve' ? 'approved' : 'rejected';
    const [updated] = await tx.update(leaveRequests).set({ status, decisionReason: input.action === 'reject' ? input.reason!.trim() : null, decidedAt: new Date() })
      .where(and(eq(leaveRequests.orgId, ctx.orgId), eq(leaveRequests.id, request.id), eq(leaveRequests.status, 'pending'))).returning();
    await recordAudit(db, auditInputFromContext(ctx, `leave.request.${input.action}`, 'leave_request', request.id,
      { status: request.status }, { status, reason: input.action === 'reject' ? input.reason!.trim() : null }), tx);
    return { ...updated, leave_type: leaveTypeName || undefined };
  });
}

export async function withdrawLeaveRequest(db: AppDb, ctx: TenantContext, requestId: string) {
  requirePermission(ctx, PERMISSIONS.LEAVE_REQUEST_READ_SELF);
  if (!ctx.employeeId) throw Errors.forbidden();
  return db.transaction(async (tx) => {
    const [request] = await tx.select().from(leaveRequests).where(and(eq(leaveRequests.orgId, ctx.orgId), eq(leaveRequests.id, requestId))).for('update').limit(1);
    if (!request || request.employeeId !== ctx.employeeId) throw Errors.notFound('Leave request not found');
    if (request.status !== 'pending') throw Errors.conflict('Only pending requests can be withdrawn');
    const [updated] = await tx.update(leaveRequests).set({ status: 'withdrawn', decidedAt: new Date() })
      .where(and(eq(leaveRequests.orgId, ctx.orgId), eq(leaveRequests.id, requestId), eq(leaveRequests.status, 'pending'))).returning();
    await recordAudit(db, auditInputFromContext(ctx, 'leave.request.withdraw', 'leave_request', request.id, { status: 'pending' }, { status: 'withdrawn' }), tx);
    return updated;
  });
}
