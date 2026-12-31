import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { buildApp } from '../src/app.js';

describe('Organization Admin user and role management', () => {
  let dbHandle: DatabaseHandle;
  let app: FastifyInstance;
  let adminToken = '';
  let adminUserId = '';
  let employeeToken = '';
  let employeeUserId = '';
  let hrToken = '';

  beforeAll(async () => {
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'pglite://memory' });
    dbHandle = await createDatabase(config.DATABASE_URL);
    app = await buildApp(dbHandle, config, { logger: false });
    const boot = await app.inject({ method: 'POST', url: '/api/v1/auth/bootstrap', payload: {
      org_name: 'Access Test Co', org_slug: 'access-test', admin_email: 'admin@access.test',
      admin_password: 'StrongPassword!123', admin_first_name: 'Ari', admin_last_name: 'Admin',
    } });
    adminToken = boot.json().access_token as string;
    adminUserId = boot.json().user.id as string;
    const created = await app.inject({ method: 'POST', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      full_name: 'Evan Employee', email: 'evan@access.test', password: 'EmployeePassword!456', role: 'employee',
    } });
    employeeUserId = created.json().id as string;
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {
      email: 'evan@access.test', org_slug: 'access-test', password: 'EmployeePassword!456',
    } });
    employeeToken = login.json().access_token as string;
    const hrAccount = await app.inject({ method: 'POST', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      full_name: 'Hana HR', email: 'hana@access.test', password: 'HrPassword!456789', role: 'hr_admin',
    } });
    expect(hrAccount.statusCode).toBe(201);
    const hrLogin = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {
      email: 'hana@access.test', org_slug: 'access-test', password: 'HrPassword!456789',
    } });
    hrToken = hrLogin.json().access_token as string;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
  });

  it('creates role-backed login accounts with hashed credentials and no secret response fields', async () => {
    const account = await app.inject({ method: 'GET', url: '/api/v1/admin/users?q=evan', headers: { authorization: `Bearer ${adminToken}` } });
    expect(account.statusCode).toBe(200);
    expect(account.json().meta.total).toBe(1);
    expect(account.json().data[0].full_name).toBe('Evan Employee');
    expect(account.json().data[0].roles).toEqual(['employee']);
    expect(account.json().data[0]).not.toHaveProperty('password_hash');
    const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.full_name).toBe('Evan Employee');
    expect(me.json().permissions).toContain('employee.read.self');
    expect(me.json().permissions).not.toContain('employee.read.all');
    const hrMe = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${hrToken}` } });
    expect(hrMe.statusCode).toBe(200);
    expect(hrMe.json().roles).toEqual(['hr_admin']);
    expect(hrMe.json().permissions).toContain('employee.read.all');
  });

  it('limits account management to Organization Admin and rejects duplicate emails', async () => {
    const forbidden = await app.inject({ method: 'GET', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(forbidden.statusCode).toBe(403);
    const hrForbidden = await app.inject({ method: 'GET', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${hrToken}` } });
    expect(hrForbidden.statusCode).toBe(403);
    const duplicate = await app.inject({ method: 'POST', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      full_name: 'Duplicate Employee', email: 'EVAN@ACCESS.TEST', password: 'EmployeePassword!456', role: 'employee',
    } });
    expect(duplicate.statusCode).toBe(409);
    const noToken = await app.inject({ method: 'POST', url: '/api/v1/admin/users', payload: {
      full_name: 'No Auth', email: 'noauth@access.test', password: 'EmployeePassword!456', role: 'employee',
    } });
    expect(noToken.statusCode).toBe(401);
  });

  it('validates employee associations against tenant and employee email', async () => {
    const linkedEmployee = await app.inject({ method: 'POST', url: '/api/v1/employees', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      employee_code: 'ACC-2', first_name: 'Morgan', last_name: 'Manager', work_email: 'morgan@access.test', join_date: '2026-01-01', status: 'active',
    } });
    const link = await app.inject({ method: 'POST', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      full_name: 'Morgan Manager', email: 'morgan@access.test', password: 'ManagerPassword!456', role: 'manager', employee_id: linkedEmployee.json().id,
    } });
    expect(link.statusCode).toBe(201);
    const managerLogin = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {
      email: 'morgan@access.test', org_slug: 'access-test', password: 'ManagerPassword!456',
    } });
    const managerMe = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${managerLogin.json().access_token}` } });
    expect(managerMe.json().roles).toEqual(['manager']);
    expect(managerMe.json().permissions).toContain('employee.read.team');
    const mismatch = await app.inject({ method: 'POST', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      full_name: 'Wrong Link', email: 'wrong@access.test', password: 'ManagerPassword!456', role: 'manager', employee_id: linkedEmployee.json().id,
    } });
    expect(mismatch.statusCode).toBe(422);
    const otherOrg = await app.inject({ method: 'POST', url: '/api/v1/auth/bootstrap', payload: {
      org_name: 'Other Access Co', org_slug: 'other-access', admin_email: 'admin@other-access.test',
      admin_password: 'StrongPassword!123', admin_first_name: 'Other', admin_last_name: 'Admin',
    } });
    const crossTenant = await app.inject({ method: 'POST', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      full_name: 'Cross Tenant', email: 'admin@other-access.test', password: 'ManagerPassword!456', role: 'manager', employee_id: otherOrg.json().user.employee_id,
    } });
    expect(crossTenant.statusCode).toBe(422);
  });

  it('applies role changes to existing access tokens and disables sessions immediately', async () => {
    const promoted = await app.inject({ method: 'PATCH', url: `/api/v1/admin/users/${employeeUserId}`, headers: { authorization: `Bearer ${adminToken}` }, payload: { role: 'manager' } });
    expect(promoted.statusCode).toBe(200);
    const refreshedPermissions = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(refreshedPermissions.json().roles).toEqual(['manager']);
    expect(refreshedPermissions.json().permissions).toContain('employee.read.team');

    const selfDisable = await app.inject({ method: 'PATCH', url: `/api/v1/admin/users/${adminUserId}/status`, headers: { authorization: `Bearer ${adminToken}` }, payload: { status: 'disabled' } });
    expect(selfDisable.statusCode).toBe(403);
    const disabled = await app.inject({ method: 'PATCH', url: `/api/v1/admin/users/${employeeUserId}/status`, headers: { authorization: `Bearer ${adminToken}` }, payload: { status: 'disabled' } });
    expect(disabled.statusCode).toBe(200);
    const blockedAccessToken = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(blockedAccessToken.statusCode).toBe(401);
    const blockedLogin = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {
      email: 'evan@access.test', org_slug: 'access-test', password: 'EmployeePassword!456',
    } });
    expect(blockedLogin.statusCode).toBe(401);
    const activated = await app.inject({ method: 'PATCH', url: `/api/v1/admin/users/${employeeUserId}/status`, headers: { authorization: `Bearer ${adminToken}` }, payload: { status: 'active' } });
    expect(activated.statusCode).toBe(200);
    const activeLogin = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {
      email: 'evan@access.test', org_slug: 'access-test', password: 'EmployeePassword!456',
    } });
    expect(activeLogin.statusCode).toBe(200);
  });
});
