# Blanket Run frontend contract

Base URL: `http://localhost:3000/api/v1`. JSON response success is `{success:true,data,message,meta}`; errors are `{success:false,error:{code,message,details}}`. Timestamps are UTC ISO 8601. Send credentials with requests. Login sets `access_token`, `refresh_token` and readable `csrf_token` cookies. For every mutation after login send `X-CSRF-Token` equal to the `csrf_token` cookie. Add `Idempotency-Key: <unique operation key>` to each mutation; reusing a key with changed JSON returns 409.

## Roles

`ORG_ADMIN`, `REQUEST_MANAGER`, `INVENTORY_MANAGER`, `VOLUNTEER`, `DELIVERY_COORDINATOR`, `PLATFORM_ADMIN`. Entity A users create requests and confirm deliveries. Entity B users manage collection points/inventory and process their own allocations. Volunteers claim open work and act only on assigned tasks. Public registration supports Entity A, Entity B, and volunteer only. The administrator is created by protected CLI.

## Authentication

| Method | Path | Permission | Body |
|---|---|---|---|
| POST | `/auth/register/entity-a` | Public | `{name,email,password,phone?,orgName}` |
| POST | `/auth/register/entity-b` | Public | `{name,email,password,phone?,orgName}` |
| POST | `/auth/register/volunteer` | Public | `{name,email,password,phone?}` |
| POST | `/auth/login` | Public | `{email,password}` |
| POST | `/auth/forgot-password` | Public | `{email}`; always returns a generic accepted response |
| POST | `/auth/reset-password` | Public | `{token,password}` |
| POST | `/auth/refresh` | Refresh cookie | no body; rotates cookies |
| POST | `/auth/logout` | Authenticated | no body |
| POST | `/auth/change-password` | Authenticated | `{currentPassword,newPassword}` |
| GET | `/auth/me` | Authenticated | — |
| PATCH | `/users/me` | Authenticated | `{name?,phone?}` |
| GET/PATCH | `/organisations/:id` | Member / Org admin | PATCH `{name?,phone?,address?,latitude?,longitude?}` |
| POST | `/admin/users/:id/status` | Platform admin | `{status:"ACTIVE"|"SUSPENDED"}` |

## Operational API

| Method | Path | Permission | Request |
|---|---|---|---|
| POST/GET | `/collection-points` | Provider admin/inventory manager | `{name,address,latitude,longitude,operatingHours?}` on POST |
| POST | `/inventory/lots` | Provider admin/inventory manager | `{collectionPointId,itemType,category?,condition,unit,totalQty}` |
| GET | `/inventory` | Provider admin/inventory manager/platform admin | — |
| POST/GET | `/requests` | Requesting org admin/request manager | See body below on POST |
| GET | `/requests/:id` | Owning organisation/platform admin | Request, lines, allocations |
| POST | `/requests/:id/cancel` | Requesting org admin/manager | — |
| GET | `/allocations` | Provider admin/inventory manager | Own current reservations |
| POST | `/allocations/:id/accept` | Owning provider | — |
| POST | `/allocations/:id/reject` | Owning provider | `{reason}` |
| POST | `/allocations/:id/schedule-dispatch` | Owning provider | `{scheduledAt}` |
| GET | `/pickup-tasks/available` | Volunteer | — |
| GET | `/pickup-tasks/mine` | Volunteer | —; returns only tasks assigned to the authenticated volunteer, with current allocation state and permitted pickup/destination addresses |
| POST | `/pickup-tasks/:id/claim` | Volunteer | — |
| POST | `/pickup-tasks/:id/pickup` | Assigned volunteer | — |
| POST | `/deliveries/:allocationId/submit` | Assigned volunteer | `{quantity,notes?}` |
| POST | `/deliveries/:allocationId/confirm` | Requesting organisation | `{quantity}` |
| GET | `/notifications` | Authenticated | Current-user notifications |
| GET | `/audit/:resourceType/:resourceId` | Org admin/coordinator/platform admin | Resource history |
| GET | `/dashboard` | Authenticated | Role-specific metrics |

Request creation body:

```json
{"destinationAddress":"12 Example Road, Mumbai","latitude":19.076,"longitude":72.8777,"requiredDate":"2027-01-15T12:00:00.000Z","urgency":"HIGH","notes":"Shelter intake","items":[{"itemType":"blanket","acceptableConditions":["NEW","GOOD","USABLE"],"unit":"piece","requestedQty":100}]}
```

Enums: urgency `LOW|MEDIUM|HIGH|CRITICAL`; conditions `NEW|GOOD|USABLE|DAMAGED|UNUSABLE`. Allocation lifecycle uses `TEMPORARILY_RESERVED`, `ACCEPTED`, `DISPATCH_SCHEDULED`, `IN_TRANSIT`, `AWAITING_CONFIRMATION`, `DELIVERED`, `PARTIALLY_DELIVERED`, `REJECTED`, `EXPIRED`. Inventory available quantity is server-calculated: `totalQty - reservedQty - inTransitQty - unavailableQty`.

Example browser call:

```js
await fetch('http://localhost:3000/api/v1/auth/login', {method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'demo@example.test',password:'ChangeThisPassword123!'})});
```

OpenAPI: `/api/openapi.json`; Swagger UI: `/api/docs`.

## Current implementation boundaries

The API currently covers registration with immediate login eligibility, login/refresh/logout, password reset/change, self profile and basic organisation profile, provider collection point and lot creation/listing, multi-line request creation/listing/detail/cancel, allocation acceptance/rejection/dispatch, available and authenticated-volunteer task lookup, task claim/pickup, delivery submit/confirmation, audit lookup, notifications read listing, and initial role dashboard responses. Email outbox, reservation expiry, local seed and local DynamoDB setup are included. Email verification is not part of this MVP.

This is not yet the full requested production scope. In particular, invitation workflows, full inventory editing/damage/quarantine/verification and ledger views, request edit preview/reconciliation and safe release workflow, automatic rejection/expiry reallocation, complete allocation/task history and cancellation, exception creation/resolution, notification read state updates, administrator outbox retry, all dashboards/reporting, complete endpoint schemas/examples, travel-feasibility scheduling and the 25 requested race/exception tests remain to be implemented. Validate and extend those workflows before using this backend for live humanitarian operations.
