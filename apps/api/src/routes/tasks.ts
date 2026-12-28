import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, logAudit } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';
import { createNotification } from '../lib/notifications.js';

const taskSchema = z.object({
  title: z.string().min(1).max(240),
  description: z.string().max(4000).nullable().optional(),
  status: z.enum(['todo', 'in_progress', 'review', 'done']).default('todo'),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  contactId: z.string().uuid().nullable().optional(),
  sortOrder: z.number().int().min(0).default(0),
});

const patchTaskSchema = taskSchema.partial();

function statusToProgress(status: string): number {
  switch (status) {
    case 'in_progress':
      return 40;
    case 'review':
      return 80;
    case 'done':
      return 100;
    default:
      return 0;
  }
}

async function syncTaskCalendarEvent(task: {
  id: string;
  title: string;
  description: string | null;
  status: string;
  dueDate: string | null;
  assigneeId: string | null;
  fallbackOwnerId: string;
  calendarEventId: string | null;
}): Promise<string | null> {
  if (!task.dueDate) {
    if (task.calendarEventId) {
      await pool.query("DELETE FROM calendar_events WHERE id = $1 AND source = 'kanban'", [
        task.calendarEventId,
      ]);
      await pool.query('UPDATE tasks SET calendar_event_id = NULL WHERE id = $1', [task.id]);
    }
    return null;
  }

  const startAt = `${task.dueDate}T09:00:00.000Z`;
  const endAt = `${task.dueDate}T10:00:00.000Z`;
  const ownerId = task.assigneeId || task.fallbackOwnerId;
  const progress = statusToProgress(task.status);

  if (task.calendarEventId) {
    const upd = await pool.query(
      `UPDATE calendar_events
       SET title = $1,
           description = $2,
           start_at = $3,
           end_at = $4,
           all_day = TRUE,
           owner_id = $5,
           progress = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING id`,
      [task.title, task.description, startAt, endAt, ownerId, progress, task.calendarEventId]
    );
    if (upd.rows.length > 0) return task.calendarEventId;
  }

  const ins = await pool.query(
    `INSERT INTO calendar_events (
       title, description, start_at, end_at, all_day, category, owner_id, source, progress, external_uid
     ) VALUES ($1,$2,$3,$4,TRUE,'task',$5,'kanban',$6,$7)
     RETURNING id`,
    [task.title, task.description, startAt, endAt, ownerId, progress, `kanban-${task.id}`]
  );
  const newEventId = ins.rows[0].id as string;
  await pool.query('UPDATE tasks SET calendar_event_id = $1 WHERE id = $2', [newEventId, task.id]);
  return newEventId;
}

function formatDateOnly(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(val).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function mapTask(r: Record<string, unknown>) {
  return {
    id: r.id,
    title: r.title,
    description: r.description ?? null,
    status: r.status,
    priority: r.priority,
    dueDate: formatDateOnly(r.due_date),
    assigneeId: r.assignee_id ?? null,
    assigneeName: r.assignee_name ?? null,
    contactId: r.contact_id ?? null,
    contactName: r.contact_name ?? null,
    calendarEventId: r.calendar_event_id ?? null,
    createdBy: r.created_by ?? null,
    sortOrder: Number(r.sort_order ?? 0),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

export async function tasksRoutes(app: FastifyInstance) {
  app.get('/tasks/summary', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const countsRes = await pool.query<{ status: string; cnt: string }>(
      `SELECT status, COUNT(*)::text AS cnt
       FROM tasks
       WHERE assignee_id = $1 OR created_by = $1
       GROUP BY status`,
      [user.id]
    );
    const counts: Record<'todo' | 'in_progress' | 'review' | 'done', number> = {
      todo: 0,
      in_progress: 0,
      review: 0,
      done: 0,
    };
    for (const r of countsRes.rows) {
      if (r.status in counts) {
        counts[r.status as keyof typeof counts] = Number(r.cnt);
      }
    }

    const openRes = await pool.query(
      `SELECT t.*, u.full_name AS assignee_name, c.name AS contact_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       LEFT JOIN contacts c ON c.id = t.contact_id
       WHERE t.status <> 'done'
         AND (t.assignee_id = $1 OR t.created_by = $1)
       ORDER BY
         CASE t.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END ASC,
         t.due_date ASC NULLS LAST,
         t.created_at DESC
       LIMIT 6`,
      [user.id]
    );

    const contactsCountRes = await pool.query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM contacts WHERE owner_id = $1',
      [user.id]
    );

    return {
      counts,
      openCount: counts.todo + counts.in_progress + counts.review,
      contactsCount: Number(contactsCountRes.rows[0]?.cnt ?? 0),
      upcomingTasks: openRes.rows.map(mapTask),
    };
  });

  app.get('/tasks', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { status, priority, assigneeId, q } = req.query as {
      status?: string;
      priority?: string;
      assigneeId?: string;
      q?: string;
    };
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (status && ['todo', 'in_progress', 'review', 'done'].includes(status)) {
      params.push(status);
      clauses.push(`t.status = $${params.length}`);
    }
    if (priority && ['low', 'normal', 'high', 'urgent'].includes(priority)) {
      params.push(priority);
      clauses.push(`t.priority = $${params.length}`);
    }
    if (assigneeId) {
      params.push(assigneeId);
      clauses.push(`t.assignee_id = $${params.length}`);
    }
    if (q && q.trim()) {
      params.push(`%${q.trim().toLowerCase()}%`);
      const idx = params.length;
      clauses.push(`(LOWER(t.title) LIKE $${idx} OR LOWER(COALESCE(t.description,'')) LIKE $${idx})`);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT t.*, u.full_name AS assignee_name, c.name AS contact_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       LEFT JOIN contacts c ON c.id = t.contact_id
       ${where}
       ORDER BY
         CASE t.status WHEN 'todo' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'review' THEN 3 ELSE 4 END ASC,
         CASE t.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END ASC,
         t.due_date ASC NULLS LAST,
         t.created_at DESC`,
      params
    );

    return { tasks: rows.map(mapTask) };
  });

  app.post('/tasks', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = taskSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatná data úkolu.', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const { rows } = await pool.query(
      `INSERT INTO tasks (title, description, status, priority, due_date, assignee_id, contact_id, created_by, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        d.title.trim(),
        d.description?.trim() || null,
        d.status,
        d.priority,
        d.dueDate || null,
        d.assigneeId || null,
        d.contactId || null,
        user.id,
        d.sortOrder,
      ]
    );

    const taskId = rows[0].id as string;
    await syncTaskCalendarEvent({
      id: taskId,
      title: d.title.trim(),
      description: d.description?.trim() || null,
      status: d.status,
      dueDate: d.dueDate || null,
      assigneeId: d.assigneeId || null,
      fallbackOwnerId: user.id,
      calendarEventId: null,
    });

    const full = await pool.query(
      `SELECT t.*, u.full_name AS assignee_name, c.name AS contact_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       LEFT JOIN contacts c ON c.id = t.contact_id
       WHERE t.id = $1`,
      [taskId]
    );
    await logAudit(user.id, 'task.create', 'task', taskId, { title: d.title, status: d.status });
    if (d.assigneeId && d.assigneeId !== user.id) {
      await createNotification({
        userId: d.assigneeId,
        actorName: user.fullName,
        title: `Nový přiřazený úkol: ${d.title.trim()}`,
        body: d.dueDate ? `Termín: ${d.dueDate}` : `Priorita: ${d.priority}`,
        href: '/tasks',
        kind: 'task',
      });
    }
    return reply.code(201).send({ task: mapTask(full.rows[0]) });
  });

  app.patch('/tasks/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const parsed = patchTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatná data úkolu.', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const fieldMap: Array<[keyof typeof d, string]> = [
      ['title', 'title'],
      ['description', 'description'],
      ['status', 'status'],
      ['priority', 'priority'],
      ['dueDate', 'due_date'],
      ['assigneeId', 'assignee_id'],
      ['contactId', 'contact_id'],
      ['sortOrder', 'sort_order'],
    ];

    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [jsKey, col] of fieldMap) {
      if (jsKey in d) {
        const val = d[jsKey];
        params.push(typeof val === 'string' ? val.trim() || null : val ?? null);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (sets.length === 0) {
      return reply.code(400).send({ error: 'Žádné pole ke změně.' });
    }
    params.push(id);
    sets.push('updated_at = NOW()');

    const upd = await pool.query(
      `UPDATE tasks SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (upd.rows.length === 0) {
      return reply.code(404).send({ error: 'Úkol nenalezen.' });
    }

    const row = upd.rows[0];
    await syncTaskCalendarEvent({
      id: row.id,
      title: row.title,
      description: row.description ?? null,
      status: row.status,
      dueDate: formatDateOnly(row.due_date),
      assigneeId: row.assignee_id ?? null,
      fallbackOwnerId: user.id,
      calendarEventId: row.calendar_event_id ?? null,
    });

    const full = await pool.query(
      `SELECT t.*, u.full_name AS assignee_name, c.name AS contact_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       LEFT JOIN contacts c ON c.id = t.contact_id
       WHERE t.id = $1`,
      [id]
    );
    await logAudit(user.id, 'task.update', 'task', id, { title: full.rows[0].title, status: full.rows[0].status });
    const targetAssignee = row.assignee_id as string | null;
    if (targetAssignee && targetAssignee !== user.id) {
      const assignedNow = 'assigneeId' in d && d.assigneeId === targetAssignee;
      await createNotification({
        userId: targetAssignee,
        actorName: user.fullName,
        title: assignedNow
          ? `Byl ti přiřazen úkol: ${row.title}`
          : `Úkol byl upraven: ${row.title}`,
        body: `Stav: ${row.status}${row.due_date ? ` • Termín: ${formatDateOnly(row.due_date)}` : ''}`,
        href: '/tasks',
        kind: 'task',
      });
    }
    return { task: mapTask(full.rows[0]) };
  });

  app.delete('/tasks/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const { rows } = await pool.query(
      'DELETE FROM tasks WHERE id = $1 RETURNING id, title, calendar_event_id',
      [id]
    );
    if (rows.length === 0) {
      return reply.code(404).send({ error: 'Úkol nenalezen.' });
    }
    if (rows[0].calendar_event_id) {
      await pool.query("DELETE FROM calendar_events WHERE id = $1 AND source = 'kanban'", [
        rows[0].calendar_event_id,
      ]);
    }
    await logAudit(user.id, 'task.delete', 'task', id, { title: rows[0].title });
    return { ok: true };
  });
}
