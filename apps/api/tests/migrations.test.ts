import { afterEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import {
  M0_SCHEMA_SQL,
  M1_LEAVE_SCHEMA_SQL,
  M2_ATTENDANCE_SCHEMA_SQL,
  M3_USER_ACCESS_SCHEMA_SQL,
  M4_FEATURE_SCHEMA_SQL,
} from '../src/db/migrate.js';

describe('feature schema migration', () => {
  let db: PGlite | undefined;

  afterEach(async () => {
    await db?.close();
    db = undefined;
  });

  it('upgrades a populated database without losing leave or attendance records and can rerun safely', async () => {
    db = new PGlite();
    await db.exec(M0_SCHEMA_SQL);
    await db.exec(M1_LEAVE_SCHEMA_SQL);
    await db.exec(M2_ATTENDANCE_SCHEMA_SQL);
    await db.exec(M3_USER_ACCESS_SCHEMA_SQL);

    await db.exec(`
      INSERT INTO organizations (id, name, slug) VALUES ('00000000-0000-4000-8000-000000000001', 'Acme', 'acme');
      INSERT INTO employees (id, org_id, employee_code, first_name, last_name, work_email, join_date)
      VALUES ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'E-1', 'Riya', 'Shah', 'riya@example.test', '2025-01-01');
      INSERT INTO leave_types (id, org_id, code, name, annual_allowance_days)
      VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'ANNUAL', 'Annual', 20);
      INSERT INTO leave_requests (id, org_id, employee_id, leave_type_id, leave_year, start_date, end_date, days, reason)
      VALUES ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', 2025, '2025-02-03', '2025-02-03', 1, 'Existing request');
      INSERT INTO attendance_days (id, org_id, employee_id, work_date, check_in_at)
      VALUES ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '2025-02-03', '2025-02-03T09:00:00Z');
    `);

    await db.exec(M4_FEATURE_SCHEMA_SQL);
    await db.exec(M4_FEATURE_SCHEMA_SQL);

    const leaveRows = await db.query<{ id: string; updated_at: string }>(
      `SELECT id, updated_at FROM leave_requests WHERE id = '00000000-0000-4000-8000-000000000004'`,
    );
    const attendanceRows = await db.query<{ work_date: string; flags: string[] }>(
      `SELECT work_date, flags FROM attendance_days WHERE id = '00000000-0000-4000-8000-000000000005'`,
    );
    const tableRows = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN (
        'approval_chains','approvals','delegations','regularization_requests','acknowledgements',
        'document_requirements','documents','document_templates','document_versions','policy_documents',
        'upload_sessions','notification_preferences','notifications','webhook_deliveries','webhook_endpoints',
        'workflow_instances','workflow_tasks','workflow_templates','leave_balance_ledger','leave_policies'
      )`,
    );

    expect(leaveRows.rows).toHaveLength(1);
    expect(leaveRows.rows[0]?.id).toBe('00000000-0000-4000-8000-000000000004');
    expect(leaveRows.rows[0]?.updated_at).toBeTruthy();
    expect(attendanceRows.rows).toEqual([{ work_date: '2025-02-03', flags: [] }]);
    expect(tableRows.rows).toHaveLength(20);
  });
});
