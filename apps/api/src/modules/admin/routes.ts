import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  ALL_PERMISSIONS,
  CreateRoleSchema,
  PERMISSIONS,
  UpdateOrgSettingsSchema,
  UpdateRoleSchema,
} from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { organizations, roles } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { withIdempotency } from '../../common/http.js';
import { requirePermission, scopedWhere } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';

const VALID_PERMISSIONS_SET = new Set<string>(ALL_PERMISSIONS);

export function registerAdminRoutes(app: FastifyInstance, db: AppDb) {
  app.get('/api/v1/roles', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ADMIN_ROLES_MANAGE);

    const rows = await db
      .select()
      .from(roles)
      .where(scopedWhere(roles, ctx.orgId));

    return {
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        permissions: r.permissions,
        is_system: r.isSystem,
        created_at: r.createdAt.toISOString(),
        updated_at: r.updatedAt.toISOString(),
      })),
    };
  });

  app.post('/api/v1/roles', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ADMIN_ROLES_MANAGE);

    const body = CreateRoleSchema.parse(request.body);
    for (const perm of body.permissions) {
      if (!VALID_PERMISSIONS_SET.has(perm)) {
        throw Errors.unprocessable(`Unknown permission string: ${perm}`);
      }
    }

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const existing = await db
        .select({ id: roles.id })
        .from(roles)
        .where(scopedWhere(roles, ctx.orgId, eq(roles.name, body.name)))
        .limit(1);

      if (existing[0]) {
        throw Errors.conflict(`Role "${body.name}" already exists`);
      }

      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(roles).values({
          id,
          orgId: ctx.orgId,
          name: body.name,
          description: body.description ?? null,
          permissions: body.permissions,
          isSystem: false,
          createdBy: ctx.actorId,
          updatedBy: ctx.actorId,
        });

        await recordAudit(
          db,
          auditInputFromContext(ctx, 'role.create', 'role', id, null, {
            name: body.name,
            permissions: body.permissions,
          }),
          tx,
        );
      });

      return {
        id,
        name: body.name,
        description: body.description ?? null,
        permissions: body.permissions,
        is_system: false,
      };
    });
  });

  app.patch<{ Params: { id: string } }>('/api/v1/roles/:id', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ADMIN_ROLES_MANAGE);

    const body = UpdateRoleSchema.parse(request.body);
    if (body.permissions) {
      for (const perm of body.permissions) {
        if (!VALID_PERMISSIONS_SET.has(perm)) {
          throw Errors.unprocessable(`Unknown permission string: ${perm}`);
        }
      }
    }

    const existingRows = await db
      .select()
      .from(roles)
      .where(scopedWhere(roles, ctx.orgId, eq(roles.id, request.params.id)))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) throw Errors.notFound('Role not found');
    if (existing.isSystem && body.name && body.name !== existing.name) {
      throw Errors.unprocessable('System role names cannot be changed');
    }

    const updatedName = body.name ?? existing.name;
    const updatedDescription = body.description !== undefined ? body.description : existing.description;
    const updatedPerms = body.permissions ?? existing.permissions;

    await db.transaction(async (tx) => {
      await tx
        .update(roles)
        .set({
          name: updatedName,
          description: updatedDescription,
          permissions: updatedPerms,
          updatedAt: new Date(),
          updatedBy: ctx.actorId,
        })
        .where(scopedWhere(roles, ctx.orgId, eq(roles.id, existing.id)));

      await recordAudit(
        db,
        auditInputFromContext(
          ctx,
          'role.update',
          'role',
          existing.id,
          { name: existing.name, permissions: existing.permissions },
          { name: updatedName, permissions: updatedPerms },
        ),
        tx,
      );
    });

    return {
      id: existing.id,
      name: updatedName,
      description: updatedDescription,
      permissions: updatedPerms,
      is_system: existing.isSystem,
    };
  });

  app.get('/api/v1/settings', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ADMIN_SETTINGS_MANAGE);

    const rows = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, ctx.orgId))
      .limit(1);
    const org = rows[0];
    if (!org) throw Errors.notFound('Organization not found');

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      country: org.country,
      timezone: org.timezone,
      fiscal_year_start_month: org.fiscalYearStartMonth,
      work_week: org.workWeek,
      settings: org.settings,
      plan: org.plan,
      status: org.status,
    };
  });

  app.patch('/api/v1/settings', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.ADMIN_SETTINGS_MANAGE);

    const body = UpdateOrgSettingsSchema.parse(request.body);
    const rows = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, ctx.orgId))
      .limit(1);
    const org = rows[0];
    if (!org) throw Errors.notFound('Organization not found');

    const before = {
      name: org.name,
      country: org.country,
      timezone: org.timezone,
      fiscal_year_start_month: org.fiscalYearStartMonth,
      work_week: org.workWeek,
      settings: org.settings,
    };

    const next = {
      name: body.name ?? org.name,
      country: body.country ?? org.country,
      timezone: body.timezone ?? org.timezone,
      fiscalYearStartMonth: body.fiscal_year_start_month ?? org.fiscalYearStartMonth,
      workWeek: body.work_week ?? org.workWeek,
      settings: body.settings ? { ...org.settings, ...body.settings } : org.settings,
    };

    await db.transaction(async (tx) => {
      await tx
        .update(organizations)
        .set({
          ...next,
          updatedAt: new Date(),
          updatedBy: ctx.actorId,
        })
        .where(eq(organizations.id, ctx.orgId));

      await recordAudit(
        db,
        auditInputFromContext(ctx, 'organization.settings_update', 'organization', ctx.orgId, before, {
          name: next.name,
          country: next.country,
          timezone: next.timezone,
          fiscal_year_start_month: next.fiscalYearStartMonth,
          work_week: next.workWeek,
          settings: next.settings,
        }),
        tx,
      );
    });

    return {
      id: org.id,
      slug: org.slug,
      name: next.name,
      country: next.country,
      timezone: next.timezone,
      fiscal_year_start_month: next.fiscalYearStartMonth,
      work_week: next.workWeek,
      settings: next.settings,
    };
  });
}
