import { describe, expect, it, vi, beforeEach } from 'vitest';

const store = new Map<string, Record<string, unknown>>();
const keyOf = (pk: string, sk: string) => `${pk}::${sk}`;

vi.mock('../src/database/repository.js', () => {
  return {
    mainTable: 'test_table',
    now: () => '2026-12-19T12:00:00.000Z',
    id: () => `id-${Math.random().toString(16).slice(2, 10)}`,
    record: (entity: string, pk: string, sk: string, attrs: Record<string, unknown> = {}) => ({
      pk,
      sk,
      entity,
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
      ...attrs
    }),
    get: vi.fn(async (pk: string, sk: string) => store.get(keyOf(pk, sk))),
    put: vi.fn(async (item: Record<string, unknown>, condition?: string) => {
      const k = keyOf(String(item.pk), String(item.sk));
      if (condition?.includes('attribute_not_exists(pk)') && store.has(k)) {
        const err = new Error('Conditional check failed');
        err.name = 'ConditionalCheckFailedException';
        throw err;
      }
      store.set(k, { ...item });
    }),
    del: vi.fn(async (pk: string, sk: string) => {
      store.delete(keyOf(pk, sk));
    }),
    query: vi.fn(async (input: { ExpressionAttributeValues?: Record<string, unknown> }) => {
      const target = input.ExpressionAttributeValues?.[':p'];
      const items = [...store.values()].filter((x) => x.g1pk === target);
      return { Items: items };
    }),
    transact: vi.fn(async (items: Array<{ Put?: { Item: Record<string, unknown> } }>) => {
      for (const op of items) {
        if (op.Put?.Item) {
          const it = op.Put.Item;
          store.set(keyOf(String(it.pk), String(it.sk)), { ...it });
        }
      }
    })
  };
});

import { cancelRequest, reconcileRequest } from '../src/modules/requests/service.js';
import { idempotency } from '../src/middleware/idempotency.js';

describe('Phase 1 unit tests (reconciliation, cancellation, idempotency)', () => {
  beforeEach(() => {
    store.clear();
  });

  it('reconciles request status as FULLY_ALLOCATED, IN_TRANSIT, PARTIALLY_DELIVERED, and COMPLETED', async () => {
    store.set(keyOf('REQUEST#r1', 'PROFILE'), {
      pk: 'REQUEST#r1',
      sk: 'PROFILE',
      entity: 'REQUEST',
      requestId: 'r1',
      organisationId: 'orgA',
      status: 'PENDING',
      version: 1
    });
    store.set(keyOf('LINE#r1', 'l1'), {
      pk: 'LINE#r1',
      sk: 'l1',
      entity: 'REQUEST_LINE_ITEM',
      lineItemId: 'l1',
      requestId: 'r1',
      requestedQty: 10,
      allocatedQty: 0,
      inTransitQty: 0,
      deliveredQty: 0,
      outstandingQty: 10,
      status: 'OPEN',
      version: 1,
      g1pk: 'REQUESTLINES#r1'
    });
    store.set(keyOf('ALLOCATION#a1', 'PROFILE'), {
      pk: 'ALLOCATION#a1',
      sk: 'PROFILE',
      entity: 'ALLOCATION',
      allocationId: 'a1',
      requestId: 'r1',
      lineItemId: 'l1',
      allocatedQty: 10,
      state: 'TEMPORARILY_RESERVED',
      g1pk: 'REQUEST#r1'
    });

    const full = await reconcileRequest('r1');
    expect(full?.request.status).toBe('FULLY_ALLOCATED');
    expect(full?.items[0].allocatedQty).toBe(10);
    expect(full?.items[0].outstandingQty).toBe(0);

    store.set(keyOf('ALLOCATION#a1', 'PROFILE'), {
      ...store.get(keyOf('ALLOCATION#a1', 'PROFILE'))!,
      state: 'IN_TRANSIT'
    });
    const transit = await reconcileRequest('r1');
    expect(transit?.request.status).toBe('IN_TRANSIT');
    expect(transit?.items[0].inTransitQty).toBe(10);

    store.set(keyOf('ALLOCATION#a1', 'PROFILE'), {
      ...store.get(keyOf('ALLOCATION#a1', 'PROFILE'))!,
      state: 'PARTIALLY_DELIVERED',
      deliveredQty: 7,
      confirmedAt: '2026-12-19T12:00:00.000Z'
    });
    const partial = await reconcileRequest('r1');
    expect(partial?.request.status).toBe('PARTIALLY_DELIVERED');
    expect(partial?.items[0].deliveredQty).toBe(7);
    expect(partial?.items[0].inTransitQty).toBe(0);

    store.set(keyOf('ALLOCATION#a1', 'PROFILE'), {
      ...store.get(keyOf('ALLOCATION#a1', 'PROFILE'))!,
      state: 'DELIVERED',
      deliveredQty: 10
    });
    const done = await reconcileRequest('r1');
    expect(done?.request.status).toBe('COMPLETED');
    expect(done?.items[0].status).toBe('FULFILLED');
  });

  it('cancels reserved allocations by releasing stock and routes in-transit allocations to RETURN_PENDING', async () => {
    store.set(keyOf('REQUEST#r2', 'PROFILE'), {
      pk: 'REQUEST#r2',
      sk: 'PROFILE',
      entity: 'REQUEST',
      requestId: 'r2',
      organisationId: 'orgA',
      status: 'PARTIALLY_ALLOCATED',
      version: 1
    });
    store.set(keyOf('LINE#r2', 'l1'), {
      pk: 'LINE#r2',
      sk: 'l1',
      entity: 'REQUEST_LINE_ITEM',
      lineItemId: 'l1',
      requestId: 'r2',
      requestedQty: 10,
      allocatedQty: 8,
      inTransitQty: 3,
      deliveredQty: 0,
      outstandingQty: 2,
      status: 'IN_TRANSIT',
      version: 1,
      g1pk: 'REQUESTLINES#r2'
    });
    store.set(keyOf('LOT#lot1', 'PROFILE'), {
      pk: 'LOT#lot1',
      sk: 'PROFILE',
      entity: 'INVENTORY_LOT',
      lotId: 'lot1',
      availableQty: 5,
      reservedQty: 5,
      inTransitQty: 0,
      version: 1
    });
    store.set(keyOf('ALLOCATION#a-res', 'PROFILE'), {
      pk: 'ALLOCATION#a-res',
      sk: 'PROFILE',
      entity: 'ALLOCATION',
      allocationId: 'a-res',
      requestId: 'r2',
      lineItemId: 'l1',
      lotId: 'lot1',
      allocatedQty: 5,
      state: 'DISPATCH_SCHEDULED',
      version: 1,
      g1pk: 'REQUEST#r2'
    });
    store.set(keyOf('TASK#t1', 'PROFILE'), {
      pk: 'TASK#t1',
      sk: 'PROFILE',
      entity: 'PICKUP_TASK',
      taskId: 't1',
      allocationId: 'a-res',
      state: 'AVAILABLE',
      version: 1,
      g1pk: 'ALLOCATIONTASK#a-res'
    });
    store.set(keyOf('ALLOCATION#a-tr', 'PROFILE'), {
      pk: 'ALLOCATION#a-tr',
      sk: 'PROFILE',
      entity: 'ALLOCATION',
      allocationId: 'a-tr',
      requestId: 'r2',
      lineItemId: 'l1',
      lotId: 'lot2',
      allocatedQty: 3,
      state: 'IN_TRANSIT',
      version: 1,
      g1pk: 'REQUEST#r2'
    });

    const result = await cancelRequest('r2', { userId: 'u1', organisationId: 'orgA', role: 'ORG_ADMIN' });
    expect(result.status).toBe('CANCELLED');
    expect(store.get(keyOf('LOT#lot1', 'PROFILE'))?.availableQty).toBe(10);
    expect(store.get(keyOf('LOT#lot1', 'PROFILE'))?.reservedQty).toBe(0);
    expect(store.get(keyOf('ALLOCATION#a-res', 'PROFILE'))?.state).toBe('CANCELLED');
    expect(store.get(keyOf('TASK#t1', 'PROFILE'))?.state).toBe('CANCELLED');
    expect(store.get(keyOf('ALLOCATION#a-tr', 'PROFILE'))?.state).toBe('RETURN_PENDING');

    // Idempotent second cancel call
    const second = await cancelRequest('r2', { userId: 'u1', organisationId: 'orgA', role: 'ORG_ADMIN' });
    expect(second.status).toBe('CANCELLED');
  });

  it('rejects concurrent idempotency key conflicts with 409', async () => {
    const req = {
      method: 'POST',
      baseUrl: '/api/v1',
      path: '/requests',
      body: { a: 1 },
      principal: { userId: 'u1' },
      get: (h: string) => (h === 'Idempotency-Key' ? 'key-1' : undefined)
    } as unknown as Parameters<typeof idempotency>[0];

    const res = {
      statusCode: 201,
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
      once: vi.fn()
    } as unknown as Parameters<typeof idempotency>[1];

    const next1 = vi.fn();
    await idempotency(req, res, next1);
    expect(next1).toHaveBeenCalledWith();

    // Concurrent request with same key while PROCESSING -> 409 IDEMPOTENCY_IN_PROGRESS
    const next2 = vi.fn();
    await idempotency(req, res, next2);
    const err2 = next2.mock.calls[0][0] as { status: number; code: string };
    expect(err2.status).toBe(409);
    expect(err2.code).toBe('IDEMPOTENCY_IN_PROGRESS');

    // Different payload with same key -> 409 IDEMPOTENCY_KEY_REUSED
    const reqDiff = { ...req, body: { a: 2 } } as unknown as Parameters<typeof idempotency>[0];
    const next3 = vi.fn();
    await idempotency(reqDiff, res, next3);
    const err3 = next3.mock.calls[0][0] as { status: number; code: string };
    expect(err3.status).toBe(409);
    expect(err3.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });
});
