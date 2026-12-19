import { AppError } from '../../shared/errors.js';
import { get, id, mainTable, now, put, query, record, transact } from '../../database/repository.js';
import { audit } from '../../services/audit.js';
import type { Principal } from '../../shared/types.js';

const RESERVED_STATES = new Set(['TEMPORARILY_RESERVED', 'ACCEPTED', 'DISPATCH_SCHEDULED']);
const IN_TRANSIT_STATES = new Set(['IN_TRANSIT', 'AWAITING_CONFIRMATION']);
const TERMINAL_STATES = new Set(['DELIVERED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'RETURN_PENDING', 'RETURNED']);

export async function reconcileRequest(requestId: string) {
  const reqItem = await get<Record<string, unknown>>(`REQUEST#${requestId}`, 'PROFILE');
  if (!reqItem) return undefined;

  const [linesRes, allocsRes] = await Promise.all([
    query({ IndexName: 'gsi1', KeyConditionExpression: 'g1pk = :p', ExpressionAttributeValues: { ':p': `REQUESTLINES#${requestId}` } }),
    query({ IndexName: 'gsi1', KeyConditionExpression: 'g1pk = :p', ExpressionAttributeValues: { ':p': `REQUEST#${requestId}` } })
  ]);

  const lines = (linesRes.Items ?? []) as Record<string, unknown>[];
  const allocs = (allocsRes.Items ?? []) as Record<string, unknown>[];
  const isCancelled = reqItem.status === 'CANCELLED';

  let totalRequested = 0;
  let totalAllocated = 0;
  let totalInTransit = 0;
  let totalAwaitingConfirmation = 0;
  let totalDelivered = 0;

  const updatedLines: Record<string, unknown>[] = [];

  for (const line of lines) {
    const lineAllocs = allocs.filter((a) => a.lineItemId === line.lineItemId);
    let reservedOrScheduled = 0;
    let inTransit = 0;
    let awaitingConfirmation = 0;
    let delivered = 0;

    for (const a of lineAllocs) {
      const state = String(a.state);
      const qty = Number(a.allocatedQty ?? 0);
      if (RESERVED_STATES.has(state)) {
        reservedOrScheduled += qty;
      } else if (state === 'IN_TRANSIT') {
        inTransit += qty;
      } else if (state === 'AWAITING_CONFIRMATION') {
        inTransit += qty;
        awaitingConfirmation += qty;
      } else if (state === 'DELIVERED') {
        delivered += Number(a.deliveredQty ?? qty);
      } else if (state === 'PARTIALLY_DELIVERED') {
        if (a.confirmedAt) {
          delivered += Number(a.deliveredQty ?? 0);
        } else {
          inTransit += qty;
          awaitingConfirmation += qty;
        }
      }
    }

    const allocated = reservedOrScheduled + inTransit + delivered;
    const requested = Number(line.requestedQty ?? 0);
    const outstanding = isCancelled ? 0 : Math.max(0, requested - allocated);

    let lineStatus = String(line.status ?? 'OPEN');
    if (isCancelled) {
      lineStatus = 'CANCELLED';
    } else if (delivered >= requested && requested > 0) {
      lineStatus = 'FULFILLED';
    } else if (delivered > 0) {
      lineStatus = 'PARTIALLY_DELIVERED';
    } else if (inTransit > 0) {
      lineStatus = 'IN_TRANSIT';
    } else if (allocated >= requested && requested > 0) {
      lineStatus = 'ALLOCATED';
    } else if (allocated > 0) {
      lineStatus = 'PARTIALLY_ALLOCATED';
    } else {
      lineStatus = 'OPEN';
    }

    totalRequested += requested;
    totalAllocated += allocated;
    totalInTransit += inTransit;
    totalAwaitingConfirmation += awaitingConfirmation;
    totalDelivered += delivered;

    const changed =
      Number(line.allocatedQty ?? 0) !== allocated ||
      Number(line.inTransitQty ?? 0) !== inTransit ||
      Number(line.deliveredQty ?? 0) !== delivered ||
      Number(line.outstandingQty ?? 0) !== outstanding ||
      line.status !== lineStatus;

    if (changed) {
      const nextLine = {
        ...line,
        allocatedQty: allocated,
        inTransitQty: inTransit,
        deliveredQty: delivered,
        outstandingQty: outstanding,
        status: lineStatus,
        version: Number(line.version ?? 0) + 1,
        updatedAt: now()
      };
      await put(nextLine as never);
      updatedLines.push(nextLine);
    } else {
      updatedLines.push(line);
    }
  }

  let nextStatus = String(reqItem.status ?? 'PENDING');
  if (!isCancelled) {
    if (totalDelivered >= totalRequested && totalRequested > 0) {
      nextStatus = 'COMPLETED';
    } else if (totalDelivered > 0) {
      nextStatus = 'PARTIALLY_DELIVERED';
    } else if (totalAwaitingConfirmation > 0 && totalAwaitingConfirmation === totalInTransit) {
      nextStatus = 'AWAITING_CONFIRMATION';
    } else if (totalInTransit > 0) {
      nextStatus = 'IN_TRANSIT';
    } else if (totalAllocated >= totalRequested && totalRequested > 0) {
      nextStatus = 'FULLY_ALLOCATED';
    } else if (totalAllocated > 0) {
      nextStatus = 'PARTIALLY_ALLOCATED';
    } else {
      nextStatus = 'PENDING';
    }
  }

  let finalReq = reqItem;
  if (reqItem.status !== nextStatus) {
    finalReq = {
      ...reqItem,
      status: nextStatus,
      version: Number(reqItem.version ?? 0) + 1,
      updatedAt: now()
    };
    await put(finalReq as never);
  }

  return { request: finalReq, items: updatedLines, allocations: allocs };
}

export async function cancelRequest(requestId: string, principal: Principal) {
  const reqItem = await get<Record<string, unknown>>(`REQUEST#${requestId}`, 'PROFILE');
  if (!reqItem || (principal.role !== 'PLATFORM_ADMIN' && reqItem.organisationId !== principal.organisationId)) {
    throw new AppError(404, 'NOT_FOUND', 'Request not found');
  }
  if (reqItem.status === 'COMPLETED') {
    throw new AppError(409, 'INVALID_STATE', 'Completed request cannot be cancelled');
  }
  if (reqItem.status === 'CANCELLED') {
    return reqItem;
  }

  const allocsRes = await query({
    IndexName: 'gsi1',
    KeyConditionExpression: 'g1pk = :p',
    ExpressionAttributeValues: { ':p': `REQUEST#${requestId}` }
  });
  const allocs = (allocsRes.Items ?? []) as Record<string, unknown>[];

  for (const a of allocs) {
    const state = String(a.state);
    if (TERMINAL_STATES.has(state)) continue;

    if (RESERVED_STATES.has(state)) {
      const lot = await get<Record<string, unknown>>(`LOT#${a.lotId}`, 'PROFILE');
      if (!lot) throw new AppError(409, 'INVENTORY_MISSING', 'Allocation inventory lot is missing');

      const tasksRes = await query({
        IndexName: 'gsi1',
        KeyConditionExpression: 'g1pk = :p',
        ExpressionAttributeValues: { ':p': `ALLOCATIONTASK#${a.allocationId}` },
        Limit: 5
      });
      const task = (tasksRes.Items ?? []).find((t) => ['AVAILABLE', 'CLAIMED'].includes(String(t.state)));

      const txItems: NonNullable<Parameters<typeof transact>[0]> = [
        {
          Put: {
            TableName: mainTable,
            Item: {
              ...lot,
              reservedQty: Number(lot.reservedQty) - Number(a.allocatedQty),
              availableQty: Number(lot.availableQty) + Number(a.allocatedQty),
              version: Number(lot.version) + 1,
              updatedAt: now()
            },
            ConditionExpression: '#v = :v AND reservedQty >= :q',
            ExpressionAttributeNames: { '#v': 'version' },
            ExpressionAttributeValues: { ':v': lot.version, ':q': a.allocatedQty }
          }
        },
        {
          Put: {
            TableName: mainTable,
            Item: {
              ...a,
              state: 'CANCELLED',
              cancelledAt: now(),
              version: Number(a.version) + 1,
              updatedAt: now()
            },
            ConditionExpression: '#s = :s AND #v = :v',
            ExpressionAttributeNames: { '#s': 'state', '#v': 'version' },
            ExpressionAttributeValues: { ':s': state, ':v': a.version }
          }
        },
        {
          Put: {
            TableName: mainTable,
            Item: record('MOVEMENT', `MOVEMENT#LOT#${a.lotId}`, `${now()}#${id()}`, {
              lotId: a.lotId,
              type: 'CANCELLED_RELEASE',
              quantity: a.allocatedQty,
              allocationId: a.allocationId,
              actorId: principal.userId
            }),
            ConditionExpression: 'attribute_not_exists(pk)'
          }
        }
      ];

      if (task) {
        txItems.push({
          Put: {
            TableName: mainTable,
            Item: {
              ...task,
              state: 'CANCELLED',
              cancelledAt: now(),
              g2pk: 'TASKS#CANCELLED',
              version: Number(task.version) + 1,
              updatedAt: now()
            },
            ConditionExpression: '#s = :ts AND #v = :tv',
            ExpressionAttributeNames: { '#s': 'state', '#v': 'version' },
            ExpressionAttributeValues: { ':ts': task.state, ':tv': task.version }
          }
        });
      }

      try {
        await transact(txItems);
      } catch {
        throw new AppError(409, 'INVALID_STATE', 'An allocation changed state during cancellation; please retry');
      }
    } else if (IN_TRANSIT_STATES.has(state) || (state === 'PARTIALLY_DELIVERED' && !a.confirmedAt)) {
      try {
        await transact([
          {
            Put: {
              TableName: mainTable,
              Item: {
                ...a,
                state: 'RETURN_PENDING',
                cancellationRequestedAt: now(),
                version: Number(a.version) + 1,
                updatedAt: now()
              },
              ConditionExpression: '#s = :s AND #v = :v',
              ExpressionAttributeNames: { '#s': 'state', '#v': 'version' },
              ExpressionAttributeValues: { ':s': state, ':v': a.version }
            }
          },
          {
            Put: {
              TableName: mainTable,
              Item: record('AUDIT', `AUDIT#ALLOCATION#${a.allocationId}`, `${now()}#${id()}`, {
                actorId: principal.userId,
                action: 'ALLOCATION_RETURN_PENDING',
                resourceType: 'ALLOCATION',
                resourceId: a.allocationId,
                details: { requestId, previousState: state }
              }),
              ConditionExpression: 'attribute_not_exists(pk)'
            }
          }
        ]);
      } catch {
        throw new AppError(409, 'INVALID_STATE', 'An in-transit allocation changed state during cancellation; please retry');
      }
    }
  }

  const cancelledReq = {
    ...reqItem,
    status: 'CANCELLED',
    cancelledAt: now(),
    version: Number(reqItem.version) + 1,
    updatedAt: now()
  };

  await put(
    cancelledReq as never,
    '#s <> :completed',
    { '#s': 'status' },
    { ':completed': 'COMPLETED' }
  );

  await reconcileRequest(requestId);
  await audit(principal.userId, 'REQUEST_CANCELLED', 'REQUEST', String(reqItem.requestId));

  return cancelledReq;
}
