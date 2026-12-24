import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { pool, logAudit } from '../db/index.js';
import {
  createSession,
  getUserFromRequest,
  hashPassword,
  hashToken,
  requireAuth,
  verifyPassword,
} from '../lib/auth.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().min(2).max(120),
  role: z.enum(['admin', 'dispatcher', 'technician', 'accountant', 'external']).default('technician'),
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
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Zadejte platný e-mail a heslo.' });
    }

    const email = parsed.data.email.toLowerCase();
    const res = await pool.query(
      `SELECT id, email, password_hash, full_name, role, avatar_url, is_active, created_at
       FROM users WHERE email = $1 LIMIT 1`,
      [email]
    );
    const user = res.rows[0];
    if (!user || !user.is_active || !verifyPassword(parsed.data.password, user.password_hash)) {
      return reply.code(401).send({ error: 'Neplatný e-mail nebo heslo.' });
    }

    const session = await createSession(user.id);
    reply.setCookie(config.sessionCookieName, session.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.publicWebUrl.startsWith('https://'),
      expires: session.expiresAt,
    });

    await logAudit(user.id, 'auth.login', 'user', user.id, { email: user.email });

    return reply.send({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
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
    if (current.role !== 'admin') {
      return reply.code(403).send({ error: 'Seznam uživatelů je dostupný pouze administrátorům.' });
    }

    const res = await pool.query(
      `SELECT id, email, full_name, role, avatar_url, is_active, created_at
       FROM users ORDER BY created_at ASC`
    );
    return reply.send({
      users: res.rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        role: r.role,
        avatarUrl: r.avatar_url ?? null,
        isActive: r.is_active,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  });

  app.patch('/auth/users/:id', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (current.role !== 'admin') {
      return reply.code(403).send({ error: 'Uživatele může upravovat pouze administrátor.' });
    }

    const { id } = req.params as { id: string };
    const patchSchema = z.object({
      fullName: z.string().min(2).max(120).optional(),
      email: z.string().email().optional(),
      password: z.string().min(8).max(200).optional(),
      role: z.enum(['admin', 'dispatcher', 'technician', 'accountant', 'external']).optional(),
      isActive: z.boolean().optional(),
      avatarUrl: avatarUrlSchema.optional(),
    });
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatná změna uživatele.' });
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
      isActive: parsed.data.isActive,
      passwordChanged: Boolean(parsed.data.password),
    });
    return reply.send({ ok: true });
  });

  app.delete('/auth/users/:id', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (current.role !== 'admin') {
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
    if (current.role !== 'admin') {
      return reply.code(403).send({ error: 'Pouze administrátor může zakládat uživatele.' });
    }

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatné údaje uživatele.' });
    }

    const email = parsed.data.email.toLowerCase();
    try {
      const created = await pool.query(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, full_name, role, created_at`,
        [email, hashPassword(parsed.data.password), parsed.data.fullName, parsed.data.role]
      );
      const row = created.rows[0];
      await logAudit(current.id, 'user.create', 'user', row.id, { email, role: row.role });
      return reply.code(201).send({
        user: {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          role: row.role,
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
