import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  CreateEmployeeSchema,
  PERMISSIONS,
  SYSTEM_ROLE_PERMISSIONS,
} from '../src/index.js';

describe('@employeeops/shared', () => {
  it('assigns all permissions to org_admin and read-only permissions to auditor', () => {
    expect(SYSTEM_ROLE_PERMISSIONS.org_admin).toEqual(ALL_PERMISSIONS);
    expect(SYSTEM_ROLE_PERMISSIONS.auditor).toContain(PERMISSIONS.AUDIT_READ_ALL);
    expect(SYSTEM_ROLE_PERMISSIONS.auditor).not.toContain(PERMISSIONS.EMPLOYEE_WRITE);
  });

  it('validates CreateEmployeeSchema defaults', () => {
    const parsed = CreateEmployeeSchema.parse({
      employee_code: 'E100',
      first_name: 'Riya',
      last_name: 'Sharma',
      work_email: 'riya@acme.com',
      join_date: '2027-01-05',
    });
    expect(parsed.employment_type).toBe('full_time');
    expect(parsed.status).toBe('invited');
  });
});
