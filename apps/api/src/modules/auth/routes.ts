import type { FastifyInstance } from 'fastify';
import {
  BootstrapOrgRequestSchema,
  LoginRequestSchema,
  LogoutRequestSchema,
  MfaEnableRequestSchema,
  MfaVerifyRequestSchema,
  PasswordForgotRequestSchema,
  PasswordResetRequestSchema,
  RefreshRequestSchema,
} from '@employeeops/shared';
import type { AppConfig } from '../../config.js';
import type { AppDb } from '../../db/client.js';
import { Errors } from '../../common/errors.js';
import {
  bootstrapOrganization,
  enableMfa,
  getAuthMe,
  login,
  logoutSession,
  refreshSession,
  requestPasswordReset,
  resetPassword,
  setupMfa,
  verifyMfaLogin,
} from './service.js';

export function registerAuthRoutes(app: FastifyInstance, db: AppDb, config: AppConfig) {
  app.post('/api/v1/auth/bootstrap', async (request, reply) => {
    const body = BootstrapOrgRequestSchema.parse(request.body);
    const result = await bootstrapOrganization(db, config, body, {
      ip: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
      requestId: request.id,
    });
    return reply.code(201).send(result);
  });

  app.post('/api/v1/auth/login', async (request) => {
    const body = LoginRequestSchema.parse(request.body);
    return login(db, config, body, {
      ip: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
      requestId: request.id,
    });
  });

  app.post('/api/v1/auth/mfa/verify', async (request) => {
    const body = MfaVerifyRequestSchema.parse(request.body);
    return verifyMfaLogin(db, config, body.mfa_token, body.code, {
      ip: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
      requestId: request.id,
    });
  });

  app.post('/api/v1/auth/mfa/setup', async (request) => {
    if (!request.auth) throw Errors.unauthorized();
    return setupMfa(db, config, request.auth);
  });

  app.post('/api/v1/auth/mfa/enable', async (request) => {
    if (!request.auth) throw Errors.unauthorized();
    const body = MfaEnableRequestSchema.parse(request.body);
    return enableMfa(db, config, request.auth, body.code);
  });

  app.post('/api/v1/auth/refresh', async (request) => {
    const body = RefreshRequestSchema.parse(request.body);
    return refreshSession(db, config, body.refresh_token, {
      ip: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
      requestId: request.id,
    });
  });

  app.post('/api/v1/auth/logout', async (request) => {
    if (!request.auth) throw Errors.unauthorized();
    const body = LogoutRequestSchema.parse(request.body);
    return logoutSession(db, body.refresh_token, request.auth);
  });

  app.post('/api/v1/auth/password/forgot', async (request) => {
    const body = PasswordForgotRequestSchema.parse(request.body);
    return requestPasswordReset(db, body.email, body.org_slug, {
      ip: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
      requestId: request.id,
    });
  });

  app.post('/api/v1/auth/password/reset', async (request) => {
    const body = PasswordResetRequestSchema.parse(request.body);
    return resetPassword(db, body.token, body.new_password, {
      ip: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
      requestId: request.id,
    });
  });

  app.get('/api/v1/auth/me', async (request) => {
    if (!request.auth) throw Errors.unauthorized();
    return getAuthMe(db, request.auth);
  });
}
