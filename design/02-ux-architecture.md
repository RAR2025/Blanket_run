# UX architecture

## Navigation model

Public pages explain the service and let people choose a supported registration type. Auth routes are isolated. After cookie session restoration, role and `organisationType` select one of five dashboard shells. The shell's navigation is generated from a capability map; it never exposes a dead button. Unsupported requested destinations may render a short “not available yet” surface with a link back to supported work.

## Routes and API support

| Route | Access | Backend support / treatment |
|---|---|---|
| `/` | Public | Landing page; no fabricated impact data |
| `/login`, `/register`, `/register/requester`, `/register/provider`, `/register/volunteer` | Public | Supported register/login routes |
| `/forgot-password`, `/reset-password`, `/verify-email` | Public | Supported token workflows; resend not supported |
| `/accept-invitation` | Public | Informational disabled state; no invite API |
| `/requester/dashboard`, `/provider/dashboard`, `/volunteer/dashboard`, `/coordinator/dashboard`, `/admin/dashboard` | Role | `GET /dashboard`; show only returned metrics; identify limits |
| `/requester/requests` | Entity A | `GET /requests`; list request records |
| `/requester/requests/new` | Entity A | `POST /requests`; multi-item create, server allocation result |
| `/requester/requests/[id]` | Owning Entity A / platform admin | `GET /requests/:id`; overview, allocation list/graph, activity from available records; map unavailable because response lacks collection-point coordinates |
| `/requester/requests/[id]/edit` | Entity A | Unsupported; show blocked reason because preview/reconciliation endpoint is missing |
| `/requester/deliveries` | Entity A | No list endpoint; link to request detail. Do not promise an aggregate delivery queue |
| `/requester/history` | Entity A | No dedicated history endpoint; use list only; do not imply server pagination or completed-history metrics |
| `/requester/notifications` | Authenticated | `GET /notifications`; read-only, no mark-read API |
| `/requester/settings` | Entity A | profile/organisation PATCH, change password and logout supported; no member management |
| `/provider/inventory` | Entity B | `GET /inventory`; display server quantities |
| `/provider/inventory/new` | Entity B | `POST /inventory/lots`; no quantity edit/damage/quarantine/history operations |
| `/provider/collection-points` | Entity B | `GET/POST /collection-points`; edits and active/inactive unavailable |
| `/provider/allocations` | Entity B | `GET /allocations` queries the provider reservation partition. State transitions retain that key, so returned records may include later states; it is not a guaranteed full history. Render API states and offer actions only when supported. |
| `/provider/allocations/[id]` | Entity B | No allocation-detail route; use allocation item from API list when present |
| `/provider/dispatches`, `/provider/history` | Entity B | No dedicated endpoints; unavailable surface |
| `/volunteer/tasks` | Volunteer | `GET /pickup-tasks/available`; claim action |
| `/volunteer/tasks/[id]`, `/volunteer/my-tasks`, `/volunteer/history` | Volunteer | Pickup available item detail is limited; no own-task list/history route; unavailable beyond available task data |
| `/coordinator/*` | Coordinator | API only exposes basic dashboard, audit and generic access to selected routes; escalation, exception and reallocation operations unavailable |
| `/admin/organisations`, `/admin/users`, `/admin/audit` | Platform admin | User status and resource audit are supported; no org/user listing endpoint |
| `/admin/notifications` | Platform admin | Outbox retry/list endpoints missing |
| `/404`, `/error`, `/settings` | All | Local error/support surfaces; no fake contact/company claims |

## Core workflows and recovery

### Requester

Choose requester registration → enter name, email, password, organisation → submit → verify email from message → sign in → create request with line items, destination coordinates, required date and urgency → review → submit once with stable idempotency key → show returned allocations and request reference → track server states → confirm delivery quantity. On 409, refetch request and explain the changed state. The cancellation route changes request status but does not release or reconcile stock; disable cancellation whenever allocations or physical stock exist and explain why.

### Provider

Choose provider registration → verify and sign in → create collection point → add inventory lot → inspect provider allocations → accept or reject eligible reservations → schedule dispatch for accepted allocations. Acceptance uses backend expiry. On expiry/409, remove action and refresh. No local countdown is authoritative; display deadline derived from backend timestamp and revalidate on action.

### Volunteer

Sign in → browse available tasks → inspect pickup/destination information supplied by API → claim → confirm pickup → submit delivered quantity and notes → requester confirms. Claim conflicts refresh the available list. Current API does not expose start-transit, arrival, cancellation, exceptions or own-task history; do not render those actions.

### Authentication recovery

Session restore calls `/auth/me`; 401 attempts one single-flight `/auth/refresh` with credentials and CSRF header; one retry only. Failed refresh clears in-memory user state and routes to `/login?next=…`. Never persist token material. Registration requires email verification; login errors distinguish verification and suspension only when backend returns those codes.

## Screen state matrix

| Screen/data | Empty | Loading | Error | Partial | Success |
|---|---|---|---|---|---|
| Dashboard | Explain no backend metrics, show supported next step | Card skeletons | Retry banner | Provider inventory metrics only; requester response contains no fulfillment totals | Group only returned quantities by item/unit |
| Request list | Create first request | Table/card skeleton | Retry | Some rows omit allocation detail | Status-filtered records |
| Request form | New form with one line | Submit button pending | Field/API errors, preserve values | Partial allocations returned | Detail page with returned data |
| Request detail | Not applicable | Header and section skeletons | 404/forbidden/network recovery | Missing optional allocation fields shown as unavailable | Server records and graph/list; no geographic allocation plot |
| Inventory | No lots + add lot | Table skeleton | Retry | Optional fields unavailable | Quantities from API only |
| Provider allocations | No reservations | Inbox skeleton | Retry | Only temporary reservation states currently returned | Accept/reject/schedule actions |
| Volunteer tasks | No task available | Card skeleton | Retry | No task details beyond API | Claim and pickup workflow |
| Notifications | No notification | List skeleton | Retry | Read-only status | API records; no fake mark-read |

## Responsive interaction model

- 375px: single column, drawer navigation, compact metric cards, card lists, sticky single primary action only on forms.
- 768px: two-column summaries and wider content; tables can become compact rows.
- 1024–1440px: fixed/collapsible sidebar and 12-column workspace; tables and split request-detail layout.
- The request-form destination picker may offer a client-only map centered on user-entered/selectable destination coordinates. Request detail has no allocation map until the API returns authorized source coordinates. React Flow stays read-only; on narrow widths the equivalent allocation list is the default.
- Motion is limited to drawer, state feedback and graph entrance, respecting reduced motion.
