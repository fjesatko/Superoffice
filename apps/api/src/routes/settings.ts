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

  app.post('/ai/generate-document', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const schema = z.object({
      prompt: z.string().min(3).max(4000),
      documentTitle: z.string().max(200).optional(),
      documentType: z.enum(['word', 'cell', 'slide', 'pdf']).optional().default('word'),
      formatStyle: z.enum(['standard', 'formal', 'proposal', 'concise']).optional().default('standard'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Zadej popis dokumentu (alespoň 3 znaky).' });
    }

    const cfg = await getAiConfig();
    if (!cfg.enabled || !cfg.baseUrl) {
      return reply.code(400).send({ error: 'AI není zapnuto. Nastav ho v Nastavení → AI.' });
    }

    const rawKey = cfg.apiKeyEnc ? decryptSecret(cfg.apiKeyEnc) : '';
    const baseUrl = cfg.baseUrl.replace(/\/$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (rawKey) headers.Authorization = `Bearer ${rawKey}`;

    const styleHints: Record<string, string> = {
      standard: 'Používej čisté nadpisy ("# ", "## ", "### "), odstavce, odrážky ("- "), číslované seznamy ("1. "), **tučné** a *kurzívu* tam, kde zvýší čitelnost.',
      formal: 'Používej formální úřední/obchodní styl: věcné odstavce, datum a oslovení, jasnou strukturu bez přehnaných odrážek a zdůrazni jen klíčové údaje **tučně**.',
      proposal: 'Používej strukturu obchodní nabídky: výrazný hlavní nadpis ("# "), podnadpisy ("## "), zvýrazněné výhody v odrážkách ("- "), citaci/důležité sdělení ("> "), oddělovače ("---") a **tučné** klíčové částky či termíny.',
      concise: 'Piš maximálně stručně a přehledně: krátké nadpisy ("## "), bodové seznamy ("- "), **tučné** klíčové pojmy a žádné zbytečné vaty.',
    };

    const sysPrompt =
      'Jsi zkušený firemní asistent v aplikaci SuperOffice. Piš čistý, profesionální, dobře strukturovaný text v jazyce požadavku uživatele (výchozí čeština). ' +
      'Nepoužívej markdown tabulky ani zbytečné úvodní komentáře typu "Zde je návrh:". ' +
      (styleHints[parsed.data.formatStyle] ?? styleHints.standard);

    const userPrompt = parsed.data.documentTitle
      ? `Dokument: ${parsed.data.documentTitle}\nTyp: ${parsed.data.documentType}\n\nPožadavek:\n${parsed.data.prompt}`
      : parsed.data.prompt;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45_000);
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model: cfg.model,
            temperature: 0.5,
            max_tokens: 2000,
            messages: [
              { role: 'system', content: sysPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (!res.ok) {
          const errBody = await res.text().catch(() => '');
          return reply.code(502).send({
            error: `AI API vrátilo chybu HTTP ${res.status}: ${errBody.slice(0, 200) || res.statusText}`,
          });
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim() ?? '';
        if (!text) return reply.code(502).send({ error: 'AI vrátila prázdnou odpověď.' });
        await logAudit(user.id, 'ai.generate_document', 'ai', null, {
          promptLength: parsed.data.prompt.length,
          outputLength: text.length,
        });
        return reply.send({ ok: true, text });
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      return reply.code(502).send({
        error: `Generování textu selhalo: ${err instanceof Error ? err.message : 'chyba'}`,
      });
    }
  });

  app.post('/files/:id/append-text', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { id } = req.params as { id: string };
    const parsed = z.object({ text: z.string().min(1).max(50_000) }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Chybí text k vložení.' });

    const fileRes = await pool.query(
      `SELECT id, name, extension, storage_key, version, uploaded_by, nas_root FROM files WHERE id = $1 LIMIT 1`,
      [id]
    );
    const file = fileRes.rows[0];
    if (!file) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    const userNasRoot = (user.nasFolder ?? '').replace(/^\/+|\/+$/g, '');
    let allowed = user.role === 'admin' || file.uploaded_by === user.id || (Boolean(userNasRoot) && file.nas_root === userNasRoot);
    if (!allowed) {
      const shareRes = await pool.query(
        `SELECT permission FROM file_shares WHERE file_id = $1 AND shared_with_user_id = $2 LIMIT 1`,
        [id, user.id]
      );
      allowed = shareRes.rows[0]?.permission === 'edit';
    }
    if (!allowed) return reply.code(403).send({ error: 'Nemáte oprávnění upravovat tento soubor.' });

    const ext = String(file.extension || '').toLowerCase();
    if (ext !== 'docx' && ext !== 'txt') {
      return reply.code(400).send({ error: 'Přímé vložení textu je podporováno pro soubory .docx a .txt. Pro ostatní použij tlačítko Kopírovat.' });
    }

    const { readBuffer, saveBuffer } = await import('../lib/storage.js');
    const currentBuf = await readBuffer(file.storage_key);
    let nextBuf: Buffer;

    if (ext === 'txt') {
      const existing = currentBuf.toString('utf8');
      const sep = existing.trim().length > 0 ? '\n\n' : '';
      nextBuf = Buffer.from(`${existing}${sep}${parsed.data.text.trim()}\n`, 'utf8');
    } else {
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(currentBuf);
      const docXmlFile = zip.file('word/document.xml');
      if (!docXmlFile) {
        return reply.code(422).send({ error: 'Soubor .docx neobsahuje platný word/document.xml.' });
      }
      const existingXml = await docXmlFile.async('string');
      const escXml = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

      const renderInlineRuns = (input: string, baseRpr = ''): string => {
        const tokenRe = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|<u>[^<]+<\/u>|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_)/gi;
        const parts = input.split(tokenRe);
        return parts
          .filter((part) => part.length > 0)
          .map((part) => {
            let text = part;
            let extra = '';
            if (part.startsWith('**') && part.endsWith('**')) {
              text = part.slice(2, -2);
              extra = '<w:b/>';
            } else if (part.startsWith('__') && part.endsWith('__')) {
              text = part.slice(2, -2);
              extra = '<w:u w:val="single"/>';
            } else if (part.startsWith('~~') && part.endsWith('~~')) {
              text = part.slice(2, -2);
              extra = '<w:strike/>';
            } else if (/^<u>[\s\S]+<\/u>$/i.test(part)) {
              text = part.slice(3, -4);
              extra = '<w:u w:val="single"/>';
            } else if (part.startsWith('`') && part.endsWith('`')) {
              text = part.slice(1, -1);
              extra = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>';
            } else if (part.startsWith('*') && part.endsWith('*')) {
              text = part.slice(1, -1);
              extra = '<w:i/>';
            } else if (part.startsWith('_') && part.endsWith('_')) {
              text = part.slice(1, -1);
              extra = '<w:i/>';
            }
            const rPr = baseRpr + extra;
            const rPrXml = rPr ? `<w:rPr>${rPr}</w:rPr>` : '';
            return `<w:r>${rPrXml}<w:t xml:space="preserve">${escXml(text)}</w:t></w:r>`;
          })
          .join('');
      };

      const newParas = parsed.data.text
        .split(/\r?\n/)
        .map((rawLine) => {
          const line = rawLine.trim();
          if (!line) return '<w:p><w:r><w:t></w:t></w:r></w:p>';
          if (/^---+$/.test(line)) {
            return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr><w:spacing w:before="120" w:after="120"/></w:pPr></w:p>';
          }
          if (line.startsWith('# ')) {
            return `<w:p><w:pPr><w:spacing w:before="200" w:after="100"/></w:pPr>${renderInlineRuns(line.slice(2), '<w:b/><w:sz w:val="36"/><w:szCs w:val="36"/><w:color w:val="1E3A8A"/>')}</w:p>`;
          }
          if (line.startsWith('## ')) {
            return `<w:p><w:pPr><w:spacing w:before="160" w:after="80"/></w:pPr>${renderInlineRuns(line.slice(3), '<w:b/><w:sz w:val="28"/><w:szCs w:val="28"/><w:color w:val="1E293B"/>')}</w:p>`;
          }
          if (line.startsWith('### ')) {
            return `<w:p><w:pPr><w:spacing w:before="120" w:after="60"/></w:pPr>${renderInlineRuns(line.slice(4), '<w:b/><w:sz w:val="24"/><w:szCs w:val="24"/><w:color w:val="334155"/>')}</w:p>`;
          }
          if (line.startsWith('> ')) {
            return `<w:p><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="2563EB"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/><w:ind w:left="360"/><w:spacing w:before="80" w:after="80"/></w:pPr>${renderInlineRuns(line.slice(2), '<w:i/><w:color w:val="334155"/>')}</w:p>`;
          }
          if (line.startsWith('- ') || line.startsWith('* ')) {
            return `<w:p><w:pPr><w:ind w:left="420" w:hanging="220"/><w:spacing w:after="60"/></w:pPr><w:r><w:t xml:space="preserve">• </w:t></w:r>${renderInlineRuns(line.slice(2))}</w:p>`;
          }
          const numMatch = line.match(/^(\d+)\.\s+(.*)$/);
          if (numMatch) {
            return `<w:p><w:pPr><w:ind w:left="420" w:hanging="260"/><w:spacing w:after="60"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${numMatch[1]}. </w:t></w:r>${renderInlineRuns(numMatch[2])}</w:p>`;
          }
          return `<w:p><w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/></w:pPr>${renderInlineRuns(line)}</w:p>`;
        })
        .join('\n    ');

      const updatedXml = existingXml.includes('<w:sectPr')
        ? existingXml.replace('<w:sectPr', `${newParas}\n    <w:sectPr`)
        : existingXml.replace('</w:body>', `${newParas}\n  </w:body>`);
      zip.file('word/document.xml', updatedXml);
      nextBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    }

    const crypto = await import('node:crypto');
    const nextVersion = Number(file.version) + 1;
    const newOnlyOfficeKey = crypto.randomUUID();
    await saveBuffer(file.storage_key, nextBuf);
    await pool.query(
      `UPDATE files SET size_bytes = $1, version = $2, onlyoffice_key = $3, updated_at = NOW() WHERE id = $4`,
      [nextBuf.length, nextVersion, newOnlyOfficeKey, id]
    );
    await pool.query(
      `INSERT INTO file_versions (file_id, version, storage_key, size_bytes, created_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, nextVersion, file.storage_key, nextBuf.length, user.id]
    );
    await logAudit(user.id, 'file.ai_append', 'file', id, { version: nextVersion });
    return reply.send({ ok: true, version: nextVersion });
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
