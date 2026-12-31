# EmployeeOps — API Contracts

**Base URL:** `/api/v1` · **Format:** JSON · **Spec:** OpenAPI 3.1 at `/api/v1/openapi.json`

> Endpoints and conventions come from the product document. Request/response bodies marked *(proposed)* are illustrative shapes derived from the data model; finalize them in the OpenAPI spec.

---

## 1. Conventions

### 1.1 Authentication
| Caller | Header |
|--------|--------|
| User | `Authorization: Bearer <JWT>` |
| Service principal | `X-API-Key: <key>` |

### 1.2 Pagination
`?page=1&limit=25` (max `limit` = 100).

```json
{
  "data": [ ],
  "meta": { "page": 1, "limit": 25, "total": 134 }
}
```

### 1.3 Filtering and Sorting
`?status=active&department_id=<id>&sort=-created_at` (prefix `-` for descending).

### 1.4 Idempotency
Send `Idempotency-Key: <uuid>` on any POST write. A repeated key returns the original result instead of repeating the action.

### 1.5 Concurrency
`PATCH` uses `ETag` / `If-Match` to prevent lost updates. A mismatch returns `409`.

### 1.6 Error Envelope
```json
{
  "error": {
    "code": "LEAVE_BALANCE_INSUFFICIENT",
    "message": "Requested 5 days but only 3 available.",
    "details": [],
    "request_id": "req_01H..."
  }
}
```

| HTTP | Meaning |
|------|---------|
| 400 | Malformed request |
| 401 | Missing or invalid credentials |
| 403 | Authenticated but not permitted |
| 404 | Not found (or not visible to caller) |
| 409 | Conflict (ETag mismatch, overlap, state conflict) |
| 422 | Validation or business-rule failure |
| 429 | Rate limit exceeded |

*(proposed)* Error codes include: `LEAVE_BALANCE_INSUFFICIENT`, `LEAVE_OVERLAP`, `LEAVE_NOTICE_PERIOD_VIOLATION`, `DOCUMENT_REQUIRED`, `APPROVAL_NOT_ACTIONABLE`, `SELF_APPROVAL_BLOCKED`, `ORG_CYCLE_DETECTED`, `CONFIRMATION_TOKEN_INVALID`, `CONFIRMATION_TOKEN_EXPIRED`, `FORBIDDEN_FIELD`.

---

### 1.6.1 Implemented Leave Routes

These routes are implemented and require a bearer token. Each query is scoped to the authenticated organization. Read and write permissions are enforced by the API, and writes are recorded in the audit chain.

| Method | Endpoint | Required permission | Purpose |
|--------|----------|---------------------|---------|
| GET | `/leave/types` | `leave.request.create` or `leave.policy.manage` | List active organization leave types |
| POST | `/leave/types` | `leave.policy.manage` | Create an annual allowance type |
| GET | `/leave/balances?year=2027` | `leave.request.read.self` or `leave.request.read.all` | Read the authenticated employee’s annual balances |
| GET | `/leave/requests?page=1&limit=25&status=pending&year=2027` | `leave.request.read.self`, `.read.team`, or `.read.all` | List requests in self, reporting, or organization scope |
| POST | `/leave/requests` | `leave.request.create` | Submit a request for the authenticated employee |
| POST | `/leave/requests/{id}/decision` | `leave.request.approve.team` or `.approve.all` | Approve or reject; rejection requires a reason |
| POST | `/leave/requests/{id}/withdraw` | `leave.request.read.self` | Withdraw the caller’s pending request |

Request bodies for creating leave types and requests are validated with the shared Zod schemas. Leave days count the organization’s configured workweek. A request cannot cross calendar years. Approval adds one unique ledger deduction inside the same transaction as the state change. Public holidays, accrual rules, carry-forward, and approved-leave cancellation are not yet supported.

### 1.6.2 Implemented Attendance Routes

| Method | Endpoint | Required permission | Purpose |
|--------|----------|---------------------|---------|
| GET | `/attendance/today` | `attendance.read.self` | Read the caller’s current organization work date and punch record |
| POST | `/attendance/check-in` | `attendance.checkin` | Record an explicit check-in for the caller |
| POST | `/attendance/check-out` | `attendance.checkin` | Record an explicit check-out and calculate elapsed minutes |
| GET | `/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD` | `attendance.read.self`, `.read.team`, or `.read.all` | Read recorded punches in the permitted scope; range is capped at 93 days |

The API stores punch instants as UTC timestamps and derives the work date using the organization timezone. It rejects duplicate punches and a check-out without a recorded check-in. It does not infer missing timestamps. Shift schedules, late/early flags, corrections, and payroll exports are not implemented yet.

### 1.6.3 Organization Admin User Management

These endpoints require the authenticated account to carry the `org_admin` role. Possessing `admin.roles.manage` alone is not sufficient.

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/admin/users?page=1&limit=25&q=riya&role=employee&status=active` | Search organization accounts |
| POST | `/admin/users` | Create an HR, Manager, or Employee login account |
| PATCH | `/admin/users/{id}` | Update role and/or optional employee association |
| PATCH | `/admin/users/{id}/status` | Activate or disable an account |

`POST /admin/users` accepts `full_name`, `email`, `password` (minimum 12 characters), `role` (`hr_admin`, `manager`, or `employee`), and optional `employee_id`. Linked employee IDs must belong to the same organization, must not already have an account, and must have a matching work email. The response never includes the password hash. Role/status changes are audited; disabling an account revokes refresh tokens and the API rejects its existing access tokens immediately.

### 1.7 Rate Limits
Per key and per user, returned in `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`.

### 1.8 Common Rules
- Every request is scoped by the caller's `org_id`; cross-tenant access returns `404`.
- Every write produces an audit record.
- Responses omit fields the caller is not permitted to see.
- `hr_only` documents are never returned to employees.

---

## 2. Auth

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/auth/login` | Email + password; returns access and refresh tokens (MFA step if enabled) |
| POST | `/auth/refresh` | Rotate refresh token |
| POST | `/auth/logout` | Revoke refresh token |
| POST | `/auth/mfa/verify` | Complete TOTP challenge |
| POST | `/auth/password/forgot` · `/auth/password/reset` | Reset flow |
| GET | `/auth/me` | Current user, roles, permissions, employee |

**POST `/auth/login`** *(proposed)*
```json
// Request
{ "email": "riya@acme.com", "password": "••••••••" }

// 200 — MFA not required
{ "access_token": "...", "refresh_token": "...", "expires_in": 900 }

// 200 — MFA required
{ "mfa_required": true, "mfa_token": "..." }
```

---

## 3. Employees and Organization

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/employees` | List/search (filters: `status`, `department`, `team`, `location`, `manager`, `q`) |
| POST | `/employees` | Create employee; triggers onboarding workflow if configured |
| GET | `/employees/{id}` | Profile (field visibility depends on role) |
| PATCH | `/employees/{id}` | Update profile fields |
| POST | `/employees/{id}/deactivate` | Soft deactivate |
| POST | `/employees/{id}/offboard` | Start offboarding with `exit_date`, `exit_reason` |
| GET | `/employees/{id}/reports` | Direct reports (`?depth=all` for subtree) |
| GET | `/employees/{id}/timeline` | Chronological events |
| POST | `/employees/import` | CSV import (`?dry_run=true`) |
| GET/POST | `/departments`, `/teams`, `/locations`, `/job-titles` | CRUD (also `/{id}` GET, PATCH, DELETE) |
| GET | `/org-chart` | Tree from the requested root |

**POST `/employees`** *(proposed)*
```json
// Request
{
  "employee_code": "E1042",
  "first_name": "Riya",
  "last_name": "Sharma",
  "work_email": "riya@acme.com",
  "employment_type": "full_time",
  "join_date": "2027-01-05",
  "department_id": "dep_...",
  "team_id": "team_...",
  "location_id": "loc_...",
  "job_title_id": "jt_...",
  "manager_id": "emp_...",
  "shift_id": "shift_...",
  "leave_policy_id": "lp_...",
  "holiday_calendar_id": "hc_..."
}

// 201
{
  "id": "emp_...",
  "status": "invited",
  "onboarding_workflow_id": "wf_..."
}
```

**GET `/employees/{id}`** returns different field sets by role. Employees and managers never see HR-only fields (e.g., `date_of_birth`, `personal_email`, personal `phone`, ID numbers).

**POST `/employees/import?dry_run=true`** *(proposed)*
```json
{
  "dry_run": true,
  "rows_total": 120,
  "rows_valid": 116,
  "errors": [
    { "row": 14, "field": "manager_id", "code": "NOT_FOUND", "message": "..." }
  ]
}
```

---

## 4. Leave

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET/POST | `/leave-types` | List and create types |
| GET/POST | `/leave-policies` | List and create policies (`/{id}` GET, PATCH) |
| POST | `/leave-policies/{id}/assign` | Assign to employees or groups |
| GET | `/employees/{id}/leave-balances` | Current balances per type |
| GET | `/employees/{id}/leave-ledger` | Ledger entries with filters |
| POST | `/employees/{id}/leave-balances/adjust` | HR adjustment (note mandatory) |
| POST | `/leave-requests` | Submit request (validates and starts approval) |
| GET | `/leave-requests` | List (filters: employee, status, date range, team) |
| GET | `/leave-requests/{id}` | Detail with approval trail |
| POST | `/leave-requests/{id}/withdraw` | Requester withdraws pending request |
| POST | `/leave-requests/{id}/cancel` | Cancel approved leave |
| POST | `/leave-requests/preview` | Dry-run: computed days, balance after, approvers, warnings |
| GET | `/leave-calendar` | Team/company availability for a date range |
| GET/POST | `/holiday-calendars` | Manage calendars and holidays |

**POST `/leave-requests/preview`** *(proposed)*
```json
// Request
{
  "leave_type_id": "lt_annual",
  "start_date": "2027-02-10",
  "end_date": "2027-02-12",
  "start_half": "full",
  "end_half": "full"
}

// 200
{
  "days_count": 3,
  "excluded": [ { "date": "2027-02-11", "reason": "holiday", "name": "..." } ],
  "balance_before": 12,
  "balance_after": 9,
  "approvers": [ { "step": 1, "rule": "direct_manager", "user_id": "usr_..." } ],
  "warnings": [ { "code": "TEAM_CONFLICT", "message": "3 teammates already out." } ],
  "requires_document": false
}
```

**POST `/leave-requests`** *(proposed)*
```json
// Request
{
  "leave_type_id": "lt_annual",
  "start_date": "2027-02-10",
  "end_date": "2027-02-12",
  "start_half": "full",
  "end_half": "full",
  "reason": "Family trip",
  "attachment_document_ids": []
}

// 201
{
  "id": "lr_...",
  "status": "pending",
  "days_count": 3,
  "approval_id": "apr_...",
  "submitted_at": "2027-01-20T09:14:00Z"
}
```

**Rules enforced:** no overlap with pending/approved requests (`409 LEAVE_OVERLAP`); balance sufficiency unless negative allowed (`422 LEAVE_BALANCE_INSUFFICIENT`); notice period and min/max days; backdated leave adds an HR Admin step. Balance is reserved at `pending` and finalized at `approved` with the ledger deduction in the same transaction.

**POST `/employees/{id}/leave-balances/adjust`** *(proposed)*
```json
{ "leave_type_id": "lt_annual", "amount": 2.0, "effective_date": "2027-01-01", "note": "Goodwill adjustment (required)" }
```

---

## 5. Attendance

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/attendance/check-in` | Create check-in event (`work_mode`, optional `geo`) |
| POST | `/attendance/check-out` | Create check-out event |
| GET | `/attendance/days` | Computed days (filters: employee, team, date range, status) |
| GET | `/attendance/today` | Current user's status for today |
| POST | `/attendance/regularizations` | Submit correction request |
| GET | `/attendance/regularizations` | List requests |
| GET | `/attendance/summary` | Monthly aggregates per employee/team |
| GET/POST | `/shifts` | Manage shifts (`/{id}` GET, PATCH) |

**POST `/attendance/check-in`** *(proposed)*
```json
// Request
{ "work_mode": "office", "geo": { "lat": 28.61, "lng": 77.20 }, "note": "" }

// 201
{ "event_id": "ae_...", "type": "check_in", "timestamp": "2027-02-01T09:02:11Z", "source": "web" }
```

**POST `/attendance/regularizations`** *(proposed)*
```json
{ "date": "2027-02-01", "requested_in": "09:00", "requested_out": "18:00", "reason": "Forgot to check out" }
```

Check-out must be after check-in on the same attendance day. Missing punches are flagged (`missing_punch`), never guessed.

---

## 6. Documents

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/documents/upload-url` | Get pre-signed upload URL and `upload_id` |
| POST | `/documents` | Register uploaded file as document/version |
| GET | `/employees/{id}/documents` | List with status and requirement coverage |
| GET | `/documents/{id}` | Metadata and versions |
| GET | `/documents/{id}/download` | Short-lived signed download URL (audited) |
| POST | `/documents/{id}/verify` | HR verifies |
| POST | `/documents/{id}/reject` | HR rejects with reason |
| GET/POST | `/document-requirements` | Manage required sets |
| GET | `/employees/{id}/document-gaps` | Missing, rejected, expiring documents |
| GET/POST | `/policies` | Company policies |
| POST | `/policies/{id}/publish` | Publish policy |
| POST | `/policies/{id}/acknowledge` | Employee acknowledgement |
| GET | `/policies/{id}/acknowledgements` | Who has and has not acknowledged |
| GET/POST | `/document-templates` | Manage templates |
| POST | `/document-templates/{id}/generate` | Generate PDF for an employee |

**Upload flow** *(proposed)*
```json
// 1. POST /documents/upload-url
{ "file_name": "passport.pdf", "mime_type": "application/pdf", "size_bytes": 482113 }
// 200
{ "upload_id": "up_...", "url": "https://storage/...", "expires_in": 300 }

// 2. Client PUTs the file to `url`

// 3. POST /documents
{
  "upload_id": "up_...",
  "employee_id": "emp_...",
  "category": "identity",
  "title": "Passport",
  "expires_on": "2031-06-30",
  "visibility": "employee_and_hr"
}
// 201
{ "id": "doc_...", "status": "submitted", "version_no": 1, "scan_status": "pending" }
```

A new upload to an existing document creates a new version; prior versions are never overwritten and stay readable by HR.

**POST `/policies/{id}/acknowledge`** *(proposed)*
```json
{ "typed_name": "Riya Sharma" }
// 200 — server records timestamp, IP, and document hash
{ "acknowledged_at": "2027-01-06T10:00:00Z", "document_hash": "sha256:..." }
```

---

## 7. Workflows

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET/POST | `/workflow-templates` | Manage templates (`/{id}` GET, PATCH) |
| GET | `/workflows` | Instances (filters: type, status, employee) |
| GET | `/workflows/{id}` | Instance with tasks and progress |
| GET | `/tasks` | My tasks (`?owner=me&status=pending`) |
| POST | `/tasks/{id}/complete` | Complete with `response` or `document_id` |
| POST | `/tasks/{id}/reassign` | Reassign owner (HR only) |
| POST | `/tasks/{id}/skip` | Skip with reason (HR only) |

**GET `/workflows/{id}`** *(proposed)*
```json
{
  "id": "wf_...",
  "type": "onboarding",
  "status": "in_progress",
  "progress_percent": 60,
  "tasks": [
    { "id": "tk_...", "title": "Upload ID proof", "status": "done", "blocking": true, "due_date": "2027-01-07" },
    { "id": "tk_...", "title": "Laptop setup", "status": "pending", "owner_user_id": "usr_...", "blocking": true, "due_date": "2027-01-05" }
  ]
}
```

When all blocking onboarding tasks are done, the employee moves to `active` automatically.

---

## 8. Approvals

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/approvals` | Inbox (`?assigned_to=me&status=pending`) |
| GET | `/approvals/{id}` | Detail and history |
| POST | `/approvals/{id}/approve` | Body: `comment` (optional) |
| POST | `/approvals/{id}/reject` | Body: `comment` (required) |
| POST | `/approvals/{id}/request-changes` | Body: `comment` (required) |
| POST | `/approvals/{id}/delegate` | Body: `to_user_id` |
| GET/POST | `/approval-chains` | Manage chains |
| GET/POST | `/delegations` | Manage out-of-office delegation |

**GET `/approvals/{id}`** *(proposed)*
```json
{
  "id": "apr_...",
  "request_type": "leave",
  "request_id": "lr_...",
  "requester_id": "emp_...",
  "status": "pending",
  "current_step": 1,
  "due_at": "2027-01-21T09:14:00Z",
  "steps": [
    { "order": 1, "approver_rule": "direct_manager", "mode": "any", "decision": null, "decided_by": null, "decided_at": null, "comment": null }
  ]
}
```

**Rules:** self-approval is blocked (step goes to the next level); only an approver, an authorized delegate, or HR/Org Admin can act; `reject` and `request-changes` require a comment; the requester may withdraw while pending.

---

## 9. Platform

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/notifications` | In-app notifications |
| POST | `/notifications/{id}/read` | Mark read |
| GET/PUT | `/notification-preferences` | User preferences (mandatory events cannot be disabled) |
| GET | `/audit-logs` | Filter by actor, entity, action, date |
| GET | `/audit-logs/verify` | Verify hash chain |
| GET | `/reports/{report_key}` | `?format=csv` supported |
| GET/POST/DELETE | `/api-keys` | Manage keys |
| GET/POST/DELETE | `/webhooks` | Manage endpoints |
| POST | `/webhooks/{id}/test` | Send test event |
| GET/PATCH | `/settings` | Organization settings |
| GET/POST | `/roles` | Custom roles and permission sets |
| GET | `/health` · `/ready` | Liveness and readiness |

**Report keys:** `headcount`, `leave-utilization`, `leave-liability`, `attendance-summary`, `onboarding-time`, `approval-turnaround`, `missing-documents`.

**GET `/audit-logs`** record shape *(proposed)*
```json
{
  "seq": 10482,
  "actor_id": "usr_...",
  "actor_type": "mcp",
  "action": "leave.approve",
  "entity_type": "leave_request",
  "entity_id": "lr_...",
  "before": { "status": "pending" },
  "after": { "status": "approved" },
  "ip": "203.0.113.4",
  "user_agent": "...",
  "request_id": "req_...",
  "prev_hash": "...",
  "hash": "...",
  "created_at": "2027-01-21T11:02:00Z"
}
```

**POST `/api-keys`** *(proposed)*
```json
// Request
{ "name": "kiosk-hq", "scopes": ["attendance.write"], "expires_at": "2027-12-31T00:00:00Z" }
// 201 — full key shown once only
{ "id": "key_...", "key": "eo_live_...", "key_prefix": "eo_live_ab12" }
```

---

## 10. Webhooks

**Events:** `employee.created`, `employee.updated`, `employee.exited`, `leave.requested`, `leave.approved`, `leave.rejected`, `leave.cancelled`, `attendance.regularization_requested`, `document.submitted`, `document.verified`, `document.expiring`, `workflow.started`, `workflow.completed`, `task.overdue`, `policy.published`.

**Delivery**
- Signed with `X-EmployeeOps-Signature` (HMAC-SHA256 of the raw body using the endpoint secret).
- Exponential-backoff retries on non-2xx; `failure_count` tracked on the endpoint.

**Payload** *(proposed)*
```json
{
  "id": "evt_...",
  "type": "leave.approved",
  "org_id": "org_...",
  "created_at": "2027-01-21T11:02:00Z",
  "data": { "leave_request_id": "lr_...", "employee_id": "emp_..." }
}
```

---

## 11. MCP Contracts

**Server:** `employeeops-mcp` (MCP TypeScript SDK). **Transports:** Streamable HTTP (OAuth 2.1 / bearer) and stdio (API key, local dev). The server is a thin layer over the REST API and never accesses the database directly.

### 11.1 Identity
- Each session is bound to a user token (acts as that employee) or a service principal.
- Permissions are resolved per call by the REST API; the MCP layer only filters which tools are listed.
- Audit entries record `actor_type = mcp`, client name, and session ID.

### 11.2 Read Tools (no confirmation)

| Tool | Inputs | Returns | Backing endpoint |
|------|--------|---------|------------------|
| `get_my_profile` | — | Own profile | `GET /auth/me` |
| `search_employees` | `query`, `department`, `status`, `limit` | Matching employees (role-filtered) | `GET /employees` |
| `get_employee` | `employee_id` | Profile (role-filtered) | `GET /employees/{id}` |
| `get_org_chart` | `root_employee_id`, `depth` | Reporting tree | `GET /org-chart` |
| `get_leave_balance` | `employee_id?` | Balances per type | `GET /employees/{id}/leave-balances` |
| `list_leave_requests` | `employee_id?`, `status`, `from`, `to` | Requests with approval status | `GET /leave-requests` |
| `preview_leave_request` | `leave_type`, `start_date`, `end_date`, `half_day_options` | Days, balance after, approvers, warnings | `POST /leave-requests/preview` |
| `get_team_calendar` | `team_id?`, `from`, `to` | Who is out and when | `GET /leave-calendar` |
| `get_attendance_status` | `employee_id?`, `date` | Day status and events | `GET /attendance/days` |
| `get_attendance_summary` | `employee_id?`, `month` | Monthly aggregates | `GET /attendance/summary` |
| `list_my_tasks` | `status` | Tasks assigned to caller | `GET /tasks` |
| `get_onboarding_progress` | `employee_id` | Workflow progress and blockers | `GET /workflows` |
| `list_pending_approvals` | — | Caller's approval inbox | `GET /approvals` |
| `get_document_gaps` | `employee_id` | Missing, rejected, expiring documents | `GET /employees/{id}/document-gaps` |
| `list_policies` | `status` | Published policies and acknowledgement state | `GET /policies` |
| `get_report` | `report_key`, `filters` | Report data (HR roles only) | `GET /reports/{report_key}` |
| `search_audit_log` | `filters` | Audit entries (Auditor/Admin only) | `GET /audit-logs` |

### 11.3 Write Tools (confirmation required)

| Tool | Inputs | Effect | Backing endpoint |
|------|--------|--------|------------------|
| `submit_leave_request` | `leave_type`, dates, `reason`, `confirm` | Creates request, starts approval | `POST /leave-requests` |
| `withdraw_leave_request` | `request_id`, `confirm` | Withdraws pending request | `POST /leave-requests/{id}/withdraw` |
| `check_in` / `check_out` | `work_mode`, `confirm` | Records attendance event | `POST /attendance/check-in` · `/check-out` |
| `submit_regularization` | `date`, times, `reason`, `confirm` | Creates correction request | `POST /attendance/regularizations` |
| `approve_request` | `approval_id`, `comment`, `confirm` | Approves (approver only) | `POST /approvals/{id}/approve` |
| `reject_request` | `approval_id`, `comment`, `confirm` | Rejects (comment required) | `POST /approvals/{id}/reject` |
| `complete_task` | `task_id`, `response`, `confirm` | Completes workflow task | `POST /tasks/{id}/complete` |
| `acknowledge_policy` | `policy_id`, `typed_name`, `confirm` | Records acknowledgement | `POST /policies/{id}/acknowledge` |
| `create_employee` | profile fields, `confirm` | HR Admin only; starts onboarding | `POST /employees` |
| `start_offboarding` | `employee_id`, `exit_date`, `reason`, `confirm` | HR Admin only | `POST /employees/{id}/offboard` |

**Not exposed via MCP in v1:** bulk or destructive operations (deactivating employees, adjusting balances, deleting documents).

### 11.4 Confirmation Pattern

1. **Dry-run:** call with `confirm=false`. The server returns a summary and a `confirmation_token`.
2. **Human review:** the assistant shows the summary to the human and waits for agreement.
3. **Execute:** call again with `confirm=true` and the token.

```json
// Step 1 — approve_request { approval_id: "apr_...", confirm: false }
{
  "dry_run": true,
  "summary": {
    "action": "Approve leave request",
    "employee": "Riya Sharma",
    "dates": "2027-02-10 to 2027-02-12 (3 days)",
    "balance_after": 9,
    "notifies": ["Riya Sharma"]
  },
  "confirmation_token": "ct_...",
  "expires_in": 300
}

// Step 3 — approve_request { approval_id: "apr_...", confirm: true, confirmation_token: "ct_..." }
{ "status": "approved", "approval_id": "apr_..." }
```

**Token rules:** single-use · expires in 5 minutes · bound to the exact parameters (any change invalidates it).

### 11.5 Resources (read-only)
- `employeeops://me/profile`
- `employeeops://me/leave-balances`
- `employeeops://policies/{policy_id}`
- `employeeops://org/holiday-calendar/{location_id}`
- `employeeops://org/leave-policy/{policy_id}`
- `employeeops://workflows/{workflow_id}`

### 11.6 Prompts
- `plan_leave`: asks for dates and type, calls `preview_leave_request`, summarizes impact.
- `manager_daily_digest`: pending approvals, team availability today, overdue onboarding tasks.
- `new_hire_checklist`: remaining onboarding steps in plain language.
- `hr_weekly_summary`: headcount changes, open approvals, missing and expiring documents.

### 11.7 Safety Contract
- **Least privilege:** the tool list is generated from the caller's permissions; Org Admin can disable any tool.
- **Data minimization:** responses omit fields the caller cannot see; `hr_only` documents and sensitive fields (DOB, personal contact, ID numbers) are never returned to non-HR callers.
- **Prompt-injection hygiene:** free-text fields (reasons, comments, task responses) are returned inside clearly marked data blocks and never treated as instructions; tool outputs contain no executable directives.
- **Rate limits:** per-session and per-tool; stricter on write tools.
- **Observability:** every call logged with tool, masked parameters, latency, and outcome.
- **Kill switch:** Org Admin can revoke all MCP sessions instantly.
