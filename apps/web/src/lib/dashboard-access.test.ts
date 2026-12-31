import { describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@employeeops/shared';
import { defaultDashboard, permittedDashboards } from './dashboard-access.js';

describe('permittedDashboards', () => {
  it('keeps employee access to the self-service dashboard', () => {
    const routes = permittedDashboards(new Set([PERMISSIONS.EMPLOYEE_READ_SELF, PERMISSIONS.LEAVE_REQUEST_CREATE]));
    expect(routes).toEqual(['/employee']);
    expect(routes).not.toContain('/hr');
    expect(routes).not.toContain('/manager');
  });

  it('allows managers to open team and self-service dashboards', () => {
    expect(permittedDashboards(new Set([PERMISSIONS.EMPLOYEE_READ_SELF, PERMISSIONS.EMPLOYEE_READ_TEAM])))
      .toEqual(['/manager', '/employee']);
  });

  it('prefers the highest authorized scope after login', () => {
    expect(defaultDashboard(['/manager', '/employee'])).toBe('/manager');
    expect(defaultDashboard(['/hr', '/manager', '/employee'])).toBe('/hr');
  });
});
