import { beforeAll, describe, expect, it } from 'vitest';
import supertest from 'supertest';
import { app } from '../src/app.js';
import { ensureTable } from '../src/database/schema.js';
import { get, put } from '../src/database/repository.js';
import { assertInventory } from '../src/modules/inventory/service.js';
import { processReallocations } from '../src/workers/worker.js';

const password = 'Phase1Password2026!';

async function login(agent: ReturnType<typeof supertest.agent>, email: string) {
  const r = await agent.post('/api/v1/auth/login').send({ email, password });
  expect(r.status).toBe(200);
  const csrf = r.headers['set-cookie']
    ?.map((c: string) => c.split(';')[0])
    .find((c: string) => c.startsWith('csrf_token='))
    ?.split('=')[1];
  expect(csrf).toBeTruthy();
  return csrf as string;
}

describe('Phase 1 correctness, security, and failure-path verification', () => {
  beforeAll(async () => ensureTable());

  it('denies cross-organisation audit access and rejects suspended user access tokens immediately', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const orgAEmail = `orgA-${suffix}@example.test`;
    const orgBEmail = `orgB-${suffix}@example.test`;

    const a = supertest.agent(app);
    const b = supertest.agent(app);

    const ar = await a.post('/api/v1/auth/register/entity-a').send({ name: 'Org A Admin', email: orgAEmail, password, orgName: 'Org A' });
    expect(ar.status).toBe(201);
    const br = await b.post('/api/v1/auth/register/entity-b').send({ name: 'Org B Admin', email: orgBEmail, password, orgName: 'Org B' });
    expect(br.status).toBe(201);

    const ac = await login(a, orgAEmail);
    const bc = await login(b, orgBEmail);

    const point = await b
      .post('/api/v1/collection-points')
      .set('X-CSRF-Token', bc)
      .send({ name: 'Point B', address: 'Navi Mumbai', latitude: 19.033, longitude: 73.0297 });
    expect(point.status).toBe(201);

    const lot = await b
      .post('/api/v1/inventory/lots')
      .set('X-CSRF-Token', bc)
      .send({ collectionPointId: point.body.data.pointId, itemType: `blanket-${suffix}`, condition: 'GOOD', unit: 'piece', totalQty: 5 });
    expect(lot.status).toBe(201);

    // Org A admin cannot read Org B's lot audit log or Org B's org audit log
    const crossLotAudit = await a.get(`/api/v1/audit/INVENTORY_LOT/${lot.body.data.lotId}`);
    expect(crossLotAudit.status).toBe(403);

    const crossOrgAudit = await a.get(`/api/v1/audit/ORGANISATION/${br.body.data.organisationId}`);
    expect(crossOrgAudit.status).toBe(403);

    // Org B admin can read its own lot audit log
    const ownLotAudit = await b.get(`/api/v1/audit/INVENTORY_LOT/${lot.body.data.lotId}`);
    expect(ownLotAudit.status).toBe(200);
    expect(ownLotAudit.body.data.length).toBeGreaterThan(0);

    // Suspend Org A user directly in DB and verify existing access token is rejected immediately
    const user = await get<Record<string, unknown>>(`USER#${ar.body.data.userId}`, 'PROFILE');
    expect(user).toBeTruthy();
    await put({ ...user!, isActive: false } as never);

    const suspendedCheck = await a.get('/api/v1/auth/me').set('X-CSRF-Token', ac);
    expect(suspendedCheck.status).toBe(403);
    expect(suspendedCheck.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('reconciles FULLY_ALLOCATED status, reallocates after rejection, and cancels safely', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const itemType = `blanket-realloc-${suffix}`;
    const aEmail = `req-${suffix}@example.test`;
    const b1Email = `prov1-${suffix}@example.test`;
    const b2Email = `prov2-${suffix}@example.test`;

    const a = supertest.agent(app);
    const b1 = supertest.agent(app);
    const b2 = supertest.agent(app);

    await a.post('/api/v1/auth/register/entity-a').send({ name: 'Requester', email: aEmail, password, orgName: 'Req Org' });
    await b1.post('/api/v1/auth/register/entity-b').send({ name: 'Provider 1', email: b1Email, password, orgName: 'Prov 1' });
    await b2.post('/api/v1/auth/register/entity-b').send({ name: 'Provider 2', email: b2Email, password, orgName: 'Prov 2' });

    const ac = await login(a, aEmail);
    const b1c = await login(b1, b1Email);
    const b2c = await login(b2, b2Email);

    const p1 = await b1
      .post('/api/v1/collection-points')
      .set('X-CSRF-Token', b1c)
      .send({ name: 'Near Point', address: 'Mumbai Central', latitude: 19.076, longitude: 72.8777 });
    const p2 = await b2
      .post('/api/v1/collection-points')
      .set('X-CSRF-Token', b2c)
      .send({ name: 'Backup Point', address: 'Thane', latitude: 19.2183, longitude: 72.9781 });

    const lot1 = await b1
      .post('/api/v1/inventory/lots')
      .set('X-CSRF-Token', b1c)
      .send({ collectionPointId: p1.body.data.pointId, itemType, condition: 'GOOD', unit: 'piece', totalQty: 10 });
    const lot2 = await b2
      .post('/api/v1/inventory/lots')
      .set('X-CSRF-Token', b2c)
      .send({ collectionPointId: p2.body.data.pointId, itemType, condition: 'GOOD', unit: 'piece', totalQty: 10 });

    const reqRes = await a
      .post('/api/v1/requests')
      .set('X-CSRF-Token', ac)
      .set('Idempotency-Key', `req-${suffix}`)
      .send({
        destinationAddress: 'Fort, Mumbai',
        latitude: 19.076,
        longitude: 72.8777,
        requiredDate: new Date(Date.now() + 86400000).toISOString(),
        urgency: 'HIGH',
        items: [{ itemType, acceptableConditions: ['GOOD'], unit: 'piece', requestedQty: 6 }]
      });

    expect(reqRes.status).toBe(201);
    expect(reqRes.body.data.request.status).toBe('FULLY_ALLOCATED');
    expect(reqRes.body.data.items[0].allocatedQty).toBe(6);
    expect(reqRes.body.data.items[0].outstandingQty).toBe(0);

    // Idempotency key reuse with different payload must return 409
    const reused = await a
      .post('/api/v1/requests')
      .set('X-CSRF-Token', ac)
      .set('Idempotency-Key', `req-${suffix}`)
      .send({
        destinationAddress: 'Different Address',
        latitude: 19.076,
        longitude: 72.8777,
        requiredDate: new Date(Date.now() + 86400000).toISOString(),
        urgency: 'LOW',
        items: [{ itemType, acceptableConditions: ['GOOD'], unit: 'piece', requestedQty: 1 }]
      });
    expect(reused.status).toBe(409);

    const alloc1Id = reqRes.body.data.allocations[0].allocationId;
    expect(reqRes.body.data.allocations[0].lotId).toBe(lot1.body.data.lotId);

    // Provider 1 rejects allocation
    const rej = await b1
      .post(`/api/v1/allocations/${alloc1Id}/reject`)
      .set('X-CSRF-Token', b1c)
      .send({ reason: 'Stock damaged during inspection' });
    expect(rej.status).toBe(200);

    // Lot 1 stock is released
    const inv1 = await b1.get('/api/v1/inventory');
    const updatedLot1 = inv1.body.data.find((x: Record<string, unknown>) => x.lotId === lot1.body.data.lotId);
    expect(updatedLot1.availableQty).toBe(10);
    expect(updatedLot1.reservedQty).toBe(0);
    assertInventory(updatedLot1);

    // Reallocation worker consumes the REALLOCATION_JOB and reserves from Lot 2
    await processReallocations();

    const afterRealloc = await a.get(`/api/v1/requests/${reqRes.body.data.request.requestId}`);
    expect(afterRealloc.status).toBe(200);
    expect(afterRealloc.body.data.request.status).toBe('FULLY_ALLOCATED');
    const activeAlloc = afterRealloc.body.data.allocations.find((x: Record<string, unknown>) => x.state === 'TEMPORARILY_RESERVED');
    expect(activeAlloc).toBeTruthy();
    expect(activeAlloc.lotId).toBe(lot2.body.data.lotId);

    // Now cancel the request -> should release Lot 2 stock and mark request CANCELLED
    const cancelRes = await a
      .post(`/api/v1/requests/${reqRes.body.data.request.requestId}/cancel`)
      .set('X-CSRF-Token', ac);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('CANCELLED');

    const inv2 = await b2.get('/api/v1/inventory');
    const updatedLot2 = inv2.body.data.find((x: Record<string, unknown>) => x.lotId === lot2.body.data.lotId);
    expect(updatedLot2.availableQty).toBe(10);
    expect(updatedLot2.reservedQty).toBe(0);
    assertInventory(updatedLot2);
  });

  it('handles duplicate delivery submissions idempotently and updates request line quantities', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const itemType = `blanket-partial-${suffix}`;
    const aEmail = `reqp-${suffix}@example.test`;
    const bEmail = `provp-${suffix}@example.test`;
    const vEmail = `volp-${suffix}@example.test`;

    const a = supertest.agent(app);
    const b = supertest.agent(app);
    const v = supertest.agent(app);

    await a.post('/api/v1/auth/register/entity-a').send({ name: 'Req', email: aEmail, password, orgName: 'Req P' });
    await b.post('/api/v1/auth/register/entity-b').send({ name: 'Prov', email: bEmail, password, orgName: 'Prov P' });
    await v.post('/api/v1/auth/register/volunteer').send({ name: 'Vol', email: vEmail, password });

    const ac = await login(a, aEmail);
    const bc = await login(b, bEmail);
    const vc = await login(v, vEmail);

    const point = await b
      .post('/api/v1/collection-points')
      .set('X-CSRF-Token', bc)
      .send({ name: 'Store', address: 'Vashi', latitude: 19.033, longitude: 73.0297 });
    const lot = await b
      .post('/api/v1/inventory/lots')
      .set('X-CSRF-Token', bc)
      .send({ collectionPointId: point.body.data.pointId, itemType, condition: 'GOOD', unit: 'piece', totalQty: 10 });

    const reqRes = await a
      .post('/api/v1/requests')
      .set('X-CSRF-Token', ac)
      .send({
        destinationAddress: 'Fort',
        latitude: 19.076,
        longitude: 72.8777,
        requiredDate: new Date(Date.now() + 86400000).toISOString(),
        urgency: 'MEDIUM',
        items: [{ itemType, acceptableConditions: ['GOOD'], unit: 'piece', requestedQty: 5 }]
      });
    const allocId = reqRes.body.data.allocations[0].allocationId;
    const reqId = reqRes.body.data.request.requestId;

    await b.post(`/api/v1/allocations/${allocId}/accept`).set('X-CSRF-Token', bc);
    await b
      .post(`/api/v1/allocations/${allocId}/schedule-dispatch`)
      .set('X-CSRF-Token', bc)
      .send({ scheduledAt: new Date(Date.now() + 3600000).toISOString() });

    const avail = await v.get('/api/v1/pickup-tasks/available');
    const taskId = avail.body.data.find((t: Record<string, unknown>) => t.allocationId === allocId).taskId;
    await v.post(`/api/v1/pickup-tasks/${taskId}/claim`).set('X-CSRF-Token', vc);
    await v.post(`/api/v1/pickup-tasks/${taskId}/pickup`).set('X-CSRF-Token', vc);

    const afterPickup = await a.get(`/api/v1/requests/${reqId}`);
    expect(afterPickup.body.data.request.status).toBe('IN_TRANSIT');
    expect(afterPickup.body.data.items[0].inTransitQty).toBe(5);

    // Duplicate delivery submission without Idempotency-Key should succeed idempotently
    const sub1 = await v.post(`/api/v1/deliveries/${allocId}/submit`).set('X-CSRF-Token', vc).send({ quantity: 4, notes: '1 damaged' });
    expect(sub1.status).toBe(200);
    const sub2 = await v.post(`/api/v1/deliveries/${allocId}/submit`).set('X-CSRF-Token', vc).send({ quantity: 4, notes: '1 damaged' });
    expect(sub2.status).toBe(200);

    const conf = await a.post(`/api/v1/deliveries/${allocId}/confirm`).set('X-CSRF-Token', ac).send({ quantity: 4 });
    expect(conf.status).toBe(200);

    const afterConfirm = await a.get(`/api/v1/requests/${reqId}`);
    expect(afterConfirm.body.data.request.status).toBe('PARTIALLY_DELIVERED');
    expect(afterConfirm.body.data.items[0].deliveredQty).toBe(4);
    expect(afterConfirm.body.data.items[0].inTransitQty).toBe(0);

    const inv = await b.get('/api/v1/inventory');
    const updatedLot = inv.body.data.find((x: Record<string, unknown>) => x.lotId === lot.body.data.lotId);
    expect(updatedLot.totalQty).toBe(6);
    expect(updatedLot.unavailableQty).toBe(1);
    expect(updatedLot.inTransitQty).toBe(0);
    assertInventory(updatedLot);
  });
});
