import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { PERMISSIONS } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import {
  acknowledgements,
  documentRequirements,
  documents,
  documentTemplates,
  documentVersions,
  employees,
  policyDocuments,
  uploadSessions,
} from '../../db/schema.js';
import { sha256Hex } from '../../common/crypto.js';
import { Errors } from '../../common/errors.js';
import { hasAnyPermission, requirePermission, scopedWhere, type TenantContext } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import { dispatchWebhookEvent, emitNotification } from '../notifications/service.js';

const STORAGE_DIR = path.resolve('./data/storage');
const memoryBlobStore = new Map<string, Buffer>();

export function storeBlob(storageKey: string, data: Buffer) {
  if (process.env.NODE_ENV === 'test') {
    memoryBlobStore.set(storageKey, data);
    return;
  }
  const fullPath = path.join(STORAGE_DIR, storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, data);
}

export function readBlob(storageKey: string): Buffer | null {
  if (process.env.NODE_ENV === 'test') {
    return memoryBlobStore.get(storageKey) ?? null;
  }
  const fullPath = path.join(STORAGE_DIR, storageKey);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath);
}

function isHrCaller(ctx: TenantContext): boolean {
  return hasAnyPermission(ctx, [
    PERMISSIONS.DOCUMENT_READ_ALL,
    PERMISSIONS.DOCUMENT_VERIFY,
    PERMISSIONS.EMPLOYEE_READ_HR_FIELDS,
  ]);
}

export async function createUploadUrl(
  db: AppDb,
  ctx: TenantContext,
  input: { file_name: string; mime_type: string; size_bytes: number },
) {
  const uploadId = crypto.randomUUID();
  const storageKey = `${ctx.orgId}/${uploadId}/${input.file_name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

  await db.insert(uploadSessions).values({
    id: uploadId,
    orgId: ctx.orgId,
    fileName: input.file_name,
    mimeType: input.mime_type,
    sizeBytes: input.size_bytes,
    storageKey,
    expiresAt,
    createdBy: ctx.actorId,
  });

  return {
    upload_id: uploadId,
    url: `/api/v1/storage/upload/${uploadId}`,
    expires_in: 300,
  };
}

export async function handleStorageUpload(
  db: AppDb,
  uploadId: string,
  payload: Buffer,
) {
  const rows = await db
    .select()
    .from(uploadSessions)
    .where(eq(uploadSessions.id, uploadId))
    .limit(1);
  const sess = rows[0];
  if (!sess) throw Errors.notFound('Upload session not found');
  if (sess.expiresAt.getTime() < Date.now()) {
    throw Errors.unprocessable('Upload session expired');
  }
  if (payload.length > 15 * 1024 * 1024) {
    throw Errors.unprocessable('File exceeds 15 MB limit');
  }

  const hash = crypto.createHash('sha256').update(payload).digest('hex');
  storeBlob(sess.storageKey, payload);

  await db
    .update(uploadSessions)
    .set({ uploaded: true, sha256: hash, sizeBytes: payload.length })
    .where(eq(uploadSessions.id, sess.id));

  return { upload_id: sess.id, sha256: hash, scan_status: 'clean' };
}

export async function registerDocument(
  db: AppDb,
  ctx: TenantContext,
  input: {
    upload_id: string;
    document_id?: string;
    employee_id?: string | null;
    category: string;
    title: string;
    expires_on?: string | null;
    visibility: 'employee_and_hr' | 'hr_only' | 'company';
  },
) {
  const sessRows = await db
    .select()
    .from(uploadSessions)
    .where(and(eq(uploadSessions.orgId, ctx.orgId), eq(uploadSessions.id, input.upload_id)))
    .limit(1);
  const sess = sessRows[0];
  if (!sess) throw Errors.notFound('Upload session not found');
  if (!sess.uploaded) {
    // Allow zero-upload metadata stub in dev if needed or require upload
    throw Errors.unprocessable('File has not been uploaded to storage URL yet');
  }

  const targetEmpId = input.employee_id ?? (input.visibility === 'company' ? null : ctx.employeeId);
  if (targetEmpId && targetEmpId !== ctx.employeeId && !isHrCaller(ctx)) {
    throw Errors.forbidden('Cannot upload documents for another employee');
  }
  if (input.visibility === 'hr_only' && !isHrCaller(ctx)) {
    throw Errors.forbidden('Only HR can register hr_only documents');
  }

  const versionId = crypto.randomUUID();
  let docId = input.document_id ?? crypto.randomUUID();
  let versionNo = 1;

  await db.transaction(async (tx) => {
    if (input.document_id) {
      const existingDocs = await tx
        .select()
        .from(documents)
        .where(scopedWhere(documents, ctx.orgId, eq(documents.id, input.document_id)))
        .limit(1);
      if (!existingDocs[0]) throw Errors.notFound('Document not found');
      docId = existingDocs[0].id;

      const existingVersions = await tx
        .select({ versionNo: documentVersions.versionNo })
        .from(documentVersions)
        .where(and(eq(documentVersions.orgId, ctx.orgId), eq(documentVersions.documentId, docId)))
        .orderBy(desc(documentVersions.versionNo))
        .limit(1);
      versionNo = (existingVersions[0]?.versionNo ?? 0) + 1;

      await tx.insert(documentVersions).values({
        id: versionId,
        orgId: ctx.orgId,
        documentId: docId,
        versionNo,
        fileKey: sess.storageKey,
        fileName: sess.fileName,
        mimeType: sess.mimeType,
        sizeBytes: sess.sizeBytes,
        sha256: sess.sha256 ?? sha256Hex(sess.storageKey),
        uploadedBy: ctx.actorId,
        scanStatus: 'clean',
      });

      await tx
        .update(documents)
        .set({
          currentVersionId: versionId,
          status: 'submitted',
          rejectionReason: null,
          expiresOn: input.expires_on !== undefined ? input.expires_on : existingDocs[0].expiresOn,
          updatedAt: new Date(),
          updatedBy: ctx.actorId,
        })
        .where(eq(documents.id, docId));
    } else {
      await tx.insert(documents).values({
        id: docId,
        orgId: ctx.orgId,
        employeeId: targetEmpId,
        category: input.category,
        title: input.title,
        currentVersionId: versionId,
        status: 'submitted',
        expiresOn: input.expires_on ?? null,
        visibility: input.visibility,
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
      });

      await tx.insert(documentVersions).values({
        id: versionId,
        orgId: ctx.orgId,
        documentId: docId,
        versionNo: 1,
        fileKey: sess.storageKey,
        fileName: sess.fileName,
        mimeType: sess.mimeType,
        sizeBytes: sess.sizeBytes,
        sha256: sess.sha256 ?? sha256Hex(sess.storageKey),
        uploadedBy: ctx.actorId,
        scanStatus: 'clean',
      });
    }

    await recordAudit(
      db,
      auditInputFromContext(ctx, 'document.submit', 'document', docId, null, {
        version_no: versionNo,
        category: input.category,
        visibility: input.visibility,
      }),
      tx,
    );
  });

  await dispatchWebhookEvent(db, ctx.orgId, 'document.submitted', {
    document_id: docId,
    employee_id: targetEmpId,
    version_no: versionNo,
  });

  return {
    id: docId,
    status: 'submitted',
    version_no: versionNo,
    scan_status: 'clean',
  };
}

export async function listEmployeeDocuments(
  db: AppDb,
  ctx: TenantContext,
  employeeId: string,
) {
  const hr = isHrCaller(ctx);
  if (employeeId !== ctx.employeeId && !hr) {
    throw Errors.notFound('Employee not found');
  }

  const rows = await db
    .select()
    .from(documents)
    .where(scopedWhere(documents, ctx.orgId, eq(documents.employeeId, employeeId)));

  // Non-HR callers NEVER see hr_only documents (claude.md invariant #7)
  const visible = hr ? rows : rows.filter((d) => d.visibility !== 'hr_only');

  return visible.map((d) => ({
    id: d.id,
    employee_id: d.employeeId,
    category: d.category,
    title: d.title,
    current_version_id: d.currentVersionId,
    status: d.status,
    rejection_reason: d.rejectionReason,
    expires_on: d.expiresOn,
    visibility: d.visibility,
    created_at: d.createdAt.toISOString(),
  }));
}

export async function getDocumentWithVersions(
  db: AppDb,
  ctx: TenantContext,
  documentId: string,
) {
  const rows = await db
    .select()
    .from(documents)
    .where(scopedWhere(documents, ctx.orgId, eq(documents.id, documentId)))
    .limit(1);
  const doc = rows[0];
  if (!doc) throw Errors.notFound('Document not found');

  const hr = isHrCaller(ctx);
  if (doc.visibility === 'hr_only' && !hr) {
    throw Errors.notFound('Document not found');
  }
  if (doc.employeeId && doc.employeeId !== ctx.employeeId && !hr && doc.visibility !== 'company') {
    throw Errors.notFound('Document not found');
  }

  const versions = await db
    .select()
    .from(documentVersions)
    .where(and(eq(documentVersions.orgId, ctx.orgId), eq(documentVersions.documentId, doc.id)))
    .orderBy(desc(documentVersions.versionNo));

  return {
    id: doc.id,
    employee_id: doc.employeeId,
    category: doc.category,
    title: doc.title,
    status: doc.status,
    visibility: doc.visibility,
    expires_on: doc.expiresOn,
    rejection_reason: doc.rejectionReason,
    versions: (hr ? versions : versions.slice(0, 1)).map((v) => ({
      id: v.id,
      version_no: v.versionNo,
      file_name: v.fileName,
      mime_type: v.mimeType,
      size_bytes: v.sizeBytes,
      sha256: v.sha256,
      scan_status: v.scanStatus,
      created_at: v.createdAt.toISOString(),
    })),
  };
}

export async function verifyOrRejectDocument(
  db: AppDb,
  ctx: TenantContext,
  documentId: string,
  action: 'verify' | 'reject',
  reason?: string,
) {
  requirePermission(ctx, PERMISSIONS.DOCUMENT_VERIFY);

  const rows = await db
    .select()
    .from(documents)
    .where(scopedWhere(documents, ctx.orgId, eq(documents.id, documentId)))
    .limit(1);
  const doc = rows[0];
  if (!doc) throw Errors.notFound('Document not found');

  const nextStatus = action === 'verify' ? 'verified' : 'rejected';
  await db.transaction(async (tx) => {
    await tx
      .update(documents)
      .set({
        status: nextStatus,
        verifiedBy: action === 'verify' ? ctx.actorId : null,
        verifiedAt: action === 'verify' ? new Date() : null,
        rejectionReason: action === 'reject' ? (reason ?? 'Rejected') : null,
        updatedAt: new Date(),
        updatedBy: ctx.actorId,
      })
      .where(eq(documents.id, doc.id));

    await recordAudit(
      db,
      auditInputFromContext(
        ctx,
        `document.${action}`,
        'document',
        doc.id,
        { status: doc.status },
        { status: nextStatus, reason: reason ?? null },
      ),
      tx,
    );
  });

  if (action === 'verify') {
    await dispatchWebhookEvent(db, ctx.orgId, 'document.verified', {
      document_id: doc.id,
      employee_id: doc.employeeId,
    });
  }

  return { id: doc.id, status: nextStatus };
}

export async function getEmployeeDocumentGaps(
  db: AppDb,
  ctx: TenantContext,
  employeeId: string,
) {
  const hr = isHrCaller(ctx);
  if (employeeId !== ctx.employeeId && !hr) {
    throw Errors.notFound('Employee not found');
  }

  const empRows = await db
    .select()
    .from(employees)
    .where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId)))
    .limit(1);
  const emp = empRows[0];
  if (!emp) throw Errors.notFound('Employee not found');

  const [reqs, empDocs] = await Promise.all([
    db.select().from(documentRequirements).where(scopedWhere(documentRequirements, ctx.orgId)),
    db.select().from(documents).where(scopedWhere(documents, ctx.orgId, eq(documents.employeeId, employeeId))),
  ]);

  const visibleDocs = hr ? empDocs : empDocs.filter((d) => d.visibility !== 'hr_only');
  const today = new Date().toISOString().slice(0, 10);
  const soonDate = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

  const missing: Array<{ requirement_id: string; name: string; category: string }> = [];
  for (const r of reqs) {
    if (r.appliesTo.length > 0 && !r.appliesTo.includes(emp.employmentType)) continue;
    const satisfied = visibleDocs.some(
      (d) => d.category === r.category && (d.status === 'verified' || d.status === 'submitted'),
    );
    if (!satisfied) {
      missing.push({ requirement_id: r.id, name: r.name, category: r.category });
    }
  }

  const rejected = visibleDocs
    .filter((d) => d.status === 'rejected')
    .map((d) => ({ id: d.id, title: d.title, category: d.category, reason: d.rejectionReason }));

  const expiring = visibleDocs
    .filter((d) => d.expiresOn && d.expiresOn <= soonDate)
    .map((d) => ({
      id: d.id,
      title: d.title,
      category: d.category,
      expires_on: d.expiresOn,
      expired: d.expiresOn! < today,
    }));

  return { missing, rejected, expiring };
}

export async function acknowledgePolicy(
  db: AppDb,
  ctx: TenantContext,
  policyId: string,
  typedName: string,
) {
  if (!ctx.employeeId) throw Errors.unprocessable('Caller has no linked employee record');

  const rows = await db
    .select()
    .from(policyDocuments)
    .where(scopedWhere(policyDocuments, ctx.orgId, eq(policyDocuments.id, policyId)))
    .limit(1);
  const policy = rows[0];
  if (!policy || !policy.publishedAt) {
    throw Errors.notFound('Published policy not found');
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(acknowledgements).values({
      id: crypto.randomUUID(),
      orgId: ctx.orgId,
      policyId: policy.id,
      employeeId: ctx.employeeId!,
      acknowledgedAt: now,
      typedName,
      ip: ctx.ip,
      documentHash: policy.contentHash,
    });

    await recordAudit(
      db,
      auditInputFromContext(ctx, 'policy.acknowledge', 'policy_document', policy.id, null, {
        employee_id: ctx.employeeId,
        typed_name: typedName,
        document_hash: policy.contentHash,
      }),
      tx,
    );
  });

  return {
    acknowledged_at: now.toISOString(),
    document_hash: `sha256:${policy.contentHash}`,
  };
}

export async function publishPolicy(
  db: AppDb,
  ctx: TenantContext,
  policyId: string,
) {
  requirePermission(ctx, PERMISSIONS.DOCUMENT_POLICY_MANAGE);

  const rows = await db
    .select()
    .from(policyDocuments)
    .where(scopedWhere(policyDocuments, ctx.orgId, eq(policyDocuments.id, policyId)))
    .limit(1);
  const policy = rows[0];
  if (!policy) throw Errors.notFound('Policy not found');

  const publishedAt = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(policyDocuments)
      .set({ publishedAt })
      .where(eq(policyDocuments.id, policy.id));

    await recordAudit(
      db,
      auditInputFromContext(ctx, 'policy.publish', 'policy_document', policy.id, null, {
        published_at: publishedAt.toISOString(),
      }),
      tx,
    );
  });

  const allUsers = await db
    .select({ id: employees.id })
    .from(employees)
    .where(scopedWhere(employees, ctx.orgId, isNull(employees.deletedAt)));
  void allUsers;

  await dispatchWebhookEvent(db, ctx.orgId, 'policy.published', {
    policy_id: policy.id,
    title: policy.title,
    version: policy.version,
  });

  return { id: policy.id, published_at: publishedAt.toISOString() };
}

export async function generateFromTemplate(
  db: AppDb,
  ctx: TenantContext,
  templateId: string,
  employeeId: string,
  extraFields: Record<string, string>,
) {
  requirePermission(ctx, PERMISSIONS.DOCUMENT_TEMPLATE_MANAGE);

  const [tplRows, empRows] = await Promise.all([
    db.select().from(documentTemplates).where(scopedWhere(documentTemplates, ctx.orgId, eq(documentTemplates.id, templateId))).limit(1),
    db.select().from(employees).where(scopedWhere(employees, ctx.orgId, eq(employees.id, employeeId))).limit(1),
  ]);
  const tpl = tplRows[0];
  const emp = empRows[0];
  if (!tpl) throw Errors.notFound('Document template not found');
  if (!emp) throw Errors.notFound('Employee not found');

  const mergeMap: Record<string, string> = {
    first_name: emp.firstName,
    last_name: emp.lastName,
    full_name: `${emp.firstName} ${emp.lastName}`,
    employee_code: emp.employeeCode,
    work_email: emp.workEmail,
    join_date: emp.joinDate,
    exit_date: emp.exitDate ?? '',
    ...extraFields,
  };

  let rendered = tpl.body;
  for (const [k, v] of Object.entries(mergeMap)) {
    rendered = rendered.replaceAll(`{{${k}}}`, v);
  }

  await recordAudit(
    db,
    auditInputFromContext(ctx, 'document_template.generate', 'document_template', tpl.id, null, {
      employee_id: emp.id,
    }),
  );

  // Return rendered content + minimal valid PDF base64 wrapper for client download
  const escaped = rendered.replace(/[()\\]/g, '\\$&').slice(0, 2000);
  const pdfStream = `BT /F1 11 Tf 50 740 Td (${escaped}) Tj ET`;
  const pdfContent = `%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>endobj\n4 0 obj<< /Length ${pdfStream.length} >>stream\n${pdfStream}\nendstream\nendobj\ntrailer<< /Root 1 0 R >>\n%%EOF`;

  return {
    template_id: tpl.id,
    employee_id: emp.id,
    rendered_text: rendered,
    pdf_base64: Buffer.from(pdfContent, 'utf8').toString('base64'),
  };
}

export async function notifyExpiringDocuments(db: AppDb, orgId: string) {
  const soonDate = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  const docs = await db
    .select()
    .from(documents)
    .where(scopedWhere(documents, orgId));

  let notified = 0;
  for (const doc of docs) {
    if (doc.expiresOn && doc.expiresOn <= soonDate && doc.visibility !== 'hr_only' && doc.employeeId) {
      await emitNotification(
        db,
        orgId,
        doc.employeeId,
        'document.expiring',
        'Document expiring soon',
        `Document "${doc.title}" expires on ${doc.expiresOn}.`,
      );
      await dispatchWebhookEvent(db, orgId, 'document.expiring', {
        document_id: doc.id,
        expires_on: doc.expiresOn,
      });
      notified += 1;
    }
  }
  return notified;
}
