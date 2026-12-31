import { z } from 'zod';
import { DateOnlySchema, UuidSchema } from './common.js';

export const AttendanceRangeQuerySchema = z.object({
  from: DateOnlySchema,
  to: DateOnlySchema,
  employee_id: UuidSchema.optional(),
}).superRefine((value, ctx) => {
  if (value.to < value.from) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'End date must be on or after start date' });
  const start = Date.parse(`${value.from}T00:00:00Z`);
  const end = Date.parse(`${value.to}T00:00:00Z`);
  if (Number.isFinite(start) && Number.isFinite(end) && (end - start) / 86_400_000 > 92) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'Attendance range cannot exceed 93 days' });
  }
});
export type AttendanceRangeQuery = z.infer<typeof AttendanceRangeQuerySchema>;
