import { and, eq, isNull, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { ActorType, Permission } from '@employeeops/shared';
import { Errors } from './errors.js';

export interface TenantContext {
  orgId: string;
  actorId: string | null;
  actorType: ActorType;
  employeeId: string | null;
  roles: string[];
  permissions: Set<string>;
  ip: string | null;
  userAgent: string | null;
  requestId: string;
}

export interface TenantScopedTable {
  orgId: PgColumn;
  deletedAt?: PgColumn;
}

/**
 * Enforces mandatory org_id scoping (and soft-delete exclusion) on all tenant queries.
 */
export function scopedWhere(
  table: TenantScopedTable,
  orgId: string,
  ...extra: Array<SQL | undefined>
): SQL {
  const conditions: SQL[] = [eq(table.orgId, orgId)];
  if (table.deletedAt) {
    conditions.push(isNull(table.deletedAt));
  }
  for (const cond of extra) {
    if (cond) conditions.push(cond);
  }
  return and(...conditions)!;
}

export function hasPermission(ctx: TenantContext, permission: Permission): boolean {
  return ctx.permissions.has(permission);
}

export function hasAnyPermission(ctx: TenantContext, permissions: readonly Permission[]): boolean {
  return permissions.some((p) => ctx.permissions.has(p));
}

export function requirePermission(ctx: TenantContext, permission: Permission): void {
  if (!hasPermission(ctx, permission)) {
    throw Errors.forbidden(`Missing required permission: ${permission}`);
  }
}

export function requireAnyPermission(ctx: TenantContext, permissions: readonly Permission[]): void {
  if (!hasAnyPermission(ctx, permissions)) {
    throw Errors.forbidden(`Missing one of required permissions: ${permissions.join(', ')}`);
  }
}
