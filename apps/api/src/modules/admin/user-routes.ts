import type { FastifyInstance } from 'fastify';
import {
  CreateUserAccountSchema,
  ListManagedUsersQuerySchema,
  UpdateUserAccountSchema,
  UpdateUserStatusSchema,
  UuidSchema,
} from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { createManagedUser, listManagedUsers, updateManagedUser, updateManagedUserStatus } from './users.js';

export function registerUserAdminRoutes(app: FastifyInstance, db: AppDb) {
  app.get('/api/v1/admin/users', async (request) => {
    return listManagedUsers(db, request.auth!, ListManagedUsersQuerySchema.parse(request.query));
  });

  app.post('/api/v1/admin/users', async (request, reply) => {
    const result = await createManagedUser(db, request.auth!, CreateUserAccountSchema.parse(request.body));
    return reply.code(201).send(result);
  });

  app.patch<{ Params: { id: string } }>('/api/v1/admin/users/:id', async (request) => {
    return updateManagedUser(db, request.auth!, UuidSchema.parse(request.params.id), UpdateUserAccountSchema.parse(request.body));
  });

  app.patch<{ Params: { id: string } }>('/api/v1/admin/users/:id/status', async (request) => {
    const body = UpdateUserStatusSchema.parse(request.body);
    return updateManagedUserStatus(db, request.auth!, UuidSchema.parse(request.params.id), body.status);
  });
}
