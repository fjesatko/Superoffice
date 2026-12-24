import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

export async function ensureStorageDir(): Promise<void> {
  await mkdir(config.storageDir, { recursive: true });
}

export function resolveSafeStoragePath(storageKey: string): string {
  const resolved = path.resolve(config.storageDir, storageKey);
  if (!resolved.startsWith(config.storageDir + path.sep)) {
    throw new Error('Invalid storage key');
  }
  return resolved;
}

export function generateStorageKey(extension: string): string {
  const cleanExt = extension.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const suffix = cleanExt ? `.${cleanExt}` : '';
  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  return `${ym}/${crypto.randomUUID()}${suffix}`;
}

export async function saveBuffer(storageKey: string, data: Buffer): Promise<void> {
  const fullPath = resolveSafeStoragePath(storageKey);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, data);
}

export async function readBuffer(storageKey: string): Promise<Buffer> {
  return readFile(resolveSafeStoragePath(storageKey));
}

export async function deleteStoredFile(storageKey: string): Promise<void> {
  try {
    await unlink(resolveSafeStoragePath(storageKey));
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}
