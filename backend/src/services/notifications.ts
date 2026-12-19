import { id, now, put, query, record } from '../database/repository.js';

export type NotificationInput = {
  title: string;
  body: string;
  type: string;
  resourceId?: string;
};

export async function notifyUser(userId: string, input: NotificationInput): Promise<void> {
  try {
    const notificationId = id();
    await put(
      record('NOTIFICATION', `NOTIFICATION#${notificationId}`, 'PROFILE', {
        notificationId,
        userId,
        title: input.title,
        body: input.body,
        type: input.type,
        resourceId: input.resourceId,
        read: false,
        g2pk: `NOTIFICATIONS#${userId}`,
        g2sk: `${now()}#${notificationId}`
      })
    );
  } catch {
    // Notification persistence must never corrupt or fail the underlying business operation
  }
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const q = await query({
    KeyConditionExpression: 'pk = :p AND sk = :s',
    ExpressionAttributeValues: { ':p': `NOTIFICATION#${notificationId}`, ':s': 'PROFILE' },
    Limit: 1
  });
  const item = q.Items?.[0];
  if (!item || item.userId !== userId) return undefined;
  const updated = { ...item, read: true, readAt: now(), updatedAt: now() };
  await put(updated as never);
  return updated;
}

export async function markAllNotificationsRead(userId: string): Promise<number> {
  const q = await query({
    IndexName: 'gsi2',
    KeyConditionExpression: 'g2pk = :u',
    ExpressionAttributeValues: { ':u': `NOTIFICATIONS#${userId}` },
    Limit: 100
  });
  const unread = (q.Items ?? []).filter((x) => x.read !== true);
  await Promise.all(
    unread.map((item) => put({ ...item, read: true, readAt: now(), updatedAt: now() } as never))
  );
  return unread.length;
}
