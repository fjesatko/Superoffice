import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { config } from '../config.js';
import { pool, logAudit } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';
import { decryptSecret } from '../lib/crypto.js';
import { createNotification, notifyAllOtherUsers } from '../lib/notifications.js';

const channelSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(300).nullable().optional(),
});

const messageSchema = z.object({
  body: z.string().min(1).max(4000),
  kind: z.enum(['text', 'meeting']).default('text'),
  meta: z.record(z.unknown()).optional(),
});

const meetingSchema = z.object({
  title: z.string().min(1).max(160),
  channelId: z.string().uuid().nullable().optional(),
  targetName: z.string().max(160).nullable().optional(),
  targetEmail: z.string().email().max(200).or(z.literal('')).nullable().optional(),
  sendEmail: z.boolean().default(false),
  mailAccountId: z.string().uuid().nullable().optional(),
});

const announcementSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(4000),
  severity: z.enum(['info', 'important', 'urgent']).default('info'),
  pinned: z.boolean().default(false),
});

function slugifyChannel(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || `kanal-${randomBytes(3).toString('hex')}`;
}

export async function chatRoutes(app: FastifyInstance) {
  // === Team Chat Channels ===
  app.get('/chat/channels', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { rows } = await pool.query(
      `SELECT c.id, c.slug, c.name, c.description, c.created_at,
              COUNT(m.id)::int AS message_count,
              MAX(m.created_at) AS last_message_at
       FROM chat_channels c
       LEFT JOIN chat_messages m ON m.channel_id = c.id
       GROUP BY c.id
       ORDER BY CASE WHEN c.slug = 'obecne' THEN 0 ELSE 1 END, LOWER(c.name) ASC`
    );
    return {
      channels: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description ?? null,
        messageCount: Number(r.message_count ?? 0),
        lastMessageAt: r.last_message_at ? new Date(String(r.last_message_at)).toISOString() : null,
      })),
    };
  });

  app.post('/chat/channels', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = channelSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatný název kanálu.' });
    const d = parsed.data;
    const slug = `${slugifyChannel(d.name)}-${randomBytes(2).toString('hex')}`;
    const { rows } = await pool.query(
      `INSERT INTO chat_channels (slug, name, description, created_by)
       VALUES ($1,$2,$3,$4)
       RETURNING id, slug, name, description, created_at`,
      [slug, d.name.trim(), d.description?.trim() || null, user.id]
    );
    await logAudit(user.id, 'chat.channel.create', 'chat_channel', rows[0].id, { name: d.name });
    return reply.code(201).send({
      channel: {
        id: rows[0].id,
        slug: rows[0].slug,
        name: rows[0].name,
        description: rows[0].description ?? null,
        messageCount: 0,
        lastMessageAt: null,
      },
    });
  });

  // === Chat Messages ===
  app.get('/chat/channels/:channelId/messages', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { channelId } = req.params as { channelId: string };
    const { rows } = await pool.query(
      `SELECT id, channel_id, user_id, author_name, body, kind, meta, created_at
       FROM chat_messages
       WHERE channel_id = $1
       ORDER BY created_at ASC
       LIMIT 250`,
      [channelId]
    );
    return {
      messages: rows.map((r) => ({
        id: r.id,
        channelId: r.channel_id,
        userId: r.user_id ?? null,
        authorName: r.author_name,
        body: r.body,
        kind: r.kind,
        meta: r.meta ?? {},
        createdAt: new Date(String(r.created_at)).toISOString(),
      })),
    };
  });

  app.post('/chat/channels/:channelId/messages', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { channelId } = req.params as { channelId: string };
    const parsed = messageSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Zpráva nesmí být prázdná.' });
    const d = parsed.data;
    const { rows } = await pool.query(
      `INSERT INTO chat_messages (channel_id, user_id, author_name, body, kind, meta)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)
       RETURNING id, channel_id, user_id, author_name, body, kind, meta, created_at`,
      [channelId, user.id, user.fullName, d.body.trim(), d.kind, JSON.stringify(d.meta ?? {})]
    );
    const r = rows[0];
    return reply.code(201).send({
      message: {
        id: r.id,
        channelId: r.channel_id,
        userId: r.user_id ?? null,
        authorName: r.author_name,
        body: r.body,
        kind: r.kind,
        meta: r.meta ?? {},
        createdAt: new Date(String(r.created_at)).toISOString(),
      },
    });
  });

  app.delete('/chat/messages/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const { rows } = await pool.query(
      `DELETE FROM chat_messages WHERE id = $1 AND (user_id = $2 OR $3 = 'admin') RETURNING id`,
      [id, user.id, user.role]
    );
    if (rows.length === 0) return reply.code(404).send({ error: 'Zpráva nenalezena nebo nemáš oprávnění.' });
    return { ok: true };
  });

  // === Video Meetings ===
  app.get('/meetings', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { rows } = await pool.query(
      `SELECT id, title, room_name, host_id, host_name, target_name, target_email, created_at
       FROM meetings
       ORDER BY created_at DESC
       LIMIT 30`
    );
    return {
      meetings: rows.map((r) => ({
        id: r.id,
        title: r.title,
        roomName: r.room_name,
        hostId: r.host_id ?? null,
        hostName: r.host_name,
        targetName: r.target_name ?? null,
        targetEmail: r.target_email ?? null,
        createdAt: new Date(String(r.created_at)).toISOString(),
      })),
    };
  });

  app.post('/meetings', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = meetingSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Zadej název schůzky.' });
    const d = parsed.data;
    const clean = slugifyChannel(d.title).replace(/-/g, '');
    const roomName = `SuperOffice-${clean.slice(0, 20) || 'Call'}-${randomBytes(4).toString('hex')}`;
    const targetName = d.targetName?.trim() || null;
    const targetEmail = d.targetEmail?.trim() || null;

    const { rows } = await pool.query(
      `INSERT INTO meetings (title, room_name, host_id, host_name, target_name, target_email)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, title, room_name, host_id, host_name, target_name, target_email, created_at`,
      [d.title.trim(), roomName, user.id, user.fullName, targetName, targetEmail]
    );
    const m = rows[0];
    const inviteUrl = `${config.publicWebUrl.replace(/\/$/, '')}/meet?room=${encodeURIComponent(m.room_name)}&title=${encodeURIComponent(m.title)}`;

    if (d.channelId) {
      const targetLabel = targetName ? ` (pro: ${targetName})` : targetEmail ? ` (pro: ${targetEmail})` : '';
      await pool.query(
        `INSERT INTO chat_messages (channel_id, user_id, author_name, body, kind, meta)
         VALUES ($1,$2,$3,$4,'meeting',$5::jsonb)`,
        [
          d.channelId,
          user.id,
          user.fullName,
          `Sdílení plochy / videohovor: ${m.title}${targetLabel}`,
          JSON.stringify({ roomName: m.room_name, meetingTitle: m.title, targetName }),
        ]
      );
    }

    let emailSent = false;
    let emailError: string | null = null;
    if (d.sendEmail && targetEmail) {
      try {
        const accRes = d.mailAccountId
          ? await pool.query(
              `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
              [d.mailAccountId, user.id]
            )
          : await pool.query(
              `SELECT * FROM mail_accounts WHERE user_id = $1 OR is_shared = TRUE ORDER BY created_at ASC LIMIT 1`,
              [user.id]
            );
        const acc = accRes.rows[0];
        if (!acc) {
          emailError = 'Není nastaven žádný e-mailový účet pro odeslání pozvánky.';
        } else {
          const password = decryptSecret(acc.password_enc);
          const transporter = nodemailer.createTransport({
            host: acc.smtp_host,
            port: acc.smtp_port,
            secure: acc.smtp_secure,
            auth: { user: acc.username, pass: password },
          });
          await transporter.sendMail({
            from: `"${user.fullName}" <${acc.email_address}>`,
            to: targetEmail,
            subject: `Pozvánka ke sdílení obrazovky: ${m.title}`,
            text: `Dobrý den,\n\n${user.fullName} Vás zve ke sdílení obrazovky / videohovoru „${m.title}“.\n\nOdkaz pro připojení:\n${inviteUrl}\n`,
            html: `<p>Dobrý den${targetName ? ` (${targetName})` : ''},</p><p><strong>${user.fullName}</strong> Vás zve ke sdílení obrazovky / videohovoru <strong>${m.title}</strong>.</p><p><a href="${inviteUrl}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;border-radius:8px;text-decoration:none;font-weight:600">Připojit se ke sdílení</a></p><p style="font-size:12px;color:#64748b">${inviteUrl}</p>`,
          });
          emailSent = true;
        }
      } catch (err) {
        emailError = err instanceof Error ? err.message : 'Odeslání e-mailu selhalo.';
      }
    }

    await logAudit(user.id, 'meeting.create', 'meeting', m.id, {
      title: m.title,
      roomName,
      targetName,
      targetEmail,
      emailSent,
    });
    if (targetEmail) {
      const uRes = await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE LOWER(email) = $1 AND is_active = TRUE LIMIT 1`,
        [targetEmail.toLowerCase()]
      );
      const targetUser = uRes.rows[0];
      if (targetUser && targetUser.id !== user.id) {
        await createNotification({
          userId: targetUser.id,
          actorName: user.fullName,
          title: `Pozvánka ke sdílení plochy: ${m.title}`,
          body: `${user.fullName} s tebou chce sdílet obrazovku nebo zahájit videohovor.`,
          href: `/meet?room=${encodeURIComponent(m.room_name)}&title=${encodeURIComponent(m.title)}`,
          kind: 'meeting',
        });
      }
    }
    return reply.code(201).send({
      meeting: {
        id: m.id,
        title: m.title,
        roomName: m.room_name,
        hostId: m.host_id ?? null,
        hostName: m.host_name,
        targetName: m.target_name ?? null,
        targetEmail: m.target_email ?? null,
        createdAt: new Date(String(m.created_at)).toISOString(),
      },
      inviteUrl,
      emailSent,
      emailError,
    });
  });

  // === Company Announcements Board ===
  app.get('/announcements', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { rows } = await pool.query(
      `SELECT id, title, body, severity, pinned, author_id, author_name, created_at
       FROM announcements
       ORDER BY pinned DESC, created_at DESC
       LIMIT 50`
    );
    return {
      announcements: rows.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        severity: r.severity,
        pinned: Boolean(r.pinned),
        authorId: r.author_id ?? null,
        authorName: r.author_name,
        createdAt: new Date(String(r.created_at)).toISOString(),
      })),
    };
  });

  app.post('/announcements', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatné oznámení.' });
    const d = parsed.data;
    const { rows } = await pool.query(
      `INSERT INTO announcements (title, body, severity, pinned, author_id, author_name)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, title, body, severity, pinned, author_id, author_name, created_at`,
      [d.title.trim(), d.body.trim(), d.severity, d.pinned, user.id, user.fullName]
    );
    const r = rows[0];
    await logAudit(user.id, 'announcement.create', 'announcement', r.id, { title: r.title });
    await notifyAllOtherUsers({
      excludeUserId: user.id,
      actorName: user.fullName,
      title: `Nové oznámení: ${r.title}`,
      body: r.body,
      href: '/',
      kind: 'announcement',
    });
    return reply.code(201).send({
      announcement: {
        id: r.id,
        title: r.title,
        body: r.body,
        severity: r.severity,
        pinned: Boolean(r.pinned),
        authorId: r.author_id ?? null,
        authorName: r.author_name,
        createdAt: new Date(String(r.created_at)).toISOString(),
      },
    });
  });

  app.delete('/announcements/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const { rows } = await pool.query(
      `DELETE FROM announcements WHERE id = $1 AND (author_id = $2 OR $3 = 'admin') RETURNING id`,
      [id, user.id, user.role]
    );
    if (rows.length === 0) return reply.code(404).send({ error: 'Oznámení nenalezeno.' });
    return { ok: true };
  });
}
