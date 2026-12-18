# Blanket Run — product brief

Track: full

## Product and audience

Blanket Run coordinates essential goods from provider organisations to requesting organisations, with volunteers handling scheduled pickup and delivery. The product serves shelter/request managers (Entity A), inventory staff (Entity B), independent volunteers, delivery coordinators and platform administrators. The API already exists and is the product truth source. The frontend must not imply actions the API cannot perform.

## Top three jobs

1. A requesting organisation creates a multi-item request and sees the server's allocations and delivery progress.
2. A provider sees its own inventory and assigned reservations, accepts or rejects an allocation, then schedules dispatch.
3. A volunteer claims an available task, confirms pickup, and submits a delivery quantity for requester confirmation.

## Scope ranked by user value

1. Public landing and truthful role selection.
2. Email/password auth, verification, reset and session restoration with the backend's cookie + CSRF contract.
3. Role-specific operational shell and dashboard states.
4. Request creation, list and detail with server allocation result.
5. Provider collection point and inventory lot setup, allocation inbox and scheduling.
6. Volunteer available tasks, claim, pickup and delivery submission.
7. Requester delivery confirmation, basic profile/settings, notification viewing and audit history.
8. Allocation graph and textual list from request detail; allocation map is deferred because source coordinates are absent. The request destination picker may use its own entered coordinates. No client matching or route-time claims.

## Backend facts and constraints

- API base is `http://localhost:3000/api/v1`; success envelopes use `{success,data,message,meta}` and errors use `{success:false,error:{code,message,details}}`.
- Actual route definitions in `backend/src/modules/api.ts` and middleware in `backend/src/middleware/auth.ts` are authoritative. Cookie names: `access_token`, `refresh_token`, readable `csrf_token`; authenticated mutations need `X-CSRF-Token` equal to the CSRF cookie and should send `Idempotency-Key`.
- Roles: `ORG_ADMIN`, `REQUEST_MANAGER`, `INVENTORY_MANAGER`, `VOLUNTEER`, `DELIVERY_COORDINATOR`, `PLATFORM_ADMIN`. Registration is public only for Entity A, Entity B and volunteer. There is no coordinator registration.
- Seed accounts use password `BlanketRunDemo2026!`; requester `demo-a-1@example.test`, provider `demo-b-1@example.test`, volunteer `volunteer1@example.test`, coordinator `coordinator@example.test`, platform admin `admin@example.test`.
- Current live routes: auth registration/verify/login/refresh/logout/me/forgot/reset/change; `PATCH /users/me`; GET/PATCH `/organisations/:id`; `POST/GET /collection-points`; `POST /inventory/lots`, `GET /inventory`; `POST/GET /requests`, `GET /requests/:id`, `POST /requests/:id/cancel`; GET `/allocations`, allocation accept/reject/schedule-dispatch; volunteer available task list/claim/pickup; delivery submit/confirm; GET notifications; GET audit resource; GET dashboard; health/readiness/docs.
- The contract documents important omissions: request edit/preview/reconciliation, inventory adjustment and history, cancellation of claimed tasks, exception management, mark-as-read notifications, invitation acceptance, admin outbox retry, complete dashboards and some lifecycle transitions are not implemented. These are explicitly unavailable in the UI, not mocked.
- Request/detail payloads expose server-persisted allocations and line items. `GET /allocations` queries a provider reservation partition; transitions retain that partition key, so records may include later states, but the response is not a guaranteed full history. Dashboard responses are partial; show only returned data, never fabricated metrics.
- Seed fixtures contain 3 requesting organisations, 5 providers, 8 collection points, 10 volunteers, 3 active requests, 30 lots, two platform roles and a few notifications. They do not seed completed deliveries or exception states.
- Root `docker-compose.yml` starts persistent DynamoDB Local on port 8000; it is a backend dependency only.

## Content inventory and extremes

- Requests: 0, 1, typical 10–100 line items, potentially large list; support empty, skeleton, error and pagination-ready presentation without assuming a cursor the API doesn't return.
- Items: mixed types and units (`blanket` / `piece`, `winter-kit` / `kit`); never sum unlike units.
- Statuses: requests `PENDING`, `PARTIALLY_ALLOCATED`, `FULLY_ALLOCATED`, `IN_TRANSIT`, `PARTIALLY_DELIVERED`, `AWAITING_CONFIRMATION`, `COMPLETED`, `CANCELLED`, `EXCEPTION`; allocations include `TEMPORARILY_RESERVED`, `ACCEPTED`, `DISPATCH_SCHEDULED`, `IN_TRANSIT`, `AWAITING_CONFIRMATION`, `DELIVERED`, `PARTIALLY_DELIVERED`, `REJECTED`, `EXPIRED`.
- Dates are ISO UTC; display localised date/time with exact date retained in detail.
- Long organisation names and addresses must wrap. No seeded impact statistics, testimonials or claims of live vehicle tracking.

## Success criteria

- The supported end-to-end workflow can be completed from the browser against the Express API.
- Roles never see unauthorized provider or task data; the UI never reports success before the API returns success.
- Every supported data screen has loading, empty, error and success states and keyboard-operable actions.
- Unsupported backend operations are visibly unavailable with a short explanation.
- Responsive and accessibility hard gates pass at required viewports.

## Assumptions

- High confidence: local frontend talks to port 3000, matching current backend `.env.example` and contract, not the stale user prompt default 5000.
- High confidence: all dashboards use `GET /dashboard`; the API returns useful metrics only for provider inventory today, so other roles need honest empty/limited summaries.
- Medium confidence: a seeded invite acceptance route does not exist. `/accept-invitation` must show that invitations are not enabled, not claim to accept an invite.
- High confidence: if source coordinates become available, allocation maps will show straight-line connections only; no ETA or road route.
