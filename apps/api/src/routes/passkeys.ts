import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { pool, logAudit } from '../db/index.js';
import { createSession, requireAuth } from '../lib/auth.js';
import { checkRateLimit } from '../lib/rateLimit.js';

function getRpIdAndOrigins(req: FastifyRequest): { rpId: string; allowedOrigins: Set<string> } {
  const allowedOrigins = new Set<string>([
    config.publicWebUrl,
    'http://localhost:6700',
    'http://127.0.0.1:6700',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    ...(process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean),
  ]);
  const originHeader = req.headers.origin?.replace(/\/$/, '');
  let rpId = 'localhost';
  try {
    const trustedSource = originHeader && allowedOrigins.has(originHeader) ? originHeader : config.publicWebUrl;
    const u = new URL(trustedSource);
    rpId = u.hostname;
  } catch {
    rpId = 'localhost';
  }
  return { rpId, allowedOrigins };
}

function base64UrlToBuffer(b64u: string): Buffer {
  const normalized = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

function bufferToBase64Url(buf: Buffer): string {
  return buf.toString('base64url');
}

export async function passkeysRoutes(app: FastifyInstance): Promise<void> {
  app.get('/auth/passkeys', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { rows } = await pool.query(
      `SELECT id, device_name, created_at, last_used_at
       FROM user_passkeys WHERE user_id = $1 ORDER BY created_at DESC`,
      [user.id]
    );
    return reply.send({
      passkeys: rows.map((r) => ({
        id: r.id,
        deviceName: r.device_name,
        createdAt: new Date(String(r.created_at)).toISOString(),
        lastUsedAt: r.last_used_at ? new Date(String(r.last_used_at)).toISOString() : null,
      })),
    });
  });

  app.post('/auth/passkeys/register/options', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    await pool.query(`DELETE FROM webauthn_challenges WHERE expires_at < NOW()`);
    const challenge = bufferToBase64Url(crypto.randomBytes(32));
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await pool.query(
      `INSERT INTO webauthn_challenges (challenge, user_id, kind, expires_at) VALUES ($1, $2, 'register', $3)`,
      [challenge, user.id, expiresAt]
    );

    const existing = await pool.query<{ credential_id: string }>(
      `SELECT credential_id FROM user_passkeys WHERE user_id = $1`,
      [user.id]
    );
    const { rpId } = getRpIdAndOrigins(req);

    return reply.send({
      challenge,
      rp: { name: 'SuperOffice', id: rpId },
      user: {
        id: bufferToBase64Url(Buffer.from(user.id, 'utf8')),
        name: user.email,
        displayName: user.fullName,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256 (ECDSA P-256)
        { type: 'public-key', alg: -257 }, // RS256 (RSASSA-PKCS1-v1_5)
      ],
      authenticatorSelection: {
        userVerification: 'preferred',
        residentKey: 'preferred',
      },
      excludeCredentials: existing.rows.map((r) => ({
        type: 'public-key',
        id: r.credential_id,
      })),
      timeout: 60000,
    });
  });

  app.post('/auth/passkeys/register/verify', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const schema = z.object({
      credentialId: z.string().min(8).max(512),
      clientDataJSON: z.string().min(10),
      publicKeySpki: z.string().min(16),
      algorithm: z.number().int().default(-7),
      deviceName: z.string().min(1).max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatná data biometrické registrace.' });
    }

    const d = parsed.data;
    let clientData: { type?: string; challenge?: string; origin?: string };
    try {
      clientData = JSON.parse(base64UrlToBuffer(d.clientDataJSON).toString('utf8'));
    } catch {
      return reply.code(400).send({ error: 'Neplatné clientDataJSON.' });
    }

    if (clientData.type !== 'webauthn.create' || !clientData.challenge) {
      return reply.code(400).send({ error: 'Neplatný typ WebAuthn odpovědi.' });
    }

    const { allowedOrigins } = getRpIdAndOrigins(req);
    if (!clientData.origin || !allowedOrigins.has(clientData.origin)) {
      return reply.code(400).send({ error: `Nepovolený origin: ${clientData.origin ?? 'neznámý'}` });
    }

    const chRes = await pool.query(
      `DELETE FROM webauthn_challenges
       WHERE challenge = $1 AND user_id = $2 AND kind = 'register' AND expires_at > NOW()
       RETURNING challenge`,
      [clientData.challenge, user.id]
    );
    if (chRes.rows.length === 0) {
      return reply.code(400).send({ error: 'Výzva (challenge) vypršela nebo je neplatná. Zkus to znovu.' });
    }

    // Validate SPKI public key parses cleanly
    try {
      crypto.createPublicKey({ key: base64UrlToBuffer(d.publicKeySpki), format: 'der', type: 'spki' });
    } catch {
      return reply.code(400).send({ error: 'Veřejný klíč zařízení není platný.' });
    }

    const deviceName = d.deviceName?.trim() || 'Touch ID / Face ID / Passkey';
    try {
      const ins = await pool.query(
        `INSERT INTO user_passkeys (user_id, credential_id, public_key_spki, algorithm, device_name)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, device_name, created_at`,
        [user.id, d.credentialId, d.publicKeySpki, d.algorithm, deviceName]
      );
      await logAudit(user.id, 'auth.passkey.register', 'user_passkey', ins.rows[0].id, { deviceName });
      return reply.code(201).send({
        ok: true,
        passkey: {
          id: ins.rows[0].id,
          deviceName: ins.rows[0].device_name,
          createdAt: new Date(String(ins.rows[0].created_at)).toISOString(),
          lastUsedAt: null,
        },
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return reply.code(409).send({ error: 'Toto zařízení je již zaregistrováno.' });
      }
      throw err;
    }
  });

  app.delete('/auth/passkeys/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    await pool.query(`DELETE FROM user_passkeys WHERE id = $1 AND user_id = $2`, [id, user.id]);
    await logAudit(user.id, 'auth.passkey.delete', 'user_passkey', id, {});
    return reply.send({ ok: true });
  });

  app.post('/auth/passkeys/login/options', async (req, reply) => {
    const rl = checkRateLimit(`passkey-opt:${req.ip}`, 20, 60_000);
    if (!rl.ok) {
      reply.header('Retry-After', String(rl.retryAfterSec));
      return reply.code(429).send({ error: 'Příliš mnoho požadavků. Zkuste to za chvíli.' });
    }
    const body = (req.body as { email?: string } | undefined) ?? {};
    await pool.query(`DELETE FROM webauthn_challenges WHERE expires_at < NOW()`);

    const challenge = bufferToBase64Url(crypto.randomBytes(32));
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await pool.query(
      `INSERT INTO webauthn_challenges (challenge, user_id, kind, expires_at) VALUES ($1, NULL, 'login', $2)`,
      [challenge, expiresAt]
    );

    let allowCredentials: Array<{ type: 'public-key'; id: string }> = [];
    if (body.email && body.email.trim()) {
      const res = await pool.query<{ credential_id: string }>(
        `SELECT p.credential_id
         FROM user_passkeys p
         JOIN users u ON u.id = p.user_id
         WHERE LOWER(u.email) = $1 AND u.is_active = TRUE`,
        [body.email.trim().toLowerCase()]
      );
      allowCredentials = res.rows.map((r) => ({ type: 'public-key', id: r.credential_id }));
    }

    const { rpId } = getRpIdAndOrigins(req);
    return reply.send({
      challenge,
      rpId,
      userVerification: 'required',
      allowCredentials,
      timeout: 60000,
    });
  });

  app.post('/auth/passkeys/login/verify', async (req, reply) => {
    const rl = checkRateLimit(`passkey-verify:${req.ip}`, 20, 60_000);
    if (!rl.ok) {
      reply.header('Retry-After', String(rl.retryAfterSec));
      return reply.code(429).send({ error: 'Příliš mnoho pokusů o přihlášení. Zkuste to za chvíli.' });
    }
    const schema = z.object({
      credentialId: z.string().min(8).max(512),
      clientDataJSON: z.string().min(10),
      authenticatorData: z.string().min(20),
      signature: z.string().min(16),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatná biometrická odpověď.' });
    }
    const d = parsed.data;

    let clientData: { type?: string; challenge?: string; origin?: string };
    try {
      clientData = JSON.parse(base64UrlToBuffer(d.clientDataJSON).toString('utf8'));
    } catch {
      return reply.code(400).send({ error: 'Neplatné clientDataJSON.' });
    }
    if (clientData.type !== 'webauthn.get' || !clientData.challenge) {
      return reply.code(400).send({ error: 'Neplatný typ WebAuthn přihlášení.' });
    }

    const { allowedOrigins } = getRpIdAndOrigins(req);
    if (!clientData.origin || !allowedOrigins.has(clientData.origin)) {
      return reply.code(400).send({ error: `Nepovolený origin: ${clientData.origin ?? 'neznámý'}` });
    }

    const chRes = await pool.query(
      `DELETE FROM webauthn_challenges
       WHERE challenge = $1 AND kind = 'login' AND expires_at > NOW()
       RETURNING challenge`,
      [clientData.challenge]
    );
    if (chRes.rows.length === 0) {
      return reply.code(400).send({ error: 'Výzva (challenge) vypršela. Zkus přihlášení znovu.' });
    }

    const keyRes = await pool.query(
      `SELECT p.id, p.user_id, p.public_key_spki, p.algorithm, p.sign_count,
              u.email, u.full_name, u.role, u.avatar_url, u.is_active, u.created_at
       FROM user_passkeys p
       JOIN users u ON u.id = p.user_id
       WHERE p.credential_id = $1 LIMIT 1`,
      [d.credentialId]
    );
    const row = keyRes.rows[0];
    if (!row || !row.is_active) {
      return reply.code(401).send({ error: 'Toto biometrické zařízení není registrováno u žádného aktivního účtu.' });
    }

    const authData = base64UrlToBuffer(d.authenticatorData);
    if (authData.length < 37) {
      return reply.code(400).send({ error: 'Neplatná authenticatorData.' });
    }
    const flags = authData[32];
    const userPresent = (flags & 0x01) !== 0;
    if (!userPresent) {
      return reply.code(401).send({ error: 'Nebyla potvrzena přítomnost uživatele.' });
    }
    const signCount = authData.readUInt32BE(33);

    const clientDataRaw = base64UrlToBuffer(d.clientDataJSON);
    const clientDataHash = crypto.createHash('sha256').update(clientDataRaw).digest();
    const signedPayload = Buffer.concat([authData, clientDataHash]);
    const signatureBuf = base64UrlToBuffer(d.signature);

    const pubKey = crypto.createPublicKey({
      key: base64UrlToBuffer(row.public_key_spki),
      format: 'der',
      type: 'spki',
    });

    const verified = crypto.verify('sha256', signedPayload, pubKey, signatureBuf);
    if (!verified) {
      return reply.code(401).send({ error: 'Ověření biometrického podpisu selhalo.' });
    }

    await pool.query(
      `UPDATE user_passkeys SET sign_count = $1, last_used_at = NOW() WHERE id = $2`,
      [Math.max(Number(row.sign_count), signCount), row.id]
    );

    const session = await createSession(row.user_id);
    const xfProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
    const isHttps = xfProto === 'https' || req.protocol === 'https' || Boolean(req.headers.origin?.startsWith('https://'));
    reply.setCookie(config.sessionCookieName, session.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      expires: session.expiresAt,
    });

    await logAudit(row.user_id, 'auth.login.passkey', 'user', row.user_id, { email: row.email });

    return reply.send({
      user: {
        id: row.user_id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
        avatarUrl: row.avatar_url ?? null,
        createdAt: new Date(row.created_at).toISOString(),
      },
    });
  });
}
