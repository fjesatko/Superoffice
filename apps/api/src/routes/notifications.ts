import type { FastifyInstance } from 'fastify';
import { pool } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';

export async function notificationsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/notifications', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const [listRes, countRes] = await Promise.all([
      pool.query(
        `SELECT id, actor_name, title, body, href, kind, is_read, created_at
         FROM notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [user.id]
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM notifications WHERE user_id = $1 AND is_read = FALSE`,
        [user.id]
      ),
    ]);

    return {
      unreadCount: Number(countRes.rows[0]?.cnt ?? 0),
      notifications: listRes.rows.map((r) => ({
        id: r.id,
        actorName: r.actor_name ?? null,
        title: r.title,
        body: r.body ?? null,
        href: r.href ?? null,
        kind: r.kind,
        isRead: Boolean(r.is_read),
        createdAt: new Date(String(r.created_at)).toISOString(),
      })),
    };
  });

  app.post('/notifications/:id/read', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    await pool.query(`UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2`, [
      id,
      user.id,
    ]);
    return { ok: true };
  });

  app.post('/notifications/read-all', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    await pool.query(`UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE`, [
      user.id,
    ]);
    return { ok: true };
  });
}
