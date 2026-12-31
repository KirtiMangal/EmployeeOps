# EmployeeOps

EmployeeOps is a multi-tenant HR operations starter built with React 19, TypeScript, Vite, Fastify, PostgreSQL, and Drizzle ORM. It includes JWT access tokens with rotating refresh tokens, role and permission checks, employee visibility scoping, organization structure, employee records, and hash-chained audit logs.

## Local setup

Requirements: Node.js 22 or later and npm. Copy `.env.example` to `.env` and set secrets before using a shared or production environment. The default local database URL uses the embedded PGlite database; set `DATABASE_URL` to a PostgreSQL connection string to use PostgreSQL.

```sh
npm install
npm run dev:api
```

In another terminal:

```sh
npm run dev:web
```

The web app runs at `http://localhost:5173`; the API runs at `http://localhost:3001`. Vite proxies `/api` to the API. The API provides `/api/v1/health`, `/api/v1/ready`, and `/api/v1/openapi.json`.

To provision the development demo organization and its accounts, stop the API if it is running, then run the seed command with the same `DATABASE_URL` used by the API:

```sh
npm run seed --workspace=@employeeops/api
```

The seed script creates organization `acme` and these **development-only** accounts (the organization slug can be left blank when the email is unique). Start the API and web app again after seeding:

| Account | Email | Password |
| --- | --- | --- |
| Organization admin | `admin@acme.com` | `AdminPassword!2027` |
| HR admin | `hr@acme.com` | `EmployeePass!2027` |
| Manager | `manager@acme.com` | `EmployeePass!2027` |
| Employee | `riya@acme.com` | `EmployeePass!2027` |

These credentials are embedded only in the development seed script. Do not use them in production. The seed currently creates a small sample organization and employee records; it does not seed leave, attendance, or workflow data because those modules are not part of the supplied repository.

## Dashboards and access

After authentication, `/` opens the highest-scope dashboard permitted for the signed-in account. The shared application supports direct routes at `/hr`, `/manager`, and `/employee`. A dashboard switcher appears only when the API permissions for the account allow more than one dashboard. Dashboard route checks are a frontend navigation guard; employee APIs also enforce authentication, tenant scope, role permissions, and employee visibility on the server.

The current HR navigation includes the employee directory, organization chart, organization structure, audit log (when permitted), and access/security settings. Manager and employee pages use the same components and server APIs with the account’s permitted data scope.

## Environment variables

See `.env.example` for the complete list. Important settings:

- `DATABASE_URL`: PostgreSQL URL, or `pglite://memory` / `pglite://./data/employeeops` for local PGlite.
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`: token signing secrets. Replace the development defaults outside local development.
- `MFA_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_KEY`: 64-character hex keys for encrypted MFA and employee fields.
- `CORS_ORIGIN`: comma-separated allowed browser origins.
- `PORT`, `LOG_LEVEL`, `NODE_ENV`: API runtime settings.
- `REDIS_URL`: optional; current local rate limiting and idempotency fallback works in memory.

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

## Current scope and known gaps

This archive is the M0 platform foundation. Existing APIs cover authentication, organization structure, scoped employee CRUD, employee reporting relationships, audit access, and administration. The dashboard routes and role-aware navigation share that foundation.

The current implementation includes a first leave workflow: organization leave types, calendar-year allowance balances, weekday request day counting, overlap checks, pending/approved/rejected/withdrawn states, manager and HR approvals, rejection reasons, an append-only deduction ledger, audit records, and a shared leave UI. The development seed includes annual and sick leave types, a pending request, an approved request, and the matching deduction.

Attendance supports organization-timezone work dates, explicit check-in/check-out, duplicate-punch protection, elapsed work minutes after check-out, scoped attendance history, and audit records. Missing punches remain missing. The development seed includes one completed attendance day.

Organization Admins also have a dedicated **User & Access** page at `/admin/users`. It creates HR, Manager, and Employee login accounts with an initial password, can link an account to a matching employee work email, updates role assignments, and activates or disables accounts. Account writes are restricted to the `org_admin` role in the API. Passwords use the existing Argon2id authentication service, and role changes are read from the current database user record on each authenticated request.

The leave workflow currently uses each organization’s configured workweek and calendar-year allowances. Public holiday calendars, half-day/hourly leave, accrual and carry-forward rules, balance-adjustment UI, cancellation of approved leave, and email notifications are not implemented yet. Pending and approved overlap checks apply across a request’s selected dates; requests spanning calendar years must be submitted separately. Attendance shift schedules, late/early flags, correction requests, and export are not implemented yet.

Attendance, employee-document uploads and verification, onboarding/offboarding workflows, notifications, announcements, feedback, analytics, and the permission-aware HR assistant remain unimplemented. Their modules and business rules need to be added before the related dashboard counts or actions can be shown as live features. No historical analytics are fabricated.
