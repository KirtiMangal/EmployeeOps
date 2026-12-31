import { z } from 'zod';
import { ACTOR_TYPES, PaginationQuerySchema } from './common.js';

export const ListAuditLogsQuerySchema = PaginationQuerySchema.extend({
  actor_id: z.string().optional(),
  actor_type: z.enum(ACTOR_TYPES).optional(),
  entity_type: z.string().optional(),
  entity_id: z.string().optional(),
  action: z.string().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const CreateRoleSchema = z.object({
  name: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9_]+$/, 'Role name must use lowercase alphanumeric and underscores'),
  description: z.string().max(240).optional(),
  permissions: z.array(z.string().min(1)).min(1),
});

export const UpdateRoleSchema = CreateRoleSchema.partial();

export const ManagedUserRoleSchema = z.enum(['hr_admin', 'manager', 'employee']);
export const CreateUserAccountSchema = z.object({
  full_name: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(320),
  password: z.string().min(12).max(128),
  role: ManagedUserRoleSchema,
  employee_id: z.string().uuid().nullable().optional(),
});
export const UpdateUserAccountSchema = z.object({
  role: ManagedUserRoleSchema.optional(),
  employee_id: z.string().uuid().nullable().optional(),
}).refine((value) => value.role !== undefined || value.employee_id !== undefined, {
  message: 'Provide a role or employee_id to update',
});
export const UpdateUserStatusSchema = z.object({ status: z.enum(['active', 'disabled']) });
export const ListManagedUsersQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(200).optional(),
  role: ManagedUserRoleSchema.optional(),
  status: z.enum(['active', 'disabled', 'locked']).optional(),
});

export const UpdateOrgSettingsSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  country: z.string().min(2).max(80).optional(),
  timezone: z.string().min(1).max(80).optional(),
  fiscal_year_start_month: z.number().int().min(1).max(12).optional(),
  work_week: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  settings: z.record(z.unknown()).optional(),
});

export type ListAuditLogsQuery = z.infer<typeof ListAuditLogsQuerySchema>;
export type CreateRoleInput = z.infer<typeof CreateRoleSchema>;
export type UpdateOrgSettingsInput = z.infer<typeof UpdateOrgSettingsSchema>;
export type CreateUserAccountInput = z.infer<typeof CreateUserAccountSchema>;
export type UpdateUserAccountInput = z.infer<typeof UpdateUserAccountSchema>;
export type ListManagedUsersQuery = z.infer<typeof ListManagedUsersQuerySchema>;
