import { z } from 'zod';
import {
  DateOnlySchema,
  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPES,
  PaginationQuerySchema,
  UuidSchema,
} from './common.js';

export const AddressSchema = z.object({
  line1: z.string().max(200).optional(),
  line2: z.string().max(200).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  postal_code: z.string().max(30).optional(),
  country: z.string().max(80).optional(),
});

export const EmergencyContactSchema = z.object({
  name: z.string().max(120),
  relation: z.string().max(60),
  phone: z.string().max(40),
});

export const CreateEmployeeSchema = z.object({
  employee_code: z.string().min(1).max(40),
  first_name: z.string().min(1).max(80),
  last_name: z.string().min(1).max(80),
  work_email: z.string().email(),
  personal_email: z.string().email().nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  date_of_birth: DateOnlySchema.nullable().optional(),
  gender: z.string().max(40).nullable().optional(),
  employment_type: z.enum(EMPLOYMENT_TYPES).default('full_time'),
  status: z.enum(['invited', 'onboarding', 'active']).default('invited'),
  join_date: DateOnlySchema,
  probation_end_date: DateOnlySchema.nullable().optional(),
  department_id: UuidSchema.nullable().optional(),
  team_id: UuidSchema.nullable().optional(),
  location_id: UuidSchema.nullable().optional(),
  job_title_id: UuidSchema.nullable().optional(),
  manager_id: UuidSchema.nullable().optional(),
  shift_id: UuidSchema.nullable().optional(),
  leave_policy_id: UuidSchema.nullable().optional(),
  holiday_calendar_id: UuidSchema.nullable().optional(),
  emergency_contact: EmergencyContactSchema.nullable().optional(),
  address: AddressSchema.nullable().optional(),
  custom_fields: z.record(z.unknown()).optional(),
  create_user_account: z.boolean().default(false),
  initial_password: z.string().min(12).max(128).optional(),
  roles: z.array(z.string().min(1)).optional(),
});

export const UpdateEmployeeSchema = z.object({
  first_name: z.string().min(1).max(80).optional(),
  last_name: z.string().min(1).max(80).optional(),
  work_email: z.string().email().optional(),
  personal_email: z.string().email().nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  date_of_birth: DateOnlySchema.nullable().optional(),
  gender: z.string().max(40).nullable().optional(),
  employment_type: z.enum(EMPLOYMENT_TYPES).optional(),
  status: z.enum(EMPLOYEE_STATUSES).optional(),
  join_date: DateOnlySchema.optional(),
  probation_end_date: DateOnlySchema.nullable().optional(),
  exit_date: DateOnlySchema.nullable().optional(),
  exit_reason: z.string().max(500).nullable().optional(),
  department_id: UuidSchema.nullable().optional(),
  team_id: UuidSchema.nullable().optional(),
  location_id: UuidSchema.nullable().optional(),
  job_title_id: UuidSchema.nullable().optional(),
  manager_id: UuidSchema.nullable().optional(),
  shift_id: UuidSchema.nullable().optional(),
  leave_policy_id: UuidSchema.nullable().optional(),
  holiday_calendar_id: UuidSchema.nullable().optional(),
  emergency_contact: EmergencyContactSchema.nullable().optional(),
  address: AddressSchema.nullable().optional(),
  custom_fields: z.record(z.unknown()).optional(),
});

export const ListEmployeesQuerySchema = PaginationQuerySchema.extend({
  status: z.enum(EMPLOYEE_STATUSES).optional(),
  department: UuidSchema.optional(),
  team: UuidSchema.optional(),
  location: UuidSchema.optional(),
  manager: UuidSchema.optional(),
  q: z.string().max(120).optional(),
});

export const OffboardEmployeeSchema = z.object({
  exit_date: DateOnlySchema,
  exit_reason: z.string().min(1).max(500),
});

export const HR_ONLY_EMPLOYEE_FIELDS = [
  'personal_email',
  'phone',
  'date_of_birth',
  'gender',
  'emergency_contact',
  'address',
  'exit_reason',
] as const;

export type CreateEmployeeInput = z.infer<typeof CreateEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof UpdateEmployeeSchema>;
export type ListEmployeesQuery = z.infer<typeof ListEmployeesQuerySchema>;
