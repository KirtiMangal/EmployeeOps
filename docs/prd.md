# EmployeeOps — Product Requirements Document (PRD)

**Version:** 1.0 · **Scope:** Employee Operations (onboarding, leave, attendance, documents, approvals) with REST API and MCP integration

---

## 1. Overview

### 1.1 Purpose
Define the functional and non-functional requirements for EmployeeOps v1, a multi-tenant HR operations platform covering the employee lifecycle between offer and exit, excluding payroll.

### 1.2 Goals
- G1. Ship a complete, usable product for companies of 20–2,000 employees.
- G2. Every user-facing action is available via API; every API read and safe write is available via MCP.
- G3. Every request has a status, an owner, and a history.
- G4. Multi-tenant from day one with strict data isolation.

### 1.3 Non-Goals (v1)
Payroll/tax/benefits/payslips · Recruiting/ATS · Performance reviews and compensation planning · Native mobile apps (responsive web only) · Biometric/hardware attendance integration (API hooks only).

---

## 2. Users and Roles

| Role | Description | Primary needs |
|------|-------------|---------------|
| Employee | Any staff member | View profile/balances, request leave, check in/out, sign/upload documents, track requests |
| Manager | Has direct reports | Approve leave and corrections, view team calendar, complete manager onboarding tasks |
| HR Admin | Runs HR operations | Manage employees, policies, templates, documents, all approvals, reports |
| Org Admin | Owns the tenant | Everything HR Admin has, plus roles, integrations, API keys, MCP config, audit export |
| Auditor | Compliance / external (read-only) | Read audit logs and reports; no writes |
| Service Principal | API key or MCP client | Scoped, non-human access with explicit permission scopes |

### 2.1 Permission Matrix

| Capability | Employee | Manager | HR Admin | Org Admin | Auditor |
|------------|:--:|:--:|:--:|:--:|:--:|
| View own profile, balances, documents | ✔ | ✔ | ✔ | ✔ | — |
| View team profiles (limited fields) | — | ✔ | ✔ | ✔ | ✔ |
| View all profiles (full fields) | — | — | ✔ | ✔ | ✔ |
| Create/update employees | — | — | ✔ | ✔ | — |
| Submit leave / attendance / regularization | ✔ | ✔ | ✔ | ✔ | — |
| Approve for direct reports | — | ✔ | ✔ | ✔ | — |
| Approve any request | — | — | ✔ | ✔ | — |
| Manage policies, types, calendars, shifts | — | — | ✔ | ✔ | — |
| Manage workflow and document templates | — | — | ✔ | ✔ | — |
| Verify/reject documents | — | — | ✔ | ✔ | — |
| View reports | — | team only | ✔ | ✔ | ✔ |
| Manage roles, API keys, webhooks, MCP | — | — | — | ✔ | — |
| Read audit log | — | — | limited | ✔ | ✔ |

Permissions are stored as granular strings (e.g., `leave.request.create`, `leave.request.approve.team`, `document.verify`) so custom roles can be composed.

---

## 3. Functional Requirements

Priority key: **P0** = MVP, **P1** = v1 required, **P2** = v1.1.

### 3.1 Organization and Employee Directory

| ID | Requirement | Pri |
|----|-------------|-----|
| ORG-1 | Create, update, deactivate employees (soft delete only) | P0 |
| ORG-2 | Org structure: departments, teams, locations, job titles, reporting lines | P0 |
| ORG-3 | Employee statuses: `invited`, `onboarding`, `active`, `on_leave`, `offboarding`, `exited` | P0 |
| ORG-4 | Search/filter by name, department, manager, location, status | P0 |
| ORG-5 | Org chart derived from `manager_id`; cycles rejected | P0 |
| ORG-6 | Bulk CSV import with validation report and dry-run mode | P1 |
| ORG-7 | Field-level visibility (e.g., personal phone HR-only) | P0 |

### 3.2 Onboarding and Offboarding Workflows

| ID | Requirement | Pri |
|----|-------------|-----|
| WF-1 | Templates define ordered tasks with owner type (HR/manager/IT/employee), relative due date, and blocking flag | P0 |
| WF-2 | Instances generated on employee creation (onboarding) or exit initiation (offboarding) | P0 |
| WF-3 | Task types: `form`, `document_upload`, `document_acknowledge`, `checklist`, `manual` | P0 |
| WF-4 | Reminders and overdue escalation to manager, then HR | P1 |
| WF-5 | Employee moves to `active` automatically when all blocking onboarding tasks are done | P0 |
| WF-6 | Offboarding: exit date, asset return, access revocation, final documents, exit interview scheduling | P1 |

### 3.3 Leave Management

| ID | Requirement | Pri |
|----|-------------|-----|
| LV-1 | Leave types: annual, sick, casual, maternity/paternity, unpaid, compensatory, custom | P0 |
| LV-2 | Policies per employee group: quota, accrual (upfront/monthly/quarterly), carry-forward cap and expiry, negative balance, min/max days, notice period, document rules | P0 |
| LV-3 | Holiday calendars per location; configurable weekends per location | P0 |
| LV-4 | Request flow: submit → validate → approval chain → deduct on final approval | P0 |
| LV-5 | Half-day and hourly leave; overlap prevention | P0 |
| LV-6 | Cancel approved leave (restores balance; re-approval if already started) | P1 |
| LV-7 | Team calendar with manager conflict warnings (more than N out) | P1 |
| LV-8 | Append-only balance ledger (accrual, deduction, adjustment, carry-forward, expiry, restore) | P0 |
| LV-9 | Preview endpoint: computed days, balance after, approvers, warnings | P0 |

### 3.4 Attendance

| ID | Requirement | Pri |
|----|-------------|-----|
| AT-1 | Check-in/out via web, API, or MCP (service principals for kiosks) | P1 |
| AT-2 | Work modes: `office`, `remote`, `field`, `half_day` | P1 |
| AT-3 | Shift definitions (start, end, grace, working days) | P1 |
| AT-4 | Daily record computed from events: present, absent, late, half_day, on_leave, holiday, weekend | P1 |
| AT-5 | Regularization requests with manager approval | P1 |
| AT-6 | Monthly summary per employee/team; CSV export | P1 |
| AT-7 | Late/early flagging; no automatic salary impact | P1 |

### 3.5 Document Management

| ID | Requirement | Pri |
|----|-------------|-----|
| DOC-1 | Per-employee vault: identity, contract, tax, education, certification, policy acknowledgement, exit | P0 |
| DOC-2 | Required document sets per employee type; track missing/submitted/verified/rejected/expired | P0 |
| DOC-3 | Versioning: never overwrite; HR can read prior versions | P0 |
| DOC-4 | Expiry tracking with reminders | P1 |
| DOC-5 | Company policies/handbooks published to all or groups with per-employee acknowledgement tracking | P1 |
| DOC-6 | Document generation from templates with merge fields to PDF | P2 |
| DOC-7 | E-acknowledgement and simple e-signature (typed name + timestamp + IP + document hash) | P1 |
| DOC-8 | Virus scan on upload; allowed types and size limits | P0 |

### 3.6 Approval Engine (shared)

| ID | Requirement | Pri |
|----|-------------|-----|
| AP-1 | Request types: `leave`, `attendance_regularization`, `document_verification`, `profile_change`, `onboarding_task` | P0 |
| AP-2 | Chain steps with approver rule (`direct_manager`, `skip_level_manager`, `role:hr_admin`, `specific_user`) and mode (any/all) | P0 |
| AP-3 | Actions: approve, reject (reason required), request_changes, delegate, withdraw | P0 |
| AP-4 | SLA escalation: reminder, then reassign to next level | P1 |
| AP-5 | Delegation for a date range | P1 |
| AP-6 | Configurable auto-approve rules | P1 |
| AP-7 | Self-approval blocked; step moves to next level | P0 |

### 3.7 Notifications

| ID | Requirement | Pri |
|----|-------------|-----|
| NT-1 | Channels: in-app, email, webhook (Slack/Teams via webhook in v1.1) | P0 |
| NT-2 | Events: request submitted/approved/rejected, task assigned/overdue, document expiring, policy published, balance low | P0 |
| NT-3 | User preferences per event/channel; mandatory events cannot be disabled | P1 |

### 3.8 Audit Log and Reports

| ID | Requirement | Pri |
|----|-------------|-----|
| AU-1 | Append-only log: actor, actor_type (user/service/mcp), action, entity, before, after, ip, timestamp, request_id | P0 |
| AU-2 | Hash-chained records; on-demand and nightly verification | P0 |
| RP-1 | Reports: headcount, leave utilization, leave liability, attendance summary, onboarding time, approval turnaround, missing documents | P1 |
| RP-2 | CSV export; scheduled email reports | P1 |

### 3.9 Administration and Integrations

| ID | Requirement | Pri |
|----|-------------|-----|
| AD-1 | Role/permission management with custom roles | P0 |
| AD-2 | API keys with scopes, expiry, last-used tracking | P1 |
| AD-3 | MCP config: enabled tools, per-tool write confirmation, rate limits | P1 |
| AD-4 | Webhooks with HMAC signatures and exponential-backoff retry | P1 |
| AD-5 | Email/password + TOTP MFA (v1); SSO via OIDC/SAML (v1.1) | P0 / P2 |

### 3.10 MCP Integration

| ID | Requirement | Pri |
|----|-------------|-----|
| MCP-1 | `employeeops-mcp` server (TypeScript SDK); Streamable HTTP (OAuth 2.1/bearer) and stdio (API key) | P1 |
| MCP-2 | Thin layer over REST; no direct DB access | P1 |
| MCP-3 | Read tools (no confirmation) and write tools (confirmation flow) | P1 |
| MCP-4 | Confirmation tokens: single-use, 5-minute expiry, bound to exact parameters | P1 |
| MCP-5 | Resources and reusable prompts | P1 |
| MCP-6 | Governance: least-privilege tool listing, data minimization, prompt-injection hygiene, rate limits, call logging, kill switch | P1 |
| MCP-7 | Bulk/destructive operations not exposed in v1 | P1 |

---

## 4. Business Rules

1. Leave days exclude weekends and holidays of the employee's location calendar unless the leave type counts them.
2. No overlap with another pending or approved request for the same employee.
3. Requests exceeding available balance are rejected at submission unless the policy allows negative balance.
4. Approving leave creates the ledger deduction in the same transaction as the status change.
5. Backdated leave beyond the policy window requires an additional HR Admin approval step.
6. Check-out must be after check-in on the same attendance day; missing punches are flagged, not guessed.
7. Managers see and act only on their reporting subtree; HR Admin sees the whole organization.
8. Changes to `manager_id`, `status`, `leave_policy_id`, or `exit_date` write an audit record and re-evaluate pending approvals.
9. Documents with `visibility = hr_only` are never returned to employees through any channel, including MCP.
10. Exited employees retain read-only records for the configured retention period, then are anonymized.

---

## 5. State Machines

- **Leave request:** `draft → pending → (approved | rejected | withdrawn)`; `approved → cancelled` (balance restored). Balance is reserved at `pending`, finalized at `approved`.
- **Approval:** `pending → approved` (all steps pass) `| rejected` (any step rejects) `| changes_requested → pending` (after edits) `| withdrawn`.
- **Employee:** `invited → onboarding → active ⇄ on_leave`; `active → offboarding → exited`. Reversal from `exited` requires an explicit "rehire" action creating a new employment record.
- **Document:** `submitted → verified | rejected → (new version) submitted`; `verified → expired` when `expires_on` passes.
- **Workflow task:** `pending → in_progress → done`; any → `skipped` (HR only); `pending|in_progress → overdue` (system).

---

## 6. Data Model Summary

**Conventions:** every entity has `id`, `org_id`, `created_at`, `updated_at`, `created_by`, `updated_by`; soft-deleted entities have `deleted_at`; all queries are scoped by `org_id`.

| Domain | Entities |
|--------|----------|
| Tenancy & identity | Organization, User |
| Directory | Employee, Department, Team, Location, JobTitle |
| Leave | LeaveType, LeavePolicy, LeaveBalanceLedger (append-only), LeaveRequest, HolidayCalendar, Holiday |
| Attendance | Shift, AttendanceEvent (raw), AttendanceDay (computed), RegularizationRequest |
| Documents | Document, DocumentVersion, DocumentRequirement, PolicyDocument, Acknowledgement, DocumentTemplate |
| Workflows | WorkflowTemplate, WorkflowInstance, WorkflowTask |
| Approvals | ApprovalChain, Approval, Delegation |
| Platform | Notification, NotificationPreference, AuditLog, ApiKey, WebhookEndpoint |

Field-level definitions are in the source product idea document (Section 6).

---

## 7. Non-Functional Requirements

| Area | Requirement |
|------|-------------|
| Security | Argon2id hashing, TOTP MFA, short-lived JWT + rotating refresh tokens, field-level encryption for sensitive fields, TLS everywhere, OWASP ASVS L2 |
| Tenant isolation | Mandatory `org_id` scoping in the data-access layer; automated cross-tenant access tests |
| Privacy | Per-employee export and anonymization; configurable retention; consent records for optional data |
| Performance | p95 reads < 300 ms, writes < 600 ms; directory search < 500 ms at 5,000 employees |
| Availability | 99.9% target; zero-downtime deploys; RPO 15 min, RTO 1 hour |
| Auditability | 100% of writes audited; hash chain verifiable on demand |
| Accessibility | WCAG 2.1 AA |
| i18n | Timezone-aware dates, locale formatting, translatable strings, multi-country holiday calendars |
| Testing | Unit tests on business rules (balance math, day counting, approval routing), API contract tests from OpenAPI, E2E on core flows, MCP tests including confirmation and permission denial |
| Documentation | OpenAPI reference, MCP tool catalog, admin guide, runbooks |

---

## 8. System Architecture

- **Frontend:** React (Vite) + TypeScript, TanStack Query, role-aware routing, accessible components, responsive layout.
- **Backend:** Node.js + Express/Fastify + TypeScript; modular monolith (employees, leave, attendance, documents, workflows, approvals, notifications, audit).
- **Database:** MongoDB (multi-document transactions) or PostgreSQL if relational reporting dominates; compound indexes start with `org_id`.
- **Queue/scheduler:** Redis + BullMQ.
- **File storage:** S3-compatible with pre-signed uploads, server-side encryption, antivirus scanning.
- **MCP server:** separate Node service using the MCP TypeScript SDK; calls REST with the caller's credentials.
- **Observability:** structured JSON logs with `request_id`, Prometheus metrics, OpenTelemetry tracing, error tracking.
- **DevOps:** Docker, docker-compose for local, CI (lint, test, build, scan), IaC, staging/prod, tested backups.

**Scheduled jobs:** accrual and year-end carry-forward/expiry · daily attendance computation · hourly approval SLA checks · daily document-expiry and task-overdue reminders · nightly audit hash-chain verification.

---

## 9. Key User Flows

**A. Leave request** — Preview (days, balance after, approvers, conflicts) → submit (balance reserved, approval starts) → manager approves/rejects → on approval: ledger deduction, calendar update, notification; on rejection: reservation released → escalate after SLA if unactioned.

**B. New-hire onboarding** — HR creates employee → template instantiated → employee completes profile and uploads documents → HR verifies; manager/IT complete tasks → policy acknowledgements collected → all blocking tasks done → status `active`, accrual begins.

**C. Attendance correction** — Daily job flags missing check-out → employee submits regularization → manager approves → day recomputed → audit entry written.

**D. Offboarding** — HR initiates with exit date/reason → checklist generated → pending approvals and future leaves reviewed automatically → on exit date: status `exited`, login disabled, records read-only.

**E. Manager via AI assistant (MCP)** — "What needs my attention today?" → `list_pending_approvals` + `get_team_calendar` → "Approve Riya's leave" → `approve_request` with `confirm=false`, summary shown → human agrees → `confirm=true` with token.

---

## 10. Success Metrics

| Metric | Target |
|--------|--------|
| Median time to complete onboarding | −40% vs. baseline |
| Leave approval turnaround | Median < 8 working hours |
| HR time on manual leave/attendance queries | −50% |
| Employees with complete required docs by day 7 | ≥ 90% |
| Requests initiated via self-service | ≥ 95% |
| API availability | 99.9% |
| MCP write actions with confirmation | 100% |
| Audit coverage of writes | 100% |

---

## 11. Risks and Mitigations

| Risk | Mitigation |
|------|------------|
| Leave rules differ by country/company | Fully data-driven policies; region templates; no legal advice claims |
| Incorrect balances erode trust | Append-only ledger, deterministic recalculation job, preview endpoint, reconciliation report |
| Sensitive data leakage via API or AI | Central field-level filtering, MCP least-privilege listing, no bulk export via MCP, audit of sensitive reads |
| AI agent performs unintended action | Confirmation tokens, scoped service principals, rate limits, kill switch |
| Cross-tenant exposure | Enforced tenant scoping, isolation tests, per-tenant file encryption keys |
| Scope creep into payroll/recruiting | Documented non-goals; extension points (webhooks, API) |
| Low adoption | Fast self-service UX, deep-linked notifications, data importer |

---

## 12. Open Questions

- Database choice: MongoDB vs. PostgreSQL (decide before M0 based on reporting needs).
- Region templates to ship at launch (countries and statutory leave types).
- Default retention period and anonymization rules per jurisdiction.
- Email provider and antivirus scanning provider.
- Final MVP cut if the schedule tightens (see `roadmap.md`).
