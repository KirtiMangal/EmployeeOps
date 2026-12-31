# EmployeeOps — Roadmap

**Total duration:** 14 weeks across six milestones (M0–M5). A reduced **MVP cut** is defined below if time is tight.

## Timeline at a Glance

| Phase | Weeks | Duration | Theme |
|-------|-------|----------|-------|
| M0 — Foundation | 1–2 | 2 wks | Platform skeleton |
| M1 — Leave and Approvals | 3–5 | 3 wks | Core value |
| M2 — Documents and Onboarding | 6–8 | 3 wks | Lifecycle workflows |
| M3 — Attendance | 9–10 | 2 wks | Daily operations |
| M4 — MCP and Integrations | 11–12 | 2 wks | AI and automation |
| M5 — Reports, Hardening, Launch | 13–14 | 2 wks | Production readiness |

---

## M0 — Foundation (2 weeks)

**Goal:** A secure, multi-tenant base every other module builds on.

**Deliverables**
- [ ] Multi-tenant auth: email/password, TOTP MFA, JWT + rotating refresh tokens
- [ ] RBAC with granular permission strings and custom roles
- [ ] Org structure: departments, teams, locations, job titles
- [ ] Employee CRUD with soft delete and field-level visibility
- [ ] Org chart with cycle rejection
- [ ] Append-only, hash-chained audit log
- [ ] Data-access layer enforcing `org_id` scoping
- [ ] CI/CD pipeline (lint, test, build, scan), Docker, docker-compose
- [ ] OpenAPI 3.1 skeleton, error envelope, pagination, idempotency, ETag conventions
- [ ] Structured logging with `request_id`

**Exit criteria**
- Cross-tenant access tests pass.
- Every write produces an audit record; hash-chain verification works.
- Staging environment deployed.

---

## M1 — Leave and Approvals (3 weeks)

**Goal:** End-to-end leave flow with a reusable approval engine.

**Deliverables**
- [ ] Leave types, policies, policy assignment
- [ ] Holiday calendars and per-location weekends
- [ ] Append-only balance ledger and balance derivation
- [ ] Accrual scheduler (monthly/quarterly/upfront), carry-forward and expiry
- [ ] Day-count engine (weekends, holidays, half-day, hourly)
- [ ] Leave requests: preview, submit, withdraw, cancel
- [ ] Approval engine: chains, steps, modes, approve/reject/request-changes/delegate/withdraw
- [ ] SLA escalation (hourly job), delegation, auto-approve rules, self-approval block
- [ ] Team calendar and conflict warnings
- [ ] Notifications: in-app and email, user preferences
- [ ] Employee and manager UI for leave and approvals inbox

**Exit criteria**
- Unit tests cover balance math, day counting, and approval routing.
- Balance reserve → finalize → restore flows verified, with ledger deduction in the same transaction as approval.
- Overlap and negative-balance rules enforced.

---

## M2 — Documents and Onboarding (3 weeks)

**Goal:** Document vault and template-driven onboarding/offboarding.

**Deliverables**
- [ ] Pre-signed upload, virus scan, type/size limits
- [ ] Document vault with versioning and visibility rules (`hr_only` enforced everywhere)
- [ ] Document requirements, verification/rejection, gap detection
- [ ] Expiry tracking and reminders
- [ ] Policy documents, publishing, e-acknowledgement (typed name + timestamp + IP + hash)
- [ ] Workflow templates, instances, and tasks (all five task types)
- [ ] Auto-transition to `active` when blocking tasks complete
- [ ] Overdue reminders and escalation (manager, then HR)
- [ ] Offboarding checklist and exit handling
- [ ] CSV employee import with dry-run

**Exit criteria**
- Full onboarding flow (Flow B) passes end to end.
- `hr_only` documents never leak through API, UI, or notifications.
- Previous document versions remain readable by HR.

---

## M3 — Attendance (2 weeks)

**Goal:** Daily presence tracking with correction workflow.

**Deliverables**
- [ ] Check-in/out via web and API with work modes and optional geo
- [ ] Shift definitions with grace minutes
- [ ] Daily computation job and missing-punch flagging
- [ ] Regularization requests wired to the approval engine
- [ ] Monthly summaries per employee/team with CSV export
- [ ] Late/early flags

**Exit criteria**
- Flow C (attendance correction) passes end to end.
- Computed statuses correct across leave, holiday, and weekend interplay.

---

## M4 — MCP and Integrations (2 weeks)

**Goal:** Safe AI and automation access.

**Deliverables**
- [ ] `employeeops-mcp` server (TypeScript SDK): Streamable HTTP and stdio
- [ ] Read tools first, then write tools with confirmation-token flow
- [ ] MCP resources and prompts (`plan_leave`, `manager_daily_digest`, `new_hire_checklist`, `hr_weekly_summary`)
- [ ] Permission-filtered tool listing, data minimization, prompt-injection-safe output blocks
- [ ] Per-session/per-tool rate limits; call observability
- [ ] Org Admin console: enable/disable tools, revoke all sessions (kill switch)
- [ ] API keys with scopes, expiry, last-used tracking
- [ ] Webhooks with HMAC signatures and backoff retry

**Exit criteria**
- Tests cover confirmation flow, token expiry/reuse/parameter binding, and permission denial.
- 100% of MCP write actions require confirmation.
- Audit entries record `actor_type = mcp` with client and session ID.

---

## M5 — Reports, Hardening, Launch (2 weeks)

**Goal:** Production-ready release.

**Deliverables**
- [ ] Reports: headcount, leave utilization, leave liability, attendance summary, onboarding time, approval turnaround, missing documents
- [ ] CSV export and scheduled email reports
- [ ] Security review against OWASP ASVS L2
- [ ] Load tests against performance targets
- [ ] Accessibility pass (WCAG 2.1 AA)
- [ ] Backup/restore drill (RPO 15 min, RTO 1 hour)
- [ ] Documentation: OpenAPI reference, MCP tool catalog, admin guide, runbooks
- [ ] Production rollout with zero-downtime deploy

**Exit criteria**
- p95 latency: reads < 300 ms, writes < 600 ms; directory search < 500 ms at 5,000 employees.
- Nightly audit-chain verification green.
- Launch checklist signed off.

---

## MVP Cut (if time is tight)

Ship **M0 + M1 + onboarding subset of M2 + read-only MCP tools**.

| Included | Deferred to v1.1 |
|----------|------------------|
| Foundation, auth, RBAC, audit | Attendance (M3) |
| Leave, balances, approvals, notifications | Document generation from templates |
| Onboarding workflows and required-document tracking | MCP write tools |
| Read-only MCP tools | SSO (OIDC/SAML), Slack/Teams via webhook |

---

## Dependencies

```
M0 ──► M1 ──► M2 ──► M3
        │      │
        └──────┴────► M4 ──► M5
```

- The approval engine (M1) is reused by attendance regularization (M3), document verification (M2), and MCP write tools (M4).
- MCP (M4) depends on stable REST contracts from M1–M3.
- Reports (M5) depend on data from all prior modules.

## Cross-Cutting Work (every milestone)

- Unit and contract tests for new rules and endpoints
- Audit coverage for every write
- OpenAPI updates alongside code
- Accessibility and i18n in every UI
- Security review of new endpoints, including tenant isolation tests

---

## Post-v1 Backlog

**v1.1:** SSO (OIDC/SAML), Slack/Teams via webhook, document generation (if deferred), attendance (if deferred)

**Later:** Payroll/benefits connectors, SCIM, qualified e-signature, biometric/geo-fenced attendance, shift rostering and overtime, embedded in-app AI assistant, links to Hiring and Case Management products

---

## Key Risks to Schedule

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Leave policy complexity | M1 overrun | Keep policies data-driven; ship region templates later |
| DB choice undecided | M0 delay | Decide MongoDB vs. PostgreSQL before M0 starts |
| MCP confirmation flow edge cases | M4 overrun | Build and test the token flow on one write tool first, then replicate |
| Scope creep (payroll/recruiting) | All | Hold to documented non-goals |
