import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ALL_PERMISSION_KEYS, type PermissionKey } from '@superoffice/shared';
import { pool, logAudit } from '../db/index.js';
import { isAdmin, requireAuth } from '../lib/auth.js';

const permissionEnum = z.enum(ALL_PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]);

const createRoleSchema = z.object({
  name: z.string().trim().min(2, 'Název role musí mít alespoň 2 znaky.').max(60),
  description: z.string().trim().max(240).optional().default(''),
  permissions: z.array(permissionEnum).default([]),
});

const updateRoleSchema = z.object({
  name: z.string().trim().min(2, 'Název role musí mít alespoň 2 znaky.').max(60).optional(),
  description: z.string().trim().max(240).optional(),
  permissions: z.array(permissionEnum).optional(),
});

function toSlug(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return base || `role_${Date.now()}`;
}

export async function rolesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/roles', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const res = await pool.query(
      `SELECT r.id, r.slug, r.name, r.description, r.permissions, r.is_system, r.created_at,
              COUNT(u.id)::int AS user_count
       FROM roles r
       LEFT JOIN users u ON u.role = r.slug
       GROUP BY r.id
       ORDER BY r.is_system DESC, r.created_at ASC`
    );

    return reply.send({
      roles: res.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description ?? '',
        permissions: Array.isArray(r.permissions) ? r.permissions : [],
        isSystem: Boolean(r.is_system),
        userCount: Number(r.user_count ?? 0),
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  });

  app.post('/roles', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (!isAdmin(current)) {
      return reply.code(403).send({ error: 'Role může vytvářet pouze administrátor.' });
    }

    const parsed = createRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatná role.' });
    }

    let slug = toSlug(parsed.data.name);
    const existing = await pool.query(`SELECT id FROM roles WHERE slug = $1 LIMIT 1`, [slug]);
    if (existing.rowCount && existing.rowCount > 0) {
      slug = `${slug}_${Math.floor(1000 + Math.random() * 9000)}`;
    }

    const uniquePerms = Array.from(new Set(parsed.data.permissions));
    const res = await pool.query(
      `INSERT INTO roles (slug, name, description, permissions, is_system)
       VALUES ($1, $2, $3, $4::jsonb, FALSE)
       RETURNING id, slug, name, description, permissions, is_system, created_at`,
      [slug, parsed.data.name, parsed.data.description, JSON.stringify(uniquePerms)]
    );
    const r = res.rows[0];
    await logAudit(current.id, 'role.create', 'role', r.id, { slug: r.slug, name: r.name });

    return reply.code(201).send({
      role: {
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description ?? '',
        permissions: r.permissions,
        isSystem: false,
        userCount: 0,
        createdAt: new Date(r.created_at).toISOString(),
      },
    });
  });

  app.patch('/roles/:id', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (!isAdmin(current)) {
      return reply.code(403).send({ error: 'Role může upravovat pouze administrátor.' });
    }

    const { id } = req.params as { id: string };
    const existingRes = await pool.query(`SELECT id, slug, is_system FROM roles WHERE id = $1 LIMIT 1`, [id]);
    const existing = existingRes.rows[0];
    if (!existing) return reply.code(404).send({ error: 'Role nenalezena.' });

    const parsed = updateRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatná úprava role.' });
    }

    const fields: string[] = [];
    const values: unknown[] = [];

    if (parsed.data.name !== undefined) {
      values.push(parsed.data.name);
      fields.push(`name = $${values.length}`);
    }
    if (parsed.data.description !== undefined) {
      values.push(parsed.data.description);
      fields.push(`description = $${values.length}`);
    }
    if (parsed.data.permissions !== undefined && !existing.is_system) {
      const uniquePerms = Array.from(new Set(parsed.data.permissions));
      values.push(JSON.stringify(uniquePerms));
      fields.push(`permissions = $${values.length}::jsonb`);
    }

    if (fields.length === 0) return reply.send({ ok: true });
    values.push(id);
    const updated = await pool.query(
      `UPDATE roles SET ${fields.join(', ')}, updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING id, slug, name, description, permissions, is_system, created_at`,
      values
    );
    const r = updated.rows[0];
    await logAudit(current.id, 'role.update', 'role', r.id, { slug: r.slug, name: r.name });

    return reply.send({
      role: {
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description ?? '',
        permissions: r.permissions,
        isSystem: Boolean(r.is_system),
        createdAt: new Date(r.created_at).toISOString(),
      },
    });
  });

  app.delete('/roles/:id', async (req, reply) => {
    const current = await requireAuth(req, reply);
    if (!current) return;
    if (!isAdmin(current)) {
      return reply.code(403).send({ error: 'Role může mazat pouze administrátor.' });
    }

    const { id } = req.params as { id: string };
    const roleRes = await pool.query(
      `SELECT r.id, r.slug, r.name, r.is_system, COUNT(u.id)::int AS user_count
       FROM roles r
       LEFT JOIN users u ON u.role = r.slug
       WHERE r.id = $1
       GROUP BY r.id`,
      [id]
    );
    const role = roleRes.rows[0];
    if (!role) return reply.code(404).send({ error: 'Role nenalezena.' });
    if (role.is_system) {
      return reply.code(400).send({ error: 'Systémovou roli nelze smazat.' });
    }
    if (Number(role.user_count) > 0) {
      return reply
        .code(409)
        .send({ error: `Role „${role.name}“ je přiřazena ${role.user_count} uživatelům. Nejdříve jim změň roli.` });
    }

    await pool.query(`DELETE FROM roles WHERE id = $1`, [id]);
    await logAudit(current.id, 'role.delete', 'role', id, { slug: role.slug, name: role.name });
    return reply.send({ ok: true });
  });
}
