import { z } from 'zod';
import { DateOnlySchema, UuidSchema } from './common.js';

export const WEBHOOK_EVENTS = [
  'employee.created',
  'employee.updated',
  'employee.exited',
  'leave.requested',
  'leave.approved',
  'leave.rejected',
  'leave.cancelled',
  'attendance.regularization_requested',
  'document.submitted',
  'document.verified',
  'document.expiring',
  'workflow.started',
  'workflow.completed',
  'task.overdue',
  'policy.published',
] as const;

export const UpdateNotificationPrefsSchema = z.object({
  preferences: z.array(
    z.object({
      event: z.string().min(1),
      channels: z.array(z.enum(['in_app', 'email', 'webhook'])),
    }),
  ),
});

export const CreateApiKeySchema = z.object({
  name: z.string().min(1).max(120),
  scopes: z.array(z.string().min(1)).min(1),
  expires_at: z.string().datetime().nullable().optional(),
});

export const CreateWebhookSchema = z.object({
  url: z.string().url(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
});

export const UpdateMcpConfigSchema = z.object({
  disabled_tools: z.array(z.string()).optional(),
  read_rate_limit_per_min: z.number().int().min(1).max(1000).optional(),
  write_rate_limit_per_min: z.number().int().min(1).max(200).optional(),
});

export const REPORT_KEYS = [
  'headcount',
  'leave-utilization',
  'leave-liability',
  'attendance-summary',
  'onboarding-time',
  'approval-turnaround',
  'missing-documents',
] as const;

export const ReportQuerySchema = z.object({
  format: z.enum(['json', 'csv']).default('json'),
  from: DateOnlySchema.optional(),
  to: DateOnlySchema.optional(),
  department_id: UuidSchema.optional(),
});
