import type { FastifyInstance } from 'fastify';
import { ListAuditLogsQuerySchema, PERMISSIONS } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { paginatedResponse } from '../../common/http.js';
import { requireAnyPermission } from '../../common/tenant.js';
import { listAuditLogs, verifyAuditChain } from './service.js';

export function registerAuditRoutes(app: FastifyInstance, db: AppDb) {
  app.get('/api/v1/audit-logs', async (request) => {
    const ctx = request.auth!;
    requireAnyPermission(ctx, [PERMISSIONS.AUDIT_READ_ALL, PERMISSIONS.AUDIT_READ_LIMITED]);

    const query = ListAuditLogsQuerySchema.parse(request.query);
    const { rows, total } = await listAuditLogs(db, ctx.orgId, query);
    return paginatedResponse(rows, query.page, query.limit, total);
  });

  app.get('/api/v1/audit-logs/verify', async (request) => {
    const ctx = request.auth!;
    requireAnyPermission(ctx, [PERMISSIONS.AUDIT_VERIFY, PERMISSIONS.AUDIT_READ_ALL]);

    return verifyAuditChain(db, ctx.orgId);
  });
}
