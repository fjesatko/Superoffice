import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ALL_PERMISSION_KEYS, type PermissionKey } from '@superoffice/shared';
import { config } from '../config.js';
import { pool, logAudit } from '../db/index.js';
import {
  createSession,
  getUserFromRequest,
  hashPassword,
  hashToken,
  isAdmin,
  requireAuth,
  verifyPassword,
} from '../lib/auth.js';
import { syncNasFolder } from '../lib/nasSync.js';
import { checkRateLimit } from '../lib/rateLimit.js';

const nasFolderSchema = z
  .string()
  .trim()
  .max(160)
  .regex(/^[a-zA-Z0-9._/ -]*$/, 'Neplatný název složky.')
  .nullable();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().min(2).max(120),
  role: z.string().trim().min(1).max(60).default('user'),
  nasFolder: nasFolderSchema.optional(),
});

const avatarUrlSchema = z
  .string()
  .max(600_000)
  .refine((v) => /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(v), {
    message: 'Avatar musí být obrázek (PNG, JPG, WebP nebo GIF).',
  })
  .nullable();

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/auth/login', async (req, reply) => {
    const rl = checkRateLimit(`login:${req.ip}`, 15, 60_000);
    if (!rl.ok) {
      reply.header('Retry-After', String(rl.retryAfterSec));
      return reply.code(429).send({ error: 'Příliš mnoho pokusů o přihlášení. Zkuste to za chvíli.' });
    }
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Zadejte platný e-mail a heslo.' });
    }

    const email = parsed.data.email.toLowerCase();
    const res = await pool.query(
      `SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.avatar_url, u.nas_folder, u.language, u.is_active, u.created_at,
              r.name AS role_name, r.permissions AS role_permissions
       FROM users u
       LEFT JOIN roles r ON r.slug = u.role
       WHERE u.email = $1 LIMIT 1`,
      [email]
    );
    const user = res.rows[0];
    if (!user || !user.is_active || !verifyPassword(parsed.data.password, user.password_hash)) {
      return reply.code(401).send({ error: 'Neplatný e-mail nebo heslo.' });
    }

    const session = await createSession(user.id);
    const xfProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
    const isHttps = xfProto === 'https' || req.protocol === 'https' || Boolean(req.headers.origin?.startsWith('https://'));
    reply.setCookie(config.sessionCookieName, session.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      expires: session.expiresAt,
    });

    await logAudit(user.id, 'auth.login', 'user', user.id, { email: user.email });

    const permissions: PermissionKey[] =
      user.role === 'admin'
        ? ALL_PERMISSION_KEYS
        : Array.isArray(user.role_permissions)
          ? (user.role_permissions as PermissionKey[])
          : ALL_PERMISSION_KEYS.filter((k) => k !== 'settings' && k !== 'install');

    return reply.send({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        roleName: user.role_name ?? user.role,
        permissions,
        nasFolder: user.nas_folder ?? null,
        language: user.language === 'en' ? 'en' : 'cs',
        avatarUrl: user.avatar_url ?? null,
        createdAt: new Date(user.created_at).toISOString(),
      },
    });
  });

  app.post('/auth/logout', async (req, reply) => {
    const token = req.cookies?.[config.sessionCookieName];
    if (token) {
      await pool.query(`DELETE FROM sessions WHERE token_hash = $1`, [hashToken(token)]);
    }
    reply.clearCookie(config.sessionCookieName, { path: '/' });
    return reply.send({ ok: true });
  });

  app.get('/auth/me', async (req, reply) => {
    const user = await getUserFromRequest(req);
    if (!user) return reply.code(401).send({ error: 'Nepřihlášen.' });
    return reply.send({ user });
  });

  app.patch('/auth/me/avatar', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    const parsed = z.object({ avatarUrl: avatarUrlSchema }).safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatný obrázek avatara.' });
    }
    await pool.query(`UPDATE users SET avatar_url = $1, updated_at = NOW() WHERE id = $2`, [
      parsed.data.avatarUrl,
      current.id,
    ]);
    await logAudit(current.id, 'user.avatar.update', 'user', current.id, {
      removed: parsed.data.avatarUrl === null,
    });
    return reply.send({ ok: true, avatarUrl: parsed.data.avatarUrl });
  });

  app.patch('/auth/me/language', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    const parsed = z.object({ language: z.enum(['cs', 'en']) }).safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Podporované jazyky jsou pouze cs a en.' });
    }
    await pool.query(`UPDATE users SET language = $1, updated_at = NOW() WHERE id = $2`, [
      parsed.data.language,
      current.id,
    ]);
    return reply.send({ ok: true, language: parsed.data.language });
  });

  app.get('/users/directory', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    const res = await pool.query(
      `SELECT id, email, full_name, role, avatar_url FROM users WHERE is_active = TRUE ORDER BY full_name ASC`
    );
    return reply.send({
      users: res.rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        role: r.role,
        avatarUrl: r.avatar_url ?? null,
      })),
    });
  });

  app.get('/auth/users', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (!isAdmin(current)) {
      return reply.code(403).send({ error: 'Seznam uživatelů je dostupný pouze administrátorům.' });
    }

    const res = await pool.query(
      `SELECT u.id, u.email, u.full_name, u.role, u.avatar_url, u.nas_folder, u.is_active, u.created_at,
              r.name AS role_name
       FROM users u
       LEFT JOIN roles r ON r.slug = u.role
       ORDER BY u.created_at ASC`
    );
    return reply.send({
      users: res.rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        role: r.role,
        roleName: r.role_name ?? r.role,
        nasFolder: r.nas_folder ?? null,
        avatarUrl: r.avatar_url ?? null,
        isActive: r.is_active,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  });

  app.patch('/auth/users/:id', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (!isAdmin(current)) {
      return reply.code(403).send({ error: 'Uživatele může upravovat pouze administrátor.' });
    }

    const { id } = req.params as { id: string };
    const patchSchema = z.object({
      fullName: z.string().min(2).max(120).optional(),
      email: z.string().email().optional(),
      password: z.string().min(8).max(200).optional(),
      role: z.string().trim().min(1).max(60).optional(),
      nasFolder: nasFolderSchema.optional(),
      isActive: z.boolean().optional(),
      avatarUrl: avatarUrlSchema.optional(),
    });
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatná změna uživatele.' });
    }

    if (parsed.data.role !== undefined) {
      const roleCheck = await pool.query(`SELECT slug FROM roles WHERE slug = $1 LIMIT 1`, [parsed.data.role]);
      if (!roleCheck.rowCount) {
        return reply.code(400).send({ error: 'Vybraná role neexistuje.' });
      }
    }

    const fields: string[] = [];
    const values: unknown[] = [];
    if (parsed.data.fullName !== undefined) {
      values.push(parsed.data.fullName.trim());
      fields.push(`full_name = $${values.length}`);
    }
    if (parsed.data.email !== undefined) {
      values.push(parsed.data.email.toLowerCase().trim());
      fields.push(`email = $${values.length}`);
    }
    if (parsed.data.password !== undefined && parsed.data.password.length >= 8) {
      values.push(hashPassword(parsed.data.password));
      fields.push(`password_hash = $${values.length}`);
    }
    if (parsed.data.role !== undefined) {
      values.push(parsed.data.role);
      fields.push(`role = $${values.length}`);
    }
    if (parsed.data.nasFolder !== undefined) {
      const cleaned = parsed.data.nasFolder ? parsed.data.nasFolder.replace(/^\/+|\/+$/g, '') : null;
      if (cleaned && cleaned.includes('..')) {
        return reply.code(400).send({ error: 'Cesta složky nesmí obsahovat "..".' });
      }
      values.push(cleaned || null);
      fields.push(`nas_folder = $${values.length}`);
    }
    if (parsed.data.isActive !== undefined) {
      values.push(parsed.data.isActive);
      fields.push(`is_active = $${values.length}`);
    }
    if (parsed.data.avatarUrl !== undefined) {
      values.push(parsed.data.avatarUrl);
      fields.push(`avatar_url = $${values.length}`);
    }
    if (fields.length === 0) return reply.send({ ok: true });

    values.push(id);
    try {
      await pool.query(`UPDATE users SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`, values);
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return reply.code(409).send({ error: 'Uživatel s tímto e-mailem již existuje.' });
      }
      throw err;
    }
    await logAudit(current.id, 'user.update', 'user', id, {
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      role: parsed.data.role,
      nasFolder: parsed.data.nasFolder,
      isActive: parsed.data.isActive,
      passwordChanged: Boolean(parsed.data.password),
    });
    if (parsed.data.nasFolder) {
      const cleaned = parsed.data.nasFolder.replace(/^\/+|\/+$/g, '');
      if (cleaned && !cleaned.includes('..')) {
        void syncNasFolder(cleaned).catch(() => undefined);
      }
    }
    return reply.send({ ok: true });
  });

  app.delete('/auth/users/:id', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (!isAdmin(current)) {
      return reply.code(403).send({ error: 'Uživatele může mazat pouze administrátor.' });
    }
    const { id } = req.params as { id: string };
    if (id === current.id) {
      return reply.code(400).send({ error: 'Nelze smazat vlastní přihlášený účet.' });
    }
    const deleted = await pool.query(`DELETE FROM users WHERE id = $1 RETURNING email`, [id]);
    if (!deleted.rows[0]) return reply.code(404).send({ error: 'Uživatel nenalezen.' });
    await logAudit(current.id, 'user.delete', 'user', id, { email: deleted.rows[0].email });
    return reply.send({ ok: true });
  });

  app.post('/auth/users', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (!isAdmin(current)) {
      return reply.code(403).send({ error: 'Pouze administrátor může zakládat uživatele.' });
    }

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatné údaje uživatele.' });
    }

    const roleCheck = await pool.query(`SELECT slug FROM roles WHERE slug = $1 LIMIT 1`, [parsed.data.role]);
    if (!roleCheck.rowCount) {
      return reply.code(400).send({ error: 'Vybraná role neexistuje.' });
    }

    const email = parsed.data.email.toLowerCase();
    const cleanedFolder = parsed.data.nasFolder ? parsed.data.nasFolder.replace(/^\/+|\/+$/g, '') : null;
    if (cleanedFolder && cleanedFolder.includes('..')) {
      return reply.code(400).send({ error: 'Cesta složky nesmí obsahovat "..".' });
    }
    try {
      const created = await pool.query(
        `INSERT INTO users (email, password_hash, full_name, role, nas_folder)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, full_name, role, nas_folder, created_at`,
        [email, hashPassword(parsed.data.password), parsed.data.fullName, parsed.data.role, cleanedFolder || null]
      );
      const row = created.rows[0];
      await logAudit(current.id, 'user.create', 'user', row.id, { email, role: row.role, nasFolder: row.nas_folder });
      if (row.nas_folder) {
        void syncNasFolder(row.nas_folder).catch(() => undefined);
      }
      return reply.code(201).send({
        user: {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          role: row.role,
          nasFolder: row.nas_folder ?? null,
          createdAt: new Date(row.created_at).toISOString(),
        },
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        return reply.code(409).send({ error: 'Uživatel s tímto e-mailem již existuje.' });
      }
      throw err;
    }
  });
}
