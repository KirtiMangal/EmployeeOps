import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  CreateDepartmentSchema,
  CreateJobTitleSchema,
  CreateLocationSchema,
  CreateTeamSchema,
  ERROR_CODES,
  PERMISSIONS,
  UpdateDepartmentSchema,
  UpdateJobTitleSchema,
  UpdateLocationSchema,
  UpdateTeamSchema,
} from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { departments, jobTitles, locations, teams } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { withIdempotency } from '../../common/http.js';
import { requirePermission, scopedWhere } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { wouldCreateHierarchyCycle } from './cycle.js';

export function registerOrgStructureRoutes(app: FastifyInstance, db: AppDb) {
  // --- Departments ---
  app.get('/api/v1/departments', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_READ);

    const rows = await db.select().from(departments).where(scopedWhere(departments, ctx.orgId));
    return {
      data: rows.map((d) => ({
        id: d.id,
        name: d.name,
        code: d.code,
        head_employee_id: d.headEmployeeId,
        parent_department_id: d.parentDepartmentId,
        created_at: d.createdAt.toISOString(),
        updated_at: d.updatedAt.toISOString(),
      })),
    };
  });

  app.post('/api/v1/departments', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);
    const body = CreateDepartmentSchema.parse(request.body);

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const existing = await db
        .select({ id: departments.id })
        .from(departments)
        .where(scopedWhere(departments, ctx.orgId, eq(departments.code, body.code)))
        .limit(1);

      if (existing[0]) {
        throw Errors.conflict(`Department code "${body.code}" already exists`);
      }

      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(departments).values({
          id,
          orgId: ctx.orgId,
          name: body.name,
          code: body.code,
          headEmployeeId: body.head_employee_id ?? null,
          parentDepartmentId: body.parent_department_id ?? null,
          createdBy: ctx.actorId,
          updatedBy: ctx.actorId,
        });

        await recordAudit(
          db,
          auditInputFromContext(ctx, 'department.create', 'department', id, null, body),
          tx,
        );
      });

      return {
        id,
        name: body.name,
        code: body.code,
        head_employee_id: body.head_employee_id ?? null,
        parent_department_id: body.parent_department_id ?? null,
      };
    });
  });

  app.get<{ Params: { id: string } }>('/api/v1/departments/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_READ);

    const rows = await db
      .select()
      .from(departments)
      .where(scopedWhere(departments, ctx.orgId, eq(departments.id, request.params.id)))
      .limit(1);
    const d = rows[0];
    if (!d) throw Errors.notFound('Department not found');

    return {
      id: d.id,
      name: d.name,
      code: d.code,
      head_employee_id: d.headEmployeeId,
      parent_department_id: d.parentDepartmentId,
      created_at: d.createdAt.toISOString(),
      updated_at: d.updatedAt.toISOString(),
    };
  });

  app.patch<{ Params: { id: string } }>('/api/v1/departments/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);
    const body = UpdateDepartmentSchema.parse(request.body);

    const rows = await db
      .select()
      .from(departments)
      .where(scopedWhere(departments, ctx.orgId, eq(departments.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Department not found');

    if (body.parent_department_id !== undefined) {
      const allDepts = await db
        .select({ id: departments.id, parentDepartmentId: departments.parentDepartmentId })
        .from(departments)
        .where(scopedWhere(departments, ctx.orgId));
      const parentMap = new Map(allDepts.map((d) => [d.id, d.parentDepartmentId]));
      if (wouldCreateHierarchyCycle(existing.id, body.parent_department_id, parentMap)) {
        throw Errors.unprocessable(
          'Department hierarchy cycle detected',
          ERROR_CODES.ORG_CYCLE_DETECTED,
        );
      }
    }

    const updated = {
      name: body.name ?? existing.name,
      code: body.code ?? existing.code,
      headEmployeeId:
        body.head_employee_id !== undefined ? body.head_employee_id : existing.headEmployeeId,
      parentDepartmentId:
        body.parent_department_id !== undefined
          ? body.parent_department_id
          : existing.parentDepartmentId,
    };

    await db.transaction(async (tx) => {
      await tx
        .update(departments)
        .set({ ...updated, updatedAt: new Date(), updatedBy: ctx.actorId })
        .where(scopedWhere(departments, ctx.orgId, eq(departments.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(
          ctx,
          'department.update',
          'department',
          existing.id,
          { name: existing.name, code: existing.code },
          { name: updated.name, code: updated.code },
        ),
        tx,
      );
    });

    return {
      id: existing.id,
      name: updated.name,
      code: updated.code,
      head_employee_id: updated.headEmployeeId,
      parent_department_id: updated.parentDepartmentId,
    };
  });

  app.delete<{ Params: { id: string } }>('/api/v1/departments/:id', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);

    const rows = await db
      .select()
      .from(departments)
      .where(scopedWhere(departments, ctx.orgId, eq(departments.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Department not found');

    await db.transaction(async (tx) => {
      await tx
        .update(departments)
        .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: ctx.actorId })
        .where(scopedWhere(departments, ctx.orgId, eq(departments.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(ctx, 'department.delete', 'department', existing.id, {
          name: existing.name,
          code: existing.code,
        }),
        tx,
      );
    });

    return reply.code(204).send();
  });

  // --- Teams ---
  app.get('/api/v1/teams', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_READ);

    const rows = await db.select().from(teams).where(scopedWhere(teams, ctx.orgId));
    return {
      data: rows.map((t) => ({
        id: t.id,
        name: t.name,
        department_id: t.departmentId,
        lead_employee_id: t.leadEmployeeId,
        created_at: t.createdAt.toISOString(),
        updated_at: t.updatedAt.toISOString(),
      })),
    };
  });

  app.post('/api/v1/teams', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);
    const body = CreateTeamSchema.parse(request.body);

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const dept = await db
        .select({ id: departments.id })
        .from(departments)
        .where(scopedWhere(departments, ctx.orgId, eq(departments.id, body.department_id)))
        .limit(1);
      if (!dept[0]) throw Errors.unprocessable('Referenced department does not exist in organization');

      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(teams).values({
          id,
          orgId: ctx.orgId,
          name: body.name,
          departmentId: body.department_id,
          leadEmployeeId: body.lead_employee_id ?? null,
          createdBy: ctx.actorId,
          updatedBy: ctx.actorId,
        });

        await recordAudit(
          db,
          auditInputFromContext(ctx, 'team.create', 'team', id, null, body),
          tx,
        );
      });

      return {
        id,
        name: body.name,
        department_id: body.department_id,
        lead_employee_id: body.lead_employee_id ?? null,
      };
    });
  });

  app.get<{ Params: { id: string } }>('/api/v1/teams/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_READ);

    const rows = await db
      .select()
      .from(teams)
      .where(scopedWhere(teams, ctx.orgId, eq(teams.id, request.params.id)))
      .limit(1);
    const t = rows[0];
    if (!t) throw Errors.notFound('Team not found');

    return {
      id: t.id,
      name: t.name,
      department_id: t.departmentId,
      lead_employee_id: t.leadEmployeeId,
    };
  });

  app.patch<{ Params: { id: string } }>('/api/v1/teams/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);
    const body = UpdateTeamSchema.parse(request.body);

    const rows = await db
      .select()
      .from(teams)
      .where(scopedWhere(teams, ctx.orgId, eq(teams.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Team not found');

    const updated = {
      name: body.name ?? existing.name,
      departmentId: body.department_id ?? existing.departmentId,
      leadEmployeeId:
        body.lead_employee_id !== undefined ? body.lead_employee_id : existing.leadEmployeeId,
    };

    await db.transaction(async (tx) => {
      await tx
        .update(teams)
        .set({ ...updated, updatedAt: new Date(), updatedBy: ctx.actorId })
        .where(scopedWhere(teams, ctx.orgId, eq(teams.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(ctx, 'team.update', 'team', existing.id, { name: existing.name }, { name: updated.name }),
        tx,
      );
    });

    return {
      id: existing.id,
      name: updated.name,
      department_id: updated.departmentId,
      lead_employee_id: updated.leadEmployeeId,
    };
  });

  app.delete<{ Params: { id: string } }>('/api/v1/teams/:id', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);

    const rows = await db
      .select()
      .from(teams)
      .where(scopedWhere(teams, ctx.orgId, eq(teams.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Team not found');

    await db.transaction(async (tx) => {
      await tx
        .update(teams)
        .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: ctx.actorId })
        .where(scopedWhere(teams, ctx.orgId, eq(teams.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(ctx, 'team.delete', 'team', existing.id, { name: existing.name }),
        tx,
      );
    });

    return reply.code(204).send();
  });

  // --- Locations ---
  app.get('/api/v1/locations', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_READ);

    const rows = await db.select().from(locations).where(scopedWhere(locations, ctx.orgId));
    return {
      data: rows.map((l) => ({
        id: l.id,
        name: l.name,
        address: l.address,
        timezone: l.timezone,
        holiday_calendar_id: l.holidayCalendarId,
        weekend_days: l.weekendDays,
        created_at: l.createdAt.toISOString(),
        updated_at: l.updatedAt.toISOString(),
      })),
    };
  });

  app.post('/api/v1/locations', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);
    const body = CreateLocationSchema.parse(request.body);

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(locations).values({
          id,
          orgId: ctx.orgId,
          name: body.name,
          address: body.address ?? null,
          timezone: body.timezone,
          holidayCalendarId: body.holiday_calendar_id ?? null,
          weekendDays: body.weekend_days,
          createdBy: ctx.actorId,
          updatedBy: ctx.actorId,
        });

        await recordAudit(
          db,
          auditInputFromContext(ctx, 'location.create', 'location', id, null, body),
          tx,
        );
      });

      return {
        id,
        name: body.name,
        address: body.address ?? null,
        timezone: body.timezone,
        holiday_calendar_id: body.holiday_calendar_id ?? null,
        weekend_days: body.weekend_days,
      };
    });
  });

  app.get<{ Params: { id: string } }>('/api/v1/locations/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_READ);

    const rows = await db
      .select()
      .from(locations)
      .where(scopedWhere(locations, ctx.orgId, eq(locations.id, request.params.id)))
      .limit(1);
    const l = rows[0];
    if (!l) throw Errors.notFound('Location not found');

    return {
      id: l.id,
      name: l.name,
      address: l.address,
      timezone: l.timezone,
      holiday_calendar_id: l.holidayCalendarId,
      weekend_days: l.weekendDays,
    };
  });

  app.patch<{ Params: { id: string } }>('/api/v1/locations/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);
    const body = UpdateLocationSchema.parse(request.body);

    const rows = await db
      .select()
      .from(locations)
      .where(scopedWhere(locations, ctx.orgId, eq(locations.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Location not found');

    const updated = {
      name: body.name ?? existing.name,
      address: body.address !== undefined ? body.address : existing.address,
      timezone: body.timezone ?? existing.timezone,
      holidayCalendarId:
        body.holiday_calendar_id !== undefined
          ? body.holiday_calendar_id
          : existing.holidayCalendarId,
      weekendDays: body.weekend_days ?? existing.weekendDays,
    };

    await db.transaction(async (tx) => {
      await tx
        .update(locations)
        .set({ ...updated, updatedAt: new Date(), updatedBy: ctx.actorId })
        .where(scopedWhere(locations, ctx.orgId, eq(locations.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(ctx, 'location.update', 'location', existing.id, { name: existing.name }, { name: updated.name }),
        tx,
      );
    });

    return {
      id: existing.id,
      name: updated.name,
      address: updated.address,
      timezone: updated.timezone,
      holiday_calendar_id: updated.holidayCalendarId,
      weekend_days: updated.weekendDays,
    };
  });

  app.delete<{ Params: { id: string } }>('/api/v1/locations/:id', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);

    const rows = await db
      .select()
      .from(locations)
      .where(scopedWhere(locations, ctx.orgId, eq(locations.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Location not found');

    await db.transaction(async (tx) => {
      await tx
        .update(locations)
        .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: ctx.actorId })
        .where(scopedWhere(locations, ctx.orgId, eq(locations.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(ctx, 'location.delete', 'location', existing.id, { name: existing.name }),
        tx,
      );
    });

    return reply.code(204).send();
  });

  // --- Job Titles ---
  app.get('/api/v1/job-titles', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_READ);

    const rows = await db.select().from(jobTitles).where(scopedWhere(jobTitles, ctx.orgId));
    return {
      data: rows.map((j) => ({
        id: j.id,
        name: j.name,
        level: j.level,
        department_id: j.departmentId,
        created_at: j.createdAt.toISOString(),
        updated_at: j.updatedAt.toISOString(),
      })),
    };
  });

  app.post('/api/v1/job-titles', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);
    const body = CreateJobTitleSchema.parse(request.body);

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(jobTitles).values({
          id,
          orgId: ctx.orgId,
          name: body.name,
          level: body.level ?? null,
          departmentId: body.department_id ?? null,
          createdBy: ctx.actorId,
          updatedBy: ctx.actorId,
        });

        await recordAudit(
          db,
          auditInputFromContext(ctx, 'job_title.create', 'job_title', id, null, body),
          tx,
        );
      });

      return {
        id,
        name: body.name,
        level: body.level ?? null,
        department_id: body.department_id ?? null,
      };
    });
  });

  app.get<{ Params: { id: string } }>('/api/v1/job-titles/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_READ);

    const rows = await db
      .select()
      .from(jobTitles)
      .where(scopedWhere(jobTitles, ctx.orgId, eq(jobTitles.id, request.params.id)))
      .limit(1);
    const j = rows[0];
    if (!j) throw Errors.notFound('Job title not found');

    return {
      id: j.id,
      name: j.name,
      level: j.level,
      department_id: j.departmentId,
    };
  });

  app.patch<{ Params: { id: string } }>('/api/v1/job-titles/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);
    const body = UpdateJobTitleSchema.parse(request.body);

    const rows = await db
      .select()
      .from(jobTitles)
      .where(scopedWhere(jobTitles, ctx.orgId, eq(jobTitles.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Job title not found');

    const updated = {
      name: body.name ?? existing.name,
      level: body.level !== undefined ? body.level : existing.level,
      departmentId: body.department_id !== undefined ? body.department_id : existing.departmentId,
    };

    await db.transaction(async (tx) => {
      await tx
        .update(jobTitles)
        .set({ ...updated, updatedAt: new Date(), updatedBy: ctx.actorId })
        .where(scopedWhere(jobTitles, ctx.orgId, eq(jobTitles.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(ctx, 'job_title.update', 'job_title', existing.id, { name: existing.name }, { name: updated.name }),
        tx,
      );
    });

    return {
      id: existing.id,
      name: updated.name,
      level: updated.level,
      department_id: updated.departmentId,
    };
  });

  app.delete<{ Params: { id: string } }>('/api/v1/job-titles/:id', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ORG_STRUCTURE_WRITE);

    const rows = await db
      .select()
      .from(jobTitles)
      .where(scopedWhere(jobTitles, ctx.orgId, eq(jobTitles.id, request.params.id)))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw Errors.notFound('Job title not found');

    await db.transaction(async (tx) => {
      await tx
        .update(jobTitles)
        .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: ctx.actorId })
        .where(scopedWhere(jobTitles, ctx.orgId, eq(jobTitles.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(ctx, 'job_title.delete', 'job_title', existing.id, { name: existing.name }),
        tx,
      );
    });

    return reply.code(204).send();
  });
}
