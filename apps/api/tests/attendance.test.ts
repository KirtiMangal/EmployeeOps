import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { buildApp } from '../src/app.js';

describe('attendance punches', () => {
  let dbHandle: DatabaseHandle;
  let app: FastifyInstance;
  let employeeToken = '';
  let adminEmployeeId = '';

  beforeAll(async () => {
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'pglite://memory' });
    dbHandle = await createDatabase(config.DATABASE_URL);
    app = await buildApp(dbHandle, config, { logger: false });
    const boot = await app.inject({ method: 'POST', url: '/api/v1/auth/bootstrap', payload: {
      org_name: 'Attendance Test Co', org_slug: 'attendance-test', admin_email: 'admin@attendance.test',
      admin_password: 'StrongPassword!123', admin_first_name: 'Alex', admin_last_name: 'Admin',
    } });
    const adminToken = boot.json().access_token as string;
    adminEmployeeId = boot.json().user.employee_id as string;
    await app.inject({ method: 'POST', url: '/api/v1/employees', headers: { authorization: `Bearer ${adminToken}` }, payload: {
      employee_code: 'A-002', first_name: 'Jordan', last_name: 'Employee', work_email: 'jordan@attendance.test',
      join_date: '2026-01-01', status: 'active', manager_id: adminEmployeeId, create_user_account: true,
      initial_password: 'EmployeePassword!456', roles: ['employee'],
    } });
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {
      email: 'jordan@attendance.test', org_slug: 'attendance-test', password: 'EmployeePassword!456',
    } });
    employeeToken = login.json().access_token;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
  });

  it('records explicit check-in and check-out once and scopes reads', async () => {
    const missingPunch = await app.inject({ method: 'POST', url: '/api/v1/attendance/check-out', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(missingPunch.statusCode).toBe(409);

    const firstIn = await app.inject({ method: 'POST', url: '/api/v1/attendance/check-in', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(firstIn.statusCode).toBe(200);
    expect(firstIn.json().check_in_at).toBeTruthy();
    const duplicateIn = await app.inject({ method: 'POST', url: '/api/v1/attendance/check-in', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(duplicateIn.statusCode).toBe(409);

    const today = await app.inject({ method: 'GET', url: '/api/v1/attendance/today', headers: { authorization: `Bearer ${employeeToken}` } });
    const workDate = today.json().work_date as string;
    expect(today.json().attendance.check_out_at).toBeNull();

    const checkOut = await app.inject({ method: 'POST', url: '/api/v1/attendance/check-out', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(checkOut.statusCode).toBe(200);
    expect(checkOut.json().check_out_at).toBeTruthy();
    expect(checkOut.json().worked_minutes).toBeGreaterThanOrEqual(0);
    const duplicateOut = await app.inject({ method: 'POST', url: '/api/v1/attendance/check-out', headers: { authorization: `Bearer ${employeeToken}` } });
    expect(duplicateOut.statusCode).toBe(409);

    const history = await app.inject({ method: 'GET', url: `/api/v1/attendance?from=${workDate}&to=${workDate}`, headers: { authorization: `Bearer ${employeeToken}` } });
    expect(history.statusCode).toBe(200);
    expect(history.json().data).toHaveLength(1);
    const outsideScope = await app.inject({ method: 'GET', url: `/api/v1/attendance?from=${workDate}&to=${workDate}&employee_id=${adminEmployeeId}`, headers: { authorization: `Bearer ${employeeToken}` } });
    expect(outsideScope.statusCode).toBe(404);
  });
});
