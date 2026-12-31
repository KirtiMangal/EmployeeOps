import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  ApiErrorEnvelopeSchema,
  BootstrapOrgRequestSchema,
  CreateDepartmentSchema,
  CreateEmployeeSchema,
  CreateJobTitleSchema,
  CreateLocationSchema,
  CreateRoleSchema,
  CreateTeamSchema,
  LoginRequestSchema,
  LogoutRequestSchema,
  MfaEnableRequestSchema,
  MfaVerifyRequestSchema,
  PasswordForgotRequestSchema,
  PasswordResetRequestSchema,
  RefreshRequestSchema,
  UpdateEmployeeSchema,
  UpdateOrgSettingsSchema,
  UpdateRoleSchema,
} from '@employeeops/shared';

function toSchema(schema: Parameters<typeof zodToJsonSchema>[0], name: string) {
  return zodToJsonSchema(schema, { name, target: 'openApi3', $refStrategy: 'none' }).definitions?.[
    name
  ] ?? zodToJsonSchema(schema, { target: 'openApi3', $refStrategy: 'none' });
}

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'EmployeeOps API',
      version: '1.0.0',
      description:
        'Multi-tenant HR operations platform REST API covering employee lifecycle, directory, approvals, leave, documents, workflows, attendance, and audit.',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
        apiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
        },
      },
      schemas: {
        ApiErrorEnvelope: toSchema(ApiErrorEnvelopeSchema, 'ApiErrorEnvelope'),
        BootstrapOrgRequest: toSchema(BootstrapOrgRequestSchema, 'BootstrapOrgRequest'),
        LoginRequest: toSchema(LoginRequestSchema, 'LoginRequest'),
        RefreshRequest: toSchema(RefreshRequestSchema, 'RefreshRequest'),
        LogoutRequest: toSchema(LogoutRequestSchema, 'LogoutRequest'),
        MfaVerifyRequest: toSchema(MfaVerifyRequestSchema, 'MfaVerifyRequest'),
        MfaEnableRequest: toSchema(MfaEnableRequestSchema, 'MfaEnableRequest'),
        PasswordForgotRequest: toSchema(PasswordForgotRequestSchema, 'PasswordForgotRequest'),
        PasswordResetRequest: toSchema(PasswordResetRequestSchema, 'PasswordResetRequest'),
        CreateEmployee: toSchema(CreateEmployeeSchema, 'CreateEmployee'),
        UpdateEmployee: toSchema(UpdateEmployeeSchema, 'UpdateEmployee'),
        CreateDepartment: toSchema(CreateDepartmentSchema, 'CreateDepartment'),
        CreateTeam: toSchema(CreateTeamSchema, 'CreateTeam'),
        CreateLocation: toSchema(CreateLocationSchema, 'CreateLocation'),
        CreateJobTitle: toSchema(CreateJobTitleSchema, 'CreateJobTitle'),
        CreateRole: toSchema(CreateRoleSchema, 'CreateRole'),
        UpdateRole: toSchema(UpdateRoleSchema, 'UpdateRole'),
        UpdateOrgSettings: toSchema(UpdateOrgSettingsSchema, 'UpdateOrgSettings'),
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/health': { get: { summary: 'Liveness probe', security: [], responses: { '200': { description: 'OK' } } } },
      '/ready': { get: { summary: 'Readiness probe', security: [], responses: { '200': { description: 'Ready' } } } },
      '/auth/bootstrap': { post: { summary: 'Bootstrap new tenant organization and admin', security: [], responses: { '201': { description: 'Created' } } } },
      '/auth/login': { post: { summary: 'Login with email and password', security: [], responses: { '200': { description: 'Tokens or MFA challenge' } } } },
      '/auth/mfa/verify': { post: { summary: 'Verify TOTP MFA challenge', security: [], responses: { '200': { description: 'Tokens' } } } },
      '/auth/mfa/setup': { post: { summary: 'Initialize TOTP MFA setup', responses: { '200': { description: 'Secret and otpauth URI' } } } },
      '/auth/mfa/enable': { post: { summary: 'Enable TOTP MFA after verifying code', responses: { '200': { description: 'Enabled' } } } },
      '/auth/refresh': { post: { summary: 'Rotate refresh token', security: [], responses: { '200': { description: 'New tokens' } } } },
      '/auth/logout': { post: { summary: 'Revoke refresh token', responses: { '200': { description: 'Logged out' } } } },
      '/auth/password/forgot': { post: { summary: 'Request password reset', security: [], responses: { '200': { description: 'Accepted' } } } },
      '/auth/password/reset': { post: { summary: 'Reset password with token', security: [], responses: { '200': { description: 'Reset complete' } } } },
      '/auth/me': { get: { summary: 'Current user, roles, permissions, employee', responses: { '200': { description: 'Current identity' } } } },
      '/employees': {
        get: { summary: 'List and search employees', responses: { '200': { description: 'Paginated employees' } } },
        post: { summary: 'Create employee', responses: { '201': { description: 'Employee created' } } },
      },
      '/employees/{id}': {
        get: { summary: 'Get employee profile (role-filtered)', responses: { '200': { description: 'Employee profile' } } },
        patch: { summary: 'Update employee (If-Match ETag)', responses: { '200': { description: 'Employee updated' } } },
      },
      '/employees/{id}/deactivate': { post: { summary: 'Soft deactivate employee', responses: { '200': { description: 'Deactivated' } } } },
      '/employees/{id}/reports': { get: { summary: 'Direct or subtree reports', responses: { '200': { description: 'Reports list' } } } },
      '/employees/{id}/timeline': { get: { summary: 'Employee audit timeline', responses: { '200': { description: 'Chronological events' } } } },
      '/org-chart': { get: { summary: 'Reporting hierarchy tree', responses: { '200': { description: 'Org chart' } } } },
      '/departments': { get: { summary: 'List departments', responses: { '200': { description: 'OK' } } }, post: { summary: 'Create department', responses: { '201': { description: 'Created' } } } },
      '/teams': { get: { summary: 'List teams', responses: { '200': { description: 'OK' } } }, post: { summary: 'Create team', responses: { '201': { description: 'Created' } } } },
      '/locations': { get: { summary: 'List locations', responses: { '200': { description: 'OK' } } }, post: { summary: 'Create location', responses: { '201': { description: 'Created' } } } },
      '/job-titles': { get: { summary: 'List job titles', responses: { '200': { description: 'OK' } } }, post: { summary: 'Create job title', responses: { '201': { description: 'Created' } } } },
      '/audit-logs': { get: { summary: 'Query hash-chained audit logs', responses: { '200': { description: 'Paginated audit logs' } } } },
      '/audit-logs/verify': { get: { summary: 'Verify audit log SHA-256 hash chain', responses: { '200': { description: 'Verification report' } } } },
      '/roles': { get: { summary: 'List roles', responses: { '200': { description: 'Roles' } } }, post: { summary: 'Create custom role', responses: { '201': { description: 'Created' } } } },
      '/roles/{id}': { patch: { summary: 'Update role permissions', responses: { '200': { description: 'Updated' } } } },
      '/settings': { get: { summary: 'Get organization settings', responses: { '200': { description: 'Settings' } } }, patch: { summary: 'Update organization settings', responses: { '200': { description: 'Updated' } } } },
    },
  };
}
