import crypto from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { AppDb } from '../../db/client.js';
import {
  notificationPreferences,
  notifications,
  webhookDeliveries,
  webhookEndpoints,
} from '../../db/schema.js';
import { scopedWhere } from '../../common/tenant.js';

export const MANDATORY_NOTIFICATION_EVENTS = new Set([
  'approval.required',
  'leave.approved',
  'leave.rejected',
  'task.overdue',
  'document.expiring',
  'policy.published',
]);

export function signWebhookPayload(secret: string, rawBody: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

export async function dispatchWebhookEvent(
  db: AppDb,
  orgId: string,
  eventType: string,
  data: Record<string, unknown>,
) {
  const endpoints = await db
    .select()
    .from(webhookEndpoints)
    .where(scopedWhere(webhookEndpoints, orgId, eq(webhookEndpoints.status, 'active')));

  const matching = endpoints.filter((ep) => ep.events.includes(eventType));
  if (matching.length === 0) return;

  const eventPayload = {
    id: `evt_${crypto.randomUUID()}`,
    type: eventType,
    org_id: orgId,
    created_at: new Date().toISOString(),
    data,
  };
  const rawBody = JSON.stringify(eventPayload);

  for (const ep of matching) {
    const signature = signWebhookPayload(ep.secret, rawBody);
    const deliveryId = crypto.randomUUID();
    await db.insert(webhookDeliveries).values({
      id: deliveryId,
      orgId,
      endpointId: ep.id,
      eventType,
      payload: eventPayload,
      signature,
      status: 'queued',
      attempts: 0,
    });
  }
}

export async function emitNotification(
  db: AppDb,
  orgId: string,
  userId: string,
  event: string,
  title: string,
  body: string,
  link?: string,
) {
  const prefRows = await db
    .select()
    .from(notificationPreferences)
    .where(
      and(
        eq(notificationPreferences.orgId, orgId),
        eq(notificationPreferences.userId, userId),
        eq(notificationPreferences.event, event),
      ),
    )
    .limit(1);

  const channels = prefRows[0]?.channels ?? ['in_app', 'email'];
  const effectiveChannels = MANDATORY_NOTIFICATION_EVENTS.has(event)
    ? Array.from(new Set([...channels, 'in_app']))
    : channels;

  if (effectiveChannels.includes('in_app')) {
    await db.insert(notifications).values({
      id: crypto.randomUUID(),
      orgId,
      userId,
      event,
      title,
      body,
      link: link ?? null,
      channel: 'in_app',
    });
  }
}

export async function listUserNotifications(db: AppDb, orgId: string, userId: string) {
  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.orgId, orgId), eq(notifications.userId, userId)))
    .orderBy(desc(notifications.sentAt))
    .limit(50);

  return rows.map((r) => ({
    id: r.id,
    event: r.event,
    title: r.title,
    body: r.body,
    link: r.link,
    channel: r.channel,
    read_at: r.readAt ? r.readAt.toISOString() : null,
    sent_at: r.sentAt.toISOString(),
  }));
}

export async function markNotificationRead(
  db: AppDb,
  orgId: string,
  userId: string,
  notificationId: string,
) {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.orgId, orgId),
        eq(notifications.userId, userId),
        eq(notifications.id, notificationId),
        isNull(notifications.readAt),
      ),
    );
  return { id: notificationId, read: true };
}
