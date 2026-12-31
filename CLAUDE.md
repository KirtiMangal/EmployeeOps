# CLAUDE.md — EmployeeOps

Guidance for AI coding agents working in this repository. Read this first, then the docs in `/docs`.

## Source-of-Truth Docs

| File | Use it for |
|------|-----------|
| `docs/idea.md` | Vision, problem, differentiators |
| `docs/prd.md` | Requirements, business rules, state machines, NFRs |
| `docs/roadmap.md` | Milestones M0–M5, exit criteria, MVP cut |
| `docs/api_contracts.md` | REST and MCP contracts |

## Tech Stack

- **Frontend:** React (Vite) + TypeScript, TanStack Query, role-aware routing, WCAG 2.1 AA (`apps/web`)
- **Backend:** Node.js + Fastify + TypeScript, modular monolith (`apps/api`)
- **Database:** PostgreSQL (`drizzle-orm/node-postgres` for PostgreSQL, `drizzle-orm/pglite` for zero-dependency embedded Postgres in dev/test)
- **Shared:** Zod schemas, TypeScript types, granular permission constants, error codes (`packages/shared`)
- **MCP:** `employeeops-mcp` (`apps/mcp`, planned for M4)

## Non-Negotiable Invariants

1. **Tenant isolation:** Every entity has `org_id`. Query via `scopedWhere` in `apps/api/src/common/tenant.ts`; cross-tenant access returns `404`.
2. **Append-only ledger:** Leave balances are derived from `LeaveBalanceLedger` entries (never mutable counters).
3. **Atomic approval:** Approving leave and writing the ledger deduction happen in the same DB transaction.
4. **Audit everything:** Every write appends to `audit_logs` via `recordAudit` with SHA-256 hash chaining (`prev_hash` → `hash`). Never edit or delete audit rows.
5. **Soft delete only** via `deleted_at`.
6. **Documents are never overwritten** (versioned via `DocumentVersion`).
7. **`hr_only` documents and HR-only fields never reach non-HR callers** across REST, MCP, notifications, webhooks, or exports.
8. **Self-approval is blocked.**
9. **Managers only see and act on their reporting subtree.** HR Admin sees the whole org.
10. **No guessing attendance.** Missing punches are flagged, never inferred.
11. **Central field-level visibility** (`serializeEmployee` in `apps/api/src/modules/employees/visibility.ts`).
12. **Changes to `manager_id`, `status`, `leave_policy_id`, or `exit_date`** write an audit record and re-evaluate pending approvals.

## Verified Commands

```bash
# Install dependencies
npm install

# Build shared package (required before typecheck/build of dependents)
npm run build --workspace=@employeeops/shared

# Dev servers
npm run dev:api
npm run dev:web

# Seed sample Acme Corp tenant (admin@acme.com / AdminPassword!2027)
npm run seed --workspace=@employeeops/api

# Verification
npm run typecheck
npm run lint
npm test
npm run build
```
