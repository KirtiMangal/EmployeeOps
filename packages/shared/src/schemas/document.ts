import { z } from 'zod';
import { DateOnlySchema, EMPLOYMENT_TYPES, UuidSchema } from './common.js';

export const DOCUMENT_CATEGORIES = [
  'identity',
  'contract',
  'tax',
  'education',
  'certification',
  'policy_acknowledgement',
  'exit',
] as const;

export const DOCUMENT_VISIBILITIES = ['employee_and_hr', 'hr_only', 'company'] as const;

export const UploadUrlRequestSchema = z.object({
  file_name: z.string().min(1).max(200),
  mime_type: z.enum([
    'application/pdf',
    'image/png',
    'image/jpeg',
    'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ]),
  size_bytes: z.number().int().min(1).max(15 * 1024 * 1024),
});

export const RegisterDocumentSchema = z.object({
  upload_id: UuidSchema,
  document_id: UuidSchema.optional(),
  employee_id: UuidSchema.nullable().optional(),
  category: z.enum(DOCUMENT_CATEGORIES),
  title: z.string().min(1).max(200),
  expires_on: DateOnlySchema.nullable().optional(),
  visibility: z.enum(DOCUMENT_VISIBILITIES).default('employee_and_hr'),
});

export const RejectDocumentSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const CreateDocumentRequirementSchema = z.object({
  name: z.string().min(1).max(120),
  category: z.enum(DOCUMENT_CATEGORIES),
  applies_to: z.array(z.enum(EMPLOYMENT_TYPES)).default(['full_time', 'part_time', 'contract', 'intern']),
  required_by: z.enum(['before_join', 'within_days_of_join']).default('within_days_of_join'),
  days: z.number().int().min(0).default(7),
  expires: z.boolean().default(false),
});

export const CreatePolicyDocumentSchema = z.object({
  title: z.string().min(1).max(200),
  version: z.string().min(1).max(40).default('1.0'),
  content: z.string().min(1),
  audience: z.enum(['all', 'groups']).default('all'),
  requires_ack: z.boolean().default(true),
  ack_due_days: z.number().int().min(1).default(14),
});

export const AcknowledgePolicySchema = z.object({
  typed_name: z.string().min(2).max(120),
});

export const CreateDocumentTemplateSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.string().min(1).max(60),
  body: z.string().min(1),
  merge_fields: z.array(z.string()).default([]),
});

export const GenerateDocumentSchema = z.object({
  employee_id: UuidSchema,
  extra_fields: z.record(z.string()).default({}),
});
