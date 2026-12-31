import crypto from 'node:crypto';
import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { PERMISSIONS, type AttendanceRangeQuery } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { attendanceDays, employees, organizations } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { requireAnyPermission, requirePermission, scopedWhere, type TenantContext } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { getReportingSubtreeIds } from '../employees/visibility.js';

async function organizationWorkDate(db: AppDb, orgId: string, now = new Date()): Promise<string> {
  const [org] = await db.select({ timezone: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
  const timezone = org?.timezone ?? 'UTC';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  } catch {
    throw Errors.unprocessable('Organization timezone is invalid');
  }
}

function serializeDay(row: typeof attendanceDays.$inferSelect) {
  return {
    id: row.id, employee_id: row.employeeId, work_date: row.workDate,
    check_in_at: row.checkInAt?.toISOString() ?? null,
    check_out_at: row.checkOutAt?.toISOString() ?? null,
    worked_minutes: row.workedMinutes, status: row.status,
  };
}

export async function getTodayAttendance(db: AppDb, ctx: TenantContext) {
  requirePermission(ctx, PERMISSIONS.ATTENDANCE_READ_SELF);
  if (!ctx.employeeId) throw Errors.forbidden('The account is not linked to an employee record');
  const workDate = await organizationWorkDate(db, ctx.orgId);
  const [row] = await db.select().from(attendanceDays).where(and(
    eq(attendanceDays.orgId, ctx.orgId), eq(attendanceDays.employeeId, ctx.employeeId), eq(attendanceDays.workDate, workDate),
  )).limit(1);
  return { work_date: workDate, attendance: row ? serializeDay(row) : null };
}

export async function checkIn(db: AppDb, ctx: TenantContext) {
  requirePermission(ctx, PERMISSIONS.ATTENDANCE_CHECKIN);
  if (!ctx.employeeId) throw Errors.forbidden('The account is not linked to an employee record');
  const employeeId = ctx.employeeId;
  const workDate = await organizationWorkDate(db, ctx.orgId);
  return db.transaction(async (tx) => {
    const [employee] = await tx.select({ id: employees.id }).from(employees)
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId))).for('update').limit(1);
    if (!employee) throw Errors.notFound('Employee record not found');
    const [existing] = await tx.select().from(attendanceDays).where(and(
      eq(attendanceDays.orgId, ctx.orgId), eq(attendanceDays.employeeId, employeeId), eq(attendanceDays.workDate, workDate),
    )).for('update').limit(1);
    if (existing?.checkInAt) throw Errors.conflict('You have already checked in today');
    const now = new Date();
    let result: typeof attendanceDays.$inferSelect;
    if (existing) {
      const [updated] = await tx.update(attendanceDays).set({ checkInAt: now, updatedAt: now, status: 'present' })
        .where(and(eq(attendanceDays.orgId, ctx.orgId), eq(attendanceDays.id, existing.id), sql`${attendanceDays.checkInAt} IS NULL`)).returning();
      if (!updated) throw Errors.conflict('Attendance was updated by another request');
      result = updated;
    } else {
      const [created] = await tx.insert(attendanceDays).values({ id: crypto.randomUUID(), orgId: ctx.orgId, employeeId, workDate, checkInAt: now }).returning();
      result = created!;
    }
    await recordAudit(db, auditInputFromContext(ctx, 'attendance.check_in', 'attendance_day', result.id, null, { work_date: workDate, check_in_at: now.toISOString() }), tx);
    return serializeDay(result);
  });
}

export async function checkOut(db: AppDb, ctx: TenantContext) {
  requirePermission(ctx, PERMISSIONS.ATTENDANCE_CHECKIN);
  if (!ctx.employeeId) throw Errors.forbidden('The account is not linked to an employee record');
  const employeeId = ctx.employeeId;
  const workDate = await organizationWorkDate(db, ctx.orgId);
  return db.transaction(async (tx) => {
    const [employee] = await tx.select({ id: employees.id }).from(employees)
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId))).for('update').limit(1);
    if (!employee) throw Errors.notFound('Employee record not found');
    const [row] = await tx.select().from(attendanceDays).where(and(
      eq(attendanceDays.orgId, ctx.orgId), eq(attendanceDays.employeeId, employeeId), eq(attendanceDays.workDate, workDate),
    )).for('update').limit(1);
    if (!row?.checkInAt) throw Errors.conflict('No check-in was recorded today; a missing punch cannot be inferred');
    if (row.checkOutAt) throw Errors.conflict('You have already checked out today');
    const now = new Date();
    const workedMinutes = Math.max(0, Math.floor((now.getTime() - row.checkInAt.getTime()) / 60_000));
    const [updated] = await tx.update(attendanceDays).set({ checkOutAt: now, workedMinutes, updatedAt: now })
      .where(and(eq(attendanceDays.orgId, ctx.orgId), eq(attendanceDays.id, row.id), sql`${attendanceDays.checkOutAt} IS NULL`)).returning();
    if (!updated) throw Errors.conflict('Attendance was updated by another request');
    await recordAudit(db, auditInputFromContext(ctx, 'attendance.check_out', 'attendance_day', row.id,
      { check_in_at: row.checkInAt.toISOString() }, { check_out_at: now.toISOString(), worked_minutes: workedMinutes }), tx);
    return serializeDay(updated);
  });
}

export async function listAttendance(db: AppDb, ctx: TenantContext, query: AttendanceRangeQuery) {
  requireAnyPermission(ctx, [PERMISSIONS.ATTENDANCE_READ_SELF, PERMISSIONS.ATTENDANCE_READ_TEAM, PERMISSIONS.ATTENDANCE_READ_ALL]);
  let scope: 'ALL' | Set<string> = 'ALL';
  if (!ctx.permissions.has(PERMISSIONS.ATTENDANCE_READ_ALL)) {
    scope = new Set<string>();
    if (ctx.employeeId && ctx.permissions.has(PERMISSIONS.ATTENDANCE_READ_SELF)) scope.add(ctx.employeeId);
    if (ctx.employeeId && ctx.permissions.has(PERMISSIONS.ATTENDANCE_READ_TEAM)) {
      scope.add(ctx.employeeId);
      for (const id of await getReportingSubtreeIds(db, ctx.orgId, ctx.employeeId)) scope.add(id);
    }
  }
  if (scope !== 'ALL' && scope.size === 0) return { data: [] };
  if (query.employee_id && scope !== 'ALL' && !scope.has(query.employee_id)) throw Errors.notFound('Attendance record not found');
  const where = scopedWhere(attendanceDays, ctx.orgId,
    gte(attendanceDays.workDate, query.from), lte(attendanceDays.workDate, query.to),
    scope !== 'ALL' ? inArray(attendanceDays.employeeId, Array.from(scope)) : undefined,
    query.employee_id ? eq(attendanceDays.employeeId, query.employee_id) : undefined,
  );
  const rows = await db.select({ record: attendanceDays, employee_name: sql<string>`${employees.firstName} || ' ' || ${employees.lastName}` })
    .from(attendanceDays).innerJoin(employees, and(eq(employees.id, attendanceDays.employeeId), eq(employees.orgId, ctx.orgId)))
    .where(where).orderBy(asc(attendanceDays.workDate), employees.lastName, employees.firstName);
  return { data: rows.map(({ record, employee_name }) => ({ ...serializeDay(record), employee_name })) };
}
