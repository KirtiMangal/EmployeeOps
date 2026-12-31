import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { OffboardEmployeeSchema, PERMISSIONS } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { employees, leaveRequests, refreshTokens, users } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { requirePermission, scopedWhere } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { dispatchWebhookEvent } from '../notifications/service.js';
import { instantiateWorkflowForEmployee } from '../workflows/service.js';

const CsvImportBodySchema = z.object({
  csv: z.string().min(1),
});

function parseCsvLines(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return [];

  const headers = lines[0]!.split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(',').map((v) => v.trim());
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] ?? '';
    });
    return obj;
  });
}

export function registerEmployeeLifecycleRoutes(app: FastifyInstance, db: AppDb) {
  app.post<{ Params: { id: string } }>('/api/v1/employees/:id/offboard', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.EMPLOYEE_WRITE);
    const body = OffboardEmployeeSchema.parse(request.body);

    const rows = await db
      .select()
      .from(employees)
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, request.params.id)))
      .limit(1);
    const emp = rows[0];
    if (!emp) throw Errors.notFound('Employee not found');

    const today = new Date().toISOString().slice(0, 10);
    const immediateExit = body.exit_date <= today;
    const nextStatus = immediateExit ? 'exited' : 'offboarding';

    let workflowId: string | null = null;
    let futureLeavesCount = 0;

    await db.transaction(async (tx) => {
      await tx
        .update(employees)
        .set({
          status: nextStatus,
          exitDate: body.exit_date,
          exitReason: body.exit_reason,
          updatedAt: new Date(),
          updatedBy: ctx.actorId,
        })
        .where(eq(employees.id, emp.id));

      workflowId = await instantiateWorkflowForEmployee(db, tx, ctx.orgId, emp.id, 'offboarding', ctx.actorId);

      const pendingOrFutureLeaves = await tx
        .select({ id: leaveRequests.id })
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.orgId, ctx.orgId),
            eq(leaveRequests.employeeId, emp.id),
            inArray(leaveRequests.status, ['pending', 'approved']),
          ),
        );
      futureLeavesCount = pendingOrFutureLeaves.length;

      if (immediateExit) {
        const linkedUsers = await tx
          .select({ id: users.id })
          .from(users)
          .where(scopedWhere(users, ctx.orgId, eq(users.employeeId, emp.id)));
        for (const u of linkedUsers) {
          await tx.update(users).set({ status: 'disabled', updatedAt: new Date() }).where(eq(users.id, u.id));
          await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.userId, u.id));
        }
      }

      await recordAudit(
        db,
        auditInputFromContext(
          ctx,
          'employee.offboard',
          'employee',
          emp.id,
          { status: emp.status, exit_date: emp.exitDate },
          { status: nextStatus, exit_date: body.exit_date, exit_reason: body.exit_reason },
        ),
        tx,
      );
    });

    if (immediateExit) {
      await dispatchWebhookEvent(db, ctx.orgId, 'employee.exited', {
        employee_id: emp.id,
        exit_date: body.exit_date,
      });
    }

    return {
      id: emp.id,
      status: nextStatus,
      exit_date: body.exit_date,
      offboarding_workflow_id: workflowId,
      open_leave_requests_flagged: futureLeavesCount,
    };
  });

  app.post<{ Querystring: { dry_run?: string } }>('/api/v1/employees/import', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.EMPLOYEE_WRITE);

    const dryRun = request.query.dry_run === 'true';
    const rawCsv =
      typeof request.body === 'string'
        ? request.body
        : CsvImportBodySchema.parse(request.body).csv;

    const rows = parseCsvLines(rawCsv);
    const existing = await db
      .select({ employeeCode: employees.employeeCode, workEmail: employees.workEmail })
      .from(employees)
      .where(scopedWhere(employees, ctx.orgId));

    const existingCodes = new Set(existing.map((e) => e.employeeCode));
    const existingEmails = new Set(existing.map((e) => e.workEmail.toLowerCase()));

    const errors: Array<{ row: number; field: string; code: string; message: string }> = [];
    const validRows: Array<Record<string, string>> = [];

    rows.forEach((row, idx) => {
      const rowNum = idx + 2; // 1-indexed + header
      if (!row.employee_code) {
        errors.push({ row: rowNum, field: 'employee_code', code: 'REQUIRED', message: 'Missing employee_code' });
        return;
      }
      if (!row.work_email || !row.work_email.includes('@')) {
        errors.push({ row: rowNum, field: 'work_email', code: 'INVALID_EMAIL', message: 'Invalid work_email' });
        return;
      }
      if (!row.first_name || !row.last_name) {
        errors.push({ row: rowNum, field: 'first_name', code: 'REQUIRED', message: 'Missing name' });
        return;
      }
      if (!row.join_date || !/^\d{4}-\d{2}-\d{2}$/.test(row.join_date)) {
        errors.push({ row: rowNum, field: 'join_date', code: 'INVALID_DATE', message: 'Expected YYYY-MM-DD' });
        return;
      }
      if (existingCodes.has(row.employee_code)) {
        errors.push({ row: rowNum, field: 'employee_code', code: 'DUPLICATE', message: 'Duplicate employee_code' });
        return;
      }
      if (existingEmails.has(row.work_email.toLowerCase())) {
        errors.push({ row: rowNum, field: 'work_email', code: 'DUPLICATE', message: 'Duplicate work_email' });
        return;
      }
      existingCodes.add(row.employee_code);
      existingEmails.add(row.work_email.toLowerCase());
      validRows.push(row);
    });

    if (!dryRun && validRows.length > 0) {
      await db.transaction(async (tx) => {
        for (const r of validRows) {
          const id = crypto.randomUUID();
          await tx.insert(employees).values({
            id,
            orgId: ctx.orgId,
            employeeCode: r.employee_code!,
            firstName: r.first_name!,
            lastName: r.last_name!,
            workEmail: r.work_email!.toLowerCase(),
            employmentType: r.employment_type || 'full_time',
            status: 'invited',
            joinDate: r.join_date!,
            createdBy: ctx.actorId,
            updatedBy: ctx.actorId,
          });
        }
        await recordAudit(
          db,
          auditInputFromContext(ctx, 'employee.bulk_import', 'employee', ctx.orgId, null, {
            imported_count: validRows.length,
          }),
          tx,
        );
      });
    }

    return {
      dry_run: dryRun,
      rows_total: rows.length,
      rows_valid: validRows.length,
      imported_count: dryRun ? 0 : validRows.length,
      errors,
    };
  });
}
