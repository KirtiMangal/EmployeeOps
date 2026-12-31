import { PERMISSIONS } from '@employeeops/shared';

export type DashboardRoute = '/hr' | '/manager' | '/employee';

export function permittedDashboards(permissions: ReadonlySet<string>): DashboardRoute[] {
  const routes: DashboardRoute[] = [];
  if ([PERMISSIONS.EMPLOYEE_READ_ALL, PERMISSIONS.EMPLOYEE_WRITE, PERMISSIONS.AUDIT_READ_ALL].some((permission) => permissions.has(permission))) {
    routes.push('/hr');
  }
  if ([PERMISSIONS.EMPLOYEE_READ_TEAM, PERMISSIONS.LEAVE_REQUEST_APPROVE_TEAM, PERMISSIONS.REPORT_READ_TEAM].some((permission) => permissions.has(permission))) {
    routes.push('/manager');
  }
  if ([PERMISSIONS.EMPLOYEE_READ_SELF, PERMISSIONS.LEAVE_REQUEST_CREATE, PERMISSIONS.ATTENDANCE_CHECKIN].some((permission) => permissions.has(permission))) {
    routes.push('/employee');
  }
  return routes;
}

export function defaultDashboard(routes: readonly DashboardRoute[]): DashboardRoute {
  return routes.includes('/hr') ? '/hr' : routes.includes('/manager') ? '/manager' : '/employee';
}
