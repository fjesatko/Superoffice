import { Pool } from 'pg';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 20,
});

export async function runMigrations(): Promise<void> {
  const dirname = path.dirname(fileURLToPath(import.meta.url));
  const sqlPath = path.join(dirname, 'init.sql');
  const sql = await readFile(sqlPath, 'utf8');
  await pool.query(sql);
}

export async function logAudit(
  userId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  await pool.query(
    `INSERT INTO audit_log (user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [userId, action, entityType, entityId, JSON.stringify(metadata)]
  );
}
