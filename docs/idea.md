# EmployeeOps — Product Idea

> **One-line pitch:** The system of record and workflow engine for everything HR does between an offer letter and an exit interview, except payroll.

## 1. What It Is

EmployeeOps is a focused HR operations platform that digitizes the day-to-day lifecycle of an employee: **joining, working, requesting time off, submitting documents, and leaving**.

It replaces spreadsheets, email threads, and paper forms with:

- Structured workflows with a status, an owner, and a history for every request
- Role-based approval chains
- A tamper-evident audit trail

Every capability is exposed through a **versioned REST API** and a **Model Context Protocol (MCP) server**. Humans use the web app, while AI assistants and automation tools read and act on the same data under the same permissions.

## 2. The Problem

HR teams lose time and accuracy to day-to-day operations:

| # | Pain | Our answer | Coverage |
|---|------|-----------|----------|
| 1 | Admin overload (leave, attendance, onboarding paperwork) | Self-service, auto-routed approvals, templated checklists, auto-calculated balances | Solves |
| 2 | Missing or scattered documentation | Central vault, required-document tracking, versioning, e-acknowledgement | Solves |
| 3 | Manual onboarding/offboarding drops steps | Template-driven task workflows with owners, due dates, reminders | Solves |
| 4 | Repeated employee questions ("how many leaves do I have?") | Self-service portal + MCP tools answering from live data | Solves |
| 5 | Approval bottlenecks and unclear status | Configurable chains, SLA escalation, delegation | Solves |
| 6 | Policy inconsistency across teams | Central policies assigned per employee group and enforced by the system | Solves |
| 7 | Weak audit readiness | Immutable, hash-chained audit log with before/after values | Solves |
| 8 | Resistance to new processes | Simple UX, in-app status, notifications | Touches |
| 9 | Remote/hybrid coordination | Attendance modes, timezone-aware calendars, team availability | Touches |
| 10 | Labor law complexity | Configurable policy rules and statutory leave types; no legal advice engine | Touches |
| 11 | Proving HR ROI | Operational metrics (time-to-onboard, approval turnaround, leave utilization) | Touches |

**Explicitly not addressed:** conflict mediation, burnout, delivering bad news, confidential complaints (separate product), recruiting (separate product), payroll and tax computation.

## 3. Who It's For

- **Companies:** 20 to 2,000 employees, multi-tenant from day one.
- **Users:** Employee, Manager, HR Admin, Org Admin, Auditor (read-only), and Service Principals (API keys / MCP clients).

## 4. What Makes It Different

1. **AI-native by design.** The MCP server is a thin layer over the REST API. It never touches the database, so every rule, permission, and audit entry applies automatically.
2. **Safe writes for AI.** Write tools use a dry-run → human confirmation → single-use token pattern.
3. **Trustworthy numbers.** Leave balances are derived from an append-only ledger, never a mutable counter.
4. **Audit-ready.** Every write is logged, and the log is hash-chained and verifiable on demand.
5. **Policy as data.** Leave and attendance rules are configurable per employee group and region, not hard-coded.

## 5. Scope Snapshot

**In scope (v1)**
- Organization and employee directory
- Onboarding and offboarding workflows
- Leave management (types, policies, ledger, calendar)
- Attendance (check events, shifts, regularization)
- Document management (vault, requirements, verification, policies, templates)
- Shared approval engine
- Notifications (in-app, email, webhook)
- Audit log and reports
- Administration: roles, API keys, webhooks, MCP controls

**Out of scope (v1):** payroll, tax, benefits, payslips, recruiting/ATS, performance reviews, compensation planning, native mobile apps, biometric/hardware attendance (API hooks only).

## 6. Core Principles

- **Zero ambiguity:** every request has a status, an owner, and a history.
- **Everything via API:** every user-facing action is available via API; every API read and safe write is available via MCP.
- **Least privilege:** permissions resolved per call; the MCP tool list is filtered by what the caller may do.
- **Soft delete + retention:** exited employees are retained read-only, then anonymized.
- **No guessing:** missing punches are flagged, not inferred.

## 7. Success Looks Like

| Metric | Target |
|--------|--------|
| Median onboarding completion time | −40% vs. baseline |
| Leave approval turnaround | Median < 8 working hours |
| HR time on manual leave/attendance queries | −50% |
| Employees with complete required docs by day 7 | ≥ 90% |
| Requests initiated via self-service | ≥ 95% |
| API availability | 99.9% |
| MCP write actions with confirmation | 100% |
| Audit coverage of writes | 100% |

## 8. Future Directions (Post-v1)

Payroll/benefits connectors, SSO/SCIM, Slack/Teams approvals, qualified e-signature, biometric/geo-fenced attendance, shift rostering and overtime, embedded in-app AI assistant, and links to the Hiring and Case Management products.
