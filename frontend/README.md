# Blanket Run frontend

Next.js App Router client for the current Express API. The API remains the source of truth: the UI displays returned quantities and states and does not calculate allocations, ETAs, routes or unsupported workflow success.

## Run locally

From the repository root start DynamoDB Local and the backend first (see [root README](../README.md)). Then in PowerShell:

```powershell
cd frontend
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm ci
npm run dev
```

Visit `http://localhost:5173`. `NEXT_PUBLIC_API_BASE_URL` defaults to `http://localhost:3000/api/v1`, matching the current backend. The frontend requests credentials, reads only the non-HTTP-only CSRF cookie for `X-CSRF-Token`, and never stores access or refresh tokens in browser storage.

Email verification is disabled for this MVP. Registration returns the user to sign in with the submitted email prefilled. `EMAIL_MODE` only affects other transactional messages such as password resets.

## Supported frontend workflows

- Public landing and role registration entry.
- Login, registration, forgot/reset/change password, session restoration and logout. New accounts can sign in immediately.
- Requester request list, multi-item request creation, detail, persisted allocation graph/list, audit activity and delivery quantity confirmation.
- Provider collection point and inventory lot creation/listing, temporary reservation accept/reject, and dispatch scheduling.
- Volunteer available task browse, claim, pickup confirmation and delivery submission.
- Basic account/organisation settings, notification viewing, audit resource view and role-specific dashboard responses.

Several requested screens are intentionally unavailable until the backend adds their APIs: request edit/preview/reconciliation, invitation acceptance, inventory correction/damage/quarantine/history, persistent accepted/scheduled allocation history, volunteer own-task history/cancellation/exceptions, delivery exception management, notification read-state updates and admin organization/user listing or outbox retry. The current dashboard API does not return requester fulfillment totals. The request detail API does not return source coordinates, so the map is restricted to selecting the requester destination; no source map, road route, live tracking or ETA is shown.

## Checks

```powershell
npm run typecheck
npm run lint
npm run build
npm test
npm run test:e2e
```

Playwright needs the Chromium browser installed (`npx playwright install chromium`) and the seeded backend/DynamoDB Local running for the end-to-end workflow. Automated testing uses the demo password `BlanketRunDemo2026!`; never use it outside local development.

## Styling and interaction

The design system is in [`../design/DESIGN_SYSTEM.md`](../design/DESIGN_SYSTEM.md), with screen specs in [`../design/05-screen-specs.md`](../design/05-screen-specs.md). CSS variables implement light and dark role tokens; operational content groups quantities by item and unit. Reduced-motion preferences, focus states and responsive navigation are part of the shared shell.
