import crypto from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { ZodError } from 'zod';
import { ERROR_CODES } from '@employeeops/shared';
import type { AppConfig } from './config.js';
import type { DatabaseHandle } from './db/client.js';
import { AppError, Errors } from './common/errors.js';
import { MemoryRateLimiter } from './common/http.js';
import type { TenantContext } from './common/tenant.js';
import { verifyAccessToken } from './modules/auth/jwt.js';
import { resolvePermissionsForRoles } from './modules/auth/service.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerAuditRoutes } from './modules/audit/routes.js';
import { registerAdminRoutes } from './modules/admin/routes.js';
import { registerUserAdminRoutes } from './modules/admin/user-routes.js';
import { registerOrgStructureRoutes } from './modules/employees/org-routes.js';
import { registerEmployeeRoutes } from './modules/employees/routes.js';
import { registerLeaveRoutes } from './modules/leave/routes.js';
import { registerAttendanceRoutes } from './modules/attendance/routes.js';
import { buildOpenApiSpec } from './openapi/spec.js';
import { users } from './db/schema.js';
import { and, eq } from 'drizzle-orm';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: TenantContext;
  }
}

const PUBLIC_PATHS = new Set([
  '/api/v1/health',
  '/api/v1/ready',
  '/api/v1/openapi.json',
  '/api/v1/auth/bootstrap',
  '/api/v1/auth/login',
  '/api/v1/auth/mfa/verify',
  '/api/v1/auth/refresh',
  '/api/v1/auth/password/forgot',
  '/api/v1/auth/password/reset',
]);

export async function buildApp(
  dbHandle: DatabaseHandle,
  config: AppConfig,
  options: { logger?: boolean } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : {
            level: config.LOG_LEVEL,
          },
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      if (typeof incoming === 'string' && incoming.trim().length > 0) {
        return incoming.trim();
      }
      return `req_${crypto.randomUUID()}`;
    },
    requestIdLogLabel: 'request_id',
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(','),
    credentials: true,
    exposedHeaders: ['ETag', 'X-Request-Id', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
  });

  const rateLimiter = new MemoryRateLimiter(300, 60_000);

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
    const routePath = request.url.split('?')[0] ?? request.url;

    // Rate limiting
    const rateKey = request.ip ?? 'unknown';
    const rl = rateLimiter.check(rateKey);
    reply.header('X-RateLimit-Limit', String(rl.limit));
    reply.header('X-RateLimit-Remaining', String(rl.remaining));
    reply.header('X-RateLimit-Reset', String(rl.resetEpochSec));
    if (!rl.allowed) {
      throw Errors.rateLimited();
    }

    if (PUBLIC_PATHS.has(routePath)) {
      return;
    }

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw Errors.unauthorized('Missing Bearer token');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const claims = await verifyAccessToken(config, token);
    const [principal] = await dbHandle.db.select({ id: users.id, status: users.status, roles: users.roles, employeeId: users.employeeId })
      .from(users).where(and(eq(users.orgId, claims.org_id), eq(users.id, claims.sub))).limit(1);
    if (!principal || principal.status !== 'active') throw Errors.unauthorized('User account is inactive');
    const permissions = await resolvePermissionsForRoles(
      dbHandle.db,
      claims.org_id,
      principal.roles,
    );

    request.auth = {
      orgId: claims.org_id,
      actorId: claims.sub,
      actorType: 'user',
      employeeId: principal.employeeId,
      roles: principal.roles,
      permissions,
      ip: request.ip ?? null,
      userAgent: request.headers['user-agent'] ?? null,
      requestId: request.id,
    };
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
          request_id: request.id,
        },
      });
    }

    if (err instanceof ZodError) {
      return reply.code(422).send({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Request validation failed',
          details: err.issues.map((issue) => ({
            field: issue.path.join('.'),
            code: issue.code,
            message: issue.message,
          })),
          request_id: request.id,
        },
      });
    }

    const fastifyErr = err as { statusCode?: number; code?: string; message?: string };
    if (fastifyErr.statusCode === 400) {
      return reply.code(400).send({
        error: {
          code: ERROR_CODES.MALFORMED_REQUEST,
          message: fastifyErr.message ?? 'Malformed request',
          details: [],
          request_id: request.id,
        },
      });
    }

    request.log?.error({ err }, 'Unhandled error');
    return reply.code(500).send({
      error: {
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'An unexpected internal error occurred',
        details: [],
        request_id: request.id,
      },
    });
  });

  app.get('/api/v1/health', async () => ({ status: 'ok', service: 'employeeops-api' }));

  app.get('/api/v1/ready', async (_request, reply) => {
    try {
      await dbHandle.ping();
      return { status: 'ready', database: 'connected' };
    } catch {
      return reply.code(503).send({ status: 'not_ready', database: 'disconnected' });
    }
  });

  const openApiSpec = buildOpenApiSpec();
  app.get('/api/v1/openapi.json', async () => openApiSpec);

  registerAuthRoutes(app, dbHandle.db, config);
  registerAuditRoutes(app, dbHandle.db);
  registerAdminRoutes(app, dbHandle.db);
  registerUserAdminRoutes(app, dbHandle.db);
  registerOrgStructureRoutes(app, dbHandle.db);
  registerEmployeeRoutes(app, dbHandle.db, config);
  registerLeaveRoutes(app, dbHandle.db);
  registerAttendanceRoutes(app, dbHandle.db);

  return app;
}
