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

  app.get('/notifications/badges', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const [notifRes, openTasksRes, todayEventsRes, triageUnreadRes] = await Promise.all([
      pool.query<{ route: string; cnt: string }>(
        `SELECT
           COALESCE(
             NULLIF(SPLIT_PART(SPLIT_PART(COALESCE(href, '/'), '?', 1), '/', 2), ''),
             ''
           ) AS route,
           COUNT(*)::text AS cnt
         FROM notifications
         WHERE user_id = $1 AND is_read = FALSE
         GROUP BY route`,
        [user.id]
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM tasks
         WHERE status <> 'done' AND (assignee_id = $1 OR created_by = $1)`,
        [user.id]
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM calendar_events
         WHERE owner_id = $1
           AND start_at >= DATE_TRUNC('day', NOW())
           AND start_at < DATE_TRUNC('day', NOW()) + INTERVAL '1 day'`,
        [user.id]
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM mail_triage t
         JOIN mail_accounts a ON a.id = t.account_id
         WHERE (a.user_id = $1 OR a.is_shared = TRUE)
           AND t.is_read = FALSE`,
        [user.id]
      ),
    ]);

    const notifByHref: Record<string, number> = {};
    for (const r of notifRes.rows) {
      const key = r.route ? `/${r.route}` : '/';
      notifByHref[key] = (notifByHref[key] ?? 0) + Number(r.cnt);
    }

    const openTasks = Number(openTasksRes.rows[0]?.cnt ?? 0);
    const todayEvents = Number(todayEventsRes.rows[0]?.cnt ?? 0);
    const triageUnread = Number(triageUnreadRes.rows[0]?.cnt ?? 0);

    const badges: Record<string, number> = {
      '/mail': Math.max(triageUnread, notifByHref['/mail'] ?? 0),
      '/tasks': openTasks + (notifByHref['/tasks'] ?? 0),
      '/calendar': todayEvents + (notifByHref['/calendar'] ?? 0),
      '/files': notifByHref['/files'] ?? 0,
      '/design': notifByHref['/design'] ?? 0,
      '/notes': notifByHref['/notes'] ?? 0,
      '/chat': notifByHref['/chat'] ?? 0,
      '/meet': notifByHref['/meet'] ?? 0,
      '/contacts': notifByHref['/contacts'] ?? 0,
      '/timesheet': notifByHref['/timesheet'] ?? 0,
      '/settings': notifByHref['/settings'] ?? 0,
      '/install': notifByHref['/install'] ?? 0,
    };

    return {
      badges,
      meta: {
        mailTriageUnread: triageUnread,
        openTasks,
        todayEvents,
        notifications: notifByHref,
      },
    };
  });
}
