import crypto from 'node:crypto';
import { and, asc, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import type { ActorType, ListAuditLogsQuery } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { auditChainHeads, auditLogs } from '../../db/schema.js';
import { canonicalJson, sha256Hex } from '../../common/crypto.js';
import type { TenantContext } from '../../common/tenant.js';

export const GENESIS_HASH = '0'.repeat(64);

export interface AuditWriteInput {
  orgId: string;
  actorId: string | null;
  actorType: ActorType;
  action: string;
  entityType: string;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId: string;
}

export interface AuditHashPayload {
  org_id: string;
  seq: number;
  actor_id: string | null;
  actor_type: string;
  action: string;
  entity_type: string;
  entity_id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  user_agent: string | null;
  request_id: string;
  prev_hash: string;
  created_at: string;
}

export function computeAuditHash(payload: AuditHashPayload): string {
  return sha256Hex(canonicalJson(payload));
}

type DbExecutor = Pick<AppDb, 'select' | 'insert' | 'update'>;

async function appendAuditRecordWithExecutor(
  tx: DbExecutor,
  input: AuditWriteInput,
) {
  // Ensure chain head exists for org and lock it for this transaction
  const existingHead = await tx
    .select()
    .from(auditChainHeads)
    .where(eq(auditChainHeads.orgId, input.orgId))
    .for('update')
    .limit(1);

  let prevSeq = 0;
  let prevHash = GENESIS_HASH;

  if (!existingHead[0]) {
    await tx
      .insert(auditChainHeads)
      .values({
        orgId: input.orgId,
        lastSeq: 0,
        lastHash: GENESIS_HASH,
      })
      .onConflictDoNothing();

    const lockedHead = await tx
      .select()
      .from(auditChainHeads)
      .where(eq(auditChainHeads.orgId, input.orgId))
      .for('update')
      .limit(1);

    if (lockedHead[0]) {
      prevSeq = Number(lockedHead[0].lastSeq);
      prevHash = lockedHead[0].lastHash;
    }
  } else {
    prevSeq = Number(existingHead[0].lastSeq);
    prevHash = existingHead[0].lastHash;
  }

  const nextSeq = prevSeq + 1;
  const createdAt = new Date();
  const createdAtIso = createdAt.toISOString();
  const beforeVal = input.before ?? null;
  const afterVal = input.after ?? null;
  const ipVal = input.ip ?? null;
  const uaVal = input.userAgent ?? null;

  const hash = computeAuditHash({
    org_id: input.orgId,
    seq: nextSeq,
    actor_id: input.actorId,
    actor_type: input.actorType,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId,
    before: beforeVal,
    after: afterVal,
    ip: ipVal,
    user_agent: uaVal,
    request_id: input.requestId,
    prev_hash: prevHash,
    created_at: createdAtIso,
  });

  const id = crypto.randomUUID();

  await tx.insert(auditLogs).values({
    id,
    orgId: input.orgId,
    seq: nextSeq,
    actorId: input.actorId,
    actorType: input.actorType,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    before: beforeVal,
    after: afterVal,
    ip: ipVal,
    userAgent: uaVal,
    requestId: input.requestId,
    prevHash,
    hash,
    createdAt,
  });

  await tx
    .update(auditChainHeads)
    .set({ lastSeq: nextSeq, lastHash: hash })
    .where(eq(auditChainHeads.orgId, input.orgId));

  return { id, seq: nextSeq, hash, prevHash, createdAt: createdAtIso };
}

export async function recordAudit(
  db: AppDb,
  input: AuditWriteInput,
  tx?: DbExecutor,
) {
  if (tx) {
    return appendAuditRecordWithExecutor(tx, input);
  }
  return db.transaction(async (trx) => appendAuditRecordWithExecutor(trx, input));
}

export function auditInputFromContext(
  ctx: TenantContext,
  action: string,
  entityType: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
): AuditWriteInput {
  return {
    orgId: ctx.orgId,
    actorId: ctx.actorId,
    actorType: ctx.actorType,
    action,
    entityType,
    entityId,
    before: before ?? null,
    after: after ?? null,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    requestId: ctx.requestId,
  };
}

export async function listAuditLogs(db: AppDb, orgId: string, query: ListAuditLogsQuery) {
  const conditions: SQL[] = [eq(auditLogs.orgId, orgId)];

  if (query.actor_id) {
    conditions.push(eq(auditLogs.actorId, query.actor_id));
  }
  if (query.actor_type) {
    conditions.push(eq(auditLogs.actorType, query.actor_type));
  }
  if (query.entity_type) {
    conditions.push(eq(auditLogs.entityType, query.entity_type));
  }
  if (query.entity_id) {
    conditions.push(eq(auditLogs.entityId, query.entity_id));
  }
  if (query.action) {
    conditions.push(eq(auditLogs.action, query.action));
  }
  if (query.from) {
    conditions.push(gte(auditLogs.createdAt, new Date(query.from)));
  }
  if (query.to) {
    conditions.push(lte(auditLogs.createdAt, new Date(query.to)));
  }

  const whereClause = and(...conditions)!;
  const offset = (query.page - 1) * query.limit;

  const [rows, countResult] = await Promise.all([
    db
      .select()
      .from(auditLogs)
      .where(whereClause)
      .orderBy(desc(auditLogs.seq))
      .limit(query.limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(auditLogs)
      .where(whereClause),
  ]);

  const total = Number(countResult[0]?.count ?? 0);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      seq: Number(r.seq),
      actor_id: r.actorId,
      actor_type: r.actorType,
      action: r.action,
      entity_type: r.entityType,
      entity_id: r.entityId,
      before: r.before,
      after: r.after,
      ip: r.ip,
      user_agent: r.userAgent,
      request_id: r.requestId,
      prev_hash: r.prevHash,
      hash: r.hash,
      created_at: r.createdAt.toISOString(),
    })),
    total,
  };
}

export interface AuditVerificationResult {
  valid: boolean;
  checked_count: number;
  last_seq: number;
  last_hash: string;
  broken_at_seq?: number;
  reason?: string;
}

export async function verifyAuditChain(db: AppDb, orgId: string): Promise<AuditVerificationResult> {
  const rows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.orgId, orgId))
    .orderBy(asc(auditLogs.seq));

  let expectedSeq = 1;
  let expectedPrevHash = GENESIS_HASH;

  for (const row of rows) {
    const seq = Number(row.seq);
    if (seq !== expectedSeq) {
      return {
        valid: false,
        checked_count: expectedSeq - 1,
        last_seq: expectedSeq - 1,
        last_hash: expectedPrevHash,
        broken_at_seq: seq,
        reason: `Sequence gap detected: expected ${expectedSeq}, found ${seq}`,
      };
    }

    if (row.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        checked_count: expectedSeq - 1,
        last_seq: expectedSeq - 1,
        last_hash: expectedPrevHash,
        broken_at_seq: seq,
        reason: `Previous hash mismatch at seq ${seq}`,
      };
    }

    const recomputed = computeAuditHash({
      org_id: row.orgId,
      seq,
      actor_id: row.actorId,
      actor_type: row.actorType,
      action: row.action,
      entity_type: row.entityType,
      entity_id: row.entityId,
      before: row.before ?? null,
      after: row.after ?? null,
      ip: row.ip ?? null,
      user_agent: row.userAgent ?? null,
      request_id: row.requestId,
      prev_hash: row.prevHash,
      created_at: row.createdAt.toISOString(),
    });

    if (recomputed !== row.hash) {
      return {
        valid: false,
        checked_count: expectedSeq - 1,
        last_seq: expectedSeq - 1,
        last_hash: expectedPrevHash,
        broken_at_seq: seq,
        reason: `Hash mismatch at seq ${seq}`,
      };
    }

    expectedSeq += 1;
    expectedPrevHash = row.hash;
  }

  return {
    valid: true,
    checked_count: rows.length,
    last_seq: rows.length,
    last_hash: expectedPrevHash,
  };
}
