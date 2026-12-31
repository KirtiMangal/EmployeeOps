import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  timestamp,
  date,
  numeric,
  jsonb,
  check,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    country: text('country').notNull().default('IN'),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
    fiscalYearStartMonth: integer('fiscal_year_start_month').notNull().default(1),
    workWeek: jsonb('work_week').$type<number[]>().notNull().default([1, 2, 3, 4, 5]),
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
    plan: text('plan').notNull().default('standard'),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('organizations_slug_uidx').on(table.slug)],
);

export const roles = pgTable(
  'roles',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    description: text('description'),
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('roles_org_name_uidx').on(table.orgId, table.name).where(sql`${table.deletedAt} IS NULL`),
  ],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    email: text('email').notNull(),
    fullName: text('full_name'),
    passwordHash: text('password_hash').notNull(),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaSecret: text('mfa_secret'),
    roles: jsonb('roles').$type<string[]>().notNull().default(['employee']),
    employeeId: uuid('employee_id'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('users_org_email_uidx').on(table.orgId, sql`lower(${table.email})`).where(sql`${table.deletedAt} IS NULL`),
    uniqueIndex('users_org_employee_uidx')
      .on(table.orgId, table.employeeId)
      .where(sql`${table.employeeId} IS NOT NULL AND ${table.deletedAt} IS NULL`),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedById: uuid('replaced_by_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('refresh_tokens_hash_uidx').on(table.tokenHash),
    index('refresh_tokens_org_user_idx').on(table.orgId, table.userId),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('password_reset_tokens_hash_uidx').on(table.tokenHash)],
);

export const departments = pgTable(
  'departments',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    code: text('code').notNull(),
    headEmployeeId: uuid('head_employee_id'),
    parentDepartmentId: uuid('parent_department_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('departments_org_code_uidx').on(table.orgId, table.code).where(sql`${table.deletedAt} IS NULL`),
  ],
);

export const teams = pgTable(
  'teams',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id),
    leadEmployeeId: uuid('lead_employee_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('teams_org_dept_idx').on(table.orgId, table.departmentId)],
);

export const locations = pgTable(
  'locations',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    address: text('address'),
    timezone: text('timezone').notNull().default('UTC'),
    holidayCalendarId: uuid('holiday_calendar_id'),
    weekendDays: jsonb('weekend_days').$type<number[]>().notNull().default([0, 6]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('locations_org_name_idx').on(table.orgId, table.name)],
);

export const jobTitles = pgTable(
  'job_titles',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    level: text('level'),
    departmentId: uuid('department_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('job_titles_org_name_idx').on(table.orgId, table.name)],
);

export const employees = pgTable(
  'employees',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    employeeCode: text('employee_code').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    workEmail: text('work_email').notNull(),
    personalEmail: text('personal_email'),
    phone: text('phone'),
    dateOfBirth: text('date_of_birth'),
    gender: text('gender'),
    employmentType: text('employment_type').notNull().default('full_time'),
    status: text('status').notNull().default('invited'),
    joinDate: text('join_date').notNull(),
    probationEndDate: text('probation_end_date'),
    exitDate: text('exit_date'),
    exitReason: text('exit_reason'),
    departmentId: uuid('department_id'),
    teamId: uuid('team_id'),
    locationId: uuid('location_id'),
    jobTitleId: uuid('job_title_id'),
    managerId: uuid('manager_id'),
    shiftId: uuid('shift_id'),
    leavePolicyId: uuid('leave_policy_id'),
    holidayCalendarId: uuid('holiday_calendar_id'),
    emergencyContact: text('emergency_contact'),
    address: jsonb('address').$type<Record<string, unknown> | null>(),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().notNull().default({}),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('employees_org_status_idx').on(table.orgId, table.status),
    index('employees_org_dept_idx').on(table.orgId, table.departmentId),
    index('employees_org_mgr_idx').on(table.orgId, table.managerId),
    uniqueIndex('employees_org_code_uidx')
      .on(table.orgId, table.employeeCode)
      .where(sql`${table.deletedAt} IS NULL`),
    uniqueIndex('employees_org_email_uidx')
      .on(table.orgId, sql`lower(${table.workEmail})`)
      .where(sql`${table.deletedAt} IS NULL`),
  ],
);

export const leaveTypes = pgTable(
  'leave_types',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    annualAllowanceDays: integer('annual_allowance_days').notNull(),
    color: text('color').notNull().default('#2563eb'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
  },
  (table) => [
    uniqueIndex('leave_types_org_code_uidx').on(table.orgId, table.code),
    check('leave_types_allowance_nonnegative', sql`${table.annualAllowanceDays} >= 0`),
  ],
);

export const leaveRequests = pgTable(
  'leave_requests',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    employeeId: uuid('employee_id').notNull().references(() => employees.id),
    leaveTypeId: uuid('leave_type_id').notNull().references(() => leaveTypes.id),
    leaveYear: integer('leave_year').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    days: integer('days').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('pending'),
    approverEmployeeId: uuid('approver_employee_id').references(() => employees.id),
    decisionReason: text('decision_reason'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (table) => [
    index('leave_requests_org_status_idx').on(table.orgId, table.status, table.submittedAt),
    index('leave_requests_org_employee_dates_idx').on(table.orgId, table.employeeId, table.startDate, table.endDate),
    index('leave_requests_org_approver_idx').on(table.orgId, table.approverEmployeeId, table.status),
    check('leave_requests_days_positive', sql`${table.days} > 0`),
    check('leave_requests_date_order', sql`${table.startDate} <= ${table.endDate}`),
    check(
      'leave_requests_year_matches_dates',
      sql`${table.leaveYear} = substring(${table.startDate}, 1, 4)::integer AND ${table.leaveYear} = substring(${table.endDate}, 1, 4)::integer`,
    ),
  ],
);

export const leaveLedger = pgTable(
  'leave_ledger',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    employeeId: uuid('employee_id').notNull().references(() => employees.id),
    leaveTypeId: uuid('leave_type_id').notNull().references(() => leaveTypes.id),
    leaveYear: integer('leave_year').notNull(),
    requestId: uuid('request_id').references(() => leaveRequests.id),
    entryType: text('entry_type').notNull(),
    deltaDays: integer('delta_days').notNull(),
    note: text('note').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('leave_ledger_org_request_type_uidx').on(table.orgId, table.requestId, table.entryType),
    index('leave_ledger_org_employee_type_idx').on(table.orgId, table.employeeId, table.leaveTypeId, table.leaveYear),
  ],
);

export const attendanceDays = pgTable(
  'attendance_days',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    employeeId: uuid('employee_id').notNull().references(() => employees.id),
    workDate: text('work_date').notNull(),
    checkInAt: timestamp('check_in_at', { withTimezone: true }),
    checkOutAt: timestamp('check_out_at', { withTimezone: true }),
    workedMinutes: integer('worked_minutes'),
    status: text('status').notNull().default('present'),
    flags: text('flags').array().notNull().default([]),
    regularizationId: uuid('regularization_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('attendance_days_org_employee_date_uidx').on(table.orgId, table.employeeId, table.workDate),
    index('attendance_days_org_date_idx').on(table.orgId, table.workDate),
    index('attendance_days_org_employee_date_idx').on(table.orgId, table.employeeId, table.workDate),
    check('attendance_days_checkout_requires_checkin', sql`${table.checkOutAt} IS NULL OR ${table.checkInAt} IS NOT NULL`),
    check('attendance_days_checkout_after_checkin', sql`${table.checkOutAt} IS NULL OR ${table.checkOutAt} >= ${table.checkInAt}`),
  ],
);

export const leavePolicies = pgTable(
  'leave_policies',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    name: text('name').notNull(),
    description: text('description'),
    rules: jsonb('rules').$type<Array<Record<string, unknown>>>().notNull().default([]),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (table) => [uniqueIndex('leave_policies_org_name_uidx').on(table.orgId, table.name)],
);

export const leaveBalanceLedger = pgTable(
  'leave_balance_ledger',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    employeeId: uuid('employee_id').notNull().references(() => employees.id),
    leaveTypeId: uuid('leave_type_id').notNull().references(() => leaveTypes.id),
    entryType: text('entry_type').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    effectiveDate: date('effective_date', { mode: 'string' }).notNull(),
    referenceType: text('reference_type'),
    referenceId: uuid('reference_id'),
    note: text('note'),
    balanceAfter: numeric('balance_after', { precision: 12, scale: 2 }).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('leave_balance_ledger_org_employee_type_idx').on(table.orgId, table.employeeId, table.leaveTypeId),
    index('leave_balance_ledger_org_reference_idx').on(table.orgId, table.referenceType, table.referenceId),
    check(
      'leave_balance_ledger_entry_type_check',
      sql`${table.entryType} IN ('accrual','deduction','adjustment','carry_forward','expiry','restore','reservation','reservation_release')`,
    ),
  ],
);

export const approvalChains = pgTable(
  'approval_chains',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    name: text('name').notNull(),
    requestType: text('request_type').notNull(),
    conditions: jsonb('conditions').$type<Record<string, unknown>>().notNull().default({}),
    autoApproveRules: jsonb('auto_approve_rules').$type<Record<string, unknown>>().notNull().default({}),
    steps: jsonb('steps').$type<Array<Record<string, unknown>>>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (table) => [uniqueIndex('approval_chains_org_request_type_uidx').on(table.orgId, table.requestType)],
);

export const approvals = pgTable(
  'approvals',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    requestType: text('request_type').notNull(),
    requestId: uuid('request_id').notNull(),
    requesterEmployeeId: uuid('requester_employee_id').references(() => employees.id),
    requesterUserId: uuid('requester_user_id').references(() => users.id),
    chainId: uuid('chain_id').references(() => approvalChains.id),
    status: text('status').notNull().default('pending'),
    currentStep: integer('current_step').notNull().default(1),
    steps: jsonb('steps').$type<Array<Record<string, unknown>>>().notNull().default([]),
    dueAt: timestamp('due_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('approvals_org_status_due_idx').on(table.orgId, table.status, table.dueAt),
    index('approvals_org_request_idx').on(table.orgId, table.requestType, table.requestId),
    check('approvals_current_step_positive', sql`${table.currentStep} > 0`),
    check('approvals_status_check', sql`${table.status} IN ('pending','approved','rejected','changes_requested','withdrawn')`),
  ],
);

export const delegations = pgTable(
  'delegations',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    fromUserId: uuid('from_user_id').notNull().references(() => users.id),
    toUserId: uuid('to_user_id').notNull().references(() => users.id),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    requestTypes: text('request_types').array().notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('delegations_org_to_date_idx').on(table.orgId, table.toUserId, table.startDate, table.endDate),
    check('delegations_date_order_check', sql`${table.startDate} <= ${table.endDate}`),
    check('delegations_users_differ_check', sql`${table.fromUserId} <> ${table.toUserId}`),
  ],
);

export const regularizationRequests = pgTable(
  'regularization_requests',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    employeeId: uuid('employee_id').notNull().references(() => employees.id),
    date: date('date', { mode: 'string' }).notNull(),
    requestedIn: text('requested_in').notNull(),
    requestedOut: text('requested_out').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (table) => [
    index('regularization_requests_org_employee_date_idx').on(table.orgId, table.employeeId, table.date),
    check('regularization_requests_status_check', sql`${table.status} IN ('pending','approved','rejected','withdrawn')`),
  ],
);

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    employeeId: uuid('employee_id').references(() => employees.id),
    category: text('category').notNull(),
    title: text('title').notNull(),
    currentVersionId: uuid('current_version_id'),
    status: text('status').notNull().default('submitted'),
    rejectionReason: text('rejection_reason'),
    expiresOn: date('expires_on', { mode: 'string' }),
    visibility: text('visibility').notNull().default('employee_and_hr'),
    verifiedBy: uuid('verified_by').references(() => users.id),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (table) => [
    index('documents_org_employee_status_idx').on(table.orgId, table.employeeId, table.status),
    check('documents_status_check', sql`${table.status} IN ('submitted','verified','rejected','expired')`),
    check('documents_visibility_check', sql`${table.visibility} IN ('employee_and_hr','hr_only','company')`),
  ],
);

export const documentVersions = pgTable(
  'document_versions',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    documentId: uuid('document_id').notNull().references(() => documents.id),
    versionNo: integer('version_no').notNull(),
    fileKey: text('file_key').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id),
    scanStatus: text('scan_status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('document_versions_org_document_version_uidx').on(table.orgId, table.documentId, table.versionNo),
    check('document_versions_number_positive', sql`${table.versionNo} > 0`),
    check('document_versions_size_nonnegative', sql`${table.sizeBytes} >= 0`),
  ],
);

export const uploadSessions = pgTable(
  'upload_sessions',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    storageKey: text('storage_key').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    uploaded: boolean('uploaded').notNull().default(false),
    sha256: text('sha256'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('upload_sessions_org_expiry_idx').on(table.orgId, table.expiresAt),
    check('upload_sessions_size_nonnegative', sql`${table.sizeBytes} >= 0`),
  ],
);

export const documentRequirements = pgTable(
  'document_requirements',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    name: text('name').notNull(),
    category: text('category').notNull(),
    appliesTo: text('applies_to').array().notNull().default([]),
    requiredBy: text('required_by'),
    days: integer('days'),
    expires: boolean('expires').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('document_requirements_org_category_idx').on(table.orgId, table.category)],
);

export const documentTemplates = pgTable(
  'document_templates',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    name: text('name').notNull(),
    type: text('type').notNull(),
    body: text('body').notNull(),
    mergeFields: text('merge_fields').array().notNull().default([]),
    status: text('status').notNull().default('active'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (table) => [index('document_templates_org_type_idx').on(table.orgId, table.type)],
);

export const policyDocuments = pgTable(
  'policy_documents',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    title: text('title').notNull(),
    version: text('version').notNull(),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    audience: text('audience').notNull().default('all'),
    requiresAck: boolean('requires_ack').notNull().default(false),
    ackDueDays: integer('ack_due_days'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (table) => [index('policy_documents_org_published_idx').on(table.orgId, table.publishedAt)],
);

export const acknowledgements = pgTable(
  'acknowledgements',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    policyId: uuid('policy_id').notNull().references(() => policyDocuments.id),
    employeeId: uuid('employee_id').notNull().references(() => employees.id),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
    typedName: text('typed_name').notNull(),
    ip: text('ip'),
    documentHash: text('document_hash').notNull(),
  },
  (table) => [uniqueIndex('acknowledgements_org_policy_employee_uidx').on(table.orgId, table.policyId, table.employeeId)],
);

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    userId: uuid('user_id').notNull().references(() => users.id),
    event: text('event').notNull(),
    channels: text('channels').array().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('notification_preferences_org_user_event_uidx').on(table.orgId, table.userId, table.event)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    userId: uuid('user_id').notNull().references(() => users.id),
    event: text('event').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    link: text('link'),
    channel: text('channel').notNull().default('in_app'),
    readAt: timestamp('read_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('notifications_org_user_sent_idx').on(table.orgId, table.userId, table.sentAt)],
);

export const webhookEndpoints = pgTable(
  'webhook_endpoints',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    name: text('name').notNull(),
    url: text('url').notNull(),
    secret: text('secret').notNull(),
    events: text('events').array().notNull().default([]),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (table) => [index('webhook_endpoints_org_status_idx').on(table.orgId, table.status)],
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    endpointId: uuid('endpoint_id').notNull().references(() => webhookEndpoints.id),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    signature: text('signature').notNull(),
    status: text('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    lastError: text('last_error'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('webhook_deliveries_org_status_created_idx').on(table.orgId, table.status, table.createdAt),
    check('webhook_deliveries_attempts_nonnegative', sql`${table.attempts} >= 0`),
  ],
);

export const workflowTemplates = pgTable(
  'workflow_templates',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    name: text('name').notNull(),
    type: text('type').notNull(),
    appliesTo: jsonb('applies_to').$type<Record<string, unknown>>().notNull().default({}),
    tasks: jsonb('tasks').$type<unknown[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (table) => [index('workflow_templates_org_type_idx').on(table.orgId, table.type)],
);

export const workflowInstances = pgTable(
  'workflow_instances',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    templateId: uuid('template_id').notNull().references(() => workflowTemplates.id),
    employeeId: uuid('employee_id').notNull().references(() => employees.id),
    type: text('type').notNull(),
    status: text('status').notNull().default('in_progress'),
    progressPercent: integer('progress_percent').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('workflow_instances_org_status_idx').on(table.orgId, table.status),
    check('workflow_instances_progress_range', sql`${table.progressPercent} BETWEEN 0 AND 100`),
  ],
);

export const workflowTasks = pgTable(
  'workflow_tasks',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull().references(() => organizations.id),
    instanceId: uuid('instance_id').notNull().references(() => workflowInstances.id),
    templateTaskKey: text('template_task_key').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    taskType: text('task_type').notNull(),
    ownerType: text('owner_type').notNull(),
    ownerUserId: uuid('owner_user_id').references(() => users.id),
    blocking: boolean('blocking').notNull().default(true),
    dependsOn: text('depends_on').array().notNull().default([]),
    status: text('status').notNull().default('pending'),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    completedBy: uuid('completed_by').references(() => users.id),
    response: jsonb('response').$type<Record<string, unknown> | null>(),
    documentId: uuid('document_id').references(() => documents.id),
    skipReason: text('skip_reason'),
  },
  (table) => [
    uniqueIndex('workflow_tasks_org_instance_key_uidx').on(table.orgId, table.instanceId, table.templateTaskKey),
    index('workflow_tasks_org_owner_status_idx').on(table.orgId, table.ownerUserId, table.status),
  ],
);

export const auditChainHeads = pgTable('audit_chain_heads', {
  orgId: uuid('org_id')
    .primaryKey()
    .references(() => organizations.id),
  lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
  lastHash: text('last_hash').notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    actorId: uuid('actor_id'),
    actorType: text('actor_type').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    before: jsonb('before').$type<Record<string, unknown> | null>(),
    after: jsonb('after').$type<Record<string, unknown> | null>(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    requestId: text('request_id').notNull(),
    prevHash: text('prev_hash').notNull(),
    hash: text('hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('audit_logs_org_seq_uidx').on(table.orgId, table.seq),
    index('audit_logs_org_created_idx').on(table.orgId, table.createdAt),
    index('audit_logs_org_entity_idx').on(table.orgId, table.entityType, table.entityId),
  ],
);

export const idempotencyRecords = pgTable(
  'idempotency_records',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id').notNull(),
    actorId: text('actor_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    requestHash: text('request_hash').notNull(),
    statusCode: integer('status_code').notNull(),
    responseBody: jsonb('response_body').$type<unknown>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('idempotency_org_actor_key_uidx').on(
      table.orgId,
      table.actorId,
      table.idempotencyKey,
      table.method,
      table.path,
    ),
  ],
);
