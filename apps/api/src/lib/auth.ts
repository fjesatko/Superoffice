import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ALL_PERMISSION_KEYS, type AuthUser, type PermissionKey, type UserRole } from '@superoffice/shared';
import { config } from '../config.js';
import { pool } from '../db/index.js';

const DEFAULT_USER_PERMISSIONS: PermissionKey[] = ALL_PERMISSION_KEYS.filter(
  (k) => k !== 'settings' && k !== 'install'
);

export function hasPermission(user: AuthUser | null | undefined, perm: PermissionKey): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!user.permissions) return false;
  return user.permissions.includes(perm);
}

export function isAdmin(user: AuthUser | null | undefined): boolean {
  return hasPermission(user, 'settings');
}

export async function ensureDefaultRoles(): Promise<void> {
  await pool.query(
    `INSERT INTO roles (slug, name, description, permissions, is_system)
     VALUES ($1, $2, $3, $4::jsonb, TRUE)
     ON CONFLICT (slug) DO UPDATE SET permissions = EXCLUDED.permissions, is_system = TRUE`,
    ['admin', 'Administrátor', 'Plný přístup ke všem modulům, uživatelům a rolím.', JSON.stringify(ALL_PERMISSION_KEYS)]
  );

  const countRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM roles`);
  if ((countRes.rows[0]?.cnt ?? 0) <= 1) {
    await pool.query(
      `INSERT INTO roles (slug, name, description, permissions, is_system)
       VALUES ($1, $2, $3, $4::jsonb, FALSE)
       ON CONFLICT (slug) DO NOTHING`,
      [
        'user',
        'Uživatel',
        'Standardní přístup ke kancelářským a plánovacím modulům.',
        JSON.stringify(DEFAULT_USER_PERMISSIONS),
      ]
    );
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000);
  await pool.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
    [tokenHash, userId, expiresAt]
  );
  return { token, expiresAt };
}

export async function getUserFromRequest(req: FastifyRequest): Promise<AuthUser | null> {
  const cookieToken = req.cookies?.[config.sessionCookieName];
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = cookieToken || bearerToken;
  if (!token) return null;

  const tokenHash = hashToken(token);
  const result = await pool.query(
    `SELECT u.id, u.email, u.full_name, u.role, u.avatar_url, u.nas_folder, u.language, u.created_at,
            r.name AS role_name, r.permissions AS role_permissions
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN roles r ON r.slug = u.role
     WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.is_active = TRUE
     LIMIT 1`,
    [tokenHash]
  );
  const row = result.rows[0];
  if (!row) return null;

  const permissions: PermissionKey[] =
    row.role === 'admin'
      ? ALL_PERMISSION_KEYS
      : Array.isArray(row.role_permissions)
        ? (row.role_permissions as PermissionKey[])
        : DEFAULT_USER_PERMISSIONS;

  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role as UserRole,
    roleName: row.role_name ?? row.role,
    permissions,
    nasFolder: row.nas_folder ?? null,
    language: row.language === 'en' ? 'en' : 'cs',
    avatarUrl: row.avatar_url ?? null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<AuthUser | null> {
  const user = await getUserFromRequest(req);
  if (!user) {
    await reply.code(401).send({ error: 'Vyžadováno přihlášení.' });
    return null;
  }
  return user;
}

export async function ensureAdminUser(): Promise<void> {
  const existing = await pool.query(`SELECT id FROM users WHERE email = $1 LIMIT 1`, [
    config.adminEmail.toLowerCase(),
  ]);
  if (existing.rowCount && existing.rowCount > 0) return;

  await pool.query(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, $2, $3, 'admin')`,
    [config.adminEmail.toLowerCase(), hashPassword(config.adminPassword), config.adminName]
  );
  console.log(`Vytvořen výchozí administrátor: ${config.adminEmail}`);
}
