import { z } from 'zod';
import { UuidSchema } from './common.js';

export const CreateDepartmentSchema = z.object({
  name: z.string().min(1).max(120),
  code: z.string().min(1).max(32),
  head_employee_id: UuidSchema.nullable().optional(),
  parent_department_id: UuidSchema.nullable().optional(),
});

export const UpdateDepartmentSchema = CreateDepartmentSchema.partial();

export const CreateTeamSchema = z.object({
  name: z.string().min(1).max(120),
  department_id: UuidSchema,
  lead_employee_id: UuidSchema.nullable().optional(),
});

export const UpdateTeamSchema = CreateTeamSchema.partial();

export const CreateLocationSchema = z.object({
  name: z.string().min(1).max(120),
  address: z.string().max(300).nullable().optional(),
  timezone: z.string().min(1).max(80).default('UTC'),
  holiday_calendar_id: UuidSchema.nullable().optional(),
  weekend_days: z.array(z.number().int().min(0).max(6)).default([0, 6]),
});

export const UpdateLocationSchema = CreateLocationSchema.partial();

export const CreateJobTitleSchema = z.object({
  name: z.string().min(1).max(120),
  level: z.string().max(40).nullable().optional(),
  department_id: UuidSchema.nullable().optional(),
});

export const UpdateJobTitleSchema = CreateJobTitleSchema.partial();

export type CreateDepartmentInput = z.infer<typeof CreateDepartmentSchema>;
export type CreateTeamInput = z.infer<typeof CreateTeamSchema>;
export type CreateLocationInput = z.infer<typeof CreateLocationSchema>;
export type CreateJobTitleInput = z.infer<typeof CreateJobTitleSchema>;
