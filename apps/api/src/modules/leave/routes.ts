import type { FastifyInstance } from 'fastify';
import {
  CreateLeaveRequestSchema,
  CreateLeaveTypeSchema,
  DecideLeaveRequestSchema,
  ListLeaveRequestsQuerySchema,
  LeaveBalanceQuerySchema,
  UuidSchema,
} from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import {
  createLeaveRequest,
  createLeaveType,
  decideLeaveRequest,
  getLeaveBalances,
  listLeaveRequests,
  listLeaveTypes,
  withdrawLeaveRequest,
} from './service.js';

export function registerLeaveRoutes(app: FastifyInstance, db: AppDb) {
  app.get('/api/v1/leave/types', async (request) => listLeaveTypes(db, request.auth!));

  app.post('/api/v1/leave/types', async (request, reply) => {
    const result = await createLeaveType(db, request.auth!, CreateLeaveTypeSchema.parse(request.body));
    return reply.code(201).send(result);
  });

  app.get('/api/v1/leave/balances', async (request) => {
    const query = LeaveBalanceQuerySchema.parse(request.query);
    return getLeaveBalances(db, request.auth!, query.year ?? new Date().getFullYear());
  });

  app.get('/api/v1/leave/requests', async (request) => {
    const query = ListLeaveRequestsQuerySchema.parse(request.query);
    return listLeaveRequests(db, request.auth!, query);
  });

  app.post('/api/v1/leave/requests', async (request, reply) => {
    const result = await createLeaveRequest(db, request.auth!, CreateLeaveRequestSchema.parse(request.body));
    return reply.code(201).send(result);
  });

  app.post<{ Params: { id: string } }>('/api/v1/leave/requests/:id/decision', async (request) => {
    const id = UuidSchema.parse(request.params.id);
    return decideLeaveRequest(db, request.auth!, id, DecideLeaveRequestSchema.parse(request.body));
  });

  app.post<{ Params: { id: string } }>('/api/v1/leave/requests/:id/withdraw', async (request) => {
    const id = UuidSchema.parse(request.params.id);
    return withdrawLeaveRequest(db, request.auth!, id);
  });
}
