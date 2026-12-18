# Blanket Run backend

TypeScript/Express modular monolith for humanitarian supply allocation. Node.js 22 LTS, DynamoDB via AWS SDK v3, SESv2, Argon2id, JWT cookies, Zod, Pino, Swagger UI and Vitest.

## Run locally (Windows PowerShell)

```powershell
cd ..
docker compose up -d
cd backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm ci
npm run db:init
npm run db:seed
npm run dev
```

API listens on `http://localhost:3000`. Health: `/health`, database readiness: `/ready`, OpenAPI JSON: `/api/openapi.json`, Swagger: `/api/docs`. Demo password for seeded accounts is `BlanketRunDemo2026!`; Entity A admin: `demo-a-1@example.test`, provider admin: `demo-b-1@example.test`, volunteer: `volunteer1@example.test`, coordinator: `coordinator@example.test`, platform admin: `admin@example.test`. These accounts and password are for local development only.

PowerShell DB commands: `npm run db:status`, `npm run db:init`, `npm run db:seed`, `npm run db:reset`. Reset explicitly refuses when `DYNAMODB_MODE=AWS` or `NODE_ENV=production`. Docker uses the official DynamoDB Local image, shared DB mode, named persistent volume and a health check.

## Configuration and AWS

Copy `.env.example` to `.env` for local development. `DYNAMODB_MODE=LOCAL` uses `http://localhost:8000` and dummy credentials. `DYNAMODB_MODE=AWS` omits the endpoint and lets the standard AWS credential provider chain supply credentials. Prefix tables separately per environment. SES credentials are not coupled to DynamoDB; SES uses its own region and AWS standard provider chain. Set `EMAIL_MODE=ses`, verify the sending identity in SES, request production access if leaving SES sandbox, and set `SES_FROM_EMAIL`. Local registration is immediately eligible for login; email verification is not part of this MVP. `EMAIL_MODE=console` logs other outbox messages for local development and testing, while `EMAIL_MODE=ses` sends them through SES.

## Data model and access patterns

One DynamoDB table (`<prefix>main`) has `pk`/`sk`, GSI1 (`g1pk`/`g1sk`) and GSI2 (`g2pk`/`g2sk`). Entity prefixes isolate users, organisations, requests, lines, lots, allocations, tasks, audit, notifications, outbox and durable worker jobs. Email uniqueness is represented by a separate `EMAIL#lowercase-address` item and conditionally written with the user in one transaction. GSI1 supports email lookup, provider stock, collection points, requesting-org requests, request lines/allocations, volunteer sessions/tasks, audit-oriented indexes and outbox/reservation queues. GSI2 supports available stock by item/unit, provider allocation queues and user notifications. Business reads use Query/Get; cursor/limit helpers are available through DynamoDB query operations. DynamoDB GSI reads are eventually consistent, so unique writes and critical transitions use base-table conditional transactions.

Inventory invariant: `availableQty = totalQty - reservedQty - inTransitQty - unavailableQty`. Quantities are integer counts. Reservations, dispatch and confirmation use version conditions and atomic DynamoDB transactions; delivery shortages move the difference into unavailable inventory. Every reservation and delivery confirmation writes a movement record. Reservation expiration is actively processed by a worker; DynamoDB TTL is not used to release stock. Reservation defaults to 30 minutes (`RESERVATION_TTL_MINUTES`).

Allocation ranks eligible lots by Haversine distance, with organisation and lot IDs as stable tie-breakers. It matches item type, unit and acceptable condition and splits requested quantities over sources. Straight-line distance is not a travel-time estimate; the platform currently has no verified travel schedule data and does not fabricate it. Reservation transactions are bounded to one stock lot and one line at a time, not whole-request atomicity.

## Authentication and operational details

Access JWTs are short-lived; refresh credentials are random, stored hashed and rotated. Cookies are HTTP-only except the CSRF double-submit token; production cookies use `Secure`. Mutations require matching `X-CSRF-Token`; set explicit `CORS_ORIGINS`. Public registrations support requesting org, provider org and volunteer. The admin CLI (`npm run admin:create`) is the protected first-admin path. Password reset/change and basic self/org profile updates are exposed. Invitation workflows, broad profile/organisation management, full exception resolution and safe request change reconciliation remain outstanding; see limitations in the frontend contract before deploying.

Outbox operations commit with stock reservation transactions. Worker leases, retry backoff and failed-event states are stored in DynamoDB. SES can accept a message immediately before a worker crashes prior to marking the event sent; that failure window can cause one duplicate email. Delivery is at-least-once, with application-side event IDs used for suppression.

## Checks

```powershell
npm run typecheck
npm run lint
npm run build
npm test
npm run test:integration
```

Integration tests require the root compose service on port 8000. Unit tests cover geospatial distance and inventory invariants. More lifecycle, concurrency and end-to-end test scenarios should be added before production rollout.

## Deployment

Build the included Dockerfile; supply AWS region/credential role, production DynamoDB prefix, JWT secrets, explicit CORS origins and SES sender through deployment secrets. Keep DynamoDB and SES permissions least-privilege. Run the service in multiple instances if needed; worker claims are conditionally leased in DynamoDB. Configure metrics/alarms for failed outbox records, expired reservations, worker errors, 409 rates and latency. Keep completed humanitarian records unless a retention policy is approved and documented.
