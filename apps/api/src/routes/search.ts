import type { FastifyInstance } from 'fastify';
import { pool } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';

export async function searchRoutes(app: FastifyInstance): Promise<void> {
  app.get('/search', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const rawQ = String((req.query as { q?: string }).q ?? '').trim();
    if (rawQ.length < 2) {
      return { results: [] };
    }
    const pattern = `%${rawQ.toLowerCase()}%`;

    const [filesRes, contactsRes, tasksRes, notesRes, eventsRes] = await Promise.all([
      pool.query(
        `SELECT id, name, extension FROM files WHERE LOWER(name) LIKE $1 ORDER BY updated_at DESC LIMIT 6`,
        [pattern]
      ),
      pool.query(
        `SELECT id, name, company_name, ico, email FROM contacts
         WHERE LOWER(name) LIKE $1 OR LOWER(COALESCE(company_name,'')) LIKE $1 OR LOWER(COALESCE(ico,'')) LIKE $1 OR LOWER(COALESCE(email,'')) LIKE $1
         ORDER BY LOWER(name) ASC LIMIT 6`,
        [pattern]
      ),
      pool.query(
        `SELECT id, title, status, due_date FROM tasks
         WHERE LOWER(title) LIKE $1 OR LOWER(COALESCE(description,'')) LIKE $1
         ORDER BY updated_at DESC LIMIT 6`,
        [pattern]
      ),
      pool.query(
        `SELECT id, title, category FROM wiki_notes
         WHERE LOWER(title) LIKE $1 OR LOWER(content) LIKE $1
         ORDER BY updated_at DESC LIMIT 6`,
        [pattern]
      ),
      pool.query(
        `SELECT id, title, start_at FROM calendar_events
         WHERE LOWER(title) LIKE $1 OR LOWER(COALESCE(location,'')) LIKE $1
         ORDER BY start_at DESC LIMIT 6`,
        [pattern]
      ),
    ]);

    const results: Array<{
      id: string;
      type: 'file' | 'contact' | 'task' | 'note' | 'event';
      title: string;
      subtitle: string;
      href: string;
    }> = [
      ...filesRes.rows.map((r) => ({
        id: `file-${r.id}`,
        type: 'file' as const,
        title: r.name,
        subtitle: `Soubor (.${r.extension})`,
        href: ['docx', 'xlsx', 'pptx', 'pdf', 'txt'].includes(String(r.extension).toLowerCase())
          ? `/editor/${r.id}`
          : '/files',
      })),
      ...contactsRes.rows.map((r) => ({
        id: `contact-${r.id}`,
        type: 'contact' as const,
        title: r.name,
        subtitle: [r.ico ? `IČO ${r.ico}` : null, r.email || r.company_name].filter(Boolean).join(' • ') || 'Kontakt (CRM)',
        href: '/contacts',
      })),
      ...tasksRes.rows.map((r) => ({
        id: `task-${r.id}`,
        type: 'task' as const,
        title: r.title,
        subtitle: `Úkol • ${r.status}`,
        href: '/tasks',
      })),
      ...notesRes.rows.map((r) => ({
        id: `note-${r.id}`,
        type: 'note' as const,
        title: r.title,
        subtitle: `Wiki • ${r.category}`,
        href: '/notes',
      })),
      ...eventsRes.rows.map((r) => ({
        id: `event-${r.id}`,
        type: 'event' as const,
        title: r.title,
        subtitle: `Kalendář • ${new Date(String(r.start_at)).toLocaleDateString('cs-CZ')}`,
        href: '/calendar',
      })),
    ];

    return { results };
  });
}
