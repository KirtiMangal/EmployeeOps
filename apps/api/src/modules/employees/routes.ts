import type { FastifyInstance } from 'fastify';
import {
  CreateEmployeeSchema,
  ListEmployeesQuerySchema,
  UpdateEmployeeSchema,
} from '@employeeops/shared';
import type { AppConfig } from '../../config.js';
import type { AppDb } from '../../db/client.js';
import { formatEtag, paginatedResponse, withIdempotency } from '../../common/http.js';
import {
  createEmployee,
  deactivateEmployee,
  getEmployeeById,
  getEmployeeReports,
  getEmployeeTimeline,
  getOrgChart,
  listEmployees,
  updateEmployee,
} from './service.js';

export function registerEmployeeRoutes(app: FastifyInstance, db: AppDb, config: AppConfig) {
  app.get('/api/v1/employees', async (request) => {
    const ctx = request.auth!;
    const query = ListEmployeesQuerySchema.parse(request.query);
    const { rows, total } = await listEmployees(db, config, ctx, query);
    return paginatedResponse(rows, query.page, query.limit, total);
  });

  app.post('/api/v1/employees', async (request, reply) => {
    const ctx = request.auth!;
    const body = CreateEmployeeSchema.parse(request.body);
    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, () =>
      createEmployee(db, config, ctx, body),
    );
  });

  app.get<{ Params: { id: string } }>('/api/v1/employees/:id', async (request, reply) => {
    const ctx = request.auth!;
    const { employee, version } = await getEmployeeById(db, config, ctx, request.params.id);
    reply.header('ETag', formatEtag(version));
    return employee;
  });

  app.patch<{ Params: { id: string } }>('/api/v1/employees/:id', async (request, reply) => {
    const ctx = request.auth!;
    const body = UpdateEmployeeSchema.parse(request.body);
    const ifMatch =
      typeof request.headers['if-match'] === 'string' ? request.headers['if-match'] : undefined;
    const { employee, version } = await updateEmployee(
      db,
      config,
      ctx,
      request.params.id,
      body,
      ifMatch,
    );
    reply.header('ETag', formatEtag(version));
    return employee;
  });

  app.post<{ Params: { id: string } }>('/api/v1/employees/:id/deactivate', async (request) => {
    const ctx = request.auth!;
    return deactivateEmployee(db, ctx, request.params.id);
  });

  app.get<{ Params: { id: string }; Querystring: { depth?: string } }>(
    '/api/v1/employees/:id/reports',
    async (request) => {
      const ctx = request.auth!;
      return getEmployeeReports(db, config, ctx, request.params.id, request.query.depth);
    },
  );

  app.get<{ Params: { id: string } }>('/api/v1/employees/:id/timeline', async (request) => {
    const ctx = request.auth!;
    return getEmployeeTimeline(db, ctx, request.params.id);
  });

  app.get<{ Querystring: { root?: string; depth?: string } }>(
    '/api/v1/org-chart',
    async (request) => {
      const ctx = request.auth!;
      const maxDepth = request.query.depth ? Number(request.query.depth) : undefined;
      return getOrgChart(
        db,
        ctx,
        request.query.root,
        maxDepth !== undefined && Number.isFinite(maxDepth) ? maxDepth : undefined,
      );
    },
  );
}
