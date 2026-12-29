import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { pool, logAudit } from '../db/index.js';
import { decryptSecret } from './crypto.js';
import { createNotification } from './notifications.js';

export interface AutoReplyRuleRow {
  id: string;
  account_id: string;
  name: string;
  enabled: boolean;
  keywords: string;
  match_field: 'any' | 'subject' | 'body' | 'from';
  categories: string;
  reply_subject: string;
  reply_body: string;
  created_at: string;
  updated_at: string;
}

let tablesReady = false;
let syncRunning = false;
const SYNC_INTERVAL_MS = 2 * 60 * 1000;

export async function ensureAutoReplyTables(): Promise<void> {
  if (tablesReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mail_auto_reply_rules (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id UUID NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      keywords TEXT NOT NULL DEFAULT '',
      match_field TEXT NOT NULL DEFAULT 'any'
        CHECK (match_field IN ('any', 'subject', 'body', 'from')),
      categories TEXT NOT NULL DEFAULT '',
      reply_subject TEXT NOT NULL,
      reply_body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_mail_auto_reply_rules_account
      ON mail_auto_reply_rules(account_id);

    CREATE TABLE IF NOT EXISTS mail_auto_reply_log (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id UUID NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
      rule_id UUID REFERENCES mail_auto_reply_rules(id) ON DELETE SET NULL,
      message_uid BIGINT NOT NULL,
      message_id TEXT,
      sender_email TEXT NOT NULL,
      original_subject TEXT,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (account_id, message_uid)
    );
    CREATE INDEX IF NOT EXISTS idx_mail_auto_reply_log_account
      ON mail_auto_reply_log(account_id, sent_at DESC);
  `);
  tablesReady = true;
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isAutomatedOrSelfSender(sender: string, ownEmail: string, autoSubmitted?: string): boolean {
  const s = sender.trim().toLowerCase();
  if (!s || !s.includes('@')) return true;
  if (s === ownEmail.trim().toLowerCase()) return true;
  if (/^(no-?reply|noreply|mailer-daemon|postmaster|bounce|notifications?)@/.test(s)) return true;
  if (autoSubmitted && autoSubmitted.toLowerCase() !== 'no') return true;
  return false;
}

function fillTemplate(template: string, vars: { subject: string; from: string; date: string }): string {
  return template
    .replace(/\{\{\s*subject\s*\}\}/gi, vars.subject)
    .replace(/\{\{\s*from\s*\}\}/gi, vars.from)
    .replace(/\{\{\s*date\s*\}\}/gi, vars.date);
}

function ruleMatches(
  rule: AutoReplyRuleRow,
  msg: { subject: string; body: string; from: string; category?: string | null }
): boolean {
  const kws = rule.keywords
    .split(',')
    .map((k) => normalizeForMatch(k.trim()))
    .filter(Boolean);

  const cats = rule.categories
    .split(',')
    .map((c) => normalizeForMatch(c.trim()))
    .filter(Boolean);

  if (cats.length > 0 && msg.category) {
    const normCat = normalizeForMatch(msg.category);
    if (cats.some((c) => normCat.includes(c))) return true;
  }

  if (kws.length === 0) return false;

  const haystack =
    rule.match_field === 'subject'
      ? msg.subject
      : rule.match_field === 'body'
      ? msg.body
      : rule.match_field === 'from'
      ? msg.from
      : `${msg.subject}\n${msg.from}\n${msg.body}`;

  const normHay = normalizeForMatch(haystack);
  return kws.some((kw) => normHay.includes(kw));
}

export async function syncAccountAutoReplies(accountId: string): Promise<{ checked: number; sent: number }> {
  await ensureAutoReplyTables();

  const accRes = await pool.query(`SELECT * FROM mail_accounts WHERE id = $1 LIMIT 1`, [accountId]);
  const acc = accRes.rows[0];
  if (!acc) return { checked: 0, sent: 0 };

  const rulesRes = await pool.query<AutoReplyRuleRow>(
    `SELECT * FROM mail_auto_reply_rules WHERE account_id = $1 AND enabled = TRUE ORDER BY created_at ASC`,
    [accountId]
  );
  const rules = rulesRes.rows;
  if (rules.length === 0) return { checked: 0, sent: 0 };

  const password = decryptSecret(acc.password_enc);
  const client = new ImapFlow({
    host: acc.imap_host,
    port: acc.imap_port,
    secure: acc.imap_secure,
    auth: { user: acc.username, pass: password },
    logger: false,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    ...(process.env.IMAP_ALLOW_SELF_SIGNED === 'true' ? { tls: { rejectUnauthorized: false } } : {}),
  });

  let checked = 0;
  let sent = 0;

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ seen: false }, { uid: true });
      const recentUids = Array.isArray(uids) ? uids.slice(-30) : [];
      if (recentUids.length === 0) return { checked: 0, sent: 0 };

      const alreadyRes = await pool.query<{ message_uid: string }>(
        `SELECT message_uid::text FROM mail_auto_reply_log WHERE account_id = $1 AND message_uid = ANY($2::bigint[])`,
        [accountId, recentUids]
      );
      const alreadySet = new Set(alreadyRes.rows.map((r) => Number(r.message_uid)));

      const triageRes = await pool.query<{ uid: number; category: string }>(
        `SELECT uid, category FROM mail_triage WHERE account_id = $1 AND folder = 'INBOX' AND uid = ANY($2::int[])`,
        [accountId, recentUids]
      );
      const triageCategoryMap = new Map<number, string>();
      for (const t of triageRes.rows) triageCategoryMap.set(Number(t.uid), t.category);

      const transporter = nodemailer.createTransport({
        host: acc.smtp_host,
        port: acc.smtp_port,
        secure: acc.smtp_secure,
        auth: { user: acc.username, pass: password },
        connectionTimeout: 12000,
      });

      for (const uid of recentUids) {
        if (alreadySet.has(uid)) continue;
        checked++;

        const fetched = await client.fetchOne(uid, { source: true, envelope: true }, { uid: true });
        if (!fetched || !fetched.source) continue;

        const parsed = await simpleParser(fetched.source);
        const sender = parsed.from?.value?.[0]?.address ?? fetched.envelope?.from?.[0]?.address ?? '';
        const senderDisplay = parsed.from?.text || sender;
        const subject = parsed.subject || fetched.envelope?.subject || '(bez předmětu)';
        const body = (parsed.text || '').slice(0, 6000);
        const autoSubmittedHeader = String(parsed.headers.get('auto-submitted') ?? '');

        if (isAutomatedOrSelfSender(sender, acc.email_address, autoSubmittedHeader)) continue;

        const matchedRule = rules.find((r) =>
          ruleMatches(r, {
            subject,
            body,
            from: senderDisplay,
            category: triageCategoryMap.get(uid) ?? null,
          })
        );
        if (!matchedRule) continue;

        const msgDate = parsed.date ? parsed.date.toLocaleString('cs-CZ') : new Date().toLocaleString('cs-CZ');
        const replySubject = fillTemplate(matchedRule.reply_subject, { subject, from: senderDisplay, date: msgDate });
        const replyBody = fillTemplate(matchedRule.reply_body, { subject, from: senderDisplay, date: msgDate });

        await transporter.sendMail({
          from: acc.email_address,
          to: sender,
          subject: replySubject,
          text: replyBody,
          inReplyTo: parsed.messageId || undefined,
          references: parsed.messageId ? [parsed.messageId] : undefined,
          headers: {
            'Auto-Submitted': 'auto-replied',
            'X-Auto-Response-Suppress': 'All',
          },
        });

        await pool.query(
          `INSERT INTO mail_auto_reply_log (account_id, rule_id, message_uid, message_id, sender_email, original_subject)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (account_id, message_uid) DO NOTHING`,
          [accountId, matchedRule.id, uid, parsed.messageId ?? null, sender, subject]
        );

        await logAudit(acc.user_id, 'mail.auto_reply.sent', 'mail_account', accountId, {
          ruleName: matchedRule.name,
          sender,
          subject,
        }).catch(() => undefined);

        if (acc.user_id) {
          await createNotification({
            userId: acc.user_id,
            actorName: 'SuperOffice Mail',
            title: `Automatická odpověď: ${matchedRule.name}`,
            body: `Odesláno na ${sender} (${subject})`,
            href: '/mail',
            kind: 'info',
          }).catch(() => undefined);
        }

        sent++;
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {
      try {
        client.close();
      } catch {
        // ignore
      }
    });
  }

  return { checked, sent };
}

export async function syncAllAccountsAutoReplies(): Promise<void> {
  if (syncRunning) return;
  syncRunning = true;
  try {
    await ensureAutoReplyTables();
    const res = await pool.query<{ account_id: string }>(
      `SELECT DISTINCT account_id FROM mail_auto_reply_rules WHERE enabled = TRUE`
    );
    for (const row of res.rows) {
      await syncAccountAutoReplies(row.account_id).catch((err) => {
        console.warn(`[mailAutoSync] Chyba pro účet ${row.account_id}:`, err instanceof Error ? err.message : err);
      });
    }
  } finally {
    syncRunning = false;
  }
}

export function startMailAutoSync(): void {
  setTimeout(() => {
    syncAllAccountsAutoReplies().catch(() => undefined);
  }, 15_000);

  setInterval(() => {
    syncAllAccountsAutoReplies().catch(() => undefined);
  }, SYNC_INTERVAL_MS);
}
