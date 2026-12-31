import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import {
  CompleteTaskSchema,
  CreateWorkflowTemplateSchema,
  ListTasksQuerySchema,
  ListWorkflowsQuerySchema,
  PERMISSIONS,
  ReassignTaskSchema,
  SkipTaskSchema,
  UpdateWorkflowTemplateSchema,
} from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { workflowInstances, workflowTasks, workflowTemplates } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { paginatedResponse, withIdempotency } from '../../common/http.js';
import { requirePermission, scopedWhere } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { completeOrSkipTask, listWorkflows } from './service.js';

export function registerWorkflowRoutes(app: FastifyInstance, db: AppDb) {
  app.get('/api/v1/workflow-templates', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.WORKFLOW_MANAGE);
    const rows = await db
      .select()
      .from(workflowTemplates)
      .where(scopedWhere(workflowTemplates, ctx.orgId));
    return {
      data: rows.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.type,
        applies_to: t.appliesTo,
        tasks: t.tasks,
      })),
    };
  });

  app.post('/api/v1/workflow-templates', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.WORKFLOW_MANAGE);
    const body = CreateWorkflowTemplateSchema.parse(request.body);

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(workflowTemplates).values({
          id,
          orgId: ctx.orgId,
          name: body.name,
          type: body.type,
          appliesTo: body.applies_to,
          tasks: body.tasks,
          createdBy: ctx.actorId,
          updatedBy: ctx.actorId,
        });
        await recordAudit(
          db,
          auditInputFromContext(ctx, 'workflow_template.create', 'workflow_template', id, null, body),
          tx,
        );
      });
      return { id, ...body };
    });
  });

  app.patch<{ Params: { id: string } }>('/api/v1/workflow-templates/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.WORKFLOW_MANAGE);
    const body = UpdateWorkflowTemplateSchema.parse(request.body);

    const rows = await db
      .select()
      .from(workflowTemplates)
      .where(scopedWhere(workflowTemplates, ctx.orgId, eq(workflowTemplates.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Workflow template not found');

    await db.transaction(async (tx) => {
      await tx
        .update(workflowTemplates)
        .set({
          name: body.name ?? existing.name,
          type: body.type ?? existing.type,
          appliesTo: body.applies_to ?? existing.appliesTo,
          tasks: body.tasks ?? existing.tasks,
          updatedAt: new Date(),
          updatedBy: ctx.actorId,
        })
        .where(eq(workflowTemplates.id, existing.id));
      await recordAudit(db, auditInputFromContext(ctx, 'workflow_template.update', 'workflow_template', existing.id, null, body), tx);
    });

    return { id: existing.id, name: body.name ?? existing.name, type: body.type ?? existing.type, tasks: body.tasks ?? existing.tasks };
  });

  app.get('/api/v1/workflows', async (request) => {
    const ctx = request.auth!;
    const query = ListWorkflowsQuerySchema.parse(request.query);
    const rows = await listWorkflows(db, ctx, query);
    return paginatedResponse(rows.slice((query.page - 1) * query.limit, query.page * query.limit), query.page, query.limit, rows.length);
  });

  app.get<{ Params: { id: string } }>('/api/v1/workflows/:id', async (request) => {
    const ctx = request.auth!;
    const instRows = await db
      .select()
      .from(workflowInstances)
      .where(and(eq(workflowInstances.orgId, ctx.orgId), eq(workflowInstances.id, request.params.id)))
      .limit(1);
    const inst = instRows[0];
    if (!inst) throw Errors.notFound('Workflow not found');

    const tasks = await db
      .select()
      .from(workflowTasks)
      .where(and(eq(workflowTasks.orgId, ctx.orgId), eq(workflowTasks.instanceId, inst.id)));

    return {
      id: inst.id,
      type: inst.type,
      employee_id: inst.employeeId,
      status: inst.status,
      progress_percent: inst.progressPercent,
      started_at: inst.startedAt.toISOString(),
      completed_at: inst.completedAt ? inst.completedAt.toISOString() : null,
      tasks: tasks.map((t) => ({
        id: t.id,
        key: t.templateTaskKey,
        title: t.title,
        description: t.description,
        task_type: t.taskType,
        owner_type: t.ownerType,
        owner_user_id: t.ownerUserId,
        status: t.status,
        blocking: t.blocking,
        due_date: t.dueDate,
        completed_at: t.completedAt ? t.completedAt.toISOString() : null,
      })),
    };
  });

  app.get('/api/v1/tasks', async (request) => {
    const ctx = request.auth!;
    const query = ListTasksQuerySchema.parse(request.query);
    const conditions = [eq(workflowTasks.orgId, ctx.orgId)];
    if (query.status) conditions.push(eq(workflowTasks.status, query.status));
    if (query.owner === 'me' || !ctx.permissions.has(PERMISSIONS.WORKFLOW_MANAGE)) {
      if (ctx.actorId) conditions.push(eq(workflowTasks.ownerUserId, ctx.actorId));
    }

    const rows = await db.select().from(workflowTasks).where(and(...conditions));
    const offset = (query.page - 1) * query.limit;
    const mapped = rows.slice(offset, offset + query.limit).map((t) => ({
      id: t.id,
      instance_id: t.instanceId,
      title: t.title,
      task_type: t.taskType,
      owner_user_id: t.ownerUserId,
      status: t.status,
      blocking: t.blocking,
      due_date: t.dueDate,
    }));
    return paginatedResponse(mapped, query.page, query.limit, rows.length);
  });

  app.post<{ Params: { id: string } }>('/api/v1/tasks/:id/complete', async (request) => {
    const ctx = request.auth!;
    const body = CompleteTaskSchema.parse(request.body ?? {});
    return completeOrSkipTask(db, ctx, request.params.id, 'complete', body);
  });

  app.post<{ Params: { id: string } }>('/api/v1/tasks/:id/skip', async (request) => {
    const ctx = request.auth!;
    const body = SkipTaskSchema.parse(request.body);
    return completeOrSkipTask(db, ctx, request.params.id, 'skip', body);
  });

  app.post<{ Params: { id: string } }>('/api/v1/tasks/:id/reassign', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.WORKFLOW_MANAGE);
    const body = ReassignTaskSchema.parse(request.body);

    const rows = await db
      .select()
      .from(workflowTasks)
      .where(and(eq(workflowTasks.orgId, ctx.orgId), eq(workflowTasks.id, request.params.id)))
      .limit(1);
    const task = rows[0];
    if (!task) throw Errors.notFound('Task not found');

    await db.transaction(async (tx) => {
      await tx
        .update(workflowTasks)
        .set({ ownerUserId: body.owner_user_id })
        .where(eq(workflowTasks.id, task.id));
      await recordAudit(
        db,
        auditInputFromContext(ctx, 'workflow_task.reassign', 'workflow_task', task.id, { owner_user_id: task.ownerUserId }, { owner_user_id: body.owner_user_id }),
        tx,
      );
    });

    return { id: task.id, owner_user_id: body.owner_user_id };
  });
}
