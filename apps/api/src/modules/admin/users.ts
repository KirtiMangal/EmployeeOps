import crypto from 'node:crypto';
import { and, desc, eq, gt, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import type { CreateUserAccountInput, ListManagedUsersQuery, UpdateUserAccountInput } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { employees, refreshTokens, users } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import { scopedWhere, type TenantContext } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { hashPassword } from '../auth/service.js';

function requireOrganizationAdmin(ctx: TenantContext) {
  if (!ctx.roles.includes('org_admin')) throw Errors.forbidden('Only an Organization Admin can manage login accounts');
}

async function validateEmployeeAssociation(db: AppDb, ctx: TenantContext, email: string, employeeId: string | null, ignoreUserId?: string) {
  if (!employeeId) return;
  const [employee] = await db.select({ id: employees.id, workEmail: employees.workEmail }).from(employees)
    .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId))).limit(1);
  if (!employee) throw Errors.unprocessable('The linked employee does not belong to this organization');
  if (employee.workEmail.trim().toLowerCase() !== email.trim().toLowerCase()) {
    throw Errors.unprocessable('Login email must match the linked employee work email');
  }
  const duplicate = await db.select({ id: users.id }).from(users).where(scopedWhere(users, ctx.orgId,
    eq(users.employeeId, employeeId), ignoreUserId ? sql`${users.id} <> ${ignoreUserId}` : undefined,
  )).limit(1);
  if (duplicate.length) throw Errors.conflict('This employee already has a login account');
}

export async function listManagedUsers(db: AppDb, ctx: TenantContext, query: ListManagedUsersQuery) {
  requireOrganizationAdmin(ctx);
  const conditions = [];
  if (query.q) {
    const pattern = `%${query.q}%`;
    conditions.push(or(ilike(users.fullName, pattern), ilike(users.email, pattern))!);
  }
  if (query.role) conditions.push(sql`${users.roles} @> ${JSON.stringify([query.role])}::jsonb`);
  const now = new Date();
  if (query.status === 'disabled') conditions.push(eq(users.status, 'disabled'));
  else if (query.status === 'locked') conditions.push(gt(users.lockedUntil, now));
  else if (query.status === 'active') conditions.push(and(eq(users.status, 'active'), or(isNull(users.lockedUntil), lte(users.lockedUntil, now))));

  const where = scopedWhere(users, ctx.orgId, isNull(users.deletedAt), ...conditions);
  const [rows, counts] = await Promise.all([
    db.select({ user: users, employeeFirstName: employees.firstName, employeeLastName: employees.lastName })
      .from(users).leftJoin(employees, and(eq(employees.id, users.employeeId), eq(employees.orgId, ctx.orgId)))
      .where(where).orderBy(desc(users.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit),
    db.select({ total: sql<number>`count(*)::int` }).from(users).where(where),
  ]);
  return {
    data: rows.map(({ user, employeeFirstName, employeeLastName }) => ({
      id: user.id,
      full_name: user.fullName || [employeeFirstName, employeeLastName].filter(Boolean).join(' ') || user.email,
      email: user.email,
      roles: user.roles,
      employee_id: user.employeeId,
      linked_employee_name: [employeeFirstName, employeeLastName].filter(Boolean).join(' ') || null,
      status: user.status === 'disabled' ? 'disabled' : user.lockedUntil && user.lockedUntil > now ? 'locked' : 'active',
      last_login_at: user.lastLoginAt?.toISOString() ?? null,
      mfa_enabled: user.mfaEnabled,
      created_at: user.createdAt.toISOString(),
    })),
    meta: { page: query.page, limit: query.limit, total: Number(counts[0]?.total ?? 0) },
  };
}

export async function createManagedUser(db: AppDb, ctx: TenantContext, input: CreateUserAccountInput) {
  requireOrganizationAdmin(ctx);
  const email = input.email.trim().toLowerCase();
  const employeeId = input.employee_id ?? null;
  const existingEmail = await db.select({ id: users.id }).from(users).where(scopedWhere(users, ctx.orgId,
    sql`lower(${users.email}) = ${email}`,
  )).limit(1);
  if (existingEmail.length) throw Errors.conflict('An account with this email already exists in the organization');
  await validateEmployeeAssociation(db, ctx, email, employeeId);

  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx.insert(users).values({
        id, orgId: ctx.orgId, email, fullName: input.full_name.trim(), passwordHash,
        roles: [input.role], employeeId, status: 'active', createdBy: ctx.actorId, updatedBy: ctx.actorId,
      }).returning();
      await recordAudit(db, auditInputFromContext(ctx, 'user.create', 'user', id, null, {
        email, full_name: input.full_name.trim(), role: input.role, employee_id: employeeId, status: 'active',
      }), tx);
      return { id: created!.id, email: created!.email, full_name: created!.fullName, roles: created!.roles,
        employee_id: created!.employeeId, status: created!.status, created_at: created!.createdAt.toISOString() };
    });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw Errors.conflict('The email or employee already has a login account');
    throw error;
  }
}

async function getTargetUser(db: AppDb, ctx: TenantContext, id: string) {
  const [target] = await db.select().from(users).where(scopedWhere(users, ctx.orgId, eq(users.id, id))).limit(1);
  if (!target) throw Errors.notFound('User not found');
  if (target.roles.includes('org_admin')) throw Errors.forbidden('Organization Admin accounts cannot be changed here');
  return target;
}

export async function updateManagedUser(db: AppDb, ctx: TenantContext, id: string, input: UpdateUserAccountInput) {
  requireOrganizationAdmin(ctx);
  if (ctx.actorId === id) throw Errors.forbidden('You cannot change your own managed account settings');
  const target = await getTargetUser(db, ctx, id);
  const nextEmployeeId = input.employee_id === undefined ? target.employeeId : input.employee_id;
  await validateEmployeeAssociation(db, ctx, target.email, nextEmployeeId, target.id);
  const nextRoles = input.role ? [input.role] : target.roles;
  await db.transaction(async (tx) => {
    await tx.update(users).set({ roles: nextRoles, employeeId: nextEmployeeId, updatedAt: new Date(), updatedBy: ctx.actorId })
      .where(scopedWhere(users, ctx.orgId, eq(users.id, target.id)));
    await recordAudit(db, auditInputFromContext(ctx, 'user.access_update', 'user', target.id,
      { roles: target.roles, employee_id: target.employeeId }, { roles: nextRoles, employee_id: nextEmployeeId }), tx);
  });
  return { id: target.id, email: target.email, roles: nextRoles, employee_id: nextEmployeeId };
}

export async function updateManagedUserStatus(db: AppDb, ctx: TenantContext, id: string, status: 'active' | 'disabled') {
  requireOrganizationAdmin(ctx);
  if (ctx.actorId === id) throw Errors.forbidden('You cannot deactivate your own account');
  const target = await getTargetUser(db, ctx, id);
  const now = new Date();
  const beforeStatus = target.status === 'disabled' ? 'disabled' : target.lockedUntil && target.lockedUntil > now ? 'locked' : 'active';
  await db.transaction(async (tx) => {
    await tx.update(users).set({ status, lockedUntil: status === 'active' ? null : target.lockedUntil,
      failedLoginAttempts: status === 'active' ? 0 : target.failedLoginAttempts, updatedAt: now, updatedBy: ctx.actorId })
      .where(scopedWhere(users, ctx.orgId, eq(users.id, target.id)));
    if (status === 'disabled') {
      await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(
        eq(refreshTokens.orgId, ctx.orgId), eq(refreshTokens.userId, target.id), isNull(refreshTokens.revokedAt),
      ));
    }
    await recordAudit(db, auditInputFromContext(ctx, `user.${status === 'active' ? 'activate' : 'deactivate'}`, 'user', target.id,
      { status: beforeStatus }, { status }), tx);
  });
  return { id: target.id, status };
}
