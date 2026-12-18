# Screen specifications

All screens use the Field ledger design system. Data is rendered from backend response fields only. Shared states: skeleton, empty with a supported next step, API error with retry, permission/404, and success. A 409 triggers a refetch and explains the conflict. Main content max width 1440px.

## Public landing `/`

- Purpose: introduce supply coordination without claiming impact scale.
- Read order: headline and role actions; how the three parties connect; supported capabilities and limitation-free CTA.
- Grid: centered 12-column content; hero split 7/5 with custom network illustration; section bands; 3-column party explanations.
- States: static content; every CTA navigates to login/register role. FAQ is plain accessible disclosure.
- Responsive: stack hero, show simple SVG diagram above copy at 375; no horizontal overflow.
- Motion: subtle diagram line reveal; no parallax, reduced-motion shows static diagram.

## Auth `/login`, `/register/*`, `/verify-email`, `/forgot-password`, `/reset-password`

- Purpose: enter supported session and verify/reset credentials.
- Read order: page title, single form, recovery links.
- Components: narrow centered form, password toggle, validation, link to alternate supported registration.
- States: pending disables repeated submit; backend error inline; registration success asks user to check email; expired token shows link to restart flow. No resend API.
- Responsive: 440px max form, full-width on mobile, no decorative panel that hides the form.

## Shared dashboard shell

- Purpose: navigate only capabilities available to current role.
- Read order: workspace identity and role nav; page title/context; page content.
- Grid: 248px sidebar + 12-column content at desktop; mobile drawer, compact top bar.
- States: session restore skeleton before role-aware UI, auth failure redirects without rendering protected content; current user unavailable shows retry/sign-in.
- Responsive: drawer at <=1024; compact nav and card list at mobile.

## Dashboard `/[role]/dashboard`

- Purpose: route each signed-in user to available work.
- Read order: role greeting; backend values if any; supported task links.
- Data: `GET /dashboard`. Provider response is grouped inventory metrics. Other role responses do not provide fulfillment totals; show a short honest limitation and link to supported lists. Never use static values or charts of invented stats.
- States: empty metric state, skeleton, retry, provider success grouped by item/unit.
- Responsive: compact grouped metric rows; avoid chart unless API gives comparable series.

## Request list `/requester/requests`

- Purpose: review Entity A requests.
- Read order: heading + Create request; status and urgency; list rows.
- Data: `GET /requests`, up to API limit. Do not claim cursor pagination or provide false filters. Detail opens with `GET /requests/:id`.
- Grid: 12 columns; table at >=1024, cards below. Each quantity line includes unit.
- States: first-request empty state; loading rows; load error with retry; empty filter message only if filtering is client-local.

## Request creation `/requester/requests/new`

- Purpose: submit multiple item lines and server-allocate eligible stock.
- Steps: items → destination/coordinates → date/urgency/notes → review. Destination coordinates are required by API; manual coordinates are available. Map pin is optional form aid if Leaflet loaded; permission denial leaves manual fields usable.
- Fields: itemType, acceptable conditions NEW/GOOD/USABLE, unit, positive integer requestedQty, optional item urgency, destination address/lat/lon, requiredDate ISO UTC, overall urgency, notes.
- Submit: one stable idempotency key for the logical submission; no local allocation calculation. Pending button; on success show returned request and allocation rows then navigate to detail. 409/422 preserves values.
- Responsive: one step at a time; sticky bottom CTA only on mobile.

## Request detail `/requester/requests/[id]`

- Purpose: inspect request lines and server allocations, confirm eligible delivery.
- Read order: request ID/status/date; grouped requested line quantities; allocation graph/list.
- Tabs: overview, allocations, allocation graph, activity records. No map tab: endpoint returns collectionPointId/distance but not coordinates. No fabricated delivery timeline if no updates returned.
- Allocation graph: request root → line items → allocations using stable IDs and read-only nodes; accessible alternative list is default on mobile.
- Confirm delivery action only when a returned allocation is awaiting confirmation; `POST /deliveries/:allocationId/confirm` with actual quantity. Cancel is disabled whenever allocations or physical stock exist because backend cancellation does not reconcile stock.
- States: request missing/forbidden, loading skeleton, no allocations, partial allocation, data success.

## Provider inventory and collection points

- `/provider/inventory`: `GET /inventory`; columns item, lot, collection point, condition, unit, total/available/reserved/inTransit/unavailable. Do not render quantity edit controls. Grouped quantities never sum across units.
- `/provider/inventory/new`: `POST /inventory/lots` after selecting an existing own collection point. Conditions include supported values, but unsafe states are never projected as available.
- `/provider/collection-points`: GET/POST. Create form includes address, lat/lon, optional operating hours. No edit/archive toggle.
- Empty/error/loading states on each route. Mobile uses cards with quantity breakdown.

## Provider allocation reservations

- `/provider/allocations`: `GET /allocations` queries the provider reservation partition; current state transitions preserve that index key, so returned records may include later states. It is not a guaranteed full history. Render the returned state, and show accept/reject only for `TEMPORARILY_RESERVED`; schedule only for `ACCEPTED`. List destination, item/quantity, required date and reservation deadline when supplied.
- Actions use idempotency keys and CSRF. On reservation expiry/409 refresh. Dispatch scheduling requires date-time. Do not claim the resulting task is visible in provider history.

## Volunteer task list and task action

- `/volunteer/tasks`: `GET /pickup-tasks/available`; show only fields actually returned. Claim uses `POST /pickup-tasks/:id/claim`, pickup uses `/pickup-tasks/:id/pickup`, delivery report uses `POST /deliveries/:allocationId/submit` with quantity and notes.
- Do not render actions for start transit, arrival, cancellation, delay or exception: no routes exist. No own-task/history endpoint; after claim/pickup, show authoritative response then explain limited task history.
- Mobile first: full-width task cards, bottom action, map not shown unless route coordinates are returned (not presently).

## Recipient delivery confirmation

- No delivery queue route exists. Link requesters to request details and show allocation rows available from `GET /requests/:id`. Confirm exact received quantity only when the allocation state permits. The API stores confirmation, but requester line aggregates are incomplete; label per-allocation confirmed quantity rather than an overall request fulfillment total.

## Notifications, audit and settings

- Notifications: `GET /notifications` only; no mark-read, unread count or type filters unless fields are returned. Read-only list.
- Audit: `GET /audit/:resourceType/:resourceId` only for known resource identifiers. Render chronological events without implying full platform audit search.
- Settings: `/auth/me`, `PATCH /users/me`, `GET/PATCH /organisations/:id`, `/auth/change-password`, `/auth/logout`. No member invite, sessions page, deletion or role management.
- Admin status: `/admin/users/:id/status` only when a user ID is known; no user listing endpoint. Do not build organization/user management tables.

## Unavailable routes and support states

`/requester/requests/[id]/edit`, `/coordinator/exceptions`, `/coordinator/reallocation`, `/admin/notifications/retry`, `/accept-invitation`, provider lot editing/history and volunteer own-task history must be clearly marked unavailable or not linked. Global 404 and error pages include a route back to the role dashboard; contact/legal details are not invented.
