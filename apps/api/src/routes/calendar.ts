import type { FastifyInstance } from 'fastify';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { pool, logAudit } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';
import { decryptSecret, encryptSecret } from '../lib/crypto.js';
import { buildIcsExport } from '../lib/ics.js';
import { syncCalendarSourceViaApi } from '../lib/calendarApi.js';

const CALENDAR_SETTINGS_KEY = 'calendar';

const calendarSettingsSchema = z.object({
  workdayStartHour: z.number().int().min(0).max(12).default(7),
  workdayEndHour: z.number().int().min(13).max(23).default(20),
  showWeekends: z.boolean().default(true),
  defaultView: z.enum(['month', 'week', 'gantt', 'agenda']).default('month'),
  defaultDurationMinutes: z.number().int().min(15).max(480).default(60),
  defaultReminderMinutes: z.number().int().min(0).max(1440).default(30),
  defaultMailAccountId: z.string().uuid().nullable().default(null),
});

const eventSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(4000).nullable().optional(),
  startAt: z.string().min(1),
  endAt: z.string().min(1),
  allDay: z.boolean().default(false),
  location: z.string().max(240).nullable().optional(),
  category: z.enum(['company', 'meeting', 'revision', 'dispatch', 'task']).default('company'),
  ownerId: z.string().uuid().nullable().optional(),
  progress: z.number().int().min(0).max(100).default(0),
  attendees: z.array(z.string().email()).max(50).default([]),
  reminderMinutes: z.number().int().min(0).max(10080).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

const patchEventSchema = eventSchema.partial();

const sourceSchema = z.object({
  name: z.string().min(1).max(120),
  provider: z.enum(['icloud', 'google', 'caldav', 'ics']),
  url: z.string().url().optional(),
  calendarId: z.string().max(240).optional(),
  username: z.string().max(240).nullable().optional(),
  password: z.string().max(2000).nullable().optional(),
  accessToken: z.string().max(2000).nullable().optional(),
  refreshToken: z.string().max(2000).nullable().optional(),
  clientId: z.string().max(500).nullable().optional(),
  clientSecret: z.string().max(500).nullable().optional(),
  defaultCategory: z.enum(['company', 'meeting', 'revision', 'dispatch', 'task']).default('company'),
});

function mapEvent(r: Record<string, unknown>) {
  return {
    id: r.id,
    title: r.title,
    description: r.description ?? null,
    startAt: new Date(String(r.start_at)).toISOString(),
    endAt: new Date(String(r.end_at)).toISOString(),
    allDay: Boolean(r.all_day),
    location: r.location ?? null,
    category: r.category,
    ownerId: r.owner_id ?? null,
    ownerName: r.owner_name ?? 'Systém',
    source: r.source ?? 'portal',
    progress: Number(r.progress ?? 0),
    attendees: Array.isArray(r.attendees) ? r.attendees : [],
    reminderMinutes: r.reminder_minutes !== null && r.reminder_minutes !== undefined ? Number(r.reminder_minutes) : null,
    latitude: r.latitude !== null && r.latitude !== undefined ? Number(r.latitude) : null,
    longitude: r.longitude !== null && r.longitude !== undefined ? Number(r.longitude) : null,
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapSource(r: Record<string, unknown>) {
  return {
    id: r.id,
    name: r.name,
    provider: r.provider,
    url: r.url,
    username: r.username ?? null,
    hasPassword: Boolean(r.password_enc),
    defaultCategory: r.default_category,
    lastSyncAt: r.last_sync_at ? new Date(String(r.last_sync_at)).toISOString() : null,
    lastError: r.last_error ?? null,
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

export async function calendarRoutes(app: FastifyInstance): Promise<void> {
  app.get('/calendar/settings', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const res = await pool.query(`SELECT value FROM app_settings WHERE key = $1 LIMIT 1`, [CALENDAR_SETTINGS_KEY]);
    const val = (res.rows[0]?.value ?? {}) as Record<string, unknown>;
    return reply.send({
      workdayStartHour: Number(val.workdayStartHour ?? 7),
      workdayEndHour: Number(val.workdayEndHour ?? 20),
      showWeekends: typeof val.showWeekends === 'boolean' ? val.showWeekends : true,
      defaultView: String(val.defaultView ?? 'month'),
      defaultDurationMinutes: Number(val.defaultDurationMinutes ?? 60),
      defaultReminderMinutes: Number(val.defaultReminderMinutes ?? 30),
      defaultMailAccountId: typeof val.defaultMailAccountId === 'string' ? val.defaultMailAccountId : null,
    });
  });

  app.put('/calendar/settings', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = calendarSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatné nastavení kalendáře.' });
    }
    await pool.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [CALENDAR_SETTINGS_KEY, JSON.stringify(parsed.data)]
    );
    await logAudit(user.id, 'calendar.settings.update', 'settings', CALENDAR_SETTINGS_KEY, parsed.data);
    return reply.send({ ok: true, ...parsed.data });
  });

  app.post('/calendar/events/:id/notify', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { mode?: 'invite' | 'reminder'; accountId?: string; message?: string };
    const mode = body.mode === 'reminder' ? 'reminder' : 'invite';

    const evRes = await pool.query(`SELECT * FROM calendar_events WHERE id = $1 LIMIT 1`, [id]);
    const ev = evRes.rows[0];
    if (!ev) return reply.code(404).send({ error: 'Událost nenalezena.' });

    const attendees: string[] = Array.isArray(ev.attendees) ? ev.attendees : [];
    if (attendees.length === 0) {
      return reply.code(400).send({ error: 'Událost nemá žádné účastníky (zadej e-maily účastníků).' });
    }

    let accountId = body.accountId || null;
    if (!accountId) {
      const cfgRes = await pool.query(`SELECT value FROM app_settings WHERE key = $1 LIMIT 1`, [CALENDAR_SETTINGS_KEY]);
      accountId = (cfgRes.rows[0]?.value?.defaultMailAccountId as string | undefined) ?? null;
    }
    const accRes = accountId
      ? await pool.query(
          `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
          [accountId, user.id]
        )
      : await pool.query(
          `SELECT * FROM mail_accounts WHERE user_id = $1 OR is_shared = TRUE ORDER BY created_at DESC LIMIT 1`,
          [user.id]
        );
    const acc = accRes.rows[0];
    if (!acc) {
      return reply.code(400).send({ error: 'Není připojen žádný e-mailový účet pro odeslání pozvánek.' });
    }

    const icsContent = buildIcsExport([
      {
        id: ev.id,
        title: ev.title,
        description: ev.description,
        location: ev.location,
        startAt: new Date(ev.start_at),
        endAt: new Date(ev.end_at),
        allDay: Boolean(ev.all_day),
        latitude: ev.latitude !== null && ev.latitude !== undefined ? Number(ev.latitude) : null,
        longitude: ev.longitude !== null && ev.longitude !== undefined ? Number(ev.longitude) : null,
      },
    ]).replace('BEGIN:VCALENDAR', 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST');

    const hasCoords = ev.latitude !== null && ev.latitude !== undefined && ev.longitude !== null && ev.longitude !== undefined;
    const latStr = hasCoords ? Number(ev.latitude).toFixed(6) : '';
    const lngStr = hasCoords ? Number(ev.longitude).toFixed(6) : '';
    const navQuery = hasCoords ? `${latStr},${lngStr}` : encodeURIComponent(String(ev.location || ''));
    const osmUrl = hasCoords
      ? `https://www.openstreetmap.org/?mlat=${latStr}&mlon=${lngStr}#map=16/${latStr}/${lngStr}`
      : `https://www.openstreetmap.org/search?query=${encodeURIComponent(String(ev.location || ''))}`;
    const googleNavUrl = `https://www.google.com/maps/dir/?api=1&destination=${navQuery}`;
    const wazeNavUrl = hasCoords
      ? `https://waze.com/ul?ll=${latStr},${lngStr}&navigate=yes`
      : `https://waze.com/ul?q=${encodeURIComponent(String(ev.location || ''))}&navigate=yes`;
    const appleNavUrl = `https://maps.apple.com/?daddr=${navQuery}`;

    const navHtml =
      hasCoords || ev.location
        ? `<div style="margin:12px 0;padding:12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc">
            ${hasCoords ? `<p style="margin:0 0 8px;font-size:12px;color:#475569"><strong>Souřadnice GPS:</strong> ${latStr}, ${lngStr}</p>` : ''}
            <p style="margin:0;font-size:13px">
              <strong>Otevřít navigaci:</strong>
              <a href="${osmUrl}" style="color:#2563eb;margin-right:10px">OpenStreetMap</a>
              <a href="${googleNavUrl}" style="color:#2563eb;margin-right:10px">Google Maps</a>
              <a href="${wazeNavUrl}" style="color:#2563eb;margin-right:10px">Waze</a>
              <a href="${appleNavUrl}" style="color:#2563eb">Apple Mapy</a>
            </p>
          </div>`
        : '';

    const navText =
      hasCoords || ev.location
        ? `\n${hasCoords ? `Souřadnice: ${latStr}, ${lngStr}\n` : ''}OpenStreetMap: ${osmUrl}\nNavigace (Google Maps): ${googleNavUrl}\nNavigace (Waze): ${wazeNavUrl}\nNavigace (Apple Mapy): ${appleNavUrl}\n`
        : '';

    const startStr = new Date(ev.start_at).toLocaleString('cs-CZ');
    const endStr = new Date(ev.end_at).toLocaleString('cs-CZ');
    const subject =
      mode === 'invite' ? `Pozvánka: ${ev.title}` : `Připomínka: ${ev.title}`;
    const extraNote = body.message?.trim() ? `<p>${body.message.trim().replace(/\n/g, '<br/>')}</p>` : '';
    const html = `
      <div style="font-family:system-ui,sans-serif;line-height:1.5;color:#0f172a">
        <h2 style="margin:0 0 8px">${mode === 'invite' ? 'Pozvánka na událost' : 'Připomínka události'}: ${ev.title}</h2>
        ${extraNote}
        <p style="margin:6px 0"><strong>Začátek:</strong> ${startStr}<br/>
        <strong>Konec:</strong> ${endStr}${ev.location ? `<br/><strong>Místo:</strong> ${ev.location}` : ''}</p>
        ${navHtml}
        ${ev.description ? `<p>${String(ev.description).replace(/\n/g, '<br/>')}</p>` : ''}
        <p style="font-size:12px;color:#64748b;margin-top:16px">Odesláno ze SuperOffice Kalendáře. Příloha <code>.ics</code> umožní uložení do iPhone / Google / Outlook kalendáře.</p>
      </div>`;

    const transporter = nodemailer.createTransport({
      host: acc.smtp_host,
      port: acc.smtp_port,
      secure: acc.smtp_secure,
      auth: { user: acc.username, pass: decryptSecret(acc.password_enc) },
      connectionTimeout: 12000,
    });

    await transporter.sendMail({
      from: acc.email_address,
      to: attendees.join(', '),
      subject,
      text: `${subject}\nOd: ${startStr}\nDo: ${endStr}${ev.location ? `\nMísto: ${ev.location}` : ''}${navText}${body.message ? `\n\n${body.message}` : ''}`,
      html,
      alternatives: [
        {
          contentType: 'text/calendar; charset="utf-8"; method=REQUEST',
          content: icsContent,
        },
      ],
      attachments: [
        {
          filename: 'pozvanka.ics',
          contentType: 'text/calendar; charset="utf-8"; method=REQUEST',
          content: icsContent,
        },
      ],
    });

    await logAudit(user.id, mode === 'invite' ? 'calendar.invite.send' : 'calendar.reminder.send', 'calendar_event', id, {
      attendeesCount: attendees.length,
    });

    return reply.send({ ok: true, sentTo: attendees.length });
  });

  app.get('/calendar/events', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { from, to } = req.query as { from?: string; to?: string };
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (from) {
      params.push(from);
      conditions.push(`e.end_at >= $${params.length}::timestamptz`);
    }
    if (to) {
      params.push(to);
      conditions.push(`e.start_at <= $${params.length}::timestamptz`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query(
      `SELECT e.*, COALESCE(u.full_name, 'Systém') AS owner_name
       FROM calendar_events e
       LEFT JOIN users u ON u.id = e.owner_id
       ${where}
       ORDER BY e.start_at ASC
       LIMIT 1000`,
      params
    );

    return reply.send({ events: res.rows.map(mapEvent) });
  });

  app.get('/calendar/upcoming', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const res = await pool.query(
      `SELECT e.*, COALESCE(u.full_name, 'Systém') AS owner_name
       FROM calendar_events e
       LEFT JOIN users u ON u.id = e.owner_id
       WHERE e.end_at >= NOW()
       ORDER BY e.start_at ASC
       LIMIT 8`
    );

    return reply.send({ events: res.rows.map(mapEvent) });
  });

  app.get('/calendar/export.ics', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const res = await pool.query(`SELECT * FROM calendar_events ORDER BY start_at ASC LIMIT 1000`);
    const ics = buildIcsExport(
      res.rows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        location: r.location,
        startAt: new Date(r.start_at),
        endAt: new Date(r.end_at),
        allDay: Boolean(r.all_day),
        latitude: r.latitude !== null && r.latitude !== undefined ? Number(r.latitude) : null,
        longitude: r.longitude !== null && r.longitude !== undefined ? Number(r.longitude) : null,
      }))
    );

    reply.header('Content-Type', 'text/calendar; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="superoffice-kalendar.ics"');
    return reply.send(ics);
  });

  app.post('/calendar/events', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatná událost.' });
    }
    const d = parsed.data;
    const ownerId = d.ownerId ?? user.id;
    const res = await pool.query(
      `INSERT INTO calendar_events (title, description, start_at, end_at, all_day, location, category, owner_id, progress, attendees, reminder_minutes, latitude, longitude)
       VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13)
       RETURNING *`,
      [
        d.title.trim(),
        d.description ?? null,
        d.startAt,
        d.endAt,
        d.allDay,
        d.location ?? null,
        d.category,
        ownerId,
        d.progress,
        JSON.stringify(d.attendees ?? []),
        d.reminderMinutes ?? null,
        d.latitude ?? null,
        d.longitude ?? null,
      ]
    );
    const created = { ...res.rows[0], owner_name: user.fullName };
    await logAudit(user.id, 'calendar.create', 'calendar_event', String(created.id), {
      title: d.title,
      category: d.category,
    });
    return reply.code(201).send({ event: mapEvent(created) });
  });

  app.patch('/calendar/events/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const parsed = patchEventSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatná úprava události.' });

    const d = parsed.data;
    const fields: string[] = [];
    const values: unknown[] = [];
    const add = (col: string, val: unknown, cast = '') => {
      values.push(val);
      fields.push(`${col} = $${values.length}${cast}`);
    };
    if (d.title !== undefined) add('title', d.title.trim());
    if (d.description !== undefined) add('description', d.description);
    if (d.startAt !== undefined) add('start_at', d.startAt, '::timestamptz');
    if (d.endAt !== undefined) add('end_at', d.endAt, '::timestamptz');
    if (d.allDay !== undefined) add('all_day', d.allDay);
    if (d.location !== undefined) add('location', d.location);
    if (d.category !== undefined) add('category', d.category);
    if (d.ownerId !== undefined) add('owner_id', d.ownerId);
    if (d.progress !== undefined) add('progress', d.progress);
    if (d.attendees !== undefined) add('attendees', JSON.stringify(d.attendees), '::jsonb');
    if (d.reminderMinutes !== undefined) add('reminder_minutes', d.reminderMinutes);
    if (d.latitude !== undefined) add('latitude', d.latitude);
    if (d.longitude !== undefined) add('longitude', d.longitude);

    if (fields.length === 0) return reply.send({ ok: true });
    values.push(id);
    const updated = await pool.query(
      `UPDATE calendar_events SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (!updated.rows[0]) return reply.code(404).send({ error: 'Událost nenalezena.' });
    await logAudit(user.id, 'calendar.update', 'calendar_event', id, d);
    return reply.send({ event: mapEvent({ ...updated.rows[0], owner_name: user.fullName }) });
  });

  app.delete('/calendar/events/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const deleted = await pool.query(`DELETE FROM calendar_events WHERE id = $1 RETURNING title`, [id]);
    if (!deleted.rows[0]) return reply.code(404).send({ error: 'Událost nenalezena.' });
    await logAudit(user.id, 'calendar.delete', 'calendar_event', id, { title: deleted.rows[0].title });
    return reply.send({ ok: true });
  });

  // === External Calendar Sources (iCloud CalDAV / Google Calendar ICS / CalDAV) ===
  app.get('/calendar/sources', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const res = await pool.query(
      `SELECT * FROM calendar_sources WHERE user_id = $1 ORDER BY created_at DESC`,
      [user.id]
    );
    return reply.send({ sources: res.rows.map(mapSource) });
  });

  app.post('/calendar/sources', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = sourceSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatný zdroj kalendáře.' });
    }
    const d = parsed.data;
    let resolvedUrl = d.url?.trim() || '';
    let secretPayload: string | null = d.password ?? null;

    if (d.provider === 'google') {
      const calId = d.calendarId?.trim() || 'primary';
      resolvedUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calId)}/events`;
      secretPayload = JSON.stringify({
        type: 'google_oauth',
        calendarId: calId,
        accessToken: d.accessToken?.trim() || undefined,
        refreshToken: d.refreshToken?.trim() || undefined,
        clientId: d.clientId?.trim() || undefined,
        clientSecret: d.clientSecret?.trim() || undefined,
      });
    } else if (!resolvedUrl) {
      resolvedUrl = d.provider === 'icloud' ? 'https://caldav.icloud.com/' : '';
    }
    if (!resolvedUrl) {
      return reply.code(400).send({ error: 'Zadej URL CalDAV API serveru.' });
    }

    const passwordEnc = secretPayload ? encryptSecret(secretPayload) : null;
    const res = await pool.query(
      `INSERT INTO calendar_sources (user_id, name, provider, url, username, password_enc, default_category)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [user.id, d.name.trim(), d.provider, resolvedUrl, d.username ?? null, passwordEnc, d.defaultCategory]
    );
    await logAudit(user.id, 'calendar.source.create', 'calendar_source', res.rows[0].id, {
      name: d.name,
      provider: d.provider,
    });
    return reply.code(201).send({ source: mapSource(res.rows[0]) });
  });

  app.post('/calendar/sources/:id/test', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const srcRes = await pool.query(
      `SELECT * FROM calendar_sources WHERE id = $1 AND (user_id = $2 OR $3 = 'admin') LIMIT 1`,
      [id, user.id, user.role]
    );
    const src = srcRes.rows[0];
    if (!src) return reply.code(404).send({ error: 'Zdroj kalendáře nenalezen.' });

    try {
      const secretRaw = src.password_enc ? decryptSecret(src.password_enc) : null;
      const { events, calendars } = await syncCalendarSourceViaApi({
        provider: src.provider,
        url: src.url,
        username: src.username,
        secretRaw,
      });
      await pool.query(`UPDATE calendar_sources SET last_error = NULL WHERE id = $1`, [id]);
      return reply.send({ ok: true, count: events.length, calendars: calendars ?? [] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test API spojení selhal.';
      await pool.query(`UPDATE calendar_sources SET last_error = $1 WHERE id = $2`, [msg, id]);
      return reply.code(502).send({ error: msg });
    }
  });

  app.delete('/calendar/sources/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    await pool.query(`DELETE FROM calendar_events WHERE source_id = $1`, [id]);
    await pool.query(`DELETE FROM calendar_sources WHERE id = $1 AND (user_id = $2 OR $3 = 'admin')`, [
      id,
      user.id,
      user.role,
    ]);
    return reply.send({ ok: true });
  });

  app.post('/calendar/sources/:id/sync', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const srcRes = await pool.query(
      `SELECT * FROM calendar_sources WHERE id = $1 AND (user_id = $2 OR $3 = 'admin') LIMIT 1`,
      [id, user.id, user.role]
    );
    const src = srcRes.rows[0];
    if (!src) return reply.code(404).send({ error: 'Zdroj kalendáře nenalezen.' });

    try {
      const secretRaw = src.password_enc ? decryptSecret(src.password_enc) : null;
      const { events, calendars } = await syncCalendarSourceViaApi({
        provider: src.provider,
        url: src.url,
        username: src.username,
        secretRaw,
      });

      for (const ev of events) {
        await pool.query(
          `INSERT INTO calendar_events
           (title, description, start_at, end_at, all_day, location, category, owner_id, source, external_uid, source_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (source_id, external_uid)
           WHERE source_id IS NOT NULL AND external_uid IS NOT NULL
           DO UPDATE SET
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             start_at = EXCLUDED.start_at,
             end_at = EXCLUDED.end_at,
             all_day = EXCLUDED.all_day,
             location = EXCLUDED.location,
             updated_at = NOW()`,
          [
            ev.title,
            ev.description,
            ev.startAt.toISOString(),
            ev.endAt.toISOString(),
            ev.allDay,
            ev.location,
            src.default_category,
            user.id,
            src.provider,
            ev.uid,
            src.id,
          ]
        );
      }

      await pool.query(
        `UPDATE calendar_sources SET last_sync_at = NOW(), last_error = NULL WHERE id = $1`,
        [id]
      );
      await logAudit(user.id, 'calendar.source.sync', 'calendar_source', id, { count: events.length });
      return reply.send({ ok: true, synced: events.length, calendars: calendars ?? [] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Synchronizace selhala.';
      await pool.query(`UPDATE calendar_sources SET last_error = $1 WHERE id = $2`, [msg, id]);
      return reply.code(502).send({ error: msg });
    }
  });
}
