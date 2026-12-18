Gate 1: **ITERATE — not passed yet.** The brief and direction are grounded, but `design/DESIGN_SYSTEM.md` and `design/05-screen-specs.md` are not available for the required 01–05 review, and the proposed map cannot be populated from current request-detail data.

Top fixes before build:

1. **Drop the request allocation map or mark it unavailable.** `GET /requests/:id` returns allocation distance and collection-point IDs, but not provider/collection-point coordinates. A destination-to-provider map would require invented positions. Keep the graph/list; show the map only where the API supplies coordinates.
2. **Treat provider allocations as temporary reservations only.** `GET /allocations` queries the temporary-reservation state. Accepted allocations disappear from that list, so the design must not promise a persistent accepted/scheduled dispatch inbox.
3. **Keep requester dashboard and delivery history explicitly limited.** The requester dashboard returns an organisation ID and a note, not fulfillment metrics; there is no delivery-list or request-history endpoint. Present links into requests, not fabricated cards or aggregates.
4. **Make cancellation unavailable when it could affect stock.** The route changes request status but does not release reservations or reconcile allocations. The architecture already warns about this; the UI should disable cancellation whenever allocations or physical stock exist.
5. **Resolve the system/screen handoff before implementation.** Add the design system and screen specs, and explicitly scope out invitation, edit/reconciliation, exceptions, notification read-state, and coordinator/admin workflows that have no supporting APIs.

The strongest direction is **Field ledger**: aligned operational rows, tabular quantities with units, restrained teal state cues, and one folded-fabric/location mark. The route architecture correctly identifies most backend gaps and avoids fake metrics, live tracking, and unsupported actions. The map capability and persistent provider allocation inbox need the changes above.

I did not edit application code or review rendered screens.
