import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { config } from '../config.js';
import { pool } from '../db/index.js';
import { redisConnection } from '../lib/queue.js';
import { requireAuth } from '../lib/auth.js';

export async function setupRoutes(app: FastifyInstance) {
  app.get('/setup/status', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    let dbOk = false;
    let dbError: string | null = null;
    let usersCount = 0;
    let mailAccountsCount = 0;
    let aiConfigured = false;

    try {
      await pool.query('SELECT 1');
      dbOk = true;
      const uRes = await pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM users');
      usersCount = Number(uRes.rows[0]?.cnt ?? 0);
      const mRes = await pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM mail_accounts');
      mailAccountsCount = Number(mRes.rows[0]?.cnt ?? 0);
      const aiRes = await pool.query<{ value: { apiKeyEnc?: string; baseUrl?: string } }>(
        "SELECT value FROM app_settings WHERE key = 'ai' LIMIT 1"
      );
      aiConfigured = Boolean(aiRes.rows[0]?.value?.apiKeyEnc);
    } catch (err) {
      dbError = err instanceof Error ? err.message : 'DB nedostupná';
    }

    let redisOk = false;
    let redisError: string | null = null;
    try {
      const pong = await redisConnection.ping();
      redisOk = pong === 'PONG';
    } catch (err) {
      redisError = err instanceof Error ? err.message : 'Redis nedostupný';
    }

    let officeOk = false;
    let officeError: string | null = null;
    try {
      const internalOfficeUrl = (process.env.INTERNAL_ONLYOFFICE_URL || 'http://onlyoffice').replace(/\/$/, '');
      const res = await fetch(`${internalOfficeUrl}/healthcheck`, {
        signal: AbortSignal.timeout(4000),
      });
      const text = await res.text();
      officeOk = res.ok && text.trim().toLowerCase() === 'true';
      if (!officeOk) officeError = `HTTP ${res.status}: ${text.slice(0, 60)}`;
    } catch (err) {
      officeError = err instanceof Error ? err.message : 'Office server nedostupný';
    }

    let storageOk = false;
    try {
      fs.accessSync(config.storageDir, fs.constants.R_OK | fs.constants.W_OK);
      storageOk = true;
    } catch {
      storageOk = false;
    }

    return {
      checks: [
        {
          id: 'postgres',
          name: 'PostgreSQL + pgvector (serverová DB)',
          image: 'pgvector/pgvector:pg16',
          ok: dbOk,
          detail: dbOk ? 'Databáze je připojená a schémata jsou aktivní.' : dbError || 'Nedostupná',
        },
        {
          id: 'redis',
          name: 'Redis (fronta úloh a cache)',
          image: 'redis:7-alpine',
          ok: redisOk,
          detail: redisOk ? 'Redis odpovídá (PONG).' : redisError || 'Nedostupný',
        },
        {
          id: 'onlyoffice',
          name: 'SuperOffice dokumentový server',
          image: 'onlyoffice/documentserver:latest',
          ok: officeOk,
          detail: officeOk
            ? `Připojen (${config.publicOnlyOfficeUrl})`
            : officeError || 'Nedostupný',
        },
        {
          id: 'storage',
          name: 'NAS / datové úložiště',
          image: config.storageDir,
          ok: storageOk,
          detail: storageOk ? 'Složka úložiště existuje a je zapisovatelná.' : 'Nelze zapisovat do úložiště.',
        },
      ],
      summary: {
        usersCount,
        mailAccountsCount,
        aiConfigured,
        publicWebUrl: config.publicWebUrl,
        publicApiUrl: config.publicApiUrl,
        publicOnlyOfficeUrl: config.publicOnlyOfficeUrl,
      },
    };
  });
}
