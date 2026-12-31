import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { buildApp } from '../src/app.js';

describe('leave requests', () => {
  let dbHandle: DatabaseHandle;
  let app: FastifyInstance;
  let adminToken = '';
  let employeeToken = '';
  let leaveTypeId = '';

  beforeAll(async () => {
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'pglite://memory' });
    dbHandle = await createDatabase(config.DATABASE_URL);
    app = await buildApp(dbHandle, config, { logger: false });
    const boot = await app.inject({ method: 'POST', url: '/api/v1/auth/bootstrap', payload: {
      org_name: 'Leave Test Co', org_slug: 'leave-test', admin_email: 'admin@leave.test',
      admin_password: 'StrongPassword!123', admin_first_name: 'Lee', admin_last_name: 'Admin',
    } });
    adminToken = boot.json().access_token;
    const adminEmployeeId = boot.json().user.employee_id as string;
    await app.inject({ method: 'POST', url: '/api/v1/employees', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      employee_code: 'L-002', first_name: 'Taylor', last_name: 'Employee', work_email: 'taylor@leave.test',
      join_date: '2026-01-01', status: 'active', manager_id: adminEmployeeId, create_user_account: true,
      initial_password: 'EmployeePassword!456', roles: ['employee'],
    } });
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {
      email: 'taylor@leave.test', org_slug: 'leave-test', password: 'EmployeePassword!456',
    } });
    employeeToken = login.json().access_token;
    const type = await app.inject({ method: 'POST', url: '/api/v1/leave/types', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      code: 'annual', name: 'Annual leave', annual_allowance_days: 12,
    } });
    leaveTypeId = type.json().id as string;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
  });

  it('applies, approves, and deducts leave exactly once', async () => {
    const request = await app.inject({ method: 'POST', url: '/api/v1/leave/requests', headers: { authorization: `Bearer ${employeeToken}` }, payload: {
      leave_type_id: leaveTypeId, start_date: '2027-01-04', end_date: '2027-01-05', reason: 'Personal appointment',
    } });
    expect(request.statusCode).toBe(201);
    const requestId = request.json().id as string;

    const overlap = await app.inject({ method: 'POST', url: '/api/v1/leave/requests', headers: { authorization: `Bearer ${employeeToken}` }, payload: {
      leave_type_id: leaveTypeId, start_date: '2027-01-05', end_date: '2027-01-06', reason: 'Overlapping dates',
    } });
    expect(overlap.statusCode).toBe(409);

    const approved = await app.inject({ method: 'POST', url: `/api/v1/leave/requests/${requestId}/decision`, headers: { authorization: `Bearer ${adminToken}` }, payload: { action: 'approve' } });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().status).toBe('approved');
    const duplicate = await app.inject({ method: 'POST', url: `/api/v1/leave/requests/${requestId}/decision`, headers: { authorization: `Bearer ${adminToken}` }, payload: { action: 'approve' } });
    expect(duplicate.statusCode).toBe(409);
    const balances = await app.inject({ method: 'GET', url: '/api/v1/leave/balances?year=2027', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(balances.statusCode).toBe(200);
    expect(balances.json()[0].balance_days).toBe(10);
  });

  it('does not allow an HR approver to decide their own request', async () => {
    const request = await app.inject({ method: 'POST', url: '/api/v1/leave/requests', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      leave_type_id: leaveTypeId, start_date: '2027-02-01', end_date: '2027-02-01', reason: 'Personal appointment',
    } });
    expect(request.statusCode).toBe(201);
    const decision = await app.inject({ method: 'POST', url: `/api/v1/leave/requests/${request.json().id}/decision`, headers: { authorization: `Bearer ${adminToken}` }, payload: { action: 'approve' } });
    expect(decision.statusCode).toBe(403);
  });

  it('keeps leave types and requests isolated to their organization', async () => {
    const otherBoot = await app.inject({ method: 'POST', url: '/api/v1/auth/bootstrap', payload: {
      org_name: 'Other Org', org_slug: 'leave-other', admin_email: 'admin@other.test',
      admin_password: 'StrongPassword!123', admin_first_name: 'Other', admin_last_name: 'Admin',
    } });
    const otherToken = otherBoot.json().access_token as string;
    const types = await app.inject({ method: 'GET', url: '/api/v1/leave/types', headers: { authorization: `Bearer ${otherToken}` } });
    expect(types.statusCode).toBe(200);
    expect(types.json()).toEqual([]);
    const crossOrg = await app.inject({ method: 'POST', url: '/api/v1/leave/requests', headers: { authorization: `Bearer ${otherToken}` }, payload: {
      leave_type_id: leaveTypeId, start_date: '2027-03-01', end_date: '2027-03-01', reason: 'Cross organization',
    } });
    expect(crossOrg.statusCode).toBe(404);
  });
});
