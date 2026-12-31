import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { UpdateNotificationPrefsSchema } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { notificationPreferences } from '../../db/schema.js';
import { Errors } from '../../common/errors.js';
import {
  MANDATORY_NOTIFICATION_EVENTS,
  listUserNotifications,
  markNotificationRead,
} from './service.js';

export function registerNotificationRoutes(app: FastifyInstance, db: AppDb) {
  app.get('/api/v1/notifications', async (request) => {
    const ctx = request.auth!;
    if (!ctx.actorId) throw Errors.unauthorized();
    const data = await listUserNotifications(db, ctx.orgId, ctx.actorId);
    return { data };
  });

  app.post<{ Params: { id: string } }>('/api/v1/notifications/:id/read', async (request) => {
    const ctx = request.auth!;
    if (!ctx.actorId) throw Errors.unauthorized();
    return markNotificationRead(db, ctx.orgId, ctx.actorId, request.params.id);
  });

  app.get('/api/v1/notification-preferences', async (request) => {
    const ctx = request.auth!;
    if (!ctx.actorId) throw Errors.unauthorized();
    const rows = await db
      .select()
      .from(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.orgId, ctx.orgId),
          eq(notificationPreferences.userId, ctx.actorId),
        ),
      );
    return {
      data: rows.map((r) => ({
        event: r.event,
        channels: r.channels,
        mandatory: MANDATORY_NOTIFICATION_EVENTS.has(r.event),
      })),
    };
  });

  app.put('/api/v1/notification-preferences', async (request) => {
    const ctx = request.auth!;
    if (!ctx.actorId) throw Errors.unauthorized();
    const body = UpdateNotificationPrefsSchema.parse(request.body);

    for (const pref of body.preferences) {
      const channels = MANDATORY_NOTIFICATION_EVENTS.has(pref.event)
        ? Array.from(new Set([...pref.channels, 'in_app']))
        : pref.channels;

      const existing = await db
        .select({ id: notificationPreferences.id })
        .from(notificationPreferences)
        .where(
          and(
            eq(notificationPreferences.orgId, ctx.orgId),
            eq(notificationPreferences.userId, ctx.actorId),
            eq(notificationPreferences.event, pref.event),
          ),
        )
        .limit(1);

      if (existing[0]) {
        await db
          .update(notificationPreferences)
          .set({ channels, updatedAt: new Date() })
          .where(eq(notificationPreferences.id, existing[0].id));
      } else {
        await db.insert(notificationPreferences).values({
          id: crypto.randomUUID(),
          orgId: ctx.orgId,
          userId: ctx.actorId,
          event: pref.event,
          channels,
        });
      }
    }

    return { updated: true };
  });
}
