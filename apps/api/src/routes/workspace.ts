import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, logAudit } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';

const noteSchema = z.object({
  title: z.string().min(1).max(200),
  content: z.string().max(30000).default(''),
  category: z.string().min(1).max(60).default('Obecné'),
  pinned: z.boolean().default(false),
});

const patchNoteSchema = noteSchema.partial();

const manualEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hours: z.number().positive().max(24),
  project: z.string().max(160).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  contactId: z.string().uuid().nullable().optional(),
});

const clockInSchema = z.object({
  project: z.string().max(160).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  contactId: z.string().uuid().nullable().optional(),
});

export async function workspaceRoutes(app: FastifyInstance): Promise<void> {
  // === Knowledge Base / Wiki Notes ===
  app.get('/notes', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { q, category } = req.query as { q?: string; category?: string };
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (category && category !== 'all') {
      params.push(category);
      clauses.push(`category = $${params.length}`);
    }
    if (q && q.trim()) {
      params.push(`%${q.trim().toLowerCase()}%`);
      const idx = params.length;
      clauses.push(`(LOWER(title) LIKE $${idx} OR LOWER(content) LIKE $${idx})`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT id, title, content, category, pinned, author_id, author_name, created_at, updated_at
       FROM wiki_notes ${where}
       ORDER BY pinned DESC, updated_at DESC`,
      params
    );
    return {
      notes: rows.map((r) => ({
        id: r.id,
        title: r.title,
        content: r.content,
        category: r.category,
        pinned: Boolean(r.pinned),
        authorId: r.author_id ?? null,
        authorName: r.author_name,
        createdAt: new Date(String(r.created_at)).toISOString(),
        updatedAt: new Date(String(r.updated_at)).toISOString(),
      })),
    };
  });

  app.post('/notes', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = noteSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatná poznámka.' });
    const d = parsed.data;
    const { rows } = await pool.query(
      `INSERT INTO wiki_notes (title, content, category, pinned, author_id, author_name)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [d.title.trim(), d.content, d.category.trim(), d.pinned, user.id, user.fullName]
    );
    const r = rows[0];
    await logAudit(user.id, 'note.create', 'wiki_note', r.id, { title: r.title });
    return reply.code(201).send({
      note: {
        id: r.id,
        title: r.title,
        content: r.content,
        category: r.category,
        pinned: Boolean(r.pinned),
        authorId: r.author_id ?? null,
        authorName: r.author_name,
        createdAt: new Date(String(r.created_at)).toISOString(),
        updatedAt: new Date(String(r.updated_at)).toISOString(),
      },
    });
  });

  app.patch('/notes/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const parsed = patchNoteSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatná změna poznámky.' });
    const d = parsed.data;
    const sets: string[] = [];
    const params: unknown[] = [];
    if (d.title !== undefined) {
      params.push(d.title.trim());
      sets.push(`title = $${params.length}`);
    }
    if (d.content !== undefined) {
      params.push(d.content);
      sets.push(`content = $${params.length}`);
    }
    if (d.category !== undefined) {
      params.push(d.category.trim());
      sets.push(`category = $${params.length}`);
    }
    if (d.pinned !== undefined) {
      params.push(d.pinned);
      sets.push(`pinned = $${params.length}`);
    }
    if (sets.length === 0) return { ok: true };
    params.push(id);
    const { rows } = await pool.query(
      `UPDATE wiki_notes SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (rows.length === 0) return reply.code(404).send({ error: 'Poznámka nenalezena.' });
    const r = rows[0];
    return {
      note: {
        id: r.id,
        title: r.title,
        content: r.content,
        category: r.category,
        pinned: Boolean(r.pinned),
        authorId: r.author_id ?? null,
        authorName: r.author_name,
        createdAt: new Date(String(r.created_at)).toISOString(),
        updatedAt: new Date(String(r.updated_at)).toISOString(),
      },
    };
  });

  app.delete('/notes/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    await pool.query(`DELETE FROM wiki_notes WHERE id = $1`, [id]);
    return { ok: true };
  });

  // === Timesheet / Attendance ===
  app.get('/timesheet', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { month, scope } = req.query as { month?: string; scope?: string };
    const monthFilter = month && /^\d{4}-\d{2}$/.test(month) ? month : new Date().toISOString().slice(0, 7);
    const showAll = scope === 'all' && user.role === 'admin';

    const params: unknown[] = [`${monthFilter}-01`];
    let userClause = '';
    if (!showAll) {
      params.push(user.id);
      userClause = `AND t.user_id = $${params.length}`;
    }

    const [listRes, activeRes] = await Promise.all([
      pool.query(
        `SELECT t.*, c.name AS contact_name
         FROM time_entries t
         LEFT JOIN contacts c ON c.id = t.contact_id
         WHERE t.started_at >= $1::date
           AND t.started_at < ($1::date + INTERVAL '1 month')
           ${userClause}
         ORDER BY t.started_at DESC`,
        params
      ),
      pool.query(
        `SELECT t.*, c.name AS contact_name
         FROM time_entries t
         LEFT JOIN contacts c ON c.id = t.contact_id
         WHERE t.user_id = $1 AND t.ended_at IS NULL
         ORDER BY t.started_at DESC LIMIT 1`,
        [user.id]
      ),
    ]);

    const entries = listRes.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userName: r.user_name,
      startedAt: new Date(String(r.started_at)).toISOString(),
      endedAt: r.ended_at ? new Date(String(r.ended_at)).toISOString() : null,
      durationMinutes: r.duration_minutes !== null ? Number(r.duration_minutes) : null,
      project: r.project ?? null,
      note: r.note ?? null,
      contactId: r.contact_id ?? null,
      contactName: r.contact_name ?? null,
    }));

    const totalMinutes = entries.reduce((sum, e) => sum + (e.durationMinutes ?? 0), 0);
    const activeRow = activeRes.rows[0];

    return {
      month: monthFilter,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      shiftsCount: entries.filter((e) => e.endedAt !== null).length,
      activeEntry: activeRow
        ? {
            id: activeRow.id,
            userId: activeRow.user_id,
            userName: activeRow.user_name,
            startedAt: new Date(String(activeRow.started_at)).toISOString(),
            project: activeRow.project ?? null,
            note: activeRow.note ?? null,
          }
        : null,
      entries,
    };
  });

  app.post('/timesheet/clock-in', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const existing = await pool.query(
      `SELECT id FROM time_entries WHERE user_id = $1 AND ended_at IS NULL LIMIT 1`,
      [user.id]
    );
    if (existing.rows.length > 0) {
      return reply.code(409).send({ error: 'Už máš aktivně spuštěnou směnu.' });
    }
    const parsed = clockInSchema.safeParse(req.body ?? {});
    const d = parsed.success ? parsed.data : {};
    const { rows } = await pool.query(
      `INSERT INTO time_entries (user_id, user_name, started_at, project, note, contact_id)
       VALUES ($1,$2,NOW(),$3,$4,$5)
       RETURNING id, started_at`,
      [user.id, user.fullName, d.project?.trim() || null, d.note?.trim() || null, d.contactId || null]
    );
    return reply.code(201).send({ ok: true, id: rows[0].id, startedAt: new Date(String(rows[0].started_at)).toISOString() });
  });

  app.post('/timesheet/clock-out', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const active = await pool.query(
      `SELECT id, started_at FROM time_entries WHERE user_id = $1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`,
      [user.id]
    );
    const row = active.rows[0];
    if (!row) return reply.code(404).send({ error: 'Nemáš žádnou aktivní směnu.' });

    const mins = Math.max(1, Math.round((Date.now() - new Date(String(row.started_at)).getTime()) / 60000));
    await pool.query(
      `UPDATE time_entries SET ended_at = NOW(), duration_minutes = $1 WHERE id = $2`,
      [mins, row.id]
    );
    return { ok: true, durationMinutes: mins };
  });

  app.post('/timesheet/manual', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = manualEntrySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatný záznam docházky.' });
    const d = parsed.data;
    const mins = Math.round(d.hours * 60);
    const start = new Date(`${d.date}T08:00:00.000Z`);
    const end = new Date(start.getTime() + mins * 60000);
    await pool.query(
      `INSERT INTO time_entries (user_id, user_name, started_at, ended_at, duration_minutes, project, note, contact_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [user.id, user.fullName, start.toISOString(), end.toISOString(), mins, d.project?.trim() || null, d.note?.trim() || null, d.contactId || null]
    );
    return reply.code(201).send({ ok: true });
  });

  app.delete('/timesheet/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    await pool.query(`DELETE FROM time_entries WHERE id = $1 AND (user_id = $2 OR $3 = 'admin')`, [
      id,
      user.id,
      user.role,
    ]);
    return { ok: true };
  });
}
