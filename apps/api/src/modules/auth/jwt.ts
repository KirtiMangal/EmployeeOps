import { SignJWT, jwtVerify } from 'jose';
import type { AppConfig } from '../../config.js';
import { Errors } from '../../common/errors.js';

export interface AccessTokenClaims {
  sub: string;
  org_id: string;
  employee_id: string | null;
  roles: string[];
  type: 'access';
}

export interface MfaTokenClaims {
  sub: string;
  org_id: string;
  type: 'mfa';
}

export async function signAccessToken(
  config: AppConfig,
  claims: Omit<AccessTokenClaims, 'type'>,
): Promise<string> {
  const key = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
  return new SignJWT({ ...claims, type: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${config.JWT_ACCESS_TTL_SECONDS}s`)
    .setIssuer('employeeops')
    .sign(key);
}

export async function verifyAccessToken(
  config: AppConfig,
  token: string,
): Promise<AccessTokenClaims> {
  try {
    const key = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
    const { payload } = await jwtVerify(token, key, { issuer: 'employeeops' });
    if (
      payload.type !== 'access' ||
      typeof payload.sub !== 'string' ||
      typeof payload.org_id !== 'string'
    ) {
      throw Errors.unauthorized('Invalid access token');
    }
    return {
      sub: payload.sub,
      org_id: payload.org_id,
      employee_id: typeof payload.employee_id === 'string' ? payload.employee_id : null,
      roles: Array.isArray(payload.roles) ? payload.roles.map(String) : [],
      type: 'access',
    };
  } catch {
    throw Errors.unauthorized('Invalid or expired access token');
  }
}

export async function signMfaToken(config: AppConfig, userId: string, orgId: string): Promise<string> {
  const key = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
  return new SignJWT({ sub: userId, org_id: orgId, type: 'mfa' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .setIssuer('employeeops')
    .sign(key);
}

export async function verifyMfaToken(config: AppConfig, token: string): Promise<MfaTokenClaims> {
  try {
    const key = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
    const { payload } = await jwtVerify(token, key, { issuer: 'employeeops' });
    if (
      payload.type !== 'mfa' ||
      typeof payload.sub !== 'string' ||
      typeof payload.org_id !== 'string'
    ) {
      throw Errors.unauthorized('Invalid MFA token');
    }
    return {
      sub: payload.sub,
      org_id: payload.org_id,
      type: 'mfa',
    };
  } catch {
    throw Errors.unauthorized('Invalid or expired MFA token');
  }
}
