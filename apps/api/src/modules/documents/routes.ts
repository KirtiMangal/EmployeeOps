import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import {
  AcknowledgePolicySchema,
  CreateDocumentRequirementSchema,
  CreateDocumentTemplateSchema,
  CreatePolicyDocumentSchema,
  GenerateDocumentSchema,
  PERMISSIONS,
  RegisterDocumentSchema,
  RejectDocumentSchema,
  UploadUrlRequestSchema,
} from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import {
  acknowledgements,
  documentRequirements,
  documents,
  documentTemplates,
  documentVersions,
  employees,
  policyDocuments,
} from '../../db/schema.js';
import { sha256Hex } from '../../common/crypto.js';
import { Errors } from '../../common/errors.js';
import { withIdempotency } from '../../common/http.js';
import { hasAnyPermission, requirePermission, scopedWhere } from '../../common/tenant.js';
import { auditInputFromContext, recordAudit } from '../audit/service.js';
import {
  acknowledgePolicy,
  createUploadUrl,
  generateFromTemplate,
  getDocumentWithVersions,
  getEmployeeDocumentGaps,
  handleStorageUpload,
  listEmployeeDocuments,
  publishPolicy,
  readBlob,
  registerDocument,
  verifyOrRejectDocument,
} from './service.js';

export function registerDocumentRoutes(app: FastifyInstance, db: AppDb) {
  app.post('/api/v1/documents/upload-url', async (request) => {
    const ctx = request.auth!;
    const body = UploadUrlRequestSchema.parse(request.body);
    return createUploadUrl(db, ctx, body);
  });

  app.put<{ Params: { id: string } }>('/api/v1/storage/upload/:id', async (request) => {
    const raw =
      Buffer.isBuffer(request.body)
        ? request.body
        : Buffer.from(typeof request.body === 'string' ? request.body : JSON.stringify(request.body ?? ''));
    return handleStorageUpload(db, request.params.id, raw);
  });

  app.post('/api/v1/documents', async (request, reply) => {
    const ctx = request.auth!;
    const body = RegisterDocumentSchema.parse(request.body);
    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, () =>
      registerDocument(db, ctx, body),
    );
  });

  app.get<{ Params: { id: string } }>('/api/v1/employees/:id/documents', async (request) => {
    const ctx = request.auth!;
    const data = await listEmployeeDocuments(db, ctx, request.params.id);
    return { data };
  });

  app.get<{ Params: { id: string } }>('/api/v1/documents/:id', async (request) => {
    const ctx = request.auth!;
    return getDocumentWithVersions(db, ctx, request.params.id);
  });

  app.get<{ Params: { id: string } }>('/api/v1/documents/:id/download', async (request) => {
    const ctx = request.auth!;
    const doc = await getDocumentWithVersions(db, ctx, request.params.id);
    const latest = doc.versions[0];
    if (!latest) throw Errors.notFound('Document version not found');

    const vRows = await db
      .select()
      .from(documentVersions)
      .where(and(eq(documentVersions.orgId, ctx.orgId), eq(documentVersions.id, latest.id)))
      .limit(1);
    const blob = vRows[0] ? readBlob(vRows[0].fileKey) : null;

    await recordAudit(
      db,
      auditInputFromContext(ctx, 'document.download', 'document', doc.id, null, {
        version_id: latest.id,
      }),
    );

    return {
      url: `/api/v1/documents/${doc.id}/download`,
      file_name: latest.file_name,
      mime_type: latest.mime_type,
      content_base64: blob ? blob.toString('base64') : null,
    };
  });

  app.post<{ Params: { id: string } }>('/api/v1/documents/:id/verify', async (request) => {
    const ctx = request.auth!;
    return verifyOrRejectDocument(db, ctx, request.params.id, 'verify');
  });

  app.post<{ Params: { id: string } }>('/api/v1/documents/:id/reject', async (request) => {
    const ctx = request.auth!;
    const body = RejectDocumentSchema.parse(request.body);
    return verifyOrRejectDocument(db, ctx, request.params.id, 'reject', body.reason);
  });

  app.get('/api/v1/document-requirements', async (request) => {
    const ctx = request.auth!;
    const rows = await db
      .select()
      .from(documentRequirements)
      .where(scopedWhere(documentRequirements, ctx.orgId));
    return {
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        applies_to: r.appliesTo,
        required_by: r.requiredBy,
        days: r.days,
        expires: r.expires,
      })),
    };
  });

  app.post('/api/v1/document-requirements', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.DOCUMENT_TEMPLATE_MANAGE);
    const body = CreateDocumentRequirementSchema.parse(request.body);

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(documentRequirements).values({
          id,
          orgId: ctx.orgId,
          name: body.name,
          category: body.category,
          appliesTo: body.applies_to,
          requiredBy: body.required_by,
          days: body.days,
          expires: body.expires,
        });
        await recordAudit(db, auditInputFromContext(ctx, 'document_requirement.create', 'document_requirement', id, null, body), tx);
      });
      return { id, ...body };
    });
  });

  app.get<{ Params: { id: string } }>('/api/v1/employees/:id/document-gaps', async (request) => {
    const ctx = request.auth!;
    return getEmployeeDocumentGaps(db, ctx, request.params.id);
  });

  app.get('/api/v1/policies', async (request) => {
    const ctx = request.auth!;
    const isHr = hasAnyPermission(ctx, [PERMISSIONS.DOCUMENT_POLICY_MANAGE]);
    const [policies, acks] = await Promise.all([
      db.select().from(policyDocuments).where(scopedWhere(policyDocuments, ctx.orgId)),
      ctx.employeeId
        ? db
            .select()
            .from(acknowledgements)
            .where(and(eq(acknowledgements.orgId, ctx.orgId), eq(acknowledgements.employeeId, ctx.employeeId)))
        : Promise.resolve([]),
    ]);

    const ackedIds = new Set(acks.map((a) => a.policyId));
    const visible = isHr ? policies : policies.filter((p) => p.publishedAt !== null);

    return {
      data: visible.map((p) => ({
        id: p.id,
        title: p.title,
        version: p.version,
        content: p.content,
        content_hash: p.contentHash,
        audience: p.audience,
        published_at: p.publishedAt ? p.publishedAt.toISOString() : null,
        requires_ack: p.requiresAck,
        ack_due_days: p.ackDueDays,
        acknowledged_by_me: ackedIds.has(p.id),
      })),
    };
  });

  app.post('/api/v1/policies', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.DOCUMENT_POLICY_MANAGE);
    const body = CreatePolicyDocumentSchema.parse(request.body);

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const id = crypto.randomUUID();
      const contentHash = sha256Hex(body.content);
      await db.transaction(async (tx) => {
        await tx.insert(policyDocuments).values({
          id,
          orgId: ctx.orgId,
          title: body.title,
          version: body.version,
          content: body.content,
          contentHash,
          audience: body.audience,
          requiresAck: body.requires_ack,
          ackDueDays: body.ack_due_days,
          createdBy: ctx.actorId,
        });
        await recordAudit(db, auditInputFromContext(ctx, 'policy.create', 'policy_document', id, null, { title: body.title, version: body.version }), tx);
      });
      return { id, ...body, content_hash: contentHash, published_at: null };
    });
  });

  app.post<{ Params: { id: string } }>('/api/v1/policies/:id/publish', async (request) => {
    const ctx = request.auth!;
    return publishPolicy(db, ctx, request.params.id);
  });

  app.post<{ Params: { id: string } }>('/api/v1/policies/:id/acknowledge', async (request) => {
    const ctx = request.auth!;
    const body = AcknowledgePolicySchema.parse(request.body);
    return acknowledgePolicy(db, ctx, request.params.id, body.typed_name);
  });

  app.get<{ Params: { id: string } }>('/api/v1/policies/:id/acknowledgements', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.DOCUMENT_POLICY_MANAGE);
    const [emps, acks] = await Promise.all([
      db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, workEmail: employees.workEmail }).from(employees).where(scopedWhere(employees, ctx.orgId)),
      db.select().from(acknowledgements).where(and(eq(acknowledgements.orgId, ctx.orgId), eq(acknowledgements.policyId, request.params.id))),
    ]);

    const ackByEmp = new Map(acks.map((a) => [a.employeeId, a]));
    return {
      acknowledged: emps
        .filter((e) => ackByEmp.has(e.id))
        .map((e) => ({
          employee_id: e.id,
          name: `${e.firstName} ${e.lastName}`,
          acknowledged_at: ackByEmp.get(e.id)!.acknowledgedAt.toISOString(),
          typed_name: ackByEmp.get(e.id)!.typedName,
        })),
      pending: emps
        .filter((e) => !ackByEmp.has(e.id))
        .map((e) => ({
          employee_id: e.id,
          name: `${e.firstName} ${e.lastName}`,
          work_email: e.workEmail,
        })),
    };
  });

  app.get('/api/v1/document-templates', async (request) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.DOCUMENT_TEMPLATE_MANAGE);
    const rows = await db.select().from(documentTemplates).where(scopedWhere(documentTemplates, ctx.orgId));
    return {
      data: rows.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.type,
        body: t.body,
        merge_fields: t.mergeFields,
        status: t.status,
      })),
    };
  });

  app.post('/api/v1/document-templates', async (request, reply) => {
    const ctx = request.auth!;
    requirePermission(ctx, PERMISSIONS.DOCUMENT_TEMPLATE_MANAGE);
    const body = CreateDocumentTemplateSchema.parse(request.body);

    return withIdempotency(db, request, reply, ctx.orgId, ctx.actorId ?? 'anon', 201, async () => {
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(documentTemplates).values({
          id,
          orgId: ctx.orgId,
          name: body.name,
          type: body.type,
          body: body.body,
          mergeFields: body.merge_fields,
          createdBy: ctx.actorId,
        });
        await recordAudit(db, auditInputFromContext(ctx, 'document_template.create', 'document_template', id, null, { name: body.name }), tx);
      });
      return { id, ...body };
    });
  });

  app.post<{ Params: { id: string } }>('/api/v1/document-templates/:id/generate', async (request) => {
    const ctx = request.auth!;
    const body = GenerateDocumentSchema.parse(request.body);
    return generateFromTemplate(db, ctx, request.params.id, body.employee_id, body.extra_fields);
  });

  void documents;
}
