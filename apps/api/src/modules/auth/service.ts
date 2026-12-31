import crypto from 'node:crypto';
import argon2 from 'argon2';
import * as OTPAuth from 'otpauth';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  ERROR_CODES,
  SYSTEM_ROLE_NAMES,
  SYSTEM_ROLE_PERMISSIONS,
  type BootstrapOrgRequest,
  type LoginRequest,
} from '@employeeops/shared';
import type { AppConfig } from '../../config.js';
import type { AppDb } from '../../db/client.js';
import {
  employees,
  organizations,
  passwordResetTokens,
  refreshTokens,
  roles,
  users,
} from '../../db/schema.js';
import { decryptSensitive, encryptSensitive, sha256Hex } from '../../common/crypto.js';
import { Errors } from '../../common/errors.js';
import { scopedWhere, type TenantContext } from '../../common/tenant.js';
import { recordAudit } from '../audit/service.js';
import { signAccessToken, signMfaToken, verifyMfaToken } from './jwt.js';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password);
}

export async function resolvePermissionsForRoles(
  db: AppDb,
  orgId: string,
  roleNames: string[],
): Promise<Set<string>> {
  if (roleNames.length === 0) return new Set();
  const rows = await db
    .select({ permissions: roles.permissions })
    .from(roles)
    .where(scopedWhere(roles, orgId, inArray(roles.name, roleNames)));

  const perms = new Set<string>();
  for (const row of rows) {
    for (const p of row.permissions) {
      perms.add(p);
    }
  }
  return perms;
}

export async function bootstrapOrganization(
  db: AppDb,
  config: AppConfig,
  input: BootstrapOrgRequest,
  meta: RequestMeta,
) {
  const existingOrg = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, input.org_slug))
    .limit(1);

  if (existingOrg[0]) {
    throw Errors.conflict(`Organization slug "${input.org_slug}" is already taken`);
  }

  const orgId = crypto.randomUUID();
  const adminUserId = crypto.randomUUID();
  const adminEmpId = crypto.randomUUID();
  const passwordHash = await hashPassword(input.admin_password);

  await db.transaction(async (tx) => {
    await tx.insert(organizations).values({
      id: orgId,
      name: input.org_name,
      slug: input.org_slug,
      country: input.country,
      timezone: input.timezone,
      createdBy: adminUserId,
      updatedBy: adminUserId,
    });

    for (const roleName of SYSTEM_ROLE_NAMES) {
      await tx.insert(roles).values({
        id: crypto.randomUUID(),
        orgId,
        name: roleName,
        description: `Built-in ${roleName} role`,
        permissions: [...SYSTEM_ROLE_PERMISSIONS[roleName]],
        isSystem: true,
        createdBy: adminUserId,
        updatedBy: adminUserId,
      });
    }

    await tx.insert(employees).values({
      id: adminEmpId,
      orgId,
      employeeCode: 'E0001',
      firstName: input.admin_first_name,
      lastName: input.admin_last_name,
      workEmail: input.admin_email.toLowerCase(),
      employmentType: 'full_time',
      status: 'active',
      joinDate: new Date().toISOString().slice(0, 10),
      createdBy: adminUserId,
      updatedBy: adminUserId,
    });

    await tx.insert(users).values({
      id: adminUserId,
      orgId,
      email: input.admin_email.toLowerCase(),
      fullName: `${input.admin_first_name} ${input.admin_last_name}`.trim(),
      passwordHash,
      roles: ['org_admin'],
      employeeId: adminEmpId,
      status: 'active',
      createdBy: adminUserId,
      updatedBy: adminUserId,
    });

    await recordAudit(
      db,
      {
        orgId,
        actorId: adminUserId,
        actorType: 'user',
        action: 'organization.bootstrap',
        entityType: 'organization',
        entityId: orgId,
        before: null,
        after: { slug: input.org_slug, name: input.org_name, admin_user_id: adminUserId },
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
      tx,
    );
  });

  const accessToken = await signAccessToken(config, {
    sub: adminUserId,
    org_id: orgId,
    employee_id: adminEmpId,
    roles: ['org_admin'],
  });
  const refreshToken = await issueRefreshToken(db, config, orgId, adminUserId);

  return {
    organization: { id: orgId, name: input.org_name, slug: input.org_slug },
    user: { id: adminUserId, email: input.admin_email.toLowerCase(), employee_id: adminEmpId },
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: config.JWT_ACCESS_TTL_SECONDS,
  };
}

async function issueRefreshToken(
  db: AppDb,
  config: AppConfig,
  orgId: string,
  userId: string,
  familyId = crypto.randomUUID(),
): Promise<string> {
  const rawToken = `rt_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + config.JWT_REFRESH_TTL_SECONDS * 1000);

  await db.insert(refreshTokens).values({
    id: crypto.randomUUID(),
    orgId,
    userId,
    familyId,
    tokenHash,
    expiresAt,
  });

  return rawToken;
}

export async function login(
  db: AppDb,
  config: AppConfig,
  input: LoginRequest,
  meta: RequestMeta,
) {
  const normalizedEmail = input.email.trim().toLowerCase();

  let matchedUser;
  if (input.org_slug) {
    const orgRow = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(and(eq(organizations.slug, input.org_slug), isNull(organizations.deletedAt)))
      .limit(1);

    if (!orgRow[0]) {
      throw Errors.unauthorized('Invalid email or password', ERROR_CODES.INVALID_CREDENTIALS);
    }

    const found = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.orgId, orgRow[0].id),
          sql`lower(${users.email}) = ${normalizedEmail}`,
          isNull(users.deletedAt),
        ),
      )
      .limit(1);
    matchedUser = found[0];
  } else {
    const found = await db
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalizedEmail}`, isNull(users.deletedAt)))
      .limit(2);

    if (found.length > 1) {
      throw Errors.badRequest('Multiple organizations match this email; please specify org_slug');
    }
    matchedUser = found[0];
  }

  if (!matchedUser) {
    throw Errors.unauthorized('Invalid email or password', ERROR_CODES.INVALID_CREDENTIALS);
  }

  if (matchedUser.status === 'disabled') {
    throw Errors.unauthorized('Account is disabled', ERROR_CODES.INVALID_CREDENTIALS);
  }

  if (matchedUser.lockedUntil && matchedUser.lockedUntil.getTime() > Date.now()) {
    throw Errors.unauthorized('Account temporarily locked due to failed logins', ERROR_CODES.ACCOUNT_LOCKED);
  }

  const valid = await verifyPassword(matchedUser.passwordHash, input.password);
  if (!valid) {
    const attempts = matchedUser.failedLoginAttempts + 1;
    const lockedUntil = attempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_DURATION_MS) : null;
    await db
      .update(users)
      .set({
        failedLoginAttempts: attempts,
        lockedUntil,
        updatedAt: new Date(),
      })
      .where(eq(users.id, matchedUser.id));

    throw Errors.unauthorized('Invalid email or password', ERROR_CODES.INVALID_CREDENTIALS);
  }

  await db
    .update(users)
    .set({
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(users.id, matchedUser.id));

  if (matchedUser.mfaEnabled) {
    const mfaToken = await signMfaToken(config, matchedUser.id, matchedUser.orgId);
    return {
      mfa_required: true as const,
      mfa_token: mfaToken,
    };
  }

  const accessToken = await signAccessToken(config, {
    sub: matchedUser.id,
    org_id: matchedUser.orgId,
    employee_id: matchedUser.employeeId ?? null,
    roles: matchedUser.roles,
  });
  const refreshToken = await issueRefreshToken(db, config, matchedUser.orgId, matchedUser.id);

  await recordAudit(db, {
    orgId: matchedUser.orgId,
    actorId: matchedUser.id,
    actorType: 'user',
    action: 'auth.login',
    entityType: 'user',
    entityId: matchedUser.id,
    after: { mfa: false },
    ip: meta.ip,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: config.JWT_ACCESS_TTL_SECONDS,
  };
}

export async function verifyMfaLogin(
  db: AppDb,
  config: AppConfig,
  mfaToken: string,
  code: string,
  meta: RequestMeta,
) {
  const claims = await verifyMfaToken(config, mfaToken);
  const found = await db
    .select()
    .from(users)
    .where(and(eq(users.id, claims.sub), eq(users.orgId, claims.org_id), isNull(users.deletedAt)))
    .limit(1);

  const user = found[0];
  if (!user || !user.mfaEnabled || !user.mfaSecret) {
    throw Errors.unauthorized('MFA not configured for user', ERROR_CODES.MFA_INVALID);
  }

  const secretBase32 = decryptSensitive(user.mfaSecret, config.MFA_ENCRYPTION_KEY);
  const totp = new OTPAuth.TOTP({
    issuer: 'EmployeeOps',
    label: user.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const delta = totp.validate({ token: code, window: 1 });
  if (delta === null) {
    throw Errors.unauthorized('Invalid TOTP code', ERROR_CODES.MFA_INVALID);
  }

  const accessToken = await signAccessToken(config, {
    sub: user.id,
    org_id: user.orgId,
    employee_id: user.employeeId ?? null,
    roles: user.roles,
  });
  const refreshToken = await issueRefreshToken(db, config, user.orgId, user.id);

  await recordAudit(db, {
    orgId: user.orgId,
    actorId: user.id,
    actorType: 'user',
    action: 'auth.mfa_verify',
    entityType: 'user',
    entityId: user.id,
    after: { mfa: true },
    ip: meta.ip,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: config.JWT_ACCESS_TTL_SECONDS,
  };
}

export async function setupMfa(db: AppDb, config: AppConfig, ctx: TenantContext) {
  if (!ctx.actorId) throw Errors.unauthorized();
  const found = await db
    .select()
    .from(users)
    .where(scopedWhere(users, ctx.orgId, eq(users.id, ctx.actorId)))
    .limit(1);
  const user = found[0];
  if (!user) throw Errors.notFound('User not found');

  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: 'EmployeeOps',
    label: user.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });

  const encryptedSecret = encryptSensitive(secret.base32, config.MFA_ENCRYPTION_KEY);
  await db
    .update(users)
    .set({ mfaSecret: encryptedSecret, mfaEnabled: false, updatedAt: new Date(), updatedBy: ctx.actorId })
    .where(scopedWhere(users, ctx.orgId, eq(users.id, user.id)));

  await recordAudit(db, {
    orgId: ctx.orgId,
    actorId: ctx.actorId,
    actorType: ctx.actorType,
    action: 'auth.mfa_setup',
    entityType: 'user',
    entityId: user.id,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    requestId: ctx.requestId,
  });

  return {
    secret: secret.base32,
    otpauth_uri: totp.toString(),
  };
}

export async function enableMfa(db: AppDb, config: AppConfig, ctx: TenantContext, code: string) {
  if (!ctx.actorId) throw Errors.unauthorized();
  const found = await db
    .select()
    .from(users)
    .where(scopedWhere(users, ctx.orgId, eq(users.id, ctx.actorId)))
    .limit(1);
  const user = found[0];
  if (!user || !user.mfaSecret) {
    throw Errors.unprocessable('MFA setup has not been initiated');
  }

  const secretBase32 = decryptSensitive(user.mfaSecret, config.MFA_ENCRYPTION_KEY);
  const totp = new OTPAuth.TOTP({
    issuer: 'EmployeeOps',
    label: user.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  if (totp.validate({ token: code, window: 1 }) === null) {
    throw Errors.unauthorized('Invalid TOTP code', ERROR_CODES.MFA_INVALID);
  }

  await db
    .update(users)
    .set({ mfaEnabled: true, updatedAt: new Date(), updatedBy: ctx.actorId })
    .where(scopedWhere(users, ctx.orgId, eq(users.id, user.id)));

  await recordAudit(db, {
    orgId: ctx.orgId,
    actorId: ctx.actorId,
    actorType: ctx.actorType,
    action: 'auth.mfa_enabled',
    entityType: 'user',
    entityId: user.id,
    before: { mfa_enabled: false },
    after: { mfa_enabled: true },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    requestId: ctx.requestId,
  });

  return { mfa_enabled: true };
}

export async function refreshSession(
  db: AppDb,
  config: AppConfig,
  rawRefreshToken: string,
  meta: RequestMeta,
) {
  const tokenHash = sha256Hex(rawRefreshToken);
  const rows = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, tokenHash))
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    throw Errors.unauthorized('Invalid refresh token');
  }

  // Token reuse detection: revoke entire token family
  if (existing.revokedAt) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.familyId, existing.familyId), isNull(refreshTokens.revokedAt)));
    throw Errors.unauthorized('Refresh token reuse detected; session revoked');
  }

  if (existing.expiresAt.getTime() <= Date.now()) {
    throw Errors.unauthorized('Refresh token expired');
  }

  const userRows = await db
    .select()
    .from(users)
    .where(scopedWhere(users, existing.orgId, eq(users.id, existing.userId)))
    .limit(1);
  const user = userRows[0];
  if (!user || user.status !== 'active') {
    throw Errors.unauthorized('User account is inactive');
  }

  const newRawToken = `rt_${crypto.randomBytes(32).toString('base64url')}`;
  const newTokenId = crypto.randomUUID();
  const newTokenHash = sha256Hex(newRawToken);
  const expiresAt = new Date(Date.now() + config.JWT_REFRESH_TTL_SECONDS * 1000);

  await db.transaction(async (tx) => {
    await tx.insert(refreshTokens).values({
      id: newTokenId,
      orgId: user.orgId,
      userId: user.id,
      familyId: existing.familyId,
      tokenHash: newTokenHash,
      expiresAt,
    });

    await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date(), replacedById: newTokenId })
      .where(eq(refreshTokens.id, existing.id));

    await recordAudit(
      db,
      {
        orgId: user.orgId,
        actorId: user.id,
        actorType: 'user',
        action: 'auth.refresh',
        entityType: 'refresh_token',
        entityId: newTokenId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
      tx,
    );
  });

  const accessToken = await signAccessToken(config, {
    sub: user.id,
    org_id: user.orgId,
    employee_id: user.employeeId ?? null,
    roles: user.roles,
  });

  return {
    access_token: accessToken,
    refresh_token: newRawToken,
    expires_in: config.JWT_ACCESS_TTL_SECONDS,
  };
}

export async function logoutSession(db: AppDb, rawRefreshToken: string, ctx: TenantContext) {
  const tokenHash = sha256Hex(rawRefreshToken);
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.orgId, ctx.orgId), eq(refreshTokens.tokenHash, tokenHash)));

  await recordAudit(db, {
    orgId: ctx.orgId,
    actorId: ctx.actorId,
    actorType: ctx.actorType,
    action: 'auth.logout',
    entityType: 'user',
    entityId: ctx.actorId ?? 'unknown',
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    requestId: ctx.requestId,
  });

  return { logged_out: true };
}

export async function requestPasswordReset(
  db: AppDb,
  email: string,
  orgSlug: string | undefined,
  meta: RequestMeta,
) {
  const normalizedEmail = email.trim().toLowerCase();
  let orgIdFilter: string | undefined;
  if (orgSlug) {
    const org = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, orgSlug))
      .limit(1);
    orgIdFilter = org[0]?.id;
  }

  const found = await db
    .select()
    .from(users)
    .where(
      orgIdFilter
        ? and(eq(users.orgId, orgIdFilter), sql`lower(${users.email}) = ${normalizedEmail}`, isNull(users.deletedAt))
        : and(sql`lower(${users.email}) = ${normalizedEmail}`, isNull(users.deletedAt)),
    )
    .limit(1);

  if (!found[0]) {
    // Always return generic success to prevent user enumeration
    return { message: 'If the account exists, a password reset link has been generated.' };
  }

  const user = found[0];
  const rawToken = `pr_${crypto.randomBytes(32).toString('base64url')}`;
  await db.insert(passwordResetTokens).values({
    id: crypto.randomUUID(),
    orgId: user.orgId,
    userId: user.id,
    tokenHash: sha256Hex(rawToken),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });

  await recordAudit(db, {
    orgId: user.orgId,
    actorId: user.id,
    actorType: 'system',
    action: 'auth.password_forgot',
    entityType: 'user',
    entityId: user.id,
    ip: meta.ip,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  // In production, deliver rawToken via email worker; never return rawToken in HTTP response in prod.
  return {
    message: 'If the account exists, a password reset link has been generated.',
  };
}

export async function resetPassword(
  db: AppDb,
  token: string,
  newPassword: string,
  meta: RequestMeta,
) {
  const tokenHash = sha256Hex(token);
  const rows = await db
    .select()
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, tokenHash))
    .limit(1);

  const record = rows[0];
  if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
    throw Errors.unauthorized('Invalid or expired password reset token');
  }

  const newHash = await hashPassword(newPassword);

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash: newHash, failedLoginAttempts: 0, lockedUntil: null, updatedAt: new Date() })
      .where(eq(users.id, record.userId));

    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(eq(passwordResetTokens.id, record.id));

    await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, record.userId), isNull(refreshTokens.revokedAt)));

    await recordAudit(
      db,
      {
        orgId: record.orgId,
        actorId: record.userId,
        actorType: 'user',
        action: 'auth.password_reset',
        entityType: 'user',
        entityId: record.userId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
      tx,
    );
  });

  return { password_reset: true };
}

export async function getAuthMe(db: AppDb, ctx: TenantContext) {
  if (!ctx.actorId) throw Errors.unauthorized();

  const userRows = await db
    .select()
    .from(users)
    .where(scopedWhere(users, ctx.orgId, eq(users.id, ctx.actorId)))
    .limit(1);

  const user = userRows[0];
  if (!user) throw Errors.unauthorized();

  let employeeSummary = null;
  if (user.employeeId) {
    const empRows = await db
      .select({
        id: employees.id,
        employee_code: employees.employeeCode,
        first_name: employees.firstName,
        last_name: employees.lastName,
        work_email: employees.workEmail,
        status: employees.status,
        department_id: employees.departmentId,
        team_id: employees.teamId,
        location_id: employees.locationId,
        job_title_id: employees.jobTitleId,
        manager_id: employees.managerId,
      })
      .from(employees)
      .where(scopedWhere(employees, ctx.orgId, eq(employees.id, user.employeeId)))
      .limit(1);
    employeeSummary = empRows[0] ?? null;
  }

  return {
    user: {
      id: user.id,
      org_id: user.orgId,
      email: user.email,
      full_name: user.fullName,
      mfa_enabled: user.mfaEnabled,
      status: user.status,
    },
    roles: user.roles,
    permissions: Array.from(ctx.permissions).sort(),
    employee: employeeSummary,
  };
}
