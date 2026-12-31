import { z } from 'zod';
import { DateOnlySchema, PaginationQuerySchema, UuidSchema } from './common.js';

export const CreateLeaveTypeSchema = z.object({
  code: z.string().trim().min(2).max(24).regex(/^[a-z0-9_-]+$/i),
  name: z.string().trim().min(2).max(80),
  annual_allowance_days: z.number().int().min(0).max(366),
});
export type CreateLeaveTypeInput = z.infer<typeof CreateLeaveTypeSchema>;

export const CreateLeaveRequestSchema = z.object({
  leave_type_id: UuidSchema,
  start_date: DateOnlySchema,
  end_date: DateOnlySchema,
  reason: z.string().trim().min(3).max(1000),
}).superRefine((value, ctx) => {
  if (value.end_date < value.start_date) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_date'], message: 'End date must be on or after start date' });
  }
});
export type CreateLeaveRequestInput = z.infer<typeof CreateLeaveRequestSchema>;

export const DecideLeaveRequestSchema = z.object({
  action: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(1000).optional(),
}).superRefine((value, ctx) => {
  if (value.action === 'reject' && !value.reason?.trim()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reason'], message: 'A rejection reason is required' });
  }
});
export type DecideLeaveRequestInput = z.infer<typeof DecideLeaveRequestSchema>;

export const ListLeaveRequestsQuerySchema = PaginationQuerySchema.extend({
  status: z.enum(['pending', 'approved', 'rejected', 'withdrawn']).optional(),
  year: z.coerce.number().int().min(1900).max(2200).optional(),
});
export type ListLeaveRequestsQuery = z.infer<typeof ListLeaveRequestsQuerySchema>;
export const LeaveBalanceQuerySchema = z.object({ year: z.coerce.number().int().min(1900).max(2200).optional() });
