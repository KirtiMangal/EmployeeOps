import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { asc, eq } from 'drizzle-orm';
import * as OTPAuth from 'otpauth';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { auditLogs } from '../src/db/schema.js';
import { buildApp } from '../src/app.js';

describe('M0 Foundation Integration Suite', () => {
  let dbHandle: DatabaseHandle;
  let app: FastifyInstance;

  let orgAToken = '';
  let orgARefresh = '';
  let orgBToken = '';
  let orgAId = '';
  let orgBId = '';

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'pglite://memory',
    });
    dbHandle = await createDatabase(config.DATABASE_URL);
    app = await buildApp(dbHandle, config, { logger: false });
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
  });

  it('serves health, ready, and OpenAPI 3.1 spec', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');

    const ready = await app.inject({ method: 'GET', url: '/api/v1/ready' });
    expect(ready.statusCode).toBe(200);
    expect(ready.json().database).toBe('connected');

    const openapi = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().openapi).toBe('3.1.0');
    expect(openapi.json().paths['/employees']).toBeDefined();
  });

  it('bootstraps two isolated organizations and enforces tenant isolation (404)', async () => {
    const bootA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/bootstrap',
      payload: {
        org_name: 'Alpha Corp',
        org_slug: 'alpha',
        admin_email: 'admin@alpha.com',
        admin_password: 'StrongPassword!123',
        admin_first_name: 'Alice',
        admin_last_name: 'Admin',
      },
    });
    expect(bootA.statusCode).toBe(201);
    orgAToken = bootA.json().access_token;
    orgARefresh = bootA.json().refresh_token;
    orgAId = bootA.json().organization.id;

    const bootB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/bootstrap',
      payload: {
        org_name: 'Beta Corp',
        org_slug: 'beta',
        admin_email: 'admin@beta.com',
        admin_password: 'StrongPassword!123',
        admin_first_name: 'Bob',
        admin_last_name: 'Builder',
      },
    });
    expect(bootB.statusCode).toBe(201);
    orgBToken = bootB.json().access_token;
    orgBId = bootB.json().organization.id;
    expect(orgAId).not.toBe(orgBId);

    // Create employee in Org B
    const createEmpB = await app.inject({
      method: 'POST',
      url: '/api/v1/employees',
      headers: { authorization: `Bearer ${orgBToken}` },
      payload: {
        employee_code: 'B001',
        first_name: 'Bella',
        last_name: 'Swan',
        work_email: 'bella@beta.com',
        join_date: '2027-01-10',
      },
    });
    expect(createEmpB.statusCode).toBe(201);
    const empBId = createEmpB.json().id;

    // Org A attempts to read or update Org B's employee -> must return 404
    const crossRead = await app.inject({
      method: 'GET',
      url: `/api/v1/employees/${empBId}`,
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    expect(crossRead.statusCode).toBe(404);

    const crossPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/employees/${empBId}`,
      headers: { authorization: `Bearer ${orgAToken}` },
      payload: { first_name: 'Hacked' },
    });
    expect(crossPatch.statusCode).toBe(404);
  });

  it('supports refresh token rotation and detects token reuse', async () => {
    const refresh1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refresh_token: orgARefresh },
    });
    expect(refresh1.statusCode).toBe(200);
    const newRefresh = refresh1.json().refresh_token;
    expect(newRefresh).not.toBe(orgARefresh);

    // Reuse old refresh token -> rejected and family revoked
    const reuseAttempt = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refresh_token: orgARefresh },
    });
    expect(reuseAttempt.statusCode).toBe(401);

    // Even the rotated token from that compromised family is now revoked
    const followUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refresh_token: newRefresh },
    });
    expect(followUp.statusCode).toBe(401);
  });

  it('supports TOTP MFA setup, enable, and login challenge', async () => {
    const setup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/setup',
      headers: { authorization: `Bearer ${orgBToken}` },
    });
    expect(setup.statusCode).toBe(200);
    const { secret } = setup.json();

    const totp = new OTPAuth.TOTP({
      issuer: 'EmployeeOps',
      label: 'admin@beta.com',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(secret),
    });

    const enable = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enable',
      headers: { authorization: `Bearer ${orgBToken}` },
      payload: { code: totp.generate() },
    });
    expect(enable.statusCode).toBe(200);
    expect(enable.json().mfa_enabled).toBe(true);

    const loginStep = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@beta.com', password: 'StrongPassword!123' },
    });
    expect(loginStep.statusCode).toBe(200);
    expect(loginStep.json().mfa_required).toBe(true);

    const verifyStep = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify',
      payload: { mfa_token: loginStep.json().mfa_token, code: totp.generate() },
    });
    expect(verifyStep.statusCode).toBe(200);
    expect(verifyStep.json().access_token).toBeTruthy();
  });

  it('enforces field-level visibility, reporting subtree, cycle rejection, ETag, and idempotency', async () => {
    // Create department
    const dept = await app.inject({
      method: 'POST',
      url: '/api/v1/departments',
      headers: { authorization: `Bearer ${orgAToken}`, 'idempotency-key': 'dept-1' },
      payload: { name: 'Engineering', code: 'ENG' },
    });
    expect(dept.statusCode).toBe(201);
    const deptId = dept.json().id;

    // Idempotent replay
    const deptReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/departments',
      headers: { authorization: `Bearer ${orgAToken}`, 'idempotency-key': 'dept-1' },
      payload: { name: 'Engineering', code: 'ENG' },
    });
    expect(deptReplay.statusCode).toBe(201);
    expect(deptReplay.json().id).toBe(deptId);

    // Idempotency conflict with different body
    const deptConflict = await app.inject({
      method: 'POST',
      url: '/api/v1/departments',
      headers: { authorization: `Bearer ${orgAToken}`, 'idempotency-key': 'dept-1' },
      payload: { name: 'Finance', code: 'FIN' },
    });
    expect(deptConflict.statusCode).toBe(409);

    // Create manager & direct report & peer in Org A
    const mgrRes = await app.inject({
      method: 'POST',
      url: '/api/v1/employees',
      headers: { authorization: `Bearer ${orgAToken}` },
      payload: {
        employee_code: 'A002',
        first_name: 'Maya',
        last_name: 'Manager',
        work_email: 'maya@alpha.com',
        personal_email: 'maya.private@example.com',
        phone: '+91-9000000001',
        join_date: '2027-01-01',
        department_id: deptId,
        create_user_account: true,
        initial_password: 'ManagerPassword!123',
        roles: ['manager'],
      },
    });
    expect(mgrRes.statusCode).toBe(201);
    const mgrId = mgrRes.json().id;
    expect(mgrRes.json().personal_email).toBe('maya.private@example.com'); // Admin sees HR field

    const reportRes = await app.inject({
      method: 'POST',
      url: '/api/v1/employees',
      headers: { authorization: `Bearer ${orgAToken}` },
      payload: {
        employee_code: 'A003',
        first_name: 'Riya',
        last_name: 'Report',
        work_email: 'riya@alpha.com',
        personal_email: 'riya.private@example.com',
        date_of_birth: '1998-05-20',
        join_date: '2027-01-05',
        department_id: deptId,
        manager_id: mgrId,
        create_user_account: true,
        initial_password: 'EmployeePassword!123',
        roles: ['employee'],
      },
    });
    expect(reportRes.statusCode).toBe(201);
    const reportId = reportRes.json().id;

    // Cycle check: trying to set Maya's manager to her direct report Riya -> 422 ORG_CYCLE_DETECTED
    const cycleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/employees/${mgrId}`,
      headers: { authorization: `Bearer ${orgAToken}` },
      payload: { manager_id: reportId },
    });
    expect(cycleRes.statusCode).toBe(422);
    expect(cycleRes.json().error.code).toBe('ORG_CYCLE_DETECTED');

    // ETag / If-Match check
    const getMgr = await app.inject({
      method: 'GET',
      url: `/api/v1/employees/${mgrId}`,
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    const etag = getMgr.headers.etag as string;
    expect(etag).toBe('W/"v1"');

    const badMatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/employees/${mgrId}`,
      headers: { authorization: `Bearer ${orgAToken}`, 'if-match': 'W/"v99"' },
      payload: { last_name: 'Updated' },
    });
    expect(badMatch.statusCode).toBe(409);
    expect(badMatch.json().error.code).toBe('ETAG_MISMATCH');

    const goodMatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/employees/${mgrId}`,
      headers: { authorization: `Bearer ${orgAToken}`, 'if-match': etag },
      payload: { last_name: 'Updated' },
    });
    expect(goodMatch.statusCode).toBe(200);
    expect(goodMatch.headers.etag).toBe('W/"v2"');

    // Manager logs in: sees direct report Riya WITHOUT HR-only fields, does NOT see Org B or non-subtree
    const mgrLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'maya@alpha.com', password: 'ManagerPassword!123' },
    });
    const mgrToken = mgrLogin.json().access_token;

    const mgrList = await app.inject({
      method: 'GET',
      url: '/api/v1/employees',
      headers: { authorization: `Bearer ${mgrToken}` },
    });
    expect(mgrList.statusCode).toBe(200);
    const listIds = mgrList.json().data.map((e: { id: string }) => e.id);
    expect(listIds).toContain(mgrId);
    expect(listIds).toContain(reportId);
    expect(listIds).toHaveLength(2); // Does not see Alice (admin, above Maya)

    const riyaForMgr = mgrList.json().data.find((e: { id: string }) => e.id === reportId);
    expect(riyaForMgr.personal_email).toBeUndefined();
    expect(riyaForMgr.date_of_birth).toBeUndefined();

    // Org chart & reports endpoints
    const orgChart = await app.inject({
      method: 'GET',
      url: '/api/v1/org-chart',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    expect(orgChart.statusCode).toBe(200);
    expect(orgChart.json().roots.length).toBeGreaterThanOrEqual(1);

    const reports = await app.inject({
      method: 'GET',
      url: `/api/v1/employees/${mgrId}/reports?depth=all`,
      headers: { authorization: `Bearer ${mgrToken}` },
    });
    expect(reports.statusCode).toBe(200);
    expect(reports.json().data).toHaveLength(1);
  });

  it('verifies audit log hash chain and detects tampering', async () => {
    const verifyOk = await app.inject({
      method: 'GET',
      url: '/api/v1/audit-logs/verify',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    expect(verifyOk.statusCode).toBe(200);
    expect(verifyOk.json().valid).toBe(true);
    expect(verifyOk.json().checked_count).toBeGreaterThan(0);

    // Simulate tampering on seq=1 of Org A directly in DB
    const rows = await dbHandle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.orgId, orgAId))
      .orderBy(asc(auditLogs.seq))
      .limit(1);
    const targetId = rows[0]!.id;

    await dbHandle.db
      .update(auditLogs)
      .set({ action: 'tampered.action' })
      .where(eq(auditLogs.id, targetId));

    const verifyTampered = await app.inject({
      method: 'GET',
      url: '/api/v1/audit-logs/verify',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    expect(verifyTampered.statusCode).toBe(200);
    expect(verifyTampered.json().valid).toBe(false);
    expect(verifyTampered.json().broken_at_seq).toBe(1);
  });
});
