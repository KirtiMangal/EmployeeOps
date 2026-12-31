import { z } from 'zod';
import { PaginationQuerySchema, UuidSchema } from './common.js';

export const WORKFLOW_TYPES = ['onboarding', 'offboarding'] as const;
export const TASK_TYPES = [
  'form',
  'document_upload',
  'document_acknowledge',
  'checklist',
  'manual',
] as const;
export const TASK_OWNER_TYPES = ['hr', 'manager', 'it', 'employee', 'specific_user'] as const;

export const WorkflowTaskDefSchema = z.object({
  key: z.string().min(1).max(60),
  title: z.string().min(1).max(160),
  description: z.string().max(1000).optional(),
  task_type: z.enum(TASK_TYPES),
  owner: z.enum(TASK_OWNER_TYPES),
  specific_user_id: UuidSchema.optional(),
  due_offset_days: z.number().int().default(0),
  due_anchor: z.enum(['join_date', 'exit_date']).default('join_date'),
  blocking: z.boolean().default(true),
  depends_on: z.array(z.string()).default([]),
  form_schema: z.record(z.unknown()).optional(),
  document_requirement_id: UuidSchema.optional(),
});

export const CreateWorkflowTemplateSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(WORKFLOW_TYPES),
  applies_to: z.record(z.unknown()).default({}),
  tasks: z.array(WorkflowTaskDefSchema).min(1),
});

export const UpdateWorkflowTemplateSchema = CreateWorkflowTemplateSchema.partial();

export const ListWorkflowsQuerySchema = PaginationQuerySchema.extend({
  type: z.enum(WORKFLOW_TYPES).optional(),
  status: z.enum(['in_progress', 'completed', 'cancelled']).optional(),
  employee_id: UuidSchema.optional(),
});

export const ListTasksQuerySchema = PaginationQuerySchema.extend({
  owner: z.enum(['me', 'all']).default('me'),
  status: z.enum(['pending', 'in_progress', 'done', 'skipped', 'overdue']).optional(),
});

export const CompleteTaskSchema = z.object({
  response: z.record(z.unknown()).optional(),
  document_id: UuidSchema.optional(),
});

export const ReassignTaskSchema = z.object({
  owner_user_id: UuidSchema,
});

export const SkipTaskSchema = z.object({
  reason: z.string().min(3).max(500),
});
