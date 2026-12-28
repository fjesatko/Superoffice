import { mkdir, readdir, statfs } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { pool, logAudit } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';
import { getAiConfig, parseImageCommand, saveAiConfig } from '../lib/ai.js';
import { decryptSecret, encryptSecret } from '../lib/crypto.js';
import { syncNasFolder } from '../lib/nasSync.js';

const SETTINGS_KEY = 'storage';

const updateStorageSchema = z.object({
  nasLabel: z.string().min(1).max(120),
  activeSubpath: z.string().max(120).regex(/^[a-zA-Z0-9._/-]*$/, 'Použijte jen písmena, čísla, pomlčku, podtržítko nebo lomítko.'),
  maxUploadMb: z.number().int().min(1).max(2048),
  quotaGb: z.number().int().min(1).max(100000).nullable(),
});

interface StoredStorageConfig {
  nasLabel?: string;
  activeSubpath?: string;
  maxUploadMb?: number;
  quotaGb?: number | null;
}

export async function getActiveStorageConfig(): Promise<Required<StoredStorageConfig>> {
  const res = await pool.query(`SELECT value FROM app_settings WHERE key = $1 LIMIT 1`, [SETTINGS_KEY]);
  const val = (res.rows[0]?.value ?? {}) as StoredStorageConfig;
  return {
    nasLabel: val.nasLabel ?? 'Synology NAS (hlavní úložiště)',
    activeSubpath: (val.activeSubpath ?? '').replace(/^\/+|\/+$/g, ''),
    maxUploadMb: val.maxUploadMb ?? 100,
    quotaGb: val.quotaGb ?? null,
  };
}

function resolveSubpath(subpath: string): string {
  const clean = subpath.replace(/^\/+|\/+$/g, '');
  const resolved = path.resolve(config.storageDir, clean);
  if (resolved !== config.storageDir && !resolved.startsWith(config.storageDir + path.sep)) {
    throw new Error('Neplatná cesta úložiště.');
  }
  return resolved;
}

const GENERAL_KEY = 'general';

const updateGeneralSchema = z.object({
  companyName: z.string().min(1).max(120),
  portalTitle: z.string().min(1).max(120),
  defaultTimezone: z.string().min(1).max(80),
  allowExternalSharing: z.boolean(),
  requireSharePassword: z.boolean(),
  sessionTtlDays: z.number().int().min(1).max(90),
});

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  // ===== Účty placených a API fotobank (Creative Fabrica, Pexels, Unsplash, Pixabay, Shutterstock…) =====
  const STOCK_KEY = 'stock_accounts';
  const stockProviderEnum = z.enum([
    'creative_fabrica',
    'shutterstock',
    'adobe_stock',
    'freepik',
    'pexels',
    'unsplash',
    'pixabay',
    'custom',
  ]);

  interface StoredStockAccount {
    id: string;
    name: string;
    provider: z.infer<typeof stockProviderEnum>;
    portalUrl: string;
    apiKeyEncrypted?: string | null;
    enabled: boolean;
  }

  app.get('/settings/stock-accounts', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const res = await pool.query(`SELECT value FROM app_settings WHERE key = $1 LIMIT 1`, [STOCK_KEY]);
    const list = Array.isArray(res.rows[0]?.value) ? (res.rows[0].value as StoredStockAccount[]) : [];
    return reply.send({
      accounts: list.map((a) => ({
        id: a.id,
        name: a.name,
        provider: a.provider,
        portalUrl: a.portalUrl,
        enabled: Boolean(a.enabled),
        hasApiKey: Boolean(a.apiKeyEncrypted),
      })),
    });
  });

  app.put('/settings/stock-accounts', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    if (user.role !== 'admin') {
      return reply.code(403).send({ error: 'Správa účtů fotobank je dostupná pouze administrátorovi.' });
    }
    const schema = z.object({
      accounts: z.array(
        z.object({
          id: z.string().min(1).max(80),
          name: z.string().trim().min(1).max(100),
          provider: stockProviderEnum,
          portalUrl: z.string().trim().max(300).optional().default(''),
          apiKey: z.string().trim().max(500).optional(),
          enabled: z.boolean().default(true),
        })
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatný seznam účtů fotobank.' });

    const existingRes = await pool.query(`SELECT value FROM app_settings WHERE key = $1 LIMIT 1`, [STOCK_KEY]);
    const existingList = Array.isArray(existingRes.rows[0]?.value)
      ? (existingRes.rows[0].value as StoredStockAccount[])
      : [];
    const existingMap = new Map(existingList.map((e) => [e.id, e]));

    const nextList: StoredStockAccount[] = parsed.data.accounts.map((a) => {
      const prev = existingMap.get(a.id);
      const apiKeyEncrypted =
        a.apiKey && a.apiKey.length > 0
          ? encryptSecret(a.apiKey)
          : prev?.apiKeyEncrypted ?? null;
      return {
        id: a.id,
        name: a.name,
        provider: a.provider,
        portalUrl: a.portalUrl,
        apiKeyEncrypted,
        enabled: a.enabled,
      };
    });

    await pool.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [STOCK_KEY, JSON.stringify(nextList)]
    );
    await logAudit(user.id, 'settings.stock_accounts.update', 'settings', STOCK_KEY, {
      count: nextList.length,
    });
    return reply.send({
      ok: true,
      accounts: nextList.map((a) => ({
        id: a.id,
        name: a.name,
        provider: a.provider,
        portalUrl: a.portalUrl,
        enabled: a.enabled,
        hasApiKey: Boolean(a.apiKeyEncrypted),
      })),
    });
  });

  app.get('/stock/search', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { accountId, q } = req.query as { accountId?: string; q?: string };
    const query = (q ?? '').trim();
    if (!accountId || !query) return reply.send({ photos: [] });

    const res = await pool.query(`SELECT value FROM app_settings WHERE key = $1 LIMIT 1`, [STOCK_KEY]);
    const list = Array.isArray(res.rows[0]?.value) ? (res.rows[0].value as StoredStockAccount[]) : [];
    const acc = list.find((a) => a.id === accountId && a.enabled);
    if (!acc || !acc.apiKeyEncrypted) {
      return reply.code(400).send({ error: 'Účet fotobanky nemá uložený API klíč nebo je vypnutý.' });
    }
    const apiKey = decryptSecret(acc.apiKeyEncrypted);

    try {
      if (acc.provider === 'pexels') {
        const r = await fetch(
          `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=18`,
          { headers: { Authorization: apiKey } }
        );
        if (!r.ok) return reply.code(502).send({ error: `Pexels API chyba (${r.status}).` });
        const data = (await r.json()) as {
          photos?: Array<{ id: number; alt?: string; src: { medium: string; large2x: string } }>;
        };
        return reply.send({
          photos: (data.photos ?? []).map((p) => ({
            id: `pexels-${p.id}`,
            title: p.alt || 'Pexels',
            thumb: p.src.medium,
            url: p.src.large2x,
          })),
        });
      }
      if (acc.provider === 'unsplash') {
        const r = await fetch(
          `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=18`,
          { headers: { Authorization: `Client-ID ${apiKey}` } }
        );
        if (!r.ok) return reply.code(502).send({ error: `Unsplash API chyba (${r.status}).` });
        const data = (await r.json()) as {
          results?: Array<{ id: string; alt_description?: string; urls: { small: string; regular: string } }>;
        };
        return reply.send({
          photos: (data.results ?? []).map((p) => ({
            id: `unsplash-${p.id}`,
            title: p.alt_description || 'Unsplash',
            thumb: p.urls.small,
            url: p.urls.regular,
          })),
        });
      }
      if (acc.provider === 'pixabay') {
        const r = await fetch(
          `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&image_type=photo&per_page=18`
        );
        if (!r.ok) return reply.code(502).send({ error: `Pixabay API chyba (${r.status}).` });
        const data = (await r.json()) as {
          hits?: Array<{ id: number; tags?: string; webformatURL: string; largeImageURL: string }>;
        };
        return reply.send({
          photos: (data.hits ?? []).map((p) => ({
            id: `pixabay-${p.id}`,
            title: p.tags || 'Pixabay',
            thumb: p.webformatURL,
            url: p.largeImageURL,
          })),
        });
      }
      return reply.code(400).send({
        error: 'Tento poskytovatel nepodporuje přímé vyhledávání přes API — použij tlačítko Otevřít účet a vlož obrázek z URL nebo souboru.',
      });
    } catch (err) {
      return reply.code(502).send({ error: err instanceof Error ? err.message : 'Chyba komunikace s fotobankou.' });
    }
  });

  app.get('/settings/integrations', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const res = await pool.query(`SELECT value FROM app_settings WHERE key = 'integrations' LIMIT 1`);
    const v = (res.rows[0]?.value ?? {}) as Record<string, unknown>;
    return reply.send({
      revizorEnabled: Boolean(v.revizorEnabled ?? false),
      workproEnabled: Boolean(v.workproEnabled ?? false),
    });
  });

  app.put('/settings/integrations', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    if (user.role !== 'admin') {
      return reply.code(403).send({ error: 'Správa modulů je dostupná pouze administrátorovi.' });
    }
    const schema = z.object({
      revizorEnabled: z.boolean(),
      workproEnabled: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Neplatné nastavení modulů.' });
    await pool.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('integrations', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(parsed.data)]
    );
    await logAudit(user.id, 'settings.integrations.update', 'settings', 'integrations', parsed.data);
    return reply.send({ ok: true, ...parsed.data });
  });

  app.post('/ai/generate-image', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const schema = z.object({
      prompt: z.string().min(3).max(1000),
      size: z.enum(['1024x1024', '1024x1536', '1536x1024']).default('1024x1024'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Zadej popis obrázku k vygenerování.' });
    }

    const aiCfg = await getAiConfig();
    if (!aiCfg.enabled || !aiCfg.apiKeyEnc) {
      return reply.code(400).send({
        error: 'Pro generování obrázků nejprve zapni AI API a ulož API klíč v Nastavení → AI asistent.',
      });
    }

    const apiKey = decryptSecret(aiCfg.apiKeyEnc);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(`${aiCfg.baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: process.env.AI_IMAGE_MODEL ?? 'gpt-image-1',
          prompt: parsed.data.prompt.trim(),
          size: parsed.data.size,
          response_format: 'b64_json',
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        return reply.code(502).send({
          error: `AI generování obrázku selhalo (HTTP ${response.status}): ${errBody.slice(0, 220)}`,
        });
      }

      const data = (await response.json()) as {
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      const first = data.data?.[0];
      if (first?.b64_json) {
        await logAudit(user.id, 'ai.image.generate', 'design', null, { size: parsed.data.size });
        return reply.send({ ok: true, dataUrl: `data:image/png;base64,${first.b64_json}` });
      }
      if (first?.url) {
        const imgRes = await fetch(first.url);
        if (!imgRes.ok) throw new Error('Nelze stáhnout vygenerovaný obrázek.');
        const buf = Buffer.from(await imgRes.arrayBuffer());
        await logAudit(user.id, 'ai.image.generate', 'design', null, { size: parsed.data.size });
        return reply.send({ ok: true, dataUrl: `data:image/png;base64,${buf.toString('base64')}` });
      }

      return reply.code(502).send({ error: 'AI API nevrátilo žádný obrázek.' });
    } catch (err) {
      return reply.code(502).send({
        error: `Generování selhalo: ${err instanceof Error ? err.message : 'neznámá chyba'}`,
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.post('/ai/image-command', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const schema = z.object({ prompt: z.string().min(2).max(500) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Zadej slovní příkaz pro úpravu obrázku.' });
    }
    const plan = await parseImageCommand(parsed.data.prompt.trim());
    return reply.send({ plan });
  });

  app.get('/settings/ai', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const cfg = await getAiConfig();
    return reply.send({
      enabled: cfg.enabled,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      hasApiKey: Boolean(cfg.apiKeyEnc),
    });
  });

  app.put('/settings/ai', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    if (user.role !== 'admin') {
      return reply.code(403).send({ error: 'Nastavení AI může měnit pouze administrátor.' });
    }
    const aiSchema = z.object({
      enabled: z.boolean(),
      baseUrl: z.string().url(),
      model: z.string().min(1).max(120),
      apiKey: z.string().max(500).optional(),
    });
    const parsed = aiSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatná konfigurace AI API.' });
    }
    const saved = await saveAiConfig(parsed.data);
    await logAudit(user.id, 'settings.ai.update', 'settings', 'ai', {
      enabled: saved.enabled,
      baseUrl: saved.baseUrl,
      model: saved.model,
    });
    return reply.send({
      ok: true,
      enabled: saved.enabled,
      baseUrl: saved.baseUrl,
      model: saved.model,
      hasApiKey: Boolean(saved.apiKeyEnc),
    });
  });

  app.post('/settings/ai/test', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    if (user.role !== 'admin') {
      return reply.code(403).send({ error: 'Test AI spojení může spouštět pouze administrátor.' });
    }

    const body = (req.body ?? {}) as { baseUrl?: string; model?: string; apiKey?: string };
    const stored = await getAiConfig();
    const baseUrl = (body.baseUrl?.trim() || stored.baseUrl).replace(/\/$/, '');
    const model = body.model?.trim() || stored.model;
    const rawKey = body.apiKey?.trim() || (stored.apiKeyEnc ? decryptSecret(stored.apiKeyEnc) : '');

    const started = Date.now();
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (rawKey) headers.Authorization = `Bearer ${rawKey}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model,
            max_tokens: 20,
            messages: [{ role: 'user', content: 'Odpověz jedním slovem: OK' }],
          }),
        });
        const latencyMs = Date.now() - started;

        if (!res.ok) {
          const errBody = await res.text().catch(() => '');
          return reply.send({
            ok: false,
            latencyMs,
            status: res.status,
            error: `HTTP ${res.status}: ${errBody.slice(0, 220) || res.statusText}`,
          });
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim() || 'OK';
        return reply.send({ ok: true, latencyMs, reply: text });
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      return reply.send({
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Spojení s AI API selhalo.',
      });
    }
  });

  app.get('/settings/general', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const res = await pool.query(`SELECT value FROM app_settings WHERE key = $1 LIMIT 1`, [GENERAL_KEY]);
    const val = (res.rows[0]?.value ?? {}) as Record<string, unknown>;
    return reply.send({
      companyName: String(val.companyName ?? 'Moje firma s.r.o.'),
      portalTitle: String(val.portalTitle ?? 'SuperOffice'),
      defaultTimezone: String(val.defaultTimezone ?? 'Europe/Prague'),
      allowExternalSharing: typeof val.allowExternalSharing === 'boolean' ? val.allowExternalSharing : true,
      requireSharePassword: typeof val.requireSharePassword === 'boolean' ? val.requireSharePassword : false,
      sessionTtlDays: typeof val.sessionTtlDays === 'number' ? val.sessionTtlDays : config.sessionTtlDays,
      onlyOfficeUrl: config.publicOnlyOfficeUrl,
      publicWebUrl: config.publicWebUrl,
      publicApiUrl: config.publicApiUrl,
    });
  });

  app.put('/settings/general', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    if (user.role !== 'admin') {
      return reply.code(403).send({ error: 'Obecná nastavení může měnit pouze administrátor.' });
    }

    const parsed = updateGeneralSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatná obecná nastavení.' });
    }

    await pool.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [GENERAL_KEY, JSON.stringify(parsed.data)]
    );
    await logAudit(user.id, 'settings.general.update', 'settings', GENERAL_KEY, parsed.data);
    return reply.send({ ok: true, ...parsed.data });
  });

  app.get('/settings/audit', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    if (user.role !== 'admin') {
      return reply.code(403).send({ error: 'Auditní log je dostupný pouze pro administrátory.' });
    }

    const res = await pool.query(
      `SELECT a.id, a.action, a.entity_type, a.entity_id, a.metadata, a.created_at,
              COALESCE(u.full_name, 'Systém') AS user_name, u.email AS user_email
       FROM audit_log a
       LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.created_at DESC
       LIMIT 50`
    );

    return reply.send({
      entries: res.rows.map((r) => ({
        id: Number(r.id),
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        metadata: r.metadata,
        userName: r.user_name,
        userEmail: r.user_email,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  });

  app.get('/settings/storage', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const current = await getActiveStorageConfig();
    const resolvedPath = resolveSubpath(current.activeSubpath);
    await mkdir(resolvedPath, { recursive: true }).catch(() => undefined);

    let diskTotalBytes: number | null = null;
    let diskFreeBytes: number | null = null;
    try {
      const stats = await statfs(config.storageDir);
      diskTotalBytes = Number(stats.blocks) * Number(stats.bsize);
      diskFreeBytes = Number(stats.bavail) * Number(stats.bsize);
    } catch {
      // ignore if unsupported
    }

    let availableDirs: string[] = [];
    try {
      const entries = await readdir(config.storageDir, { withFileTypes: true });
      availableDirs = entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('@') && e.name !== '#recycle')
        .map((e) => e.name)
        .sort();
    } catch {
      availableDirs = [];
    }

    const usedRes = await pool.query(`SELECT COALESCE(SUM(size_bytes), 0)::bigint AS total FROM files`);

    return reply.send({
      baseStorageDir: config.storageDir,
      activeSubpath: current.activeSubpath,
      resolvedPath,
      nasLabel: current.nasLabel,
      maxUploadMb: current.maxUploadMb,
      quotaGb: current.quotaGb,
      availableDirs,
      diskTotalBytes,
      diskFreeBytes,
      usedByPortalBytes: Number(usedRes.rows[0].total),
    });
  });

  app.put('/settings/storage', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    if (user.role !== 'admin') {
      return reply.code(403).send({ error: 'Nastavení NAS úložiště může měnit pouze administrátor.' });
    }

    const parsed = updateStorageSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatné nastavení úložiště.' });
    }

    const cleanSubpath = parsed.data.activeSubpath.replace(/^\/+|\/+$/g, '');
    if (cleanSubpath.includes('..')) {
      return reply.code(400).send({ error: 'Cesta nesmí obsahovat "..".' });
    }

    const resolvedPath = resolveSubpath(cleanSubpath);
    await mkdir(resolvedPath, { recursive: true });

    const value = {
      nasLabel: parsed.data.nasLabel.trim(),
      activeSubpath: cleanSubpath,
      maxUploadMb: parsed.data.maxUploadMb,
      quotaGb: parsed.data.quotaGb,
    };

    await pool.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [SETTINGS_KEY, JSON.stringify(value)]
    );

    await logAudit(user.id, 'settings.storage.update', 'settings', SETTINGS_KEY, value);

    const sync = await syncNasFolder(cleanSubpath).catch(() => null);

    return reply.send({ ok: true, ...value, resolvedPath, sync });
  });
}
