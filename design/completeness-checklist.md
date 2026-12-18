# Product completeness checklist

Status is scoped to the existing backend. “Later” means the backend lacks an operation; the frontend may provide an honest unavailable explanation but must not fake it.

## Core

| Surface | Status | Reason |
|---|---|---|
| Landing / role entry | In scope | Public informational UI |
| Login / register three account types | In scope | Backend supports all three |
| Verify / forgot / reset password | In scope | Backend supports token endpoints |
| Invitation acceptance | Later | No invitation API |
| Request list/create/detail/cancel | In scope | Backend routes exist; cancel gated if allocations make action unsafe |
| Request modification/preview | Later | No edit/reconciliation endpoints |
| Provider inventory list/create | In scope | Read and create lot only |
| Stock adjustment/damage/quarantine/history | Later | No matching backend endpoints |
| Collection points list/create | In scope | Edit/disable unavailable |
| Provider allocation accept/reject/schedule | In scope | Backend routes exist |
| Volunteer available/claim/pickup/submit | In scope | Backend routes exist |
| Recipient confirmation | In scope | Backend route exists |
| Exception resolution / cancellation after pickup | Later | No exception endpoints |
| Notifications view | In scope | Read endpoint exists; read-state update unavailable |
| User/org basic settings | In scope | Self/org profile endpoints and password change exist |
| Org member invitations / role management | Later | No APIs |
| Admin user status / resource audit | In scope | Limited endpoints exist |
| Outbox retry / org management | Later | Missing endpoints |
| 404 / app error / network states | In scope | Local frontend surfaces |
| Legal / privacy / terms | Later — release blocker | Full Gate 2 requires one legal page; owner must supply approved privacy/terms text and contact details. Do not fabricate policies, address or company identity. |

## Trust

| Surface | Status | Reason |
|---|---|---|
| Loading, empty, error, conflict states | In scope | Required for live API data |
| Cookie and CSRF auth | In scope | Backend contract |
| Session expiry and logout | In scope | Auth routes exist |
| Accessibility statement | Later | No policy or audit claims supplied |
| Contact / feedback channel | Later | No owner contact or feedback endpoint supplied |
| Security.txt | Later | No security contact supplied |

## Delighters

| Delighter | Status | Reason |
|---|---|---|
| Allocation graph | In scope | Visualization of persisted allocations only |
| Allocation map | Later | Request detail returns collection-point IDs and distance but not source coordinates; plotting would invent locations |
| Reservation deadline indicator | In scope | Uses backend expiry timestamp, revalidated at action |

## Domain pack — logistics

| Requirement | Status | Reason |
|---|---|---|
| Distinguish reserved / in-transit / delivered quantities | In scope | Available in request/allocation/inventory response fields, where returned |
| Avoid summing incompatible units | In scope | UI groups by item and unit |
| No fabricated ETA or road-route claims | In scope | Backend has no travel-time service |
| Delivery exception workflow | Later | Backend lacks exceptions routes |
