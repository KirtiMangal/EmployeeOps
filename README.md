# EmployeeOps – HR Operations Platform

## 🚀 Live Demo

- Frontend: https://employee-ops-eight.vercel.app
- Backend API: https://employeeops-api.onrender.com
- Health Check: https://employeeops-api.onrender.com/api/v1/health

> EmployeeOps is a multi-tenant HR operations platform featuring authentication, role-based access control, employee management, attendance, leave workflows, and HR operations.

EmployeeOps is a modern HR operations platform designed to streamline employee management, leave management, attendance tracking, approvals, document management, notifications, and employee workflows.

The platform focuses on simplifying day-to-day HR operations through a centralized system with role-based access control, organization-level data isolation, and structured approval workflows.

## Key Features

### 1. Authentication & Access Control
- Secure user authentication.
- Role-based access control (RBAC).
- Organization-level tenant isolation.
- Employee and user management.
- Protected API endpoints.

### 2. Employee Management
- Centralized employee records.
- Employee profiles and organizational information.
- Department, team, location and job-title management.

### 3. Leave Management
- Leave types and leave policies.
- Leave application and approval workflows.
- Leave balance tracking.
- Leave ledger for recording balance changes.
- Policy-based leave accrual.

### 4. Attendance Management
- Employee attendance records.
- Check-in and check-out tracking.
- Attendance regularization requests.
- Attendance approval workflows.

### 5. Approval Management
- Configurable approval chains.
- Multi-step approvals.
- Approval delegation.
- Request tracking and status management.

### 6. Document Management
- Employee document uploads.
- Document version management.
- Document verification.
- Document templates and requirements.
- Policy documents and acknowledgement tracking.

### 7. Notifications & Webhooks
- In-app notifications.
- Notification preferences.
- Event-based webhook integrations.
- Webhook delivery tracking and signatures.

### 8. Workflow Management
- Configurable workflow templates.
- Workflow instance creation.
- Task assignment and tracking.
- Task dependencies.
- Workflow progress tracking.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Fastify, TypeScript |
| Database | PostgreSQL / PGlite |
| ORM | Drizzle ORM |
| Validation | Zod |
| Build | TypeScript, Vite |
| Testing | Project-configured test framework |
| Version Control | Git and GitHub |

## Project Architecture

EmployeeOps uses a monorepo structure.

```text
EmployeeOps/
│
├── apps/
│   ├── api/
│   │   └── src/
│   │       ├── db/
│   │       ├── modules/
│   │       ├── common/
│   │       ├── openapi/
│   │       └── server.ts
│   │
│   └── web/
│       └── src/
│
├── packages/
│   └── shared/
│       └── src/
│
├── package.json
└── README.md
```

- **apps/api:** Backend API and business logic.
- **apps/web:** Frontend application.
- **packages/shared:** Shared schemas, permissions, validation and common utilities.

## Getting Started

### Prerequisites

- Node.js
- npm
- Git

### Installation

Clone the repository:

```bash
git clone https://github.com/KirtiMangal/EmployeeOps.git
cd EmployeeOps
```

Install dependencies:

```bash
npm install
```

Configure the environment variables using the project's environment template.

### Run the Backend

```bash
npm run dev:api
```

### Run the Frontend

Open another terminal:

```bash
npm run dev:web
```

Open the local frontend URL displayed by Vite.

## Build and Testing

Build all workspaces:

```bash
npm run build
```

Run tests:

```bash
npm test
```

Run TypeScript checks:

```bash
npm run typecheck
```

Run lint:

```bash
npm run lint
```

## API Health Check

The API exposes a health endpoint:

```http
GET /api/v1/health
```

Example response:

```json
{
  "status": "ok",
  "service": "employeeops-api"
}
```

## Security and Reliability

EmployeeOps incorporates:
- Role-based permissions.
- Organization-scoped data access.
- Structured request validation.
- Audit logging.
- Secure document access controls.
- Webhook signature verification.
- Leave balance ledger tracking.

## Deployment

The backend is intended for deployment as a Node.js web service, with the frontend deployed separately or served through an appropriate hosting configuration.

Deployment configuration, environment variables, database migrations and production credentials should be configured for the target hosting environment.

## Future Improvements

- Enhanced HR analytics and reporting.
- Additional workflow automation.
- Expanded integrations with external HR systems.
- Improved employee self-service capabilities.

## Author

**Kirti Mangal**

B.E. Computer Science and Engineering  
Chitkara University

GitHub: https://github.com/KirtiMangal

---

*EmployeeOps – Simplifying HR operations through a centralized and structured platform.*
