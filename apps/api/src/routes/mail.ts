import crypto from 'node:crypto';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { pool, logAudit } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';
import { classifyEmail } from '../lib/ai.js';
import { decryptSecret, encryptSecret } from '../lib/crypto.js';
import { isOfficeEditable } from '../lib/onlyoffice.js';
import { enqueueDocumentIndex } from '../lib/queue.js';
import { saveBuffer } from '../lib/storage.js';
import { resolveStorageKeyForUserFile, resolveUserNasRoot } from './files.js';
import { ensureAutoReplyTables, syncAccountAutoReplies } from '../lib/mailAutoSync.js';

const accountSchema = z.object({
  label: z.string().min(1).max(120),
  emailAddress: z.string().email(),
  imapHost: z.string().min(1).max(200),
  imapPort: z.number().int().min(1).max(65535).default(993),
  imapSecure: z.boolean().default(true),
  smtpHost: z.string().min(1).max(200),
  smtpPort: z.number().int().min(1).max(65535).default(465),
  smtpSecure: z.boolean().default(true),
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(500),
  isShared: z.boolean().default(false),
  signature: z.string().max(4000).optional().default(''),
});

const sendMailSchema = z.object({
  to: z.string().min(3).max(1000),
  cc: z.string().max(1000).optional(),
  bcc: z.string().max(1000).optional(),
  subject: z.string().min(1).max(300),
  text: z.string().max(100000).optional(),
  html: z.string().max(200000).optional(),
  inReplyTo: z.string().max(500).optional(),
  references: z.array(z.string().max(500)).optional(),
  attachments: z
    .array(
      z.object({
        filename: z.string().min(1).max(200),
        contentType: z.string().max(150).optional(),
        contentBase64: z.string().max(20_000_000),
      })
    )
    .max(10)
    .optional(),
});

const flagsSchema = z.object({
  folder: z.string().min(1).max(200).default('INBOX'),
  seen: z.boolean().optional(),
  flagged: z.boolean().optional(),
});

function mapAccount(r: Record<string, unknown>) {
  return {
    id: r.id,
    label: r.label,
    emailAddress: r.email_address,
    imapHost: r.imap_host,
    imapPort: r.imap_port,
    imapSecure: r.imap_secure,
    smtpHost: r.smtp_host,
    smtpPort: r.smtp_port,
    smtpSecure: r.smtp_secure,
    username: r.username,
    isShared: r.is_shared,
    signature: typeof r.signature === 'string' ? r.signature : '',
    lastTestOk: r.last_test_ok,
    lastError: r.last_error,
    lastCheckedAt: r.last_checked_at ? new Date(String(r.last_checked_at)).toISOString() : null,
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function createImapClient(acc: Record<string, unknown>, password: string): ImapFlow {
  return new ImapFlow({
    host: String(acc.imap_host),
    port: Number(acc.imap_port),
    secure: Boolean(acc.imap_secure),
    auth: { user: String(acc.username), pass: password },
    logger: false,
    connectionTimeout: 12000,
  });
}

function extractAddresses(addr: unknown): string[] {
  if (!addr) return [];
  const list = Array.isArray(addr) ? addr : [addr];
  const out: string[] = [];
  for (const item of list) {
    const val = (item as { value?: Array<{ address?: string; name?: string }> })?.value;
    if (Array.isArray(val)) {
      for (const v of val) {
        if (v.address) out.push(v.name ? `${v.name} <${v.address}>` : v.address);
      }
    }
  }
  return out;
}

const unreadCountCache = new Map<string, { count: number; perAccount: Record<string, number>; ts: number }>();
const UNREAD_CACHE_TTL_MS = 60_000;

export async function mailRoutes(app: FastifyInstance): Promise<void> {
  app.get('/mail/unread-count', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const cached = unreadCountCache.get(user.id);
    if (cached && Date.now() - cached.ts < UNREAD_CACHE_TTL_MS) {
      return reply.send({ unreadCount: cached.count, perAccount: cached.perAccount, cached: true });
    }

    const res = await pool.query(
      `SELECT id, imap_host, imap_port, imap_secure, username, password_enc
       FROM mail_accounts
       WHERE user_id = $1 OR is_shared = TRUE`,
      [user.id]
    );

    const perAccount: Record<string, number> = {};
    let total = 0;

    await Promise.all(
      res.rows.map(async (acc) => {
        const client = createImapClient(acc, decryptSecret(acc.password_enc));
        try {
          await client.connect();
          const st = await client.status('INBOX', { unseen: true });
          const unseen = Number(st.unseen ?? 0);
          perAccount[String(acc.id)] = unseen;
          total += unseen;
          await client.logout();
        } catch {
          perAccount[String(acc.id)] = 0;
          try {
            client.close();
          } catch {
            // ignore
          }
        }
      })
    );

    unreadCountCache.set(user.id, { count: total, perAccount, ts: Date.now() });
    return reply.send({ unreadCount: total, perAccount, cached: false });
  });
  app.get('/mail/accounts', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const res = await pool.query(
      `SELECT id, label, email_address, imap_host, imap_port, imap_secure,
              smtp_host, smtp_port, smtp_secure, username, is_shared, signature,
              last_test_ok, last_error, last_checked_at, created_at
       FROM mail_accounts
       WHERE user_id = $1 OR is_shared = TRUE
       ORDER BY created_at DESC`,
      [user.id]
    );

    return reply.send({ accounts: res.rows.map(mapAccount) });
  });

  app.post('/mail/accounts', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const parsed = accountSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatná konfigurace účtu.' });
    }

    const d = parsed.data;
    const isShared = user.role === 'admin' ? d.isShared : false;
    const passwordEnc = encryptSecret(d.password);

    const res = await pool.query(
      `INSERT INTO mail_accounts
       (user_id, label, email_address, imap_host, imap_port, imap_secure,
        smtp_host, smtp_port, smtp_secure, username, password_enc, is_shared, signature)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING id, label, email_address, imap_host, imap_port, imap_secure,
                 smtp_host, smtp_port, smtp_secure, username, is_shared, signature,
                 last_test_ok, last_error, last_checked_at, created_at`,
      [
        user.id,
        d.label.trim(),
        d.emailAddress.toLowerCase(),
        d.imapHost.trim(),
        d.imapPort,
        d.imapSecure,
        d.smtpHost.trim(),
        d.smtpPort,
        d.smtpSecure,
        d.username.trim(),
        passwordEnc,
        isShared,
        d.signature ?? '',
      ]
    );

    const account = mapAccount(res.rows[0]);
    await logAudit(user.id, 'mail.account.create', 'mail_account', String(account.id), {
      emailAddress: d.emailAddress,
      imapHost: d.imapHost,
    });

    return reply.code(201).send({ account });
  });

  app.delete('/mail/accounts/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const deleted = await pool.query(
      `DELETE FROM mail_accounts
       WHERE id = $1 AND (user_id = $2 OR $3 = 'admin')
       RETURNING id, email_address`,
      [id, user.id, user.role]
    );
    if (!deleted.rows[0]) return reply.code(404).send({ error: 'E-mailový účet nenalezen.' });
    await logAudit(user.id, 'mail.account.delete', 'mail_account', id, {
      emailAddress: deleted.rows[0].email_address,
    });
    return reply.send({ ok: true });
  });

  app.patch('/mail/accounts/:id/signature', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const parsed = z.object({ signature: z.string().max(4000) }).safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatný podpis (max. 4000 znaků).' });
    }
    const updated = await pool.query(
      `UPDATE mail_accounts
       SET signature = $1
       WHERE id = $2 AND (user_id = $3 OR is_shared = TRUE)
       RETURNING id`,
      [parsed.data.signature, id, user.id]
    );
    if (!updated.rowCount) {
      return reply.code(404).send({ error: 'E-mailový účet nenalezen.' });
    }
    await logAudit(user.id, 'mail.account.signature.update', 'mail_account', id, {});
    return reply.send({ ok: true, signature: parsed.data.signature });
  });

  app.post('/mail/accounts/:id/test', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const password = decryptSecret(acc.password_enc);
    let imapOk = false;
    let smtpOk = false;
    const errors: string[] = [];

    const client = createImapClient(acc, password);
    try {
      await client.connect();
      await client.logout();
      imapOk = true;
    } catch (err) {
      errors.push(`IMAP: ${err instanceof Error ? err.message : 'chyba připojení'}`);
    }

    try {
      const transporter = nodemailer.createTransport({
        host: acc.smtp_host,
        port: acc.smtp_port,
        secure: acc.smtp_secure,
        auth: { user: acc.username, pass: password },
        connectionTimeout: 10000,
      });
      await transporter.verify();
      smtpOk = true;
    } catch (err) {
      errors.push(`SMTP: ${err instanceof Error ? err.message : 'chyba připojení'}`);
    }

    const ok = imapOk && smtpOk;
    const errText = errors.length > 0 ? errors.join(' | ') : null;
    await pool.query(
      `UPDATE mail_accounts SET last_test_ok = $1, last_error = $2, last_checked_at = NOW() WHERE id = $3`,
      [ok, errText, id]
    );
    return reply.send({ ok, imapOk, smtpOk, error: errText });
  });

  app.get('/mail/accounts/:id/folders', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const client = createImapClient(acc, decryptSecret(acc.password_enc));
    try {
      await client.connect();
      const boxes = await client.list();
      const folders: Array<{ path: string; name: string; specialUse: string | null; unseen: number }> = [];
      for (const box of boxes) {
        let unseen = 0;
        try {
          const st = await client.status(box.path, { unseen: true });
          unseen = st.unseen ?? 0;
        } catch {
          unseen = 0;
        }
        folders.push({
          path: box.path,
          name: box.name,
          specialUse: box.specialUse ?? null,
          unseen,
        });
      }
      await client.logout();
      return reply.send({ folders });
    } catch (err) {
      return reply.code(502).send({
        error: `Nepodařilo se načíst složky: ${err instanceof Error ? err.message : 'chyba IMAP'}`,
      });
    }
  });

  // Označení e-mailu z Dashboardu jako přečtený / vyřízený (zmizí z přehledu důležitých)
  app.post('/mail/triage/mark-read', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const schema = z.object({
      accountId: z.string().uuid(),
      folder: z.string().min(1).max(200).default('INBOX'),
      uid: z.number().int().positive(),
      isRead: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatné parametry zprávy.' });
    const d = parsed.data;

    await pool.query(
      `UPDATE mail_triage SET is_read = $1
       WHERE account_id = $2 AND folder = $3 AND uid = $4`,
      [d.isRead, d.accountId, d.folder, d.uid]
    );
    await logAudit(user.id, 'mail.triage.mark_read', 'mail_triage', `${d.accountId}:${d.uid}`, {
      isRead: d.isRead,
    });
    return reply.send({ ok: true });
  });

  // Dashboard AI přehled důležitosti e-mailů (zobrazuje jen nepřečtené důležité)
  app.get('/mail/triage/summary', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const countsRes = await pool.query(
      `SELECT t.priority, COUNT(*)::int AS count
       FROM mail_triage t
       JOIN mail_accounts a ON a.id = t.account_id
       WHERE (a.user_id = $1 OR a.is_shared = TRUE)
         AND (t.priority <> 'high' OR t.is_read = FALSE)
       GROUP BY t.priority`,
      [user.id]
    );
    const counts: Record<'high' | 'normal' | 'low', number> = { high: 0, normal: 0, low: 0 };
    for (const r of countsRes.rows) {
      if (r.priority === 'high') counts.high = Number(r.count);
      else if (r.priority === 'normal') counts.normal = Number(r.count);
      else if (r.priority === 'low') counts.low = Number(r.count);
    }

    const mapRow = (r: Record<string, unknown>) => ({
      accountId: r.account_id,
      folder: r.folder,
      uid: r.uid,
      subject: r.subject,
      fromName: r.from_name,
      fromAddress: r.from_address,
      messageDate: r.message_date ? new Date(String(r.message_date)).toISOString() : null,
      priority: r.priority,
      category: r.category,
      summary: r.summary,
      suggestedAction: r.suggested_action,
      source: r.source,
      analyzedAt: new Date(String(r.analyzed_at)).toISOString(),
    });

    const [importantRes, lowRes] = await Promise.all([
      pool.query(
        `SELECT t.*
         FROM mail_triage t
         JOIN mail_accounts a ON a.id = t.account_id
         WHERE (a.user_id = $1 OR a.is_shared = TRUE) AND t.priority = 'high' AND t.is_read = FALSE
         ORDER BY COALESCE(t.message_date, t.analyzed_at) DESC
         LIMIT 8`,
        [user.id]
      ),
      pool.query(
        `SELECT t.*
         FROM mail_triage t
         JOIN mail_accounts a ON a.id = t.account_id
         WHERE (a.user_id = $1 OR a.is_shared = TRUE) AND t.priority = 'low'
         ORDER BY COALESCE(t.message_date, t.analyzed_at) DESC
         LIMIT 6`,
        [user.id]
      ),
    ]);

    return reply.send({
      counts,
      important: importantRes.rows.map(mapRow),
      lowPriority: lowRes.rows.map(mapRow),
    });
  });

  // Roztřídění zpráv pomocí AI (nebo chytré heuristiky bez API klíče)
  app.post('/mail/accounts/:id/triage', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { folder?: string };
    const folder = body.folder || 'INBOX';

    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const client = createImapClient(acc, decryptSecret(acc.password_enc));
    let analyzed = 0;
    let aiCount = 0;
    try {
      await client.connect();
      const lock = await client.getMailboxLock(folder);
      try {
        const total = client.mailbox ? client.mailbox.exists : 0;
        if (total > 0) {
          const start = Math.max(1, total - 19);
          for await (const msg of client.fetch(`${start}:*`, { source: true, envelope: true, flags: true, uid: true })) {
            if (!msg.source) continue;
            const parsed = await simpleParser(msg.source);
            const fromVal = parsed.from?.value?.[0];
            const fromName = fromVal?.name || fromVal?.address || 'Neznámý odesílatel';
            const fromAddress = fromVal?.address || '';
            const subject = parsed.subject || '(bez předmětu)';
            const msgDate = parsed.date ? new Date(parsed.date) : null;
            const isSeen = msg.flags?.has('\\Seen') ?? false;

            const triage = await classifyEmail({
              subject,
              fromName,
              fromAddress,
              text: parsed.text || '',
            });
            if (triage.source === 'ai') aiCount++;

            await pool.query(
              `INSERT INTO mail_triage
               (account_id, folder, uid, subject, from_name, from_address, message_date,
                priority, category, summary, suggested_action, source, is_read, analyzed_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
               ON CONFLICT (account_id, folder, uid) DO UPDATE SET
                 subject = EXCLUDED.subject,
                 from_name = EXCLUDED.from_name,
                 from_address = EXCLUDED.from_address,
                 message_date = EXCLUDED.message_date,
                 priority = EXCLUDED.priority,
                 category = EXCLUDED.category,
                 summary = EXCLUDED.summary,
                 suggested_action = EXCLUDED.suggested_action,
                 source = EXCLUDED.source,
                 is_read = EXCLUDED.is_read,
                 analyzed_at = NOW()`,
              [
                id,
                folder,
                msg.uid,
                subject,
                fromName,
                fromAddress,
                msgDate,
                triage.priority,
                triage.category,
                triage.summary,
                triage.suggestedAction,
                triage.source,
                isSeen,
              ]
            );
            analyzed++;
          }
        }
      } finally {
        lock.release();
      }
      await client.logout();
      await logAudit(user.id, 'mail.triage', 'mail_account', id, { folder, analyzed, aiCount });
      return reply.send({ ok: true, analyzed, mode: aiCount > 0 ? 'ai' : 'heuristic' });
    } catch (err) {
      return reply.code(502).send({
        error: `AI třídění selhalo: ${err instanceof Error ? err.message : 'chyba IMAP'}`,
      });
    }
  });

  app.get('/mail/accounts/:id/messages', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const { folder = 'INBOX', filter = 'all' } = req.query as { folder?: string; filter?: string };
    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const client = createImapClient(acc, decryptSecret(acc.password_enc));
    try {
      await client.connect();
      const lock = await client.getMailboxLock(folder);
      const messages: Array<{
        uid: number;
        subject: string;
        from: string;
        fromAddress: string;
        date: string | null;
        seen: boolean;
        flagged: boolean;
        messageId: string | null;
      }> = [];
      try {
        const total = client.mailbox ? client.mailbox.exists : 0;
        if (total > 0) {
          for await (const msg of client.fetch('1:*', { envelope: true, flags: true, uid: true })) {
            const seen = msg.flags?.has('\\Seen') ?? false;
            const flagged = msg.flags?.has('\\Flagged') ?? false;
            if (filter === 'unseen' && seen) continue;
            if (filter === 'flagged' && !flagged) continue;
            const fromAddr = msg.envelope?.from?.[0];
            messages.push({
              uid: msg.uid,
              subject: msg.envelope?.subject || '(bez předmětu)',
              from: fromAddr?.name || fromAddr?.address || 'Neznámý odesílatel',
              fromAddress: fromAddr?.address || '',
              date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : null,
              seen,
              flagged,
              messageId: msg.envelope?.messageId ?? null,
            });
          }
        }
      } finally {
        lock.release();
      }
      await client.logout();

      // Merge AI triage metadata from PostgreSQL
      const triageRes = await pool.query(
        `SELECT uid, priority, category, summary, suggested_action, source
         FROM mail_triage WHERE account_id = $1 AND folder = $2`,
        [id, folder]
      );
      const triageMap = new Map<
        number,
        { priority: string; category: string; summary: string; suggestedAction: string | null; source: string }
      >();
      for (const t of triageRes.rows) {
        triageMap.set(Number(t.uid), {
          priority: t.priority,
          category: t.category,
          summary: t.summary,
          suggestedAction: t.suggested_action,
          source: t.source,
        });
      }

      const enriched = messages
        .reverse()
        .map((m) => ({
          ...m,
          triage: triageMap.get(m.uid) ?? null,
        }))
        .filter((m) => {
          if (filter === 'important') return m.triage?.priority === 'high';
          return true;
        });

      return reply.send({ messages: enriched, total: enriched.length });
    } catch (err) {
      return reply.code(502).send({
        error: `Nepodařilo se načíst schránku: ${err instanceof Error ? err.message : 'chyba IMAP'}`,
      });
    }
  });

  app.get('/mail/accounts/:id/messages/:uid', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id, uid } = req.params as { id: string; uid: string };
    const { folder = 'INBOX' } = req.query as { folder?: string };
    const uidNum = Number(uid);
    if (!Number.isInteger(uidNum) || uidNum <= 0) {
      return reply.code(400).send({ error: 'Neplatné UID zprávy.' });
    }

    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const client = createImapClient(acc, decryptSecret(acc.password_enc));
    try {
      await client.connect();
      const lock = await client.getMailboxLock(folder);
      try {
        const fetched = await client.fetchOne(
          uidNum,
          { source: true, flags: true, envelope: true, uid: true },
          { uid: true }
        );
        if (!fetched || !fetched.source) {
          return reply.code(404).send({ error: 'Zpráva nenalezena.' });
        }

        const parsed = await simpleParser(fetched.source);
        await client.messageFlagsAdd(uidNum, ['\\Seen'], { uid: true }).catch(() => undefined);
        await pool.query(
          `UPDATE mail_triage SET is_read = TRUE WHERE account_id = $1 AND folder = $2 AND uid = $3`,
          [id, folder, uidNum]
        ).catch(() => undefined);

        const fromVal = parsed.from?.value?.[0];
        const refs = parsed.references
          ? Array.isArray(parsed.references)
            ? parsed.references
            : [parsed.references]
          : [];

        return reply.send({
          message: {
            uid: uidNum,
            folder,
            subject: parsed.subject || '(bez předmětu)',
            from: fromVal?.name || fromVal?.address || 'Neznámý odesílatel',
            fromAddress: fromVal?.address || '',
            to: extractAddresses(parsed.to),
            cc: extractAddresses(parsed.cc),
            date: parsed.date ? parsed.date.toISOString() : null,
            messageId: parsed.messageId ?? null,
            references: refs,
            seen: true,
            flagged: fetched.flags?.has('\\Flagged') ?? false,
            text: parsed.text || '',
            html: typeof parsed.html === 'string' ? parsed.html : null,
            attachments: (parsed.attachments ?? []).map((att, index) => ({
              index,
              filename: att.filename || `priloha-${index + 1}`,
              contentType: att.contentType || 'application/octet-stream',
              size: att.size || att.content?.length || 0,
            })),
          },
        });
      } finally {
        lock.release();
      }
    } catch (err) {
      return reply.code(502).send({
        error: `Nepodařilo se otevřít zprávu: ${err instanceof Error ? err.message : 'chyba IMAP'}`,
      });
    } finally {
      await client.logout().catch(() => undefined);
    }
  });

  app.get('/mail/accounts/:id/messages/:uid/attachments/:index', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id, uid, index } = req.params as { id: string; uid: string; index: string };
    const { folder = 'INBOX' } = req.query as { folder?: string };
    const uidNum = Number(uid);
    const idxNum = Number(index);

    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const client = createImapClient(acc, decryptSecret(acc.password_enc));
    try {
      await client.connect();
      const lock = await client.getMailboxLock(folder);
      try {
        const fetched = await client.fetchOne(uidNum, { source: true }, { uid: true });
        if (!fetched || !fetched.source) return reply.code(404).send({ error: 'Zpráva nenalezena.' });
        const parsed = await simpleParser(fetched.source);
        const att = parsed.attachments?.[idxNum];
        if (!att) return reply.code(404).send({ error: 'Příloha nenalezena.' });

        reply.header('Content-Type', att.contentType || 'application/octet-stream');
        reply.header(
          'Content-Disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(att.filename || `priloha-${idxNum + 1}`)}`
        );
        return reply.send(att.content);
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
  });

  // Uložení přílohy e-mailu přímo do firemního NAS úložiště (DMS)
  app.post('/mail/accounts/:id/messages/:uid/attachments/:index/save-to-nas', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id, uid, index } = req.params as { id: string; uid: string; index: string };
    const body = (req.body ?? {}) as { folder?: string; targetFolderId?: string | null };
    const mailFolder = body.folder || 'INBOX';
    const targetFolderId = body.targetFolderId || null;
    const uidNum = Number(uid);
    const idxNum = Number(index);

    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const client = createImapClient(acc, decryptSecret(acc.password_enc));
    try {
      await client.connect();
      const lock = await client.getMailboxLock(mailFolder);
      try {
        const fetched = await client.fetchOne(uidNum, { source: true }, { uid: true });
        if (!fetched || !fetched.source) return reply.code(404).send({ error: 'Zpráva nenalezena.' });
        const parsed = await simpleParser(fetched.source);
        const att = parsed.attachments?.[idxNum];
        if (!att) return reply.code(404).send({ error: 'Příloha nenalezena.' });

        const safeName = path.basename(att.filename || `priloha-${idxNum + 1}`);
        const extension = path.extname(safeName).replace(/^\./, '').toLowerCase() || 'bin';
        const nasRoot = await resolveUserNasRoot(user.nasFolder);
        const storageKey = await resolveStorageKeyForUserFile(nasRoot, targetFolderId, safeName, extension);
        const finalFileName = path.basename(storageKey);
        const onlyOfficeKey = crypto.randomUUID();
        const buffer = Buffer.from(att.content);

        await saveBuffer(storageKey, buffer);

        const inserted = await pool.query(
          `INSERT INTO files (folder_id, name, mime_type, extension, size_bytes, storage_key, version, onlyoffice_key, uploaded_by, nas_root)
           VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, $9)
           RETURNING id, folder_id, name, mime_type, extension, size_bytes, version, created_at, updated_at`,
          [
            targetFolderId,
            finalFileName,
            att.contentType || 'application/octet-stream',
            extension,
            buffer.length,
            storageKey,
            onlyOfficeKey,
            user.id,
            nasRoot,
          ]
        );
        const r = inserted.rows[0];

        await pool.query(
          `INSERT INTO file_versions (file_id, version, storage_key, size_bytes, created_by)
           VALUES ($1, 1, $2, $3, $4)`,
          [r.id, storageKey, buffer.length, user.id]
        );
        await logAudit(user.id, 'mail.attachment.save_nas', 'file', r.id, {
          name: safeName,
          mailAccountId: id,
          mailUid: uidNum,
          targetFolderId,
        });
        await enqueueDocumentIndex(r.id).catch(() => undefined);

        return reply.code(201).send({
          file: {
            id: r.id,
            folderId: r.folder_id,
            name: r.name,
            mimeType: r.mime_type,
            extension: r.extension,
            sizeBytes: Number(r.size_bytes),
            version: r.version,
            isOfficeEditable: isOfficeEditable(r.extension),
            uploadedBy: user.fullName,
            createdAt: new Date(r.created_at).toISOString(),
            updatedAt: new Date(r.updated_at).toISOString(),
          },
        });
      } finally {
        lock.release();
      }
    } catch (err) {
      return reply.code(502).send({
        error: `Nepodařilo se uložit přílohu na NAS: ${err instanceof Error ? err.message : 'chyba'}`,
      });
    } finally {
      await client.logout().catch(() => undefined);
    }
  });

  app.post('/mail/accounts/:id/messages/:uid/flags', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id, uid } = req.params as { id: string; uid: string };
    const parsed = flagsSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatné příznaky.' });

    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const client = createImapClient(acc, decryptSecret(acc.password_enc));
    try {
      await client.connect();
      const lock = await client.getMailboxLock(parsed.data.folder);
      try {
        const uidNum = Number(uid);
        if (parsed.data.seen === true) await client.messageFlagsAdd(uidNum, ['\\Seen'], { uid: true });
        if (parsed.data.seen === false) await client.messageFlagsRemove(uidNum, ['\\Seen'], { uid: true });
        if (parsed.data.flagged === true) await client.messageFlagsAdd(uidNum, ['\\Flagged'], { uid: true });
        if (parsed.data.flagged === false) await client.messageFlagsRemove(uidNum, ['\\Flagged'], { uid: true });
      } finally {
        lock.release();
      }
      unreadCountCache.delete(user.id);
      return reply.send({ ok: true });
    } finally {
      await client.logout().catch(() => undefined);
    }
  });

  app.delete('/mail/accounts/:id/messages/:uid', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id, uid } = req.params as { id: string; uid: string };
    const { folder = 'INBOX' } = req.query as { folder?: string };

    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const client = createImapClient(acc, decryptSecret(acc.password_enc));
    try {
      await client.connect();
      const lock = await client.getMailboxLock(folder);
      try {
        await client.messageDelete(Number(uid), { uid: true });
      } finally {
        lock.release();
      }
      unreadCountCache.delete(user.id);
      await logAudit(user.id, 'mail.delete', 'mail_account', id, { folder, uid });
      return reply.send({ ok: true });
    } finally {
      await client.logout().catch(() => undefined);
    }
  });

  app.post('/mail/accounts/:id/send', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const parsed = sendMailSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Vyplňte příjemce a předmět zprávy.' });

    const res = await pool.query(
      `SELECT * FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    const acc = res.rows[0];
    if (!acc) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const password = decryptSecret(acc.password_enc);
    try {
      const transporter = nodemailer.createTransport({
        host: acc.smtp_host,
        port: acc.smtp_port,
        secure: acc.smtp_secure,
        auth: { user: acc.username, pass: password },
        connectionTimeout: 12000,
      });

      const mailOptions = {
        from: acc.email_address,
        to: parsed.data.to,
        cc: parsed.data.cc || undefined,
        bcc: parsed.data.bcc || undefined,
        subject: parsed.data.subject,
        text: parsed.data.text || undefined,
        html: parsed.data.html || undefined,
        inReplyTo: parsed.data.inReplyTo || undefined,
        references: parsed.data.references?.length ? parsed.data.references : undefined,
        attachments: (parsed.data.attachments ?? []).map((att) => ({
          filename: att.filename,
          contentType: att.contentType,
          content: Buffer.from(att.contentBase64, 'base64'),
        })),
      };

      const info = await transporter.sendMail(mailOptions);

      // Save a copy of the sent message to the IMAP Sent folder on the server
      let savedToSent = false;
      let sentFolder: string | null = null;
      let sentSaveError: string | null = null;
      const imapClient = createImapClient(acc, password);
      try {
        const rawBuilder = nodemailer.createTransport({ streamTransport: true, buffer: true });
        const rawResult = await rawBuilder.sendMail({
          ...mailOptions,
          messageId: info.messageId || undefined,
          date: new Date(),
        });
        const rawMessage = rawResult.message as Buffer;

        await imapClient.connect();
        const boxes = await imapClient.list();
        const sentNames = new Set([
          'sent',
          'sent items',
          'sent messages',
          'odeslaná pošta',
          'odeslana posta',
          'odeslane',
          'odeslané',
          'inbox.sent',
        ]);
        const found =
          boxes.find((b) => b.specialUse === '\\Sent') ??
          boxes.find((b) => sentNames.has(b.path.toLowerCase()) || sentNames.has(b.name.toLowerCase()));

        let targetSentPath = found?.path ?? 'Sent';
        if (!found) {
          try {
            await imapClient.mailboxCreate(targetSentPath);
          } catch {
            // Folder may already exist or server uses a namespace prefix
            targetSentPath = 'INBOX.Sent';
            await imapClient.mailboxCreate(targetSentPath).catch(() => undefined);
          }
        }

        await imapClient.append(targetSentPath, rawMessage, ['\\Seen'], new Date());
        savedToSent = true;
        sentFolder = targetSentPath;
      } catch (imapErr) {
        sentSaveError = imapErr instanceof Error ? imapErr.message : 'chyba ukládání do Odeslané';
      } finally {
        await imapClient.logout().catch(() => {
          try {
            imapClient.close();
          } catch {
            // ignore
          }
        });
      }

      await logAudit(user.id, 'mail.send', 'mail_account', id, {
        to: parsed.data.to,
        subject: parsed.data.subject,
        attachmentsCount: parsed.data.attachments?.length ?? 0,
        savedToSent,
        sentFolder,
      });
      return reply.send({ ok: true, messageId: info.messageId, savedToSent, sentFolder, sentSaveError });
    } catch (err) {
      return reply.code(502).send({
        error: `E-mail se nepodařilo odeslat: ${err instanceof Error ? err.message : 'chyba SMTP'}`,
      });
    }
  });

  // ── Automatické stahování a pravidla potvrzení přijetí ───────────────────
  const autoReplyRuleSchema = z.object({
    name: z.string().min(1).max(120),
    enabled: z.boolean().optional().default(true),
    keywords: z.string().max(1000).optional().default(''),
    matchField: z.enum(['any', 'subject', 'body', 'from']).optional().default('any'),
    categories: z.string().max(500).optional().default(''),
    replySubject: z.string().min(1).max(300),
    replyBody: z.string().min(1).max(4000),
  });

  app.get('/mail/accounts/:id/auto-replies', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    await ensureAutoReplyTables();
    const { id } = req.params as { id: string };
    const accRes = await pool.query(
      `SELECT id FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    if (!accRes.rows[0]) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const [rulesRes, logRes] = await Promise.all([
      pool.query(
        `SELECT id, account_id, name, enabled, keywords, match_field, categories, reply_subject, reply_body, created_at, updated_at
         FROM mail_auto_reply_rules WHERE account_id = $1 ORDER BY created_at DESC`,
        [id]
      ),
      pool.query(
        `SELECT id, rule_id, sender_email, original_subject, sent_at
         FROM mail_auto_reply_log WHERE account_id = $1 ORDER BY sent_at DESC LIMIT 20`,
        [id]
      ),
    ]);

    return reply.send({
      rules: rulesRes.rows.map((r) => ({
        id: r.id,
        accountId: r.account_id,
        name: r.name,
        enabled: Boolean(r.enabled),
        keywords: r.keywords,
        matchField: r.match_field,
        categories: r.categories,
        replySubject: r.reply_subject,
        replyBody: r.reply_body,
        createdAt: new Date(String(r.created_at)).toISOString(),
        updatedAt: new Date(String(r.updated_at)).toISOString(),
      })),
      log: logRes.rows.map((l) => ({
        id: l.id,
        ruleId: l.rule_id,
        senderEmail: l.sender_email,
        originalSubject: l.original_subject,
        sentAt: new Date(String(l.sent_at)).toISOString(),
      })),
    });
  });

  app.post('/mail/accounts/:id/auto-replies', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    await ensureAutoReplyTables();
    const { id } = req.params as { id: string };
    const parsed = autoReplyRuleSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatná data pravidla.' });

    const accRes = await pool.query(
      `SELECT id FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    if (!accRes.rows[0]) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const d = parsed.data;
    const res = await pool.query(
      `INSERT INTO mail_auto_reply_rules (account_id, name, enabled, keywords, match_field, categories, reply_subject, reply_body)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, account_id, name, enabled, keywords, match_field, categories, reply_subject, reply_body, created_at, updated_at`,
      [id, d.name.trim(), d.enabled, d.keywords.trim(), d.matchField, d.categories.trim(), d.replySubject.trim(), d.replyBody.trim()]
    );
    const r = res.rows[0];
    return reply.code(201).send({
      rule: {
        id: r.id,
        accountId: r.account_id,
        name: r.name,
        enabled: Boolean(r.enabled),
        keywords: r.keywords,
        matchField: r.match_field,
        categories: r.categories,
        replySubject: r.reply_subject,
        replyBody: r.reply_body,
        createdAt: new Date(String(r.created_at)).toISOString(),
        updatedAt: new Date(String(r.updated_at)).toISOString(),
      },
    });
  });

  app.patch('/mail/accounts/:id/auto-replies/:ruleId', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    await ensureAutoReplyTables();
    const { id, ruleId } = req.params as { id: string; ruleId: string };
    const parsed = autoReplyRuleSchema.partial().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatná data pravidla.' });

    const accRes = await pool.query(
      `SELECT id FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    if (!accRes.rows[0]) return reply.code(404).send({ error: 'Účet nenalezen.' });

    const d = parsed.data;
    const res = await pool.query(
      `UPDATE mail_auto_reply_rules
       SET name = COALESCE($1, name),
           enabled = COALESCE($2, enabled),
           keywords = COALESCE($3, keywords),
           match_field = COALESCE($4, match_field),
           categories = COALESCE($5, categories),
           reply_subject = COALESCE($6, reply_subject),
           reply_body = COALESCE($7, reply_body),
           updated_at = NOW()
       WHERE id = $8 AND account_id = $9
       RETURNING id, enabled`,
      [
        d.name?.trim() ?? null,
        d.enabled ?? null,
        d.keywords?.trim() ?? null,
        d.matchField ?? null,
        d.categories?.trim() ?? null,
        d.replySubject?.trim() ?? null,
        d.replyBody?.trim() ?? null,
        ruleId,
        id,
      ]
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'Pravidlo nenalezeno.' });
    return reply.send({ ok: true, id: res.rows[0].id, enabled: Boolean(res.rows[0].enabled) });
  });

  app.delete('/mail/accounts/:id/auto-replies/:ruleId', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    await ensureAutoReplyTables();
    const { id, ruleId } = req.params as { id: string; ruleId: string };
    const accRes = await pool.query(
      `SELECT id FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    if (!accRes.rows[0]) return reply.code(404).send({ error: 'Účet nenalezen.' });

    await pool.query(`DELETE FROM mail_auto_reply_rules WHERE id = $1 AND account_id = $2`, [ruleId, id]);
    return reply.send({ ok: true });
  });

  app.post('/mail/accounts/:id/auto-replies/run', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const accRes = await pool.query(
      `SELECT id FROM mail_accounts WHERE id = $1 AND (user_id = $2 OR is_shared = TRUE) LIMIT 1`,
      [id, user.id]
    );
    if (!accRes.rows[0]) return reply.code(404).send({ error: 'Účet nenalezen.' });

    try {
      const result = await syncAccountAutoReplies(id);
      unreadCountCache.delete(user.id);
      return reply.send({ ok: true, ...result });
    } catch (err) {
      return reply.code(502).send({
        error: `Automatická kontrola pošty selhala: ${err instanceof Error ? err.message : 'chyba'}`,
      });
    }
  });
}
