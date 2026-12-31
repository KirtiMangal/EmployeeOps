export const M0_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL,
  country text NOT NULL DEFAULT 'IN',
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  fiscal_year_start_month integer NOT NULL DEFAULT 1,
  work_week jsonb NOT NULL DEFAULT '[1,2,3,4,5]'::jsonb,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  plan text NOT NULL DEFAULT 'standard',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS organizations_slug_uidx ON organizations (slug);

CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  description text,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS roles_org_name_uidx ON roles (org_id, name) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  email text NOT NULL,
  password_hash text NOT NULL,
  mfa_enabled boolean NOT NULL DEFAULT false,
  mfa_secret text,
  roles jsonb NOT NULL DEFAULT '["employee"]'::jsonb,
  employee_id uuid,
  last_login_at timestamptz,
  failed_login_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS users_org_email_uidx ON users (org_id, lower(email)) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  family_id uuid NOT NULL,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS refresh_tokens_hash_uidx ON refresh_tokens (token_hash);
CREATE INDEX IF NOT EXISTS refresh_tokens_org_user_idx ON refresh_tokens (org_id, user_id);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS password_reset_tokens_hash_uidx ON password_reset_tokens (token_hash);

CREATE TABLE IF NOT EXISTS departments (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  code text NOT NULL,
  head_employee_id uuid,
  parent_department_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS departments_org_code_uidx ON departments (org_id, code) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS teams (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  department_id uuid NOT NULL REFERENCES departments(id),
  lead_employee_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS teams_org_dept_idx ON teams (org_id, department_id);

CREATE TABLE IF NOT EXISTS locations (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  address text,
  timezone text NOT NULL DEFAULT 'UTC',
  holiday_calendar_id uuid,
  weekend_days jsonb NOT NULL DEFAULT '[0,6]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS locations_org_name_idx ON locations (org_id, name);

CREATE TABLE IF NOT EXISTS job_titles (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  level text,
  department_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS job_titles_org_name_idx ON job_titles (org_id, name);

CREATE TABLE IF NOT EXISTS employees (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  employee_code text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  work_email text NOT NULL,
  personal_email text,
  phone text,
  date_of_birth text,
  gender text,
  employment_type text NOT NULL DEFAULT 'full_time',
  status text NOT NULL DEFAULT 'invited',
  join_date text NOT NULL,
  probation_end_date text,
  exit_date text,
  exit_reason text,
  department_id uuid,
  team_id uuid,
  location_id uuid,
  job_title_id uuid,
  manager_id uuid,
  shift_id uuid,
  leave_policy_id uuid,
  holiday_calendar_id uuid,
  emergency_contact text,
  address jsonb,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS employees_org_status_idx ON employees (org_id, status);
CREATE INDEX IF NOT EXISTS employees_org_dept_idx ON employees (org_id, department_id);
CREATE INDEX IF NOT EXISTS employees_org_mgr_idx ON employees (org_id, manager_id);
CREATE UNIQUE INDEX IF NOT EXISTS employees_org_code_uidx ON employees (org_id, employee_code) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS employees_org_email_uidx ON employees (org_id, lower(work_email)) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS audit_chain_heads (
  org_id uuid PRIMARY KEY REFERENCES organizations(id),
  last_seq bigint NOT NULL DEFAULT 0,
  last_hash text NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  seq bigint NOT NULL,
  actor_id uuid,
  actor_type text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  before jsonb,
  after jsonb,
  ip text,
  user_agent text,
  request_id text NOT NULL,
  prev_hash text NOT NULL,
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_org_seq_uidx ON audit_logs (org_id, seq);
CREATE INDEX IF NOT EXISTS audit_logs_org_created_idx ON audit_logs (org_id, created_at);
CREATE INDEX IF NOT EXISTS audit_logs_org_entity_idx ON audit_logs (org_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS idempotency_records (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL,
  actor_id text NOT NULL,
  idempotency_key text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  request_hash text NOT NULL,
  status_code integer NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idempotency_org_actor_key_uidx
  ON idempotency_records (org_id, actor_id, idempotency_key, method, path);
`;

/** Idempotent M1 leave schema upgrade; creates new tables without altering existing rows. */
export const M1_LEAVE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS leave_types (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  code text NOT NULL,
  name text NOT NULL,
  annual_allowance_days integer NOT NULL CHECK (annual_allowance_days >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS leave_types_org_code_uidx ON leave_types (org_id, code);

CREATE TABLE IF NOT EXISTS leave_requests (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  leave_type_id uuid NOT NULL REFERENCES leave_types(id),
  leave_year integer NOT NULL,
  start_date text NOT NULL,
  end_date text NOT NULL,
  days integer NOT NULL CHECK (days > 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
  approver_employee_id uuid REFERENCES employees(id),
  decision_reason text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (start_date <= end_date),
  CHECK (leave_year = substring(start_date, 1, 4)::integer AND leave_year = substring(end_date, 1, 4)::integer)
);
CREATE INDEX IF NOT EXISTS leave_requests_org_status_idx ON leave_requests (org_id, status, submitted_at);
CREATE INDEX IF NOT EXISTS leave_requests_org_employee_dates_idx ON leave_requests (org_id, employee_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS leave_requests_org_approver_idx ON leave_requests (org_id, approver_employee_id, status);

CREATE TABLE IF NOT EXISTS leave_ledger (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  leave_type_id uuid NOT NULL REFERENCES leave_types(id),
  leave_year integer NOT NULL,
  request_id uuid REFERENCES leave_requests(id),
  entry_type text NOT NULL,
  delta_days integer NOT NULL,
  note text NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS leave_ledger_org_request_type_uidx ON leave_ledger (org_id, request_id, entry_type);
CREATE INDEX IF NOT EXISTS leave_ledger_org_employee_type_idx ON leave_ledger (org_id, employee_id, leave_type_id);
`;

/** Idempotent M2 daily attendance upgrade. Punch timestamps remain nullable and are never inferred. */
export const M2_ATTENDANCE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS attendance_days (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  work_date text NOT NULL,
  check_in_at timestamptz,
  check_out_at timestamptz,
  worked_minutes integer CHECK (worked_minutes IS NULL OR worked_minutes >= 0),
  status text NOT NULL DEFAULT 'present',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out_at IS NULL OR check_in_at IS NOT NULL),
  CHECK (check_out_at IS NULL OR check_out_at >= check_in_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_days_org_employee_date_uidx ON attendance_days (org_id, employee_id, work_date);
CREATE INDEX IF NOT EXISTS attendance_days_org_date_idx ON attendance_days (org_id, work_date);
CREATE INDEX IF NOT EXISTS attendance_days_org_employee_date_idx ON attendance_days (org_id, employee_id, work_date);
`;

/** M3 adds user display names and guarantees one active login per linked employee. */
export const M3_USER_ACCESS_SCHEMA_SQL = `
ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name text;
CREATE UNIQUE INDEX IF NOT EXISTS users_org_employee_uidx ON users (org_id, employee_id) WHERE employee_id IS NOT NULL AND deleted_at IS NULL;
`;

/** M4 adds feature tables and non-destructive compatibility columns used by current modules. */
export const M4_FEATURE_SCHEMA_SQL = `
ALTER TABLE leave_types ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT '#2563eb';
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE attendance_days ADD COLUMN IF NOT EXISTS flags text[] NOT NULL DEFAULT ARRAY[]::text[];
ALTER TABLE attendance_days ADD COLUMN IF NOT EXISTS regularization_id uuid;

CREATE TABLE IF NOT EXISTS leave_policies (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  description text,
  rules jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS leave_policies_org_name_uidx ON leave_policies (org_id, name);
CREATE INDEX IF NOT EXISTS leave_policies_org_default_idx ON leave_policies (org_id, is_default);

CREATE TABLE IF NOT EXISTS leave_balance_ledger (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  leave_type_id uuid NOT NULL REFERENCES leave_types(id),
  entry_type text NOT NULL,
  amount numeric(12,2) NOT NULL,
  effective_date date NOT NULL,
  reference_type text,
  reference_id uuid,
  note text,
  balance_after numeric(12,2) NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (entry_type IN ('accrual','deduction','adjustment','carry_forward','expiry','restore','reservation','reservation_release'))
);
CREATE INDEX IF NOT EXISTS leave_balance_ledger_org_employee_type_idx ON leave_balance_ledger (org_id, employee_id, leave_type_id);
CREATE INDEX IF NOT EXISTS leave_balance_ledger_org_reference_idx ON leave_balance_ledger (org_id, reference_type, reference_id);

CREATE TABLE IF NOT EXISTS approval_chains (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  request_type text NOT NULL,
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  auto_approve_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS approval_chains_org_request_type_uidx ON approval_chains (org_id, request_type);

CREATE TABLE IF NOT EXISTS approvals (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  request_type text NOT NULL,
  request_id uuid NOT NULL,
  requester_employee_id uuid REFERENCES employees(id),
  requester_user_id uuid REFERENCES users(id),
  chain_id uuid REFERENCES approval_chains(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','changes_requested','withdrawn')),
  current_step integer NOT NULL DEFAULT 1 CHECK (current_step > 0),
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS approvals_org_status_due_idx ON approvals (org_id, status, due_at);
CREATE INDEX IF NOT EXISTS approvals_org_request_idx ON approvals (org_id, request_type, request_id);

CREATE TABLE IF NOT EXISTS delegations (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  from_user_id uuid NOT NULL REFERENCES users(id),
  to_user_id uuid NOT NULL REFERENCES users(id),
  start_date date NOT NULL,
  end_date date NOT NULL,
  request_types text[] NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_date <= end_date),
  CHECK (from_user_id <> to_user_id)
);
CREATE INDEX IF NOT EXISTS delegations_org_to_date_idx ON delegations (org_id, to_user_id, start_date, end_date);

CREATE TABLE IF NOT EXISTS regularization_requests (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  date date NOT NULL,
  requested_in text NOT NULL,
  requested_out text NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE INDEX IF NOT EXISTS regularization_requests_org_employee_date_idx ON regularization_requests (org_id, employee_id, date);

CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  employee_id uuid REFERENCES employees(id),
  category text NOT NULL,
  title text NOT NULL,
  current_version_id uuid,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','verified','rejected','expired')),
  rejection_reason text,
  expires_on date,
  visibility text NOT NULL DEFAULT 'employee_and_hr' CHECK (visibility IN ('employee_and_hr','hr_only','company')),
  verified_by uuid REFERENCES users(id),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);
CREATE INDEX IF NOT EXISTS documents_org_employee_status_idx ON documents (org_id, employee_id, status);

CREATE TABLE IF NOT EXISTS document_versions (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  document_id uuid NOT NULL REFERENCES documents(id),
  version_no integer NOT NULL CHECK (version_no > 0),
  file_key text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  sha256 text NOT NULL,
  uploaded_by uuid REFERENCES users(id),
  scan_status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, document_id, version_no)
);
CREATE INDEX IF NOT EXISTS document_versions_org_document_idx ON document_versions (org_id, document_id, version_no);
CREATE TABLE IF NOT EXISTS upload_sessions (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  storage_key text NOT NULL,
  expires_at timestamptz NOT NULL,
  uploaded boolean NOT NULL DEFAULT false,
  sha256 text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS upload_sessions_org_expiry_idx ON upload_sessions (org_id, expires_at);

CREATE TABLE IF NOT EXISTS document_requirements (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  category text NOT NULL,
  applies_to text[] NOT NULL DEFAULT ARRAY[]::text[],
  required_by text,
  days integer,
  expires boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS document_requirements_org_category_idx ON document_requirements (org_id, category);
CREATE TABLE IF NOT EXISTS document_templates (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  type text NOT NULL,
  body text NOT NULL,
  merge_fields text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'active',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE INDEX IF NOT EXISTS document_templates_org_type_idx ON document_templates (org_id, type);

CREATE TABLE IF NOT EXISTS policy_documents (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  title text NOT NULL,
  version text NOT NULL,
  content text NOT NULL,
  content_hash text NOT NULL,
  audience text NOT NULL DEFAULT 'all',
  requires_ack boolean NOT NULL DEFAULT false,
  ack_due_days integer,
  published_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE INDEX IF NOT EXISTS policy_documents_org_published_idx ON policy_documents (org_id, published_at);
CREATE TABLE IF NOT EXISTS acknowledgements (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  policy_id uuid NOT NULL REFERENCES policy_documents(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  typed_name text NOT NULL,
  ip text,
  document_hash text NOT NULL,
  UNIQUE (org_id, policy_id, employee_id)
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  event text NOT NULL,
  channels text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id, event)
);
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  event text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  link text,
  channel text NOT NULL DEFAULT 'in_app',
  read_at timestamptz,
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_org_user_sent_idx ON notifications (org_id, user_id, sent_at);
CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  url text NOT NULL,
  secret text NOT NULL,
  events text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);
CREATE INDEX IF NOT EXISTS webhook_endpoints_org_status_idx ON webhook_endpoints (org_id, status);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  endpoint_id uuid NOT NULL REFERENCES webhook_endpoints(id),
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  signature text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz,
  last_error text,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_org_status_created_idx ON webhook_deliveries (org_id, status, created_at);

CREATE TABLE IF NOT EXISTS workflow_templates (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  type text NOT NULL,
  applies_to jsonb NOT NULL DEFAULT '{}'::jsonb,
  tasks jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE INDEX IF NOT EXISTS workflow_templates_org_type_idx ON workflow_templates (org_id, type);
CREATE TABLE IF NOT EXISTS workflow_instances (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  template_id uuid NOT NULL REFERENCES workflow_templates(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  type text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress',
  progress_percent integer NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS workflow_instances_org_status_idx ON workflow_instances (org_id, status);
CREATE TABLE IF NOT EXISTS workflow_tasks (
  id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id),
  instance_id uuid NOT NULL REFERENCES workflow_instances(id),
  template_task_key text NOT NULL,
  title text NOT NULL,
  description text,
  task_type text NOT NULL,
  owner_type text NOT NULL,
  owner_user_id uuid REFERENCES users(id),
  blocking boolean NOT NULL DEFAULT true,
  depends_on text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'pending',
  due_date date NOT NULL,
  completed_at timestamptz,
  completed_by uuid REFERENCES users(id),
  response jsonb,
  document_id uuid REFERENCES documents(id),
  skip_reason text,
  UNIQUE (org_id, instance_id, template_task_key)
);
CREATE INDEX IF NOT EXISTS workflow_tasks_org_owner_status_idx ON workflow_tasks (org_id, owner_user_id, status);
`;
