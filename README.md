# Blanket Run

Blanket Run coordinates essential supplies between requesting organisations, providers and volunteers. This repository contains a TypeScript/Express backend and a Next.js frontend. The frontend only exposes workflows currently supported by the backend; it does not simulate request edits, exception resolution, inventory adjustments, invitation acceptance or other missing API operations.

## Prerequisites

- Node.js 22 or newer
- npm
- Docker Desktop with Compose

## Local startup (PowerShell)

Start persistent DynamoDB Local from the repository root:

```powershell
docker compose up -d
```

In one terminal, initialize and seed the backend, then start Express:

```powershell
cd backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm ci
npm run db:init
npm run db:seed
npm run dev
```

In a second terminal, start Next.js:

```powershell
cd frontend
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm ci
npm run dev
```

Open the frontend at `http://localhost:5173`. The backend API runs at `http://localhost:3000/api/v1`; health/readiness are `/health` and `/ready`, OpenAPI is `/api/openapi.json`, and Swagger is `/api/docs`.

Local seeded accounts use password `BlanketRunDemo2026!`:

| Role | Email |
|---|---|
| Requesting organisation | `demo-a-1@example.test` |
| Provider organisation | `demo-b-1@example.test` |
| Volunteer | `volunteer1@example.test` |
| Delivery coordinator | `coordinator@example.test` |
| Platform administrator | `admin@example.test` |

These are development fixtures only. See [backend setup](backend/README.md) and [frontend setup](frontend/README.md).

New registrations can sign in immediately; email verification is disabled in this MVP. `EMAIL_MODE=console` remains available for local outbox messages such as password resets. Configure SES to deliver those messages by email.

## Architecture and integration

- `backend/` is an Express modular monolith using DynamoDB (DynamoDB Local in development), cookie JWT auth, CSRF, idempotency headers, and an in-process outbox/reservation worker.
- `frontend/` uses Next App Router, React, TypeScript, Tailwind v4, Base UI/shadcn-style primitives, TanStack Query, Zustand, RHF/Zod, Axios, React Flow and Leaflet.
- The browser uses HTTP-only cookies and never persists access or refresh credentials. Mutations send the readable CSRF cookie in `X-CSRF-Token` and an idempotency key.
- Local frontend origin is port 5173, allowed by the backend's example `CORS_ORIGINS`. The API is port 3000, not 5000.
- DynamoDB Local persists to a named Docker volume. SES is disabled locally by default (`EMAIL_MODE=console`); see [backend SES setup](backend/README.md#configuration-and-aws) for AWS configuration.

The backend API contract is [backend/FRONTEND_CONTRACT.md](backend/FRONTEND_CONTRACT.md), with the machine-readable document at [backend/openapi.json](backend/openapi.json). Some workflows requested in the product brief are not yet implemented by the backend. The UI marks them unavailable instead of returning fake success.

## Development and checks

Backend:

```powershell
cd backend
npm run dev
npm run typecheck
npm run lint
npm run build
npm test
npm run test:integration
```

Frontend:

```powershell
cd frontend
npm run dev
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
```

The integration and browser workflow tests use DynamoDB Local and the seeded development accounts. Do not point `db:reset` at an AWS or production environment.

## Production build

Configure production JWT secrets, explicit `CORS_ORIGINS`, AWS region and standard AWS credentials for DynamoDB/SES. Set `EMAIL_MODE=ses` only after verifying the SES sender identity and account sending access. Then build the backend and frontend independently with `npm run build` from each directory. Deployment, policy/legal copy, and the backend workflows listed in the contract's implementation boundaries require review before live use.
