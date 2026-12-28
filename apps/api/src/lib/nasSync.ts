import crypto from 'node:crypto';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { pool } from '../db/index.js';

export interface NasSyncResult {
  skipped?: boolean;
  reason?: string;
  activeSubpath: string;
  addedFolders: number;
  addedFiles: number;
  updatedFiles: number;
  removedFiles: number;
}

const MIME_BY_EXT: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  json: 'application/json',
  xml: 'application/xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  zip: 'application/zip',
};

const MAX_DEPTH = 10;
const MAX_FILES = 5000;
const THROTTLE_MS = 15_000;

let syncInFlight: Promise<NasSyncResult> | null = null;
let lastSyncAt = 0;

function shouldSkipEntry(name: string): boolean {
  if (!name) return true;
  if (name.startsWith('.')) return true;
  if (name.startsWith('@')) return true;
  if (name === '#recycle' || name === 'Thumbs.db' || name === 'desktop.ini') return true;
  return false;
}

function getMimeType(ext: string): string {
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function toPosixRelative(fullPath: string): string {
  return path.relative(config.storageDir, fullPath).split(path.sep).join('/');
}

async function getConfiguredSubpath(): Promise<string> {
  const res = await pool.query(`SELECT value FROM app_settings WHERE key = 'storage' LIMIT 1`);
  const val = (res.rows[0]?.value ?? {}) as { activeSubpath?: string };
  return (val.activeSubpath ?? '').replace(/^\/+|\/+$/g, '');
}

async function ensureFolderRecord(
  name: string,
  parentId: string | null,
  nasRoot: string,
  cache: Map<string, string>
): Promise<string> {
  const cacheKey = `${nasRoot}::${parentId ?? 'ROOT'}::${name}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const existing = parentId
    ? await pool.query(
        `SELECT id FROM folders WHERE parent_id = $1 AND name = $2 AND nas_root = $3 LIMIT 1`,
        [parentId, name, nasRoot]
      )
    : await pool.query(
        `SELECT id FROM folders WHERE parent_id IS NULL AND name = $1 AND nas_root = $2 LIMIT 1`,
        [name, nasRoot]
      );

  if (existing.rows[0]?.id) {
    const id = existing.rows[0].id as string;
    cache.set(cacheKey, id);
    return id;
  }

  const inserted = await pool.query(
    `INSERT INTO folders (name, parent_id, nas_root) VALUES ($1, $2, $3) RETURNING id`,
    [name, parentId, nasRoot]
  );
  const id = inserted.rows[0].id as string;
  cache.set(cacheKey, id);
  return id;
}

async function runSync(subpathOverride?: string): Promise<NasSyncResult> {
  const activeSubpath = (subpathOverride ?? (await getConfiguredSubpath())).replace(/^\/+|\/+$/g, '');
  if (!activeSubpath || activeSubpath.includes('..')) {
    return {
      skipped: true,
      reason: 'Není vybrána žádná konkrétní podsložka NAS.',
      activeSubpath,
      addedFolders: 0,
      addedFiles: 0,
      updatedFiles: 0,
      removedFiles: 0,
    };
  }

  const rootDir = path.resolve(config.storageDir, activeSubpath);
  if (!rootDir.startsWith(config.storageDir + path.sep)) {
    return {
      skipped: true,
      reason: 'Neplatná cesta složky NAS.',
      activeSubpath,
      addedFolders: 0,
      addedFiles: 0,
      updatedFiles: 0,
      removedFiles: 0,
    };
  }

  let rootStats;
  try {
    rootStats = await stat(rootDir);
  } catch {
    return {
      skipped: true,
      reason: 'Složka na NASu neexistuje nebo není přístupná.',
      activeSubpath,
      addedFolders: 0,
      addedFiles: 0,
      updatedFiles: 0,
      removedFiles: 0,
    };
  }
  if (!rootStats.isDirectory()) {
    return {
      skipped: true,
      reason: 'Zadaná cesta není složka.',
      activeSubpath,
      addedFolders: 0,
      addedFiles: 0,
      updatedFiles: 0,
      removedFiles: 0,
    };
  }

  const prefix = `${activeSubpath}/`;
  const existingFilesRes = await pool.query(
    `SELECT id, storage_key, size_bytes, folder_id, name, nas_root FROM files WHERE storage_key LIKE $1`,
    [`${prefix}%`]
  );
  const existingByKey = new Map<string, { id: string; sizeBytes: number; folderId: string | null; name: string; nasRoot: string | null }>();
  for (const row of existingFilesRes.rows) {
    existingByKey.set(row.storage_key as string, {
      id: row.id as string,
      sizeBytes: Number(row.size_bytes),
      folderId: (row.folder_id as string | null) ?? null,
      name: row.name as string,
      nasRoot: (row.nas_root as string | null) ?? null,
    });
  }

  const existingFoldersRes = await pool.query(
    `SELECT id, name, parent_id, nas_root FROM folders WHERE nas_root = $1`,
    [activeSubpath]
  );
  const folderCache = new Map<string, string>();
  const knownFolderIds = new Set<string>();
  for (const row of existingFoldersRes.rows) {
    folderCache.set(`${row.nas_root}::${row.parent_id ?? 'ROOT'}::${row.name}`, row.id as string);
    knownFolderIds.add(row.id as string);
  }

  const seenKeys = new Set<string>();
  let addedFolders = 0;
  let addedFiles = 0;
  let updatedFiles = 0;
  let scannedFiles = 0;

  async function walk(dirPath: string, parentFolderId: string | null, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || scannedFiles >= MAX_FILES) return;
    let entries;
    try {
      entries = await readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (scannedFiles >= MAX_FILES) break;
      if (shouldSkipEntry(entry.name)) continue;

      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const beforeSize = folderCache.size;
        const folderId = await ensureFolderRecord(entry.name, parentFolderId, activeSubpath, folderCache);
        if (folderCache.size > beforeSize && !knownFolderIds.has(folderId)) {
          addedFolders++;
          knownFolderIds.add(folderId);
        }
        await walk(fullPath, folderId, depth + 1);
      } else if (entry.isFile()) {
        scannedFiles++;
        let fileStat;
        try {
          fileStat = await stat(fullPath);
        } catch {
          continue;
        }
        const storageKey = toPosixRelative(fullPath);
        seenKeys.add(storageKey);

        const ext = path.extname(entry.name).replace(/^\./, '').toLowerCase();
        const existing = existingByKey.get(storageKey);

        if (!existing) {
          await pool.query(
            `INSERT INTO files (folder_id, name, mime_type, extension, size_bytes, storage_key, version, onlyoffice_key, nas_root)
             VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8)
             ON CONFLICT (storage_key) DO NOTHING`,
            [
              parentFolderId,
              entry.name,
              getMimeType(ext),
              ext,
              fileStat.size,
              storageKey,
              crypto.randomUUID(),
              activeSubpath,
            ]
          );
          addedFiles++;
        } else if (
          existing.sizeBytes !== fileStat.size ||
          existing.folderId !== parentFolderId ||
          existing.name !== entry.name ||
          existing.nasRoot !== activeSubpath
        ) {
          await pool.query(
            `UPDATE files
             SET size_bytes = $1, folder_id = $2, name = $3, nas_root = $4, updated_at = NOW()
             WHERE id = $5`,
            [fileStat.size, parentFolderId, entry.name, activeSubpath, existing.id]
          );
          updatedFiles++;
        }
      }
    }
  }

  await walk(rootDir, null, 0);

  let removedFiles = 0;
  for (const [storageKey, meta] of existingByKey.entries()) {
    if (!seenKeys.has(storageKey)) {
      await pool.query(`DELETE FROM files WHERE id = $1`, [meta.id]);
      removedFiles++;
    }
  }

  lastSyncAt = Date.now();
  return {
    activeSubpath,
    addedFolders,
    addedFiles,
    updatedFiles,
    removedFiles,
  };
}

async function syncAllConfiguredFolders(): Promise<NasSyncResult> {
  const globalSubpath = await getConfiguredSubpath();
  const userFoldersRes = await pool.query(
    `SELECT DISTINCT nas_folder FROM users WHERE nas_folder IS NOT NULL AND nas_folder <> ''`
  );
  const targets = new Set<string>();
  if (globalSubpath && !globalSubpath.includes('..')) targets.add(globalSubpath);
  for (const row of userFoldersRes.rows) {
    const f = String(row.nas_folder ?? '').replace(/^\/+|\/+$/g, '');
    if (f && !f.includes('..')) targets.add(f);
  }

  const total: NasSyncResult = {
    activeSubpath: Array.from(targets).join(', '),
    addedFolders: 0,
    addedFiles: 0,
    updatedFiles: 0,
    removedFiles: 0,
  };
  if (targets.size === 0) {
    total.skipped = true;
    total.reason = 'Není vybrána žádná složka NAS.';
    return total;
  }

  for (const target of targets) {
    const r = await runSync(target);
    total.addedFolders += r.addedFolders;
    total.addedFiles += r.addedFiles;
    total.updatedFiles += r.updatedFiles;
    total.removedFiles += r.removedFiles;
  }
  return total;
}

export async function syncNasFolder(subpathOverride?: string): Promise<NasSyncResult> {
  if (syncInFlight) return syncInFlight;
  const task = subpathOverride ? runSync(subpathOverride) : syncAllConfiguredFolders();
  syncInFlight = task.finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

export function maybeTriggerNasSync(): void {
  if (syncInFlight) return;
  if (Date.now() - lastSyncAt < THROTTLE_MS) return;
  void syncNasFolder().catch((err) => {
    console.error('Chyba automatické synchronizace NAS:', err);
  });
}

let intervalHandle: NodeJS.Timeout | null = null;
export function startNasAutoSync(): void {
  if (intervalHandle) return;
  void syncNasFolder().catch(() => undefined);
  intervalHandle = setInterval(() => {
    void syncNasFolder().catch((err) => {
      console.error('Chyba periodické synchronizace NAS:', err);
    });
  }, 60_000);
}
