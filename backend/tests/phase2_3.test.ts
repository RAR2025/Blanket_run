import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, Record<string, unknown>>();
const keyOf = (pk: string, sk: string) => `${pk}::${sk}`;
let failNextPut = false;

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
    put: vi.fn(async (item: Record<string, unknown>) => {
      if (failNextPut) {
        failNextPut = false;
        throw new Error('Simulated DynamoDB failure');
      }
      store.set(keyOf(String(item.pk), String(item.sk)), { ...item });
    }),
    del: vi.fn(async (pk: string, sk: string) => {
      store.delete(keyOf(pk, sk));
    }),
    query: vi.fn(async (input: { IndexName?: string; ExpressionAttributeValues?: Record<string, unknown>; ExclusiveStartKey?: Record<string, unknown> }) => {
      const vals = input.ExpressionAttributeValues ?? {};
      const items = [...store.values()].filter((x) => {
        if (input.IndexName === 'gsi2') {
          if (vals[':stock']) return x.g2pk === vals[':stock'];
          if (vals[':u']) return x.g2pk === vals[':u'];
          return x.g2pk === vals[':p'];
        }
        if (input.IndexName === 'gsi1') return x.g1pk === vals[':p'];
        return x.pk === vals[':p'] && (!vals[':s'] || x.sk === vals[':s']);
      });

      // Simulate 1-item pagination when querying STOCK#paginated#piece
      if (vals[':stock'] === 'STOCK#paginated#piece') {
        const idx = input.ExclusiveStartKey ? Number(input.ExclusiveStartKey.cursor) : 0;
        const slice = items.slice(idx, idx + 1);
        const nextCursor = idx + 1 < items.length ? { cursor: idx + 1 } : undefined;
        return { Items: slice, LastEvaluatedKey: nextCursor };
      }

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

import { adjustLot, createLot, reserveForLine, updateLot } from '../src/modules/inventory/service.js';
import { markAllNotificationsRead, markNotificationRead, notifyUser } from '../src/services/notifications.js';

describe('Phase 2 & 3 unit tests (inventory lifecycle, pagination, ranking, notifications)', () => {
  beforeEach(() => {
    store.clear();
    failNextPut = false;
  });

  it('validates lot creation with Zod and supports quarantine/restore/write-off adjustments', async () => {
    const provider = { userId: 'u1', organisationId: 'orgB', role: 'ORG_ADMIN' as const, organisationType: 'ENTITY_B' as const };
    store.set(keyOf('POINT#pt1', 'PROFILE'), {
      pk: 'POINT#pt1',
      sk: 'PROFILE',
      entity: 'COLLECTION_POINT',
      pointId: 'pt1',
      organisationId: 'orgB',
      status: 'ACTIVE',
      latitude: 19.033,
      longitude: 73.0297
    });

    await expect(
      createLot(provider, { collectionPointId: 'pt1', itemType: 'blanket', condition: 'INVALID', unit: 'piece', totalQty: 10 })
    ).rejects.toThrow();

    const lot = await createLot(provider, {
      collectionPointId: 'pt1',
      itemType: 'blanket',
      condition: 'GOOD',
      unit: 'piece',
      totalQty: 10
    });
    expect(lot.availableQty).toBe(10);

    const quarantined = await adjustLot(provider, String(lot.lotId), { action: 'QUARANTINE', quantity: 4, reason: 'Water exposure' });
    expect(quarantined.availableQty).toBe(6);
    expect(quarantined.unavailableQty).toBe(4);

    const restored = await adjustLot(provider, String(lot.lotId), { action: 'RESTORE', quantity: 2, reason: 'Dried and inspected' });
    expect(restored.availableQty).toBe(8);
    expect(restored.unavailableQty).toBe(2);

    const writtenOff = await adjustLot(provider, String(lot.lotId), { action: 'WRITE_OFF', quantity: 2, reason: 'Unrecoverable' });
    expect(writtenOff.totalQty).toBe(8);
    expect(writtenOff.unavailableQty).toBe(0);
    expect(writtenOff.availableQty).toBe(8);

    const updated = await updateLot(provider, String(lot.lotId), { totalQty: 12, verified: true });
    expect(updated.totalQty).toBe(12);
    expect(updated.availableQty).toBe(12);
  });

  it('paginates DynamoDB candidate queries, enforces maxDistanceKm, and prefers single-lot consolidation', async () => {
    store.set(keyOf('ORG#org1', 'PROFILE'), { pk: 'ORG#org1', sk: 'PROFILE', entity: 'ORGANISATION', status: 'ACTIVE', email: 'o1@test' });
    store.set(keyOf('ORG#org2', 'PROFILE'), { pk: 'ORG#org2', sk: 'PROFILE', entity: 'ORGANISATION', status: 'ACTIVE', email: 'o2@test' });

    // Lot 1 (page 1): near, but only 4 available (cannot cover 6 alone)
    store.set(keyOf('LOT#l1', 'PROFILE'), {
      pk: 'LOT#l1',
      sk: 'PROFILE',
      entity: 'INVENTORY_LOT',
      lotId: 'l1',
      organisationId: 'org1',
      collectionPointId: 'pt1',
      itemType: 'paginated',
      unit: 'piece',
      condition: 'GOOD',
      status: 'ACTIVE',
      availableQty: 4,
      reservedQty: 0,
      version: 1,
      g2pk: 'STOCK#paginated#piece',
      pointLatitude: 19.076,
      pointLongitude: 72.8777
    });

    // Lot 2 (page 2): slightly further, but 10 available (covers 6 in a single pickup)
    store.set(keyOf('LOT#l2', 'PROFILE'), {
      pk: 'LOT#l2',
      sk: 'PROFILE',
      entity: 'INVENTORY_LOT',
      lotId: 'l2',
      organisationId: 'org2',
      collectionPointId: 'pt2',
      itemType: 'paginated',
      unit: 'piece',
      condition: 'GOOD',
      status: 'ACTIVE',
      availableQty: 10,
      reservedQty: 0,
      version: 1,
      g2pk: 'STOCK#paginated#piece',
      pointLatitude: 19.1,
      pointLongitude: 72.9
    });

    const line = {
      pk: 'LINE#r1',
      sk: 'line1',
      lineItemId: 'line1',
      requestId: 'r1',
      itemType: 'paginated',
      unit: 'piece',
      acceptableConditions: ['GOOD'],
      outstandingQty: 6,
      allocatedQty: 0,
      version: 1
    };
    const request = {
      requestId: 'r1',
      organisationId: 'orgA',
      latitude: 19.076,
      longitude: 72.8777,
      urgency: 'HIGH',
      requiredDate: '2026-12-25T00:00:00.000Z',
      destinationAddress: 'Fort, Mumbai'
    };

    const allocs = await reserveForLine(line, request, new Set(), { maxDistanceKm: 50 });
    expect(allocs).toHaveLength(1);
    expect(allocs[0].lotId).toBe('l2');
    expect(allocs[0].allocatedQty).toBe(6);
  });

  it('creates notifications non-blockingly and marks them read', async () => {
    failNextPut = true;
    // Must not throw when storage fails
    await expect(notifyUser('u1', { title: 'Test', body: 'Body', type: 'INFO' })).resolves.toBeUndefined();

    await notifyUser('u1', { title: 'Created', body: 'Request created', type: 'REQUEST_CREATED', resourceId: 'r1' });
    await notifyUser('u1', { title: 'Confirmed', body: 'Delivery confirmed', type: 'DELIVERY_CONFIRMED', resourceId: 'r1' });

    const notifs = [...store.values()].filter((x) => x.entity === 'NOTIFICATION');
    expect(notifs).toHaveLength(2);

    const single = await markNotificationRead('u1', String(notifs[0].notificationId));
    expect(single?.read).toBe(true);

    const count = await markAllNotificationsRead('u1');
    expect(count).toBe(1);
  });
});
