import { pool } from '../db/index.js';

export async function createNotification(opts: {
  userId: string;
  actorName?: string | null;
  title: string;
  body?: string | null;
  href?: string | null;
  kind?: 'task' | 'file' | 'meeting' | 'announcement' | 'info';
}): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO notifications (user_id, actor_name, title, body, href, kind)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        opts.userId,
        opts.actorName ?? null,
        opts.title.slice(0, 200),
        opts.body ? opts.body.slice(0, 500) : null,
        opts.href ?? null,
        opts.kind ?? 'info',
      ]
    );
  } catch (err) {
    console.error('Nepodařilo se uložit notifikaci:', err);
  }
}

export async function notifyAllOtherUsers(opts: {
  excludeUserId: string;
  actorName?: string | null;
  title: string;
  body?: string | null;
  href?: string | null;
  kind?: 'task' | 'file' | 'meeting' | 'announcement' | 'info';
}): Promise<void> {
  try {
    const res = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE is_active = TRUE AND id <> $1`,
      [opts.excludeUserId]
    );
    await Promise.all(
      res.rows.map((r) =>
        createNotification({
          userId: r.id,
          actorName: opts.actorName,
          title: opts.title,
          body: opts.body,
          href: opts.href,
          kind: opts.kind,
        })
      )
    );
  } catch (err) {
    console.error('Nepodařilo se rozeslat hromadnou notifikaci:', err);
  }
}
