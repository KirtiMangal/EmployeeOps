import { PERMISSIONS } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { employees } from '../../db/schema.js';
import { decryptSensitive } from '../../common/crypto.js';
import { scopedWhere, type TenantContext } from '../../common/tenant.js';
import { collectDescendantIds } from './cycle.js';

export type EmployeeRow = typeof employees.$inferSelect;

function tryDecryptString(val: string | null, hexKey: string): string | null {
  if (!val) return null;
  if (!val.startsWith('v1:')) return val;
  return decryptSensitive(val, hexKey);
}

function tryDecryptJson(val: string | null, hexKey: string): unknown {
  if (!val) return null;
  const raw = val.startsWith('v1:') ? decryptSensitive(val, hexKey) : val;
  return JSON.parse(raw);
}

/**
 * Central field-level visibility serializer (claude.md invariant #11).
 * Employees and Managers never receive HR-only fields.
 */
export function serializeEmployee(
  row: EmployeeRow,
  includeHrFields: boolean,
  encryptionKey: string,
) {
  const base = {
    id: row.id,
    org_id: row.orgId,
    employee_code: row.employeeCode,
    first_name: row.firstName,
    last_name: row.lastName,
    work_email: row.workEmail,
    employment_type: row.employmentType,
    status: row.status,
    join_date: row.joinDate,
    probation_end_date: row.probationEndDate,
    exit_date: row.exitDate,
    department_id: row.departmentId,
    team_id: row.teamId,
    location_id: row.locationId,
    job_title_id: row.jobTitleId,
    manager_id: row.managerId,
    shift_id: row.shiftId,
    leave_policy_id: row.leavePolicyId,
    holiday_calendar_id: row.holidayCalendarId,
    custom_fields: row.customFields,
    version: row.version,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };

  if (!includeHrFields) {
    return base;
  }

  return {
    ...base,
    personal_email: tryDecryptString(row.personalEmail, encryptionKey),
    phone: tryDecryptString(row.phone, encryptionKey),
    date_of_birth: tryDecryptString(row.dateOfBirth, encryptionKey),
    gender: row.gender,
    exit_reason: row.exitReason,
    emergency_contact: tryDecryptJson(row.emergencyContact, encryptionKey),
    address: row.address,
  };
}

export async function getReportingSubtreeIds(
  db: AppDb,
  orgId: string,
  managerEmployeeId: string,
  maxDepth?: number,
): Promise<string[]> {
  const rows = await db
    .select({ id: employees.id, managerId: employees.managerId })
    .from(employees)
    .where(scopedWhere(employees, orgId));

  const childrenMap = new Map<string, string[]>();
  for (const r of rows) {
    if (r.managerId) {
      const list = childrenMap.get(r.managerId) ?? [];
      list.push(r.id);
      childrenMap.set(r.managerId, list);
    }
  }

  return collectDescendantIds(managerEmployeeId, childrenMap, maxDepth);
}

export async function resolveVisibleEmployeeScope(
  db: AppDb,
  ctx: TenantContext,
): Promise<'ALL' | Set<string>> {
  if (ctx.permissions.has(PERMISSIONS.EMPLOYEE_READ_ALL)) {
    return 'ALL';
  }

  const allowed = new Set<string>();
  if (!ctx.employeeId) {
    return allowed;
  }

  if (ctx.permissions.has(PERMISSIONS.EMPLOYEE_READ_SELF)) {
    allowed.add(ctx.employeeId);
  }

  if (ctx.permissions.has(PERMISSIONS.EMPLOYEE_READ_TEAM)) {
    allowed.add(ctx.employeeId);
    const subtree = await getReportingSubtreeIds(db, ctx.orgId, ctx.employeeId);
    for (const id of subtree) {
      allowed.add(id);
    }
  }

  return allowed;
}
