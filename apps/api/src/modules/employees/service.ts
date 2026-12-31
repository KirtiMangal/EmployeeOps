import crypto from 'node:crypto';
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
  ERROR_CODES,
  PERMISSIONS,
  type CreateEmployeeInput,
  type ListEmployeesQuery,
  type UpdateEmployeeInput,
} from '@employeeops/shared';
import type { AppConfig } from '../../config.js';
import type { AppDb } from '../../db/client.js';
import { auditLogs, employees, refreshTokens, users } from '../../db/schema.js';
import { encryptSensitive } from '../../common/crypto.js';
import { Errors } from '../../common/errors.js';
import { assertIfMatch, parseSort } from '../../common/http.js';
import { requireAnyPermission, requirePermission, scopedWhere, type TenantContext } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { hashPassword } from '../auth/service.js';
import { collectDescendantIds, wouldCreateHierarchyCycle } from './cycle.js';
import { resolveVisibleEmployeeScope, serializeEmployee } from './visibility.js';

function encryptOptionalString(val: string | null | undefined, hexKey: string): string | null {
  if (!val) return null;
  return encryptSensitive(val, hexKey);
}

function encryptOptionalJson(val: unknown, hexKey: string): string | null {
  if (!val) return null;
  return encryptSensitive(JSON.stringify(val), hexKey);
}

export async function listEmployees(
  db: AppDb,
  config: AppConfig,
  ctx: TenantContext,
  query: ListEmployeesQuery,
) {
  requireAnyPermission(ctx, [
    PERMISSIONS.EMPLOYEE_READ_ALL,
    PERMISSIONS.EMPLOYEE_READ_TEAM,
    PERMISSIONS.EMPLOYEE_READ_SELF,
  ]);

  const scope = await resolveVisibleEmployeeScope(db, ctx);
  if (scope !== 'ALL' && scope.size === 0) {
    return { rows: [], total: 0 };
  }

  const conditions: SQL[] = [];
  if (scope !== 'ALL') {
    conditions.push(inArray(employees.id, Array.from(scope)));
  }
  if (query.status) conditions.push(eq(employees.status, query.status));
  if (query.department) conditions.push(eq(employees.departmentId, query.department));
  if (query.team) conditions.push(eq(employees.teamId, query.team));
  if (query.location) conditions.push(eq(employees.locationId, query.location));
  if (query.manager) conditions.push(eq(employees.managerId, query.manager));
  if (query.q) {
    const pattern = `%${query.q.trim()}%`;
    conditions.push(
      or(
        ilike(employees.firstName, pattern),
        ilike(employees.lastName, pattern),
        ilike(employees.workEmail, pattern),
        ilike(employees.employeeCode, pattern),
      )!,
    );
  }

  const whereClause = scopedWhere(employees, ctx.orgId, ...conditions);
  const sortOrder = parseSort(
    query.sort,
    {
      created_at: employees.createdAt,
      first_name: employees.firstName,
      last_name: employees.lastName,
      employee_code: employees.employeeCode,
      join_date: employees.joinDate,
      status: employees.status,
    },
    employees.createdAt,
  );

  const offset = (query.page - 1) * query.limit;

  const [rows, countResult] = await Promise.all([
    db
      .select()
      .from(employees)
      .where(whereClause)
      .orderBy(sortOrder)
      .limit(query.limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(employees)
      .where(whereClause),
  ]);

  const includeHr = ctx.permissions.has(PERMISSIONS.EMPLOYEE_READ_HR_FIELDS);
  return {
    rows: rows.map((r) => serializeEmployee(r, includeHr, config.FIELD_ENCRYPTION_KEY)),
    total: Number(countResult[0]?.count ?? 0),
  };
}

export async function createEmployee(
  db: AppDb,
  config: AppConfig,
  ctx: TenantContext,
  input: CreateEmployeeInput,
) {
  requirePermission(ctx, PERMISSIONS.EMPLOYEE_WRITE);

  const normalizedEmail = input.work_email.trim().toLowerCase();

  const [dupCode, dupEmail] = await Promise.all([
    db
      .select({ id: employees.id })
      .from(employees)
      .where(scopedWhere(employees, ctx.orgId, eq(employees.employeeCode, input.employee_code)))
      .limit(1),
    db
      .select({ id: employees.id })
      .from(employees)
      .where(scopedWhere(employees, ctx.orgId, sql`lower(${employees.workEmail}) = ${normalizedEmail}`))
      .limit(1),
  ]);

  if (dupCode[0]) {
    throw Errors.conflict(`Employee code "${input.employee_code}" already exists`);
  }
  if (dupEmail[0]) {
    throw Errors.conflict(`Work email "${normalizedEmail}" already exists`);
  }

  if (input.manager_id) {
    const mgr = await db
      .select({ id: employees.id })
      .from(employees)
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, input.manager_id)))
      .limit(1);
    if (!mgr[0]) {
      throw Errors.unprocessable('Referenced manager_id does not exist in organization');
    }
  }

  const employeeId = crypto.randomUUID();
  const passwordHash =
    input.create_user_account && input.initial_password
      ? await hashPassword(input.initial_password)
      : null;

  const createdRow = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(employees)
      .values({
        id: employeeId,
        orgId: ctx.orgId,
        employeeCode: input.employee_code,
        firstName: input.first_name,
        lastName: input.last_name,
        workEmail: normalizedEmail,
        personalEmail: encryptOptionalString(input.personal_email, config.FIELD_ENCRYPTION_KEY),
        phone: encryptOptionalString(input.phone, config.FIELD_ENCRYPTION_KEY),
        dateOfBirth: encryptOptionalString(input.date_of_birth, config.FIELD_ENCRYPTION_KEY),
        gender: input.gender ?? null,
        employmentType: input.employment_type,
        status: input.status,
        joinDate: input.join_date,
        probationEndDate: input.probation_end_date ?? null,
        departmentId: input.department_id ?? null,
        teamId: input.team_id ?? null,
        locationId: input.location_id ?? null,
        jobTitleId: input.job_title_id ?? null,
        managerId: input.manager_id ?? null,
        shiftId: input.shift_id ?? null,
        leavePolicyId: input.leave_policy_id ?? null,
        holidayCalendarId: input.holiday_calendar_id ?? null,
        emergencyContact: encryptOptionalJson(input.emergency_contact, config.FIELD_ENCRYPTION_KEY),
        address: input.address ?? null,
        customFields: input.custom_fields ?? {},
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
      })
      .returning();

    if (input.create_user_account) {
      if (!passwordHash) {
        throw Errors.unprocessable('initial_password is required when create_user_account is true');
      }
      const userId = crypto.randomUUID();
      await tx.insert(users).values({
        id: userId,
        orgId: ctx.orgId,
        email: normalizedEmail,
        fullName: `${input.first_name} ${input.last_name}`.trim(),
        passwordHash,
        roles: input.roles && input.roles.length > 0 ? input.roles : ['employee'],
        employeeId,
        status: 'active',
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
      });
    }

    await recordAudit(
      db,
      auditInputFromContext(ctx, 'employee.create', 'employee', employeeId, null, {
        employee_code: input.employee_code,
        work_email: normalizedEmail,
        status: input.status,
        manager_id: input.manager_id ?? null,
      }),
      tx,
    );

    return inserted!;
  });

  const includeHr = ctx.permissions.has(PERMISSIONS.EMPLOYEE_READ_HR_FIELDS);
  return serializeEmployee(createdRow, includeHr, config.FIELD_ENCRYPTION_KEY);
}

export async function getEmployeeById(
  db: AppDb,
  config: AppConfig,
  ctx: TenantContext,
  employeeId: string,
) {
  requireAnyPermission(ctx, [
    PERMISSIONS.EMPLOYEE_READ_ALL,
    PERMISSIONS.EMPLOYEE_READ_TEAM,
    PERMISSIONS.EMPLOYEE_READ_SELF,
  ]);

  const scope = await resolveVisibleEmployeeScope(db, ctx);
  if (scope !== 'ALL' && !scope.has(employeeId)) {
    throw Errors.notFound('Employee not found');
  }

  const rows = await db
    .select()
    .from(employees)
    .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId)))
    .limit(1);

  const emp = rows[0];
  if (!emp) throw Errors.notFound('Employee not found');

  const includeHr = ctx.permissions.has(PERMISSIONS.EMPLOYEE_READ_HR_FIELDS);
  return {
    employee: serializeEmployee(emp, includeHr, config.FIELD_ENCRYPTION_KEY),
    version: emp.version,
  };
}

export async function updateEmployee(
  db: AppDb,
  config: AppConfig,
  ctx: TenantContext,
  employeeId: string,
  input: UpdateEmployeeInput,
  ifMatchHeader: string | undefined,
) {
  requirePermission(ctx, PERMISSIONS.EMPLOYEE_WRITE);

  const rows = await db
    .select()
    .from(employees)
    .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId)))
    .limit(1);
  const existing = rows[0];
  if (!existing) throw Errors.notFound('Employee not found');

  assertIfMatch(ifMatchHeader, existing.version);

  if (input.manager_id !== undefined && input.manager_id !== null) {
    const allEmployees = await db
      .select({ id: employees.id, managerId: employees.managerId })
      .from(employees)
      .where(scopedWhere(employees, ctx.orgId));

    const mgrExists = allEmployees.some((e) => e.id === input.manager_id);
    if (!mgrExists) {
      throw Errors.unprocessable('Referenced manager_id does not exist in organization');
    }

    const parentMap = new Map(allEmployees.map((e) => [e.id, e.managerId]));
    if (wouldCreateHierarchyCycle(existing.id, input.manager_id, parentMap)) {
      throw Errors.unprocessable(
        'Reporting hierarchy cycle detected: employee cannot report to themselves or a subordinate',
        ERROR_CODES.ORG_CYCLE_DETECTED,
      );
    }
  }

  const normalizedEmail = input.work_email ? input.work_email.trim().toLowerCase() : existing.workEmail;
  if (input.work_email && normalizedEmail !== existing.workEmail) {
    const dup = await db
      .select({ id: employees.id })
      .from(employees)
      .where(scopedWhere(employees, ctx.orgId, sql`lower(${employees.workEmail}) = ${normalizedEmail}`))
      .limit(1);
    if (dup[0] && dup[0].id !== existing.id) {
      throw Errors.conflict(`Work email "${normalizedEmail}" already exists`);
    }
  }

  const nextVersion = existing.version + 1;
  const updatedRow = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(employees)
      .set({
        firstName: input.first_name ?? existing.firstName,
        lastName: input.last_name ?? existing.lastName,
        workEmail: normalizedEmail,
        personalEmail:
          input.personal_email !== undefined
            ? encryptOptionalString(input.personal_email, config.FIELD_ENCRYPTION_KEY)
            : existing.personalEmail,
        phone:
          input.phone !== undefined
            ? encryptOptionalString(input.phone, config.FIELD_ENCRYPTION_KEY)
            : existing.phone,
        dateOfBirth:
          input.date_of_birth !== undefined
            ? encryptOptionalString(input.date_of_birth, config.FIELD_ENCRYPTION_KEY)
            : existing.dateOfBirth,
        gender: input.gender !== undefined ? input.gender : existing.gender,
        employmentType: input.employment_type ?? existing.employmentType,
        status: input.status ?? existing.status,
        joinDate: input.join_date ?? existing.joinDate,
        probationEndDate:
          input.probation_end_date !== undefined ? input.probation_end_date : existing.probationEndDate,
        exitDate: input.exit_date !== undefined ? input.exit_date : existing.exitDate,
        exitReason: input.exit_reason !== undefined ? input.exit_reason : existing.exitReason,
        departmentId: input.department_id !== undefined ? input.department_id : existing.departmentId,
        teamId: input.team_id !== undefined ? input.team_id : existing.teamId,
        locationId: input.location_id !== undefined ? input.location_id : existing.locationId,
        jobTitleId: input.job_title_id !== undefined ? input.job_title_id : existing.jobTitleId,
        managerId: input.manager_id !== undefined ? input.manager_id : existing.managerId,
        shiftId: input.shift_id !== undefined ? input.shift_id : existing.shiftId,
        leavePolicyId:
          input.leave_policy_id !== undefined ? input.leave_policy_id : existing.leavePolicyId,
        holidayCalendarId:
          input.holiday_calendar_id !== undefined
            ? input.holiday_calendar_id
            : existing.holidayCalendarId,
        emergencyContact:
          input.emergency_contact !== undefined
            ? encryptOptionalJson(input.emergency_contact, config.FIELD_ENCRYPTION_KEY)
            : existing.emergencyContact,
        address: input.address !== undefined ? input.address : existing.address,
        customFields: input.custom_fields ?? existing.customFields,
        version: nextVersion,
        updatedAt: new Date(),
        updatedBy: ctx.actorId,
      })
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, existing.id), eq(employees.version, existing.version)))
      .returning();

    if (!updated) {
      throw Errors.conflict('Concurrent modification detected', ERROR_CODES.ETAG_MISMATCH);
    }

    const beforeAudit = {
      status: existing.status,
      manager_id: existing.managerId,
      leave_policy_id: existing.leavePolicyId,
      exit_date: existing.exitDate,
      department_id: existing.departmentId,
    };
    const afterAudit = {
      status: updated.status,
      manager_id: updated.managerId,
      leave_policy_id: updated.leavePolicyId,
      exit_date: updated.exitDate,
      department_id: updated.departmentId,
    };

    await recordAudit(
      db,
      auditInputFromContext(ctx, 'employee.update', 'employee', existing.id, beforeAudit, afterAudit),
      tx,
    );

    return updated;
  });

  const includeHr = ctx.permissions.has(PERMISSIONS.EMPLOYEE_READ_HR_FIELDS);
  return {
    employee: serializeEmployee(updatedRow, includeHr, config.FIELD_ENCRYPTION_KEY),
    version: updatedRow.version,
  };
}

export async function deactivateEmployee(
  db: AppDb,
  ctx: TenantContext,
  employeeId: string,
) {
  requirePermission(ctx, PERMISSIONS.EMPLOYEE_DEACTIVATE);

  const rows = await db
    .select()
    .from(employees)
    .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId)))
    .limit(1);
  const existing = rows[0];
  if (!existing) throw Errors.notFound('Employee not found');

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(employees)
      .set({
        status: 'exited',
        deletedAt: now,
        updatedAt: now,
        updatedBy: ctx.actorId,
      })
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, existing.id)));

    const linkedUsers = await tx
      .select({ id: users.id })
      .from(users)
      .where(scopedWhere(users, ctx.orgId, eq(users.employeeId, existing.id)));

    for (const u of linkedUsers) {
      await tx
        .update(users)
        .set({ status: 'disabled', updatedAt: now, updatedBy: ctx.actorId })
        .where(eq(users.id, u.id));
      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.userId, u.id), isNull(refreshTokens.revokedAt)));
    }

    await recordAudit(
      db,
      auditInputFromContext(
        ctx,
        'employee.deactivate',
        'employee',
        existing.id,
        { status: existing.status, deleted_at: null },
        { status: 'exited', deleted_at: now.toISOString() },
      ),
      tx,
    );
  });

  return { id: existing.id, status: 'exited', deactivated: true };
}

export async function getEmployeeReports(
  db: AppDb,
  config: AppConfig,
  ctx: TenantContext,
  employeeId: string,
  depthParam: string | undefined,
) {
  requireAnyPermission(ctx, [
    PERMISSIONS.EMPLOYEE_READ_ALL,
    PERMISSIONS.EMPLOYEE_READ_TEAM,
    PERMISSIONS.EMPLOYEE_READ_SELF,
  ]);

  const scope = await resolveVisibleEmployeeScope(db, ctx);
  if (scope !== 'ALL' && !scope.has(employeeId)) {
    throw Errors.notFound('Employee not found');
  }

  const allRows = await db
    .select()
    .from(employees)
    .where(scopedWhere(employees, ctx.orgId));

  if (!allRows.some((r) => r.id === employeeId)) {
    throw Errors.notFound('Employee not found');
  }

  const childrenMap = new Map<string, string[]>();
  const rowById = new Map(allRows.map((r) => [r.id, r]));

  for (const r of allRows) {
    if (r.managerId) {
      const list = childrenMap.get(r.managerId) ?? [];
      list.push(r.id);
      childrenMap.set(r.managerId, list);
    }
  }

  const maxDepth = depthParam === 'all' ? undefined : 1;
  const reportIds = collectDescendantIds(employeeId, childrenMap, maxDepth);
  const includeHr = ctx.permissions.has(PERMISSIONS.EMPLOYEE_READ_HR_FIELDS);

  return {
    data: reportIds
      .map((id) => rowById.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .map((r) => serializeEmployee(r, includeHr, config.FIELD_ENCRYPTION_KEY)),
  };
}

export async function getEmployeeTimeline(
  db: AppDb,
  ctx: TenantContext,
  employeeId: string,
) {
  requireAnyPermission(ctx, [
    PERMISSIONS.EMPLOYEE_READ_ALL,
    PERMISSIONS.EMPLOYEE_READ_TEAM,
    PERMISSIONS.EMPLOYEE_READ_SELF,
  ]);

  const scope = await resolveVisibleEmployeeScope(db, ctx);
  if (scope !== 'ALL' && !scope.has(employeeId)) {
    throw Errors.notFound('Employee not found');
  }

  const emp = await db
    .select({ id: employees.id })
    .from(employees)
    .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId)))
    .limit(1);
  if (!emp[0]) throw Errors.notFound('Employee not found');

  const events = await db
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.orgId, ctx.orgId),
        eq(auditLogs.entityType, 'employee'),
        eq(auditLogs.entityId, employeeId),
      ),
    )
    .orderBy(desc(auditLogs.seq))
    .limit(100);

  return {
    data: events.map((e) => ({
      id: e.id,
      action: e.action,
      actor_id: e.actorId,
      actor_type: e.actorType,
      before: e.before,
      after: e.after,
      created_at: e.createdAt.toISOString(),
    })),
  };
}

export interface OrgChartNode {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  work_email: string;
  status: string;
  department_id: string | null;
  job_title_id: string | null;
  manager_id: string | null;
  reports: OrgChartNode[];
}

export async function getOrgChart(
  db: AppDb,
  ctx: TenantContext,
  rootEmployeeId?: string,
  maxDepth?: number,
) {
  requireAnyPermission(ctx, [
    PERMISSIONS.EMPLOYEE_READ_ALL,
    PERMISSIONS.EMPLOYEE_READ_TEAM,
    PERMISSIONS.ORG_STRUCTURE_READ,
  ]);

  const rows = await db
    .select({
      id: employees.id,
      employeeCode: employees.employeeCode,
      firstName: employees.firstName,
      lastName: employees.lastName,
      workEmail: employees.workEmail,
      status: employees.status,
      departmentId: employees.departmentId,
      jobTitleId: employees.jobTitleId,
      managerId: employees.managerId,
    })
    .from(employees)
    .where(scopedWhere(employees, ctx.orgId));

  const byId = new Map(rows.map((r) => [r.id, r]));
  const childrenByMgr = new Map<string, string[]>();

  for (const r of rows) {
    if (r.managerId && byId.has(r.managerId)) {
      const list = childrenByMgr.get(r.managerId) ?? [];
      list.push(r.id);
      childrenByMgr.set(r.managerId, list);
    }
  }

  const buildNode = (id: string, depth: number, visited: Set<string>): OrgChartNode | null => {
    const r = byId.get(id);
    if (!r || visited.has(id)) return null;
    visited.add(id);

    const childrenIds =
      maxDepth !== undefined && depth >= maxDepth ? [] : (childrenByMgr.get(id) ?? []);

    return {
      id: r.id,
      employee_code: r.employeeCode,
      first_name: r.firstName,
      last_name: r.lastName,
      work_email: r.workEmail,
      status: r.status,
      department_id: r.departmentId,
      job_title_id: r.jobTitleId,
      manager_id: r.managerId,
      reports: childrenIds
        .map((cid) => buildNode(cid, depth + 1, visited))
        .filter((n): n is OrgChartNode => n !== null),
    };
  };

  if (rootEmployeeId) {
    const rootNode = buildNode(rootEmployeeId, 0, new Set());
    if (!rootNode) throw Errors.notFound('Root employee not found');
    return { roots: [rootNode] };
  }

  const topIds = rows.filter((r) => !r.managerId || !byId.has(r.managerId)).map((r) => r.id);
  const visited = new Set<string>();
  return {
    roots: topIds
      .map((id) => buildNode(id, 0, visited))
      .filter((n): n is OrgChartNode => n !== null),
  };
}
