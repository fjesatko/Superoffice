import { existsSync } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, logAudit } from '../db/index.js';
import { hashPassword, requireAuth } from '../lib/auth.js';
import { isOfficeEditable } from '../lib/onlyoffice.js';
import { createBlankDocumentBuffer, getMimeTypeForNewDoc } from '../lib/officeTemplates.js';
import { convertSynologyOfficeFile, isSynologyOfficeExt } from '../lib/synologyOffice.js';
import { enqueueDocumentIndex } from '../lib/queue.js';
import { deleteStoredFile, generateStorageKey, readBuffer, resolveSafeStoragePath, saveBuffer } from '../lib/storage.js';
import { createNotification } from '../lib/notifications.js';
import { maybeTriggerNasSync } from '../lib/nasSync.js';

async function buildFolderRelativePath(folderId: string | null): Promise<string[]> {
  const parts: string[] = [];
  let currentId = folderId;
  let guard = 0;
  while (currentId && guard < 12) {
    const res = await pool.query(`SELECT name, parent_id FROM folders WHERE id = $1 LIMIT 1`, [currentId]);
    const row = res.rows[0];
    if (!row) break;
    parts.unshift(String(row.name));
    currentId = (row.parent_id as string | null) ?? null;
    guard++;
  }
  return parts;
}

export async function resolveStorageKeyForUserFile(
  nasRoot: string | null,
  folderId: string | null,
  fileName: string,
  extension: string
): Promise<string> {
  if (!nasRoot) return generateStorageKey(extension);
  const subParts = await buildFolderRelativePath(folderId);
  const baseDir = [nasRoot, ...subParts].join('/');
  const cleanName = path.basename(fileName);
  const ext = path.extname(cleanName);
  const stem = cleanName.slice(0, cleanName.length - ext.length) || 'soubor';

  let candidate = `${baseDir}/${cleanName}`;
  let i = 2;
  while (i <= 100) {
    try {
      if (!existsSync(resolveSafeStoragePath(candidate))) break;
    } catch {
      break;
    }
    candidate = `${baseDir}/${stem} (${i})${ext}`;
    i++;
  }
  return candidate;
}

const createFolderSchema = z.object({
  name: z.string().min(1).max(160),
  parentId: z.string().uuid().nullable().optional(),
  customerRef: z.string().max(120).nullable().optional(),
  orderRef: z.string().max(120).nullable().optional(),
});

const createDocumentSchema = z.object({
  name: z.string().min(1).max(160),
  type: z.enum(['docx', 'xlsx', 'pptx', 'txt']),
  folderId: z.string().uuid().nullable().optional(),
});

const createShareSchema = z.object({
  expiresInDays: z.number().int().min(1).max(365).optional(),
  password: z.string().min(4).max(100).optional(),
});

export async function resolveUserNasRoot(userNasFolder: string | null | undefined): Promise<string | null> {
  const assigned = (userNasFolder ?? '').replace(/^\/+|\/+$/g, '');
  if (assigned && !assigned.includes('..')) return assigned;
  const res = await pool.query(`SELECT value FROM app_settings WHERE key = 'storage' LIMIT 1`);
  const val = (res.rows[0]?.value ?? {}) as { activeSubpath?: string };
  const globalPath = (val.activeSubpath ?? '').replace(/^\/+|\/+$/g, '');
  if (globalPath && !globalPath.includes('..')) return globalPath;
  return null;
}

const SAFE_INLINE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
]);

async function assertFileAccess(
  user: { id: string; role: string; nasFolder?: string | null },
  fileId: string,
  mode: 'view' | 'edit' | 'manage'
): Promise<{ allowed: boolean; status: number; error?: string }> {
  const res = await pool.query(
    `SELECT id, uploaded_by, nas_root FROM files WHERE id = $1 LIMIT 1`,
    [fileId]
  );
  const file = res.rows[0];
  if (!file) return { allowed: false, status: 404, error: 'Soubor nenalezen.' };
  if (user.role === 'admin') return { allowed: true, status: 200 };

  const userNasRoot = (user.nasFolder ?? '').replace(/^\/+|\/+$/g, '');
  if (file.uploaded_by === user.id) return { allowed: true, status: 200 };
  if (userNasRoot && file.nas_root === userNasRoot) return { allowed: true, status: 200 };

  if (mode !== 'manage') {
    const shareRes = await pool.query(
      `SELECT permission FROM file_shares WHERE file_id = $1 AND shared_with_user_id = $2 LIMIT 1`,
      [fileId, user.id]
    );
    const perm = shareRes.rows[0]?.permission as string | undefined;
    if (perm === 'edit' || (perm === 'view' && mode === 'view')) {
      return { allowed: true, status: 200 };
    }
  }
  return { allowed: false, status: 403, error: 'Nemáte oprávnění k tomuto souboru.' };
}

export async function filesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/files/overview', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const assignedNasRoot = (user.nasFolder ?? '').replace(/^\/+|\/+$/g, '');
    if (!assignedNasRoot || assignedNasRoot.includes('..')) {
      return reply.send({
        foldersCount: 0,
        filesCount: 0,
        activeSharesCount: 0,
        totalBytes: 0,
        assignedFolder: null,
      });
    }

    const [foldersRes, filesRes, sharesRes, sizeRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS count FROM folders WHERE nas_root = $1`,
        [assignedNasRoot]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS count FROM files WHERE nas_root = $1`,
        [assignedNasRoot]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS count
         FROM share_links sl
         JOIN files f ON f.id = sl.file_id
         WHERE (sl.expires_at IS NULL OR sl.expires_at > NOW())
           AND f.nas_root = $1`,
        [assignedNasRoot]
      ),
      pool.query(
        `SELECT COALESCE(SUM(size_bytes), 0)::bigint AS total FROM files WHERE nas_root = $1`,
        [assignedNasRoot]
      ),
    ]);

    return reply.send({
      foldersCount: foldersRes.rows[0].count,
      filesCount: filesRes.rows[0].count,
      activeSharesCount: sharesRes.rows[0].count,
      totalBytes: Number(sizeRes.rows[0].total),
      assignedFolder: assignedNasRoot,
    });
  });

  app.get('/folders', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    maybeTriggerNasSync();

    const nasRoot = await resolveUserNasRoot(user.nasFolder);
    const { parentId, all } = req.query as { parentId?: string; all?: string };

    const res = all === '1'
      ? await pool.query(
          `SELECT id, name, parent_id, customer_ref, order_ref, created_at
           FROM folders
           WHERE ($1::text IS NULL AND nas_root IS NULL) OR nas_root = $1
           ORDER BY name ASC`,
          [nasRoot]
        )
      : parentId
      ? await pool.query(
          `SELECT id, name, parent_id, customer_ref, order_ref, created_at
           FROM folders
           WHERE parent_id = $1 AND ($2::text IS NULL OR nas_root = $2)
           ORDER BY name ASC`,
          [parentId, nasRoot]
        )
      : nasRoot
        ? await pool.query(
            `SELECT id, name, parent_id, customer_ref, order_ref, created_at
             FROM folders
             WHERE parent_id IS NULL AND nas_root = $1
             ORDER BY name ASC`,
            [nasRoot]
          )
        : await pool.query(
            `SELECT id, name, parent_id, customer_ref, order_ref, created_at
             FROM folders
             WHERE parent_id IS NULL AND nas_root IS NULL
             ORDER BY name ASC`
          );

    return reply.send({
      folders: res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        parentId: r.parent_id,
        customerRef: r.customer_ref,
        orderRef: r.order_ref,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  });

  app.post('/folders', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const parsed = createFolderSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatný název složky.' });
    }

    const nasRoot = await resolveUserNasRoot(user.nasFolder);
    const res = await pool.query(
      `INSERT INTO folders (name, parent_id, customer_ref, order_ref, created_by, nas_root)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, parent_id, customer_ref, order_ref, created_at`,
      [
        parsed.data.name.trim(),
        parsed.data.parentId ?? null,
        parsed.data.customerRef ?? null,
        parsed.data.orderRef ?? null,
        user.id,
        nasRoot,
      ]
    );
    const r = res.rows[0];
    await logAudit(user.id, 'folder.create', 'folder', r.id, { name: r.name });

    return reply.code(201).send({
      folder: {
        id: r.id,
        name: r.name,
        parentId: r.parent_id,
        customerRef: r.customer_ref,
        orderRef: r.order_ref,
        createdAt: new Date(r.created_at).toISOString(),
      },
    });
  });

  app.get('/files', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const nasRoot = await resolveUserNasRoot(user.nasFolder);
    const { folderId, q } = req.query as { folderId?: string; q?: string };
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (nasRoot) {
      params.push(nasRoot);
      conditions.push(`f.nas_root = $${params.length}`);
    } else {
      conditions.push(`f.nas_root IS NULL`);
    }

    if (q && q.trim()) {
      params.push(`%${q.trim()}%`);
      conditions.push(`f.name ILIKE $${params.length}`);
    } else if (folderId) {
      params.push(folderId);
      conditions.push(`f.folder_id = $${params.length}`);
    } else {
      conditions.push(`f.folder_id IS NULL`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query(
      `SELECT f.id, f.folder_id, f.name, f.mime_type, f.extension, f.size_bytes, f.version,
              f.created_at, f.updated_at, COALESCE(u.full_name, 'Systém') AS uploaded_by
       FROM files f
       LEFT JOIN users u ON u.id = f.uploaded_by
       ${where}
       ORDER BY f.updated_at DESC
       LIMIT 200`,
      params
    );

    const fileIds = res.rows.map((r) => r.id as string);
    const sharedByFile = new Map<
      string,
      Array<{ userId: string; fullName: string; email: string; permission: 'view' | 'edit' }>
    >();
    const publicLinkSet = new Set<string>();

    if (fileIds.length > 0) {
      const [sharesRes, linksRes] = await Promise.all([
        pool.query(
          `SELECT fs.file_id, fs.permission, u.id AS user_id, u.full_name, u.email
           FROM file_shares fs
           JOIN users u ON u.id = fs.shared_with_user_id
           WHERE fs.file_id = ANY($1::uuid[])
           ORDER BY u.full_name ASC`,
          [fileIds]
        ),
        pool.query(
          `SELECT DISTINCT file_id FROM share_links
           WHERE file_id = ANY($1::uuid[]) AND (expires_at IS NULL OR expires_at > NOW())`,
          [fileIds]
        ),
      ]);
      for (const s of sharesRes.rows) {
        const list = sharedByFile.get(s.file_id) ?? [];
        list.push({
          userId: s.user_id,
          fullName: s.full_name,
          email: s.email,
          permission: s.permission,
        });
        sharedByFile.set(s.file_id, list);
      }
      for (const l of linksRes.rows) publicLinkSet.add(l.file_id);
    }

    return reply.send({
      files: res.rows.map((r) => ({
        id: r.id,
        folderId: r.folder_id,
        name: r.name,
        mimeType: r.mime_type,
        extension: r.extension,
        sizeBytes: Number(r.size_bytes),
        version: r.version,
        isOfficeEditable: isOfficeEditable(r.extension),
        uploadedBy: r.uploaded_by,
        sharedWith: sharedByFile.get(r.id) ?? [],
        hasPublicLink: publicLinkSet.has(r.id),
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
    });
  });

  app.post('/files/create', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const parsed = createDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Zadejte platný název a typ dokumentu.' });
    }

    const { type, folderId } = parsed.data;
    const baseName = parsed.data.name.trim().replace(/\.[a-zA-Z0-9]+$/, '') || 'Nový dokument';
    const fileName = `${baseName}.${type}`;
    const buffer = await createBlankDocumentBuffer(type, baseName);
    const mimeType = getMimeTypeForNewDoc(type);
    const nasRoot = await resolveUserNasRoot(user.nasFolder);
    const storageKey = await resolveStorageKeyForUserFile(nasRoot, folderId ?? null, fileName, type);
    const finalFileName = path.basename(storageKey);
    const onlyOfficeKey = crypto.randomUUID();

    await saveBuffer(storageKey, buffer);

    const res = await pool.query(
      `INSERT INTO files (folder_id, name, mime_type, extension, size_bytes, storage_key, version, onlyoffice_key, uploaded_by, nas_root)
       VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, $9)
       RETURNING id, folder_id, name, mime_type, extension, size_bytes, version, created_at, updated_at`,
      [folderId ?? null, finalFileName, mimeType, type, buffer.length, storageKey, onlyOfficeKey, user.id, nasRoot]
    );
    const r = res.rows[0];

    await pool.query(
      `INSERT INTO file_versions (file_id, version, storage_key, size_bytes, created_by)
       VALUES ($1, 1, $2, $3, $4)`,
      [r.id, storageKey, buffer.length, user.id]
    );
    await logAudit(user.id, 'file.create', 'file', r.id, { name: fileName, type });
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
  });

  app.post('/files/upload', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const data = await req.file();
    if (!data) {
      return reply.code(400).send({ error: 'Nebyl přiložen žádný soubor.' });
    }

    const folderField = data.fields.folderId;
    const rawFolderId =
      folderField && !Array.isArray(folderField) && 'value' in folderField
        ? String(folderField.value || '')
        : '';
    const folderId = rawFolderId || null;

    const buffer = await data.toBuffer();
    const safeName = path.basename(data.filename || 'soubor');
    const extension = path.extname(safeName).replace(/^\./, '').toLowerCase() || 'bin';
    const nasRoot = await resolveUserNasRoot(user.nasFolder);
    const storageKey = await resolveStorageKeyForUserFile(nasRoot, folderId, safeName, extension);
    const finalFileName = path.basename(storageKey);
    const onlyOfficeKey = crypto.randomUUID();

    await saveBuffer(storageKey, buffer);

    const res = await pool.query(
      `INSERT INTO files (folder_id, name, mime_type, extension, size_bytes, storage_key, version, onlyoffice_key, uploaded_by, nas_root)
       VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, $9)
       RETURNING id, folder_id, name, mime_type, extension, size_bytes, version, created_at, updated_at`,
      [
        folderId,
        finalFileName,
        data.mimetype || 'application/octet-stream',
        extension,
        buffer.length,
        storageKey,
        onlyOfficeKey,
        user.id,
        nasRoot,
      ]
    );
    const r = res.rows[0];

    await pool.query(
      `INSERT INTO file_versions (file_id, version, storage_key, size_bytes, created_by)
       VALUES ($1, 1, $2, $3, $4)`,
      [r.id, storageKey, buffer.length, user.id]
    );
    await logAudit(user.id, 'file.upload', 'file', r.id, { name: r.name, sizeBytes: buffer.length });
    await enqueueDocumentIndex(r.id).catch((err) => {
      app.log.warn({ err }, 'Nepodařilo se zařadit soubor do fronty pro indexaci.');
    });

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
  });

  app.post('/files/:id/convert', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const access = await assertFileAccess(user, id, 'view');
    if (!access.allowed) return reply.code(access.status).send({ error: access.error });

    const res = await pool.query(
      `SELECT id, folder_id, name, extension, storage_key, nas_root
       FROM files
       WHERE id = $1
       LIMIT 1`,
      [id]
    );
    const src = res.rows[0];
    if (!src) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    const ext = String(src.extension || path.extname(src.name).replace(/^\./, '')).toLowerCase();
    if (!isSynologyOfficeExt(ext)) {
      return reply.code(400).send({ error: 'Převod je podporován pouze pro soubory .odoc, .osheet a .oslides.' });
    }

    try {
      const srcBuf = await readBuffer(src.storage_key);
      const { buffer: outBuf, targetExt } = await convertSynologyOfficeFile(srcBuf, ext);
      const baseStem = path.basename(src.name, path.extname(src.name)) || 'dokument';
      const targetName = `${baseStem}.${targetExt}`;
      const mimeType = getMimeTypeForNewDoc(targetExt);
      const nasRoot = (src.nas_root as string | null) ?? (await resolveUserNasRoot(user.nasFolder));
      const storageKey = await resolveStorageKeyForUserFile(nasRoot, src.folder_id, targetName, targetExt);
      const finalName = path.basename(storageKey);
      const onlyOfficeKey = crypto.randomUUID();

      await saveBuffer(storageKey, outBuf);

      const inserted = await pool.query(
        `INSERT INTO files (folder_id, name, mime_type, extension, size_bytes, storage_key, version, onlyoffice_key, uploaded_by, nas_root)
         VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, $9)
         RETURNING id, folder_id, name, mime_type, extension, size_bytes, version, created_at, updated_at`,
        [
          src.folder_id,
          finalName,
          mimeType,
          targetExt,
          outBuf.length,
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
        [r.id, storageKey, outBuf.length, user.id]
      );
      await logAudit(user.id, 'file.convert_synology', 'file', r.id, {
        sourceFileId: src.id,
        sourceName: src.name,
        targetName: r.name,
        sourceExt: ext,
        targetExt,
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
    } catch (err) {
      return reply.code(422).send({
        error: `Nepodařilo se převést ${src.name}: ${err instanceof Error ? err.message : 'neplatný formát'}`,
      });
    }
  });

  app.patch('/files/:id/move', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const access = await assertFileAccess(user, id, 'edit');
    if (!access.allowed) return reply.code(access.status).send({ error: access.error });

    const parsed = z.object({ folderId: z.string().uuid().nullable() }).safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatná cílová složka.' });
    }

    const fileRes = await pool.query(
      `SELECT id, name, folder_id, storage_key, extension, nas_root FROM files WHERE id = $1 LIMIT 1`,
      [id]
    );
    const file = fileRes.rows[0];
    if (!file) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    const targetFolderId = parsed.data.folderId;
    if (targetFolderId) {
      const fRes = await pool.query(`SELECT id FROM folders WHERE id = $1 LIMIT 1`, [targetFolderId]);
      if (!fRes.rows[0]) return reply.code(404).send({ error: 'Cílová složka nenalezena.' });
    }

    if ((file.folder_id ?? null) === targetFolderId) {
      return reply.send({ ok: true, folderId: targetFolderId });
    }

    let nextStorageKey = String(file.storage_key);
    let nextName = String(file.name);
    const nasRoot = (file.nas_root as string | null) ?? null;

    // Physically move the file on disk when using NAS folder layout
    if (nasRoot) {
      try {
        const { renameSync, mkdirSync } = await import('node:fs');
        const oldPath = resolveSafeStoragePath(nextStorageKey);
        const candidateKey = await resolveStorageKeyForUserFile(
          nasRoot,
          targetFolderId,
          String(file.name),
          String(file.extension || '')
        );
        const newPath = resolveSafeStoragePath(candidateKey);
        mkdirSync(path.dirname(newPath), { recursive: true });
        if (existsSync(oldPath)) {
          renameSync(oldPath, newPath);
          nextStorageKey = candidateKey;
          nextName = path.basename(candidateKey);
        }
      } catch {
        // Fallback: keep DB folder_id updated even if storage move is skipped
      }
    }

    await pool.query(
      `UPDATE files
       SET folder_id = $1, storage_key = $2, name = $3, updated_at = NOW()
       WHERE id = $4`,
      [targetFolderId, nextStorageKey, nextName, id]
    );
    await logAudit(user.id, 'file.move', 'file', id, {
      fromFolderId: file.folder_id,
      toFolderId: targetFolderId,
      name: nextName,
    });

    return reply.send({ ok: true, folderId: targetFolderId, name: nextName });
  });

  app.get('/files/:id/download', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const access = await assertFileAccess(user, id, 'view');
    if (!access.allowed) return reply.code(access.status).send({ error: access.error });

    const res = await pool.query(
      `SELECT name, mime_type, storage_key FROM files WHERE id = $1 LIMIT 1`,
      [id]
    );
    const file = res.rows[0];
    if (!file) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    const buf = await readBuffer(file.storage_key);
    await logAudit(user.id, 'file.download', 'file', id, { name: file.name });

    const { inline } = req.query as { inline?: string };
    const baseMime = String(file.mime_type || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    const allowInline = (inline === '1' || inline === 'true') && SAFE_INLINE_MIMES.has(baseMime);
    const disposition = allowInline ? 'inline' : 'attachment';
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Type', file.mime_type);
    reply.header('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    return reply.send(buf);
  });

  app.delete('/files/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const access = await assertFileAccess(user, id, 'manage');
    if (!access.allowed) return reply.code(access.status).send({ error: access.error });

    const versionsRes = await pool.query(`SELECT storage_key FROM file_versions WHERE file_id = $1`, [id]);
    const deleted = await pool.query(`DELETE FROM files WHERE id = $1 RETURNING name, storage_key`, [id]);
    if (!deleted.rows[0]) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    const keys = new Set<string>([
      deleted.rows[0].storage_key,
      ...versionsRes.rows.map((v) => v.storage_key as string),
    ]);
    await Promise.all([...keys].map((key) => deleteStoredFile(key)));
    await logAudit(user.id, 'file.delete', 'file', id, { name: deleted.rows[0].name });

    return reply.send({ ok: true });
  });

  // Soubory sdílené ostatními uživateli se mnou
  app.get('/files/shared-with-me', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const res = await pool.query(
      `SELECT f.id, f.folder_id, f.name, f.mime_type, f.extension, f.size_bytes, f.version,
              f.created_at, f.updated_at, COALESCE(u.full_name, 'Systém') AS uploaded_by,
              fs.permission
       FROM file_shares fs
       JOIN files f ON f.id = fs.file_id
       LEFT JOIN users u ON u.id = f.uploaded_by
       WHERE fs.shared_with_user_id = $1
       ORDER BY fs.created_at DESC`,
      [user.id]
    );

    return reply.send({
      files: res.rows.map((r) => ({
        id: r.id,
        folderId: r.folder_id,
        name: r.name,
        mimeType: r.mime_type,
        extension: r.extension,
        sizeBytes: Number(r.size_bytes),
        version: r.version,
        isOfficeEditable: isOfficeEditable(r.extension),
        uploadedBy: r.uploaded_by,
        permission: r.permission,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
    });
  });

  // Seznam interních sdílení i veřejných odkazů u souboru
  app.get('/files/:id/shares', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const access = await assertFileAccess(user, id, 'manage');
    if (!access.allowed) return reply.code(access.status).send({ error: access.error });

    const [realUserShares, linksRes] = await Promise.all([
      pool.query(
        `SELECT fs.id, fs.permission, fs.created_at, u.id AS user_id, u.full_name, u.email, u.role
         FROM file_shares fs
         JOIN users u ON u.id = fs.shared_with_user_id
         WHERE fs.file_id = $1
         ORDER BY u.full_name ASC`,
        [id]
      ),
      pool.query(
        `SELECT id, token, file_id, expires_at, password_hash IS NOT NULL AS has_password, created_at
         FROM share_links
         WHERE file_id = $1 AND (expires_at IS NULL OR expires_at > NOW())
         ORDER BY created_at DESC`,
        [id]
      ),
    ]);

    return reply.send({
      userShares: realUserShares.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        fullName: r.full_name,
        email: r.email,
        role: r.role,
        permission: r.permission,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      links: linksRes.rows.map((r) => ({
        id: r.id,
        token: r.token,
        fileId: r.file_id,
        expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
        hasPassword: r.has_password,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  });

  app.post('/files/:id/shares/user', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const access = await assertFileAccess(user, id, 'manage');
    if (!access.allowed) return reply.code(access.status).send({ error: access.error });

    const schema = z.object({
      userId: z.string().uuid(),
      permission: z.enum(['view', 'edit']).default('view'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Vyberte platného uživatele a oprávnění.' });

    const fileExists = await pool.query(`SELECT id, name FROM files WHERE id = $1 LIMIT 1`, [id]);
    if (!fileExists.rows[0]) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    await pool.query(
      `INSERT INTO file_shares (file_id, shared_with_user_id, permission, created_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (file_id, shared_with_user_id)
       DO UPDATE SET permission = EXCLUDED.permission`,
      [id, parsed.data.userId, parsed.data.permission, user.id]
    );
    await logAudit(user.id, 'file.share.user', 'file', id, parsed.data);
    if (parsed.data.userId !== user.id) {
      await createNotification({
        userId: parsed.data.userId,
        actorName: user.fullName,
        title: `Sdílený soubor: ${fileExists.rows[0].name}`,
        body: `Oprávnění: ${parsed.data.permission === 'edit' ? 'Úpravy' : 'Pouze čtení'}`,
        href: '/files',
        kind: 'file',
      });
    }
    return reply.code(201).send({ ok: true });
  });

  app.delete('/files/:id/shares/user/:userId', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id, userId } = req.params as { id: string; userId: string };
    const access = await assertFileAccess(user, id, 'manage');
    if (!access.allowed) return reply.code(access.status).send({ error: access.error });

    await pool.query(`DELETE FROM file_shares WHERE file_id = $1 AND shared_with_user_id = $2`, [id, userId]);
    await logAudit(user.id, 'file.share.user.revoke', 'file', id, { userId });
    return reply.send({ ok: true });
  });

  app.post('/files/:id/share', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const access = await assertFileAccess(user, id, 'manage');
    if (!access.allowed) return reply.code(access.status).send({ error: access.error });

    const parsed = createShareSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatné parametry sdílení.' });

    const fileExists = await pool.query(`SELECT id, name FROM files WHERE id = $1 LIMIT 1`, [id]);
    if (!fileExists.rows[0]) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    const token = crypto.randomBytes(24).toString('base64url');
    const expiresAt = parsed.data.expiresInDays
      ? new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000)
      : null;
    const passwordHash = parsed.data.password ? hashPassword(parsed.data.password) : null;

    const res = await pool.query(
      `INSERT INTO share_links (token, file_id, password_hash, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, token, file_id, expires_at, password_hash IS NOT NULL AS has_password, created_at`,
      [token, id, passwordHash, expiresAt, user.id]
    );
    const r = res.rows[0];
    await logAudit(user.id, 'file.share', 'file', id, { token: r.token, expiresAt });

    return reply.code(201).send({
      share: {
        id: r.id,
        token: r.token,
        fileId: r.file_id,
        expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
        hasPassword: r.has_password,
        createdAt: new Date(r.created_at).toISOString(),
      },
    });
  });

  app.get('/share/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const res = await pool.query(
      `SELECT s.expires_at, s.password_hash, f.id, f.name, f.mime_type, f.storage_key
       FROM share_links s
       JOIN files f ON f.id = s.file_id
       WHERE s.token = $1 LIMIT 1`,
      [token]
    );
    const row = res.rows[0];
    if (!row) return reply.code(404).send({ error: 'Sdílený odkaz neexistuje.' });
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
      return reply.code(410).send({ error: 'Platnost sdíleného odkazu vypršela.' });
    }
    if (row.password_hash) {
      return reply.code(401).send({ error: 'Tento odkaz je chráněn heslem.' });
    }

    const buf = await readBuffer(row.storage_key);
    reply.header('Content-Type', row.mime_type);
    reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`);
    return reply.send(buf);
  });
}
