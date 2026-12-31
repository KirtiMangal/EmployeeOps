import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { PERMISSIONS } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import {
  employees,
  users,
  workflowInstances,
  workflowTasks,
  workflowTemplates,
} from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { requirePermission, scopedWhere, type TenantContext } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { grantPolicyAccrualForEmployee } from '../leave/ledger.js';
import { dispatchWebhookEvent, emitNotification } from '../notifications/service.js';

interface TaskDef {
  key: string;
  title: string;
  description?: string;
  task_type: string;
  owner: 'hr' | 'manager' | 'it' | 'employee' | 'specific_user';
  specific_user_id?: string;
  due_offset_days: number;
  due_anchor: 'join_date' | 'exit_date';
  blocking: boolean;
  depends_on: string[];
}

type DbExec = Pick<AppDb, 'select' | 'insert' | 'update'>;

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function resolveTaskOwnerUserId(
  exec: DbExec,
  orgId: string,
  emp: typeof employees.$inferSelect,
  def: TaskDef,
): Promise<string | null> {
  if (def.owner === 'specific_user' && def.specific_user_id) {
    return def.specific_user_id;
  }
  if (def.owner === 'employee') {
    const u = await exec
      .select({ id: users.id })
      .from(users)
      .where(scopedWhere(users, orgId, eq(users.employeeId, emp.id)))
      .limit(1);
    return u[0]?.id ?? null;
  }
  if (def.owner === 'manager' && emp.managerId) {
    const u = await exec
      .select({ id: users.id })
      .from(users)
      .where(scopedWhere(users, orgId, eq(users.employeeId, emp.managerId)))
      .limit(1);
    return u[0]?.id ?? null;
  }
  // hr / it fallback to HR or Org Admin user
  const allUsers = await exec
    .select({ id: users.id, roles: users.roles })
    .from(users)
    .where(scopedWhere(users, orgId, eq(users.status, 'active')));
  const admin = allUsers.find((u) => u.roles.includes('hr_admin') || u.roles.includes('org_admin'));
  return admin?.id ?? null;
}

export async function instantiateWorkflowForEmployee(
  db: AppDb,
  tx: DbExec,
  orgId: string,
  employeeId: string,
  type: 'onboarding' | 'offboarding',
  actorId: string | null,
) {
  const templates = await tx
    .select()
    .from(workflowTemplates)
    .where(scopedWhere(workflowTemplates, orgId, eq(workflowTemplates.type, type)));

  const tpl = templates[0];
  if (!tpl) return null;

  const empRows = await tx
    .select()
    .from(employees)
    .where(scopedWhere(employees, orgId, eq(employees.id, employeeId)))
    .limit(1);
  const emp = empRows[0];
  if (!emp) return null;

  const instanceId = crypto.randomUUID();
  await tx.insert(workflowInstances).values({
    id: instanceId,
    orgId,
    templateId: tpl.id,
    employeeId: emp.id,
    type,
    status: 'in_progress',
    progressPercent: 0,
  });

  const taskDefs = tpl.tasks as unknown as TaskDef[];
  for (const def of taskDefs) {
    const anchorDate =
      def.due_anchor === 'exit_date' && emp.exitDate ? emp.exitDate : emp.joinDate;
    const dueDate = addDays(anchorDate, def.due_offset_days ?? 0);
    const ownerUserId = await resolveTaskOwnerUserId(tx, orgId, emp, def);

    await tx.insert(workflowTasks).values({
      id: crypto.randomUUID(),
      orgId,
      instanceId,
      templateTaskKey: def.key,
      title: def.title,
      description: def.description ?? null,
      taskType: def.task_type,
      ownerType: def.owner,
      ownerUserId,
      blocking: def.blocking ?? true,
      dependsOn: def.depends_on ?? [],
      status: 'pending',
      dueDate,
    });

    if (ownerUserId) {
      await emitNotification(
        db,
        orgId,
        ownerUserId,
        'task.assigned',
        `New ${type} task: ${def.title}`,
        `Assigned for ${emp.firstName} ${emp.lastName} (due ${dueDate}).`,
        `/workflows/${instanceId}`,
      );
    }
  }

  if (type === 'onboarding' && emp.status === 'invited') {
    await tx
      .update(employees)
      .set({ status: 'onboarding', updatedAt: new Date(), updatedBy: actorId })
      .where(eq(employees.id, emp.id));
  }

  await dispatchWebhookEvent(db, orgId, 'workflow.started', {
    workflow_id: instanceId,
    employee_id: emp.id,
    type,
  });

  return instanceId;
}

export async function completeOrSkipTask(
  db: AppDb,
  ctx: TenantContext,
  taskId: string,
  mode: 'complete' | 'skip',
  payload: { response?: Record<string, unknown>; document_id?: string; reason?: string },
) {
  if (mode === 'skip') {
    requirePermission(ctx, PERMISSIONS.WORKFLOW_MANAGE);
  }

  const rows = await db
    .select()
    .from(workflowTasks)
    .where(and(eq(workflowTasks.orgId, ctx.orgId), eq(workflowTasks.id, taskId)))
    .limit(1);
  const task = rows[0];
  if (!task) throw Errors.notFound('Workflow task not found');

  const isHr = ctx.permissions.has(PERMISSIONS.WORKFLOW_MANAGE);
  if (mode === 'complete' && task.ownerUserId !== ctx.actorId && !isHr) {
    throw Errors.forbidden('Task is assigned to another owner');
  }

  const siblingTasks = await db
    .select()
    .from(workflowTasks)
    .where(and(eq(workflowTasks.orgId, ctx.orgId), eq(workflowTasks.instanceId, task.instanceId)));

  if (mode === 'complete' && task.dependsOn.length > 0) {
    for (const depKey of task.dependsOn) {
      const dep = siblingTasks.find((t) => t.templateTaskKey === depKey);
      if (dep && dep.status !== 'done' && dep.status !== 'skipped') {
        throw Errors.unprocessable(`Blocked by incomplete task: ${dep.title}`);
      }
    }
  }

  const nextStatus = mode === 'complete' ? 'done' : 'skipped';
  let employeeActivated = false;
  let instanceCompleted = false;
  let empId = '';

  await db.transaction(async (tx) => {
    await tx
      .update(workflowTasks)
      .set({
        status: nextStatus,
        completedAt: new Date(),
        completedBy: ctx.actorId,
        response: payload.response ?? null,
        documentId: payload.document_id ?? null,
        skipReason: payload.reason ?? null,
      })
      .where(eq(workflowTasks.id, task.id));

    const updatedTasks = siblingTasks.map((t) =>
      t.id === task.id ? { ...t, status: nextStatus } : t,
    );
    const doneCount = updatedTasks.filter((t) => t.status === 'done' || t.status === 'skipped').length;
    const progress = Math.round((doneCount / Math.max(1, updatedTasks.length)) * 100);
    const allDone = doneCount === updatedTasks.length;
    const allBlockingDone = updatedTasks
      .filter((t) => t.blocking)
      .every((t) => t.status === 'done' || t.status === 'skipped');

    const instRows = await tx
      .select()
      .from(workflowInstances)
      .where(eq(workflowInstances.id, task.instanceId))
      .limit(1);
    const inst = instRows[0]!;
    empId = inst.employeeId;

    await tx
      .update(workflowInstances)
      .set({
        progressPercent: progress,
        status: allDone ? 'completed' : 'in_progress',
        completedAt: allDone ? new Date() : null,
      })
      .where(eq(workflowInstances.id, inst.id));

    instanceCompleted = allDone;

    if (inst.type === 'onboarding' && allBlockingDone) {
      const empRows = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, inst.employeeId))
        .limit(1);
      if (empRows[0] && (empRows[0].status === 'invited' || empRows[0].status === 'onboarding')) {
        await tx
          .update(employees)
          .set({ status: 'active', updatedAt: new Date(), updatedBy: ctx.actorId })
          .where(eq(employees.id, empRows[0].id));
        employeeActivated = true;
      }
    }

    await recordAudit(
      db,
      auditInputFromContext(ctx, `workflow_task.${mode}`, 'workflow_task', task.id, { status: task.status }, {
        status: nextStatus,
        employee_activated: employeeActivated,
      }),
      tx,
    );
  });

  if (employeeActivated && empId) {
    await grantPolicyAccrualForEmployee(
      db,
      ctx.orgId,
      empId,
      new Date().toISOString().slice(0, 10),
      ctx.actorId,
    );
  }
  if (instanceCompleted) {
    await dispatchWebhookEvent(db, ctx.orgId, 'workflow.completed', {
      workflow_id: task.instanceId,
      employee_id: empId,
    });
  }

  return {
    id: task.id,
    status: nextStatus,
    employee_activated: employeeActivated,
    workflow_completed: instanceCompleted,
  };
}

export async function listWorkflows(
  db: AppDb,
  ctx: TenantContext,
  query: { type?: string; status?: string; employee_id?: string },
) {
  const conditions = [eq(workflowInstances.orgId, ctx.orgId)];
  if (query.type) conditions.push(eq(workflowInstances.type, query.type));
  if (query.status) conditions.push(eq(workflowInstances.status, query.status));
  if (query.employee_id) conditions.push(eq(workflowInstances.employeeId, query.employee_id));

  if (!ctx.permissions.has(PERMISSIONS.WORKFLOW_READ_ALL) && ctx.employeeId) {
    conditions.push(eq(workflowInstances.employeeId, ctx.employeeId));
  }

  const rows = await db
    .select()
    .from(workflowInstances)
    .where(and(...conditions))
    .orderBy(desc(workflowInstances.startedAt));

  return rows.map((w) => ({
    id: w.id,
    template_id: w.templateId,
    employee_id: w.employeeId,
    type: w.type,
    status: w.status,
    progress_percent: w.progressPercent,
    started_at: w.startedAt.toISOString(),
    completed_at: w.completedAt ? w.completedAt.toISOString() : null,
  }));
}
