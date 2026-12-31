import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import {
  ApprovalDecisionSchema,
  ApprovalDelegateSchema,
  ApprovalRequiredCommentSchema,
  CreateApprovalChainSchema,
  CreateDelegationSchema,
  ListApprovalsQuerySchema,
  PERMISSIONS,
} from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { approvalChains, approvals, delegations } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { paginatedResponse, withIdempotency } from '../../common/http.js';
import { requirePermission, scopedWhere } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { actOnApproval, createApprovalChain, listApprovalsForUser } from './service.js';

export function registerApprovalRoutes(app: FastifyInstance, db: AppDb) {
  app.get('/api/v1/approvals', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.APPROVAL_READ);
    const query = ListApprovalsQuerySchema.parse(request.query);
    const { rows, total } = await listApprovalsForUser(db, ctx, query);
    return paginatedResponse(rows, query.page, query.limit, total);
  });

  app.get<{ Params: { id: string } }>('/api/v1/approvals/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.APPROVAL_READ);
    const rows = await db
      .select()
      .from(approvals)
      .where(and(eq(approvals.orgId, ctx.orgId), eq(approvals.id, request.params.id)))
      .limit(1);
    const r = rows[0];
    if (!r) throw Errors.notFound('Approval not found');

    return {
      id: r.id,
      request_type: r.requestType,
      request_id: r.requestId,
      requester_employee_id: r.requesterEmployeeId,
      status: r.status,
      current_step: r.currentStep,
      due_at: r.dueAt ? r.dueAt.toISOString() : null,
      steps: r.steps,
      created_at: r.createdAt.toISOString(),
    };
  });

  app.post<{ Params: { id: string } }>('/api/v1/approvals/:id/approve', async (request) => {
    const ctx = request.auth!;
    const body = ApprovalDecisionSchema.parse(request.body ?? {});
    return actOnApproval(db, ctx, request.params.id, 'approve', body);
  });

  app.post<{ Params: { id: string } }>('/api/v1/approvals/:id/reject', async (request) => {
    const ctx = request.auth!;
    const body = ApprovalRequiredCommentSchema.parse(request.body);
    return actOnApproval(db, ctx, request.params.id, 'reject', body);
  });

  app.post<{ Params: { id: string } }>('/api/v1/approvals/:id/request-changes', async (request) => {
    const ctx = request.auth!;
    const body = ApprovalRequiredCommentSchema.parse(request.body);
    return actOnApproval(db, ctx, request.params.id, 'request_changes', body);
  });

  app.post<{ Params: { id: string } }>('/api/v1/approvals/:id/delegate', async (request) => {
    const ctx = request.auth!;
    const body = ApprovalDelegateSchema.parse(request.body);
    return actOnApproval(db, ctx, request.params.id, 'delegate', body);
  });

  app.get('/api/v1/approval-chains', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.APPROVAL_CHAIN_MANAGE);
    const rows = await db
      .select()
      .from(approvalChains)
      .where(scopedWhere(approvalChains, ctx.orgId));
    return {
      data: rows.map((c) => ({
        id: c.id,
        name: c.name,
        request_type: c.requestType,
        conditions: c.conditions,
        auto_approve_rules: c.autoApproveRules,
        steps: c.steps,
      })),
    };
  });

  app.post('/api/v1/approval-chains', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.APPROVAL_CHAIN_MANAGE);
    const body = CreateApprovalChainSchema.parse(request.body);
    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, () =>
      createApprovalChain(db, ctx, body),
    );
  });

  app.get('/api/v1/delegations', async (request) => {
    const ctx = request.auth!;
    const rows = await db.select().from(delegations).where(scopedWhere(delegations, ctx.orgId));
    return {
      data: rows.map((d) => ({
        id: d.id,
        from_user_id: d.fromUserId,
        to_user_id: d.toUserId,
        start_date: d.startDate,
        end_date: d.endDate,
        request_types: d.requestTypes,
      })),
    };
  });

  app.post('/api/v1/delegations', async (request, reply) => {
    const ctx = request.auth!;
    if (!ctx.actorId) throw Errors.unauthorized();
    const body = CreateDelegationSchema.parse(request.body);
    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId, 201, async () => {
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(delegations).values({
          id,
          orgId: ctx.orgId,
          fromUserId: ctx.actorId!,
          toUserId: body.to_user_id,
          startDate: body.start_date,
          endDate: body.end_date,
          requestTypes: body.request_types,
          createdBy: ctx.actorId,
        });
        await recordAudit(
          db,
          auditInputFromContext(ctx, 'delegation.create', 'delegation', id, null, body),
          tx,
        );
      });
      return { id, from_user_id: ctx.actorId, ...body };
    });
  });
}
