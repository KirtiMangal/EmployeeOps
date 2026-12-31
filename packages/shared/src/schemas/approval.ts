import { z } from 'zod';
import { DateOnlySchema, PaginationQuerySchema, UuidSchema } from './common.js';

export const APPROVAL_REQUEST_TYPES = [
  'leave',
  'attendance_regularization',
  'document_verification',
  'profile_change',
  'onboarding_task',
] as const;

export const APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'changes_requested',
  'withdrawn',
] as const;

export const APPROVER_RULES = [
  'direct_manager',
  'skip_level_manager',
  'role:hr_admin',
  'specific_user',
] as const;

export const ApprovalStepDefSchema = z.object({
  order: z.number().int().min(1),
  approver_rule: z.enum(APPROVER_RULES),
  specific_user_id: UuidSchema.optional(),
  mode: z.enum(['any', 'all']).default('any'),
  sla_hours: z.number().int().min(1).default(24),
  escalate_to_rule: z.enum(APPROVER_RULES).optional(),
});

export const CreateApprovalChainSchema = z.object({
  name: z.string().min(1).max(120),
  request_type: z.enum(APPROVAL_REQUEST_TYPES),
  conditions: z.record(z.unknown()).default({}),
  auto_approve_rules: z.record(z.unknown()).default({}),
  steps: z.array(ApprovalStepDefSchema).min(1),
});

export const ApprovalDecisionSchema = z.object({
  comment: z.string().max(1000).optional(),
});

export const ApprovalRequiredCommentSchema = z.object({
  comment: z.string().min(1).max(1000),
});

export const ApprovalDelegateSchema = z.object({
  to_user_id: UuidSchema,
});

export const CreateDelegationSchema = z.object({
  to_user_id: UuidSchema,
  start_date: DateOnlySchema,
  end_date: DateOnlySchema,
  request_types: z.array(z.enum(APPROVAL_REQUEST_TYPES)).min(1),
});

export const ListApprovalsQuerySchema = PaginationQuerySchema.extend({
  assigned_to: z.enum(['me', 'all']).default('me'),
  status: z.enum(APPROVAL_STATUSES).optional(),
  request_type: z.enum(APPROVAL_REQUEST_TYPES).optional(),
});

export type ApprovalStepDef = z.infer<typeof ApprovalStepDefSchema>;
export type CreateApprovalChainInput = z.infer<typeof CreateApprovalChainSchema>;
