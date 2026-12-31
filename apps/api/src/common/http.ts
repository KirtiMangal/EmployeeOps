import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, type AnyColumn, type SQL } from 'drizzle-orm';
import { ERROR_CODES, type PaginationMeta } from '@employeeops/shared';
import type { AppDb } from '../db/client.js';
import { idempotencyRecords } from '../db/schema.js';
import { canonicalJson, sha256Hex } from './crypto.js';
import { Errors } from './errors.js';

export function paginatedResponse<T>(
  data: T[],
  page: number,
  limit: number,
  total: number,
): { data: T[]; meta: PaginationMeta } {
  return {
    data,
    meta: { page, limit, total },
  };
}

export function parseSort(
  sortParam: string | undefined,
  columns: Record<string, AnyColumn>,
  defaultColumn: AnyColumn,
): SQL {
  if (!sortParam) {
    return desc(defaultColumn);
  }
  const descending = sortParam.startsWith('-');
  const field = descending ? sortParam.slice(1) : sortParam;
  const col = columns[field];
  if (!col) {
    throw Errors.badRequest(`Unsupported sort field: ${field}`);
  }
  return descending ? desc(col) : asc(col);
}

export function formatEtag(version: number): string {
  return `W/"v${version}"`;
}

export function assertIfMatch(ifMatchHeader: string | undefined, currentVersion: number): void {
  if (!ifMatchHeader) {
    return;
  }
  const expected = formatEtag(currentVersion);
  const normalized = ifMatchHeader.trim();
  if (normalized !== expected && normalized !== `"v${currentVersion}"` && normalized !== String(currentVersion)) {
    throw Errors.conflict(
      `Resource version conflict: expected ${expected}`,
      ERROR_CODES.ETAG_MISMATCH,
    );
  }
}

export async function withIdempotency<T>(
  db: AppDb,
  request: FastifyRequest,
  reply: FastifyReply,
  orgId: string,
  actorId: string,
  statusCode: number,
  handler: () => Promise<T>,
): Promise<T> {
  const rawKey = request.headers['idempotency-key'];
  const idempotencyKey = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!idempotencyKey) {
    const result = await handler();
    reply.code(statusCode);
    return result;
  }

  const method = request.method;
  const routePath = request.url.split('?')[0] ?? request.url;
  const requestHash = sha256Hex(canonicalJson(request.body ?? null));

  const existing = await db
    .select()
    .from(idempotencyRecords)
    .where(
      and(
        eq(idempotencyRecords.orgId, orgId),
        eq(idempotencyRecords.actorId, actorId),
        eq(idempotencyRecords.idempotencyKey, idempotencyKey),
        eq(idempotencyRecords.method, method),
        eq(idempotencyRecords.path, routePath),
      ),
    )
    .limit(1);

  if (existing[0]) {
    if (existing[0].requestHash !== requestHash) {
      throw Errors.conflict(
        'Idempotency-Key reused with a different request payload',
        ERROR_CODES.IDEMPOTENCY_CONFLICT,
      );
    }
    reply.code(existing[0].statusCode);
    return existing[0].responseBody as T;
  }

  const result = await handler();

  await db.insert(idempotencyRecords).values({
    id: crypto.randomUUID(),
    orgId,
    actorId,
    idempotencyKey,
    method,
    path: routePath,
    requestHash,
    statusCode,
    responseBody: result as Record<string, unknown>,
  });

  reply.code(statusCode);
  return result;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export class MemoryRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit = 120, windowMs = 60_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  check(key: string): { allowed: boolean; limit: number; remaining: number; resetEpochSec: number } {
    const now = Date.now();
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + this.windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        limit: this.limit,
        remaining: this.limit - 1,
        resetEpochSec: Math.ceil(resetAt / 1000),
      };
    }

    existing.count += 1;
    const remaining = Math.max(0, this.limit - existing.count);
    return {
      allowed: existing.count <= this.limit,
      limit: this.limit,
      remaining,
      resetEpochSec: Math.ceil(existing.resetAt / 1000),
    };
  }
}
