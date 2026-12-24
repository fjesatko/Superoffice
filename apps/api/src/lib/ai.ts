import { pool } from '../db/index.js';
import { decryptSecret, encryptSecret } from './crypto.js';

export type MailPriority = 'high' | 'normal' | 'low';

export interface AiStoredConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKeyEnc: string | null;
}

export interface TriageResult {
  priority: MailPriority;
  category: string;
  summary: string;
  suggestedAction: string | null;
  source: 'ai' | 'heuristic';
}

const AI_SETTINGS_KEY = 'ai';

export async function getAiConfig(): Promise<AiStoredConfig> {
  const res = await pool.query(`SELECT value FROM app_settings WHERE key = $1 LIMIT 1`, [AI_SETTINGS_KEY]);
  const v = (res.rows[0]?.value ?? {}) as Partial<AiStoredConfig>;
  return {
    enabled: Boolean(v.enabled),
    baseUrl: String(v.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, ''),
    model: String(v.model ?? 'gpt-4o-mini'),
    apiKeyEnc: typeof v.apiKeyEnc === 'string' && v.apiKeyEnc ? v.apiKeyEnc : null,
  };
}

export async function saveAiConfig(input: {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKey?: string;
}): Promise<AiStoredConfig> {
  const existing = await getAiConfig();
  const next: AiStoredConfig = {
    enabled: input.enabled,
    baseUrl: input.baseUrl.replace(/\/$/, ''),
    model: input.model.trim() || 'gpt-4o-mini',
    apiKeyEnc: input.apiKey?.trim() ? encryptSecret(input.apiKey.trim()) : existing.apiKeyEnc,
  };
  await pool.query(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [AI_SETTINGS_KEY, JSON.stringify(next)]
  );
  return next;
}

function heuristicTriage(subject: string, fromAddress: string, textSnippet: string): TriageResult {
  const haystack = `${subject} ${fromAddress} ${textSnippet}`.toLowerCase();

  // High priority patterns (Czech & English business context)
  if (/(urgent|naléhav|havári|výpadek|expir|upomínk|exekuc|soud|smlouv|objednávk|poptávk|reklamac|chyba|kritick)/.test(haystack)) {
    return {
      priority: 'high',
      category: 'Důležité / Akce',
      summary: `Zpráva obsahuje naléhavé nebo obchodně klíčové téma: „${subject}“.`,
      suggestedAction: 'Zkontrolovat a odpovědět co nejdříve.',
      source: 'heuristic',
    };
  }
  if (/(faktur|platb|splatnost|účetn|daň|dobropis|záloha)/.test(haystack)) {
    return {
      priority: 'high',
      category: 'Faktura / Účetnictví',
      summary: `Finanční nebo fakturační záležitost od ${fromAddress || 'odesílatele'}.`,
      suggestedAction: 'Ověřit částku, splatnost a předat účetní.',
      source: 'heuristic',
    };
  }
  if (/(reviz|protokol|zakázk|servis|výjezd|termín|schůzk)/.test(haystack)) {
    return {
      priority: 'high',
      category: 'Zakázka / Termín',
      summary: `Zpráva týkající se zakázky, protokolu nebo domluvy termínu.`,
      suggestedAction: 'Zkontrolovat a naplánovat termín v kalendáři.',
      source: 'heuristic',
    };
  }

  // Low priority patterns
  if (/(noreply|no-reply|newsletter|unsubscribe|odhlásit|sleva|akce|promo|webinář|marketing|notifikac)/.test(haystack)) {
    return {
      priority: 'low',
      category: 'Newsletter / Notifikace',
      summary: `Automatická zpráva nebo marketingové sdělení (${fromAddress || 'odesílatel'}).`,
      suggestedAction: 'Lze přečíst později nebo archivovat.',
      source: 'heuristic',
    };
  }

  return {
    priority: 'normal',
    category: 'Běžná komunikace',
    summary: textSnippet ? textSnippet.slice(0, 140).trim() : `Zpráva na téma „${subject}“.`,
    suggestedAction: 'Přečíst v běžném režimu.',
    source: 'heuristic',
  };
}

export async function classifyEmail(input: {
  subject: string;
  fromName: string;
  fromAddress: string;
  text: string;
}): Promise<TriageResult> {
  const snippet = (input.text || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
  const aiCfg = await getAiConfig();

  if (aiCfg.enabled && aiCfg.apiKeyEnc) {
    try {
      const apiKey = decryptSecret(aiCfg.apiKeyEnc);
      const response = await fetch(`${aiCfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: aiCfg.model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'Jsi firemní AI asistent pro třídění e-mailů v češtině. Vrať POUZE platný JSON objekt s klíči: ' +
                '"priority" ("high" | "normal" | "low"), "category" (krátký štítek česky, max 3 slova), ' +
                '"summary" (stručné shrnutí česky, 1 věta max 180 znaků), "suggestedAction" (co udělat, 1 krátká věta).',
            },
            {
              role: 'user',
              content: `Od: ${input.fromName} <${input.fromAddress}>\nPředmět: ${input.subject}\nText:\n${snippet}`,
            },
          ],
        }),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = data.choices?.[0]?.message?.content;
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<TriageResult>;
          const priority: MailPriority =
            parsed.priority === 'high' || parsed.priority === 'low' ? parsed.priority : 'normal';
          return {
            priority,
            category: String(parsed.category || 'Běžná komunikace').slice(0, 60),
            summary: String(parsed.summary || input.subject).slice(0, 260),
            suggestedAction: parsed.suggestedAction ? String(parsed.suggestedAction).slice(0, 200) : null,
            source: 'ai',
          };
        }
      }
    } catch {
      // fall back to built-in heuristic
    }
  }

  return heuristicTriage(input.subject, input.fromAddress, snippet);
}

export interface ImageCommandPlan {
  removeBg: boolean;
  removeBgColor: string | null;
  tolerance: number;
  filter: 'enhance' | 'grayscale' | 'sepia' | 'contrast' | 'blur' | 'invert' | 'reset' | null;
  opacity: number | null;
  rotate: number | null;
  flipX: boolean;
  flipY: boolean;
  center: boolean;
  fitBackground: boolean;
  addText: string | null;
  explanation: string;
  source: 'ai' | 'heuristic';
}

function heuristicImageCommand(prompt: string): ImageCommandPlan {
  const p = prompt.toLowerCase();
  const plan: ImageCommandPlan = {
    removeBg: /(odstraň|odstran|smaž|smaz|vymaž|vymaz|zprůhledni|průhledn|bez\s*pozad|vyřízni|vyrizni)/.test(p),
    removeBgColor: null,
    tolerance: 45,
    filter: null,
    opacity: null,
    rotate: null,
    flipX: /(zrcadlov|překlop.*vodorov|otoč.*vodorov)/.test(p),
    flipY: /(překlop.*svisl|vzhůru\s*nohama)/.test(p),
    center: /(vycentruj|na\s*střed|doprostřed|centr)/.test(p),
    fitBackground: /(roztáhni|roztahni|jako\s*pozadí|přes\s*celé\s*plátno|vyplň\s*plátno)/.test(p),
    addText: null,
    explanation: 'Příkaz byl zpracován lokálně.',
    source: 'heuristic',
  };

  if (/(bíl|bilé|bile)/.test(p) && plan.removeBg) plan.removeBgColor = '#ffffff';
  if (/(čern|cern)/.test(p) && plan.removeBg) plan.removeBgColor = '#000000';
  if (/(zelen)/.test(p) && plan.removeBg) plan.removeBgColor = '#00ff00';

  if (/(reset|obnov|původn|originál)/.test(p)) plan.filter = 'reset';
  else if (/(černobíl|cernobil|šed|gray|sken)/.test(p)) plan.filter = 'grayscale';
  else if (/(sépi|sepi|retro|teplý|vintage)/.test(p)) plan.filter = 'sepia';
  else if (/(rozmaž|rozmaz|blur|ostrost)/.test(p)) plan.filter = 'blur';
  else if (/(invert|negativ)/.test(p)) plan.filter = 'invert';
  else if (/(kontrast)/.test(p)) plan.filter = 'contrast';
  else if (/(vylepš|zlepš|jasn|hezč|vyčišť|automat)/.test(p)) plan.filter = 'enhance';

  const opacityMatch = p.match(/(\d{1,3})\s*%/);
  if (opacityMatch && /(průhledn|ztlum|opacity|krytí)/.test(p)) {
    const val = Math.min(100, Math.max(10, Number(opacityMatch[1])));
    plan.opacity = Number((val / 100).toFixed(2));
  }

  if (/(otoč|otočit|rotuj|pootoč)/.test(p)) {
    const degMatch = p.match(/(-?\d{1,3})\s*(°|stup)/);
    if (degMatch) plan.rotate = Number(degMatch[1]);
    else if (/(doleva|vlevo)/.test(p)) plan.rotate = -90;
    else plan.rotate = 90;
  }

  const textQuote = prompt.match(/[„"']([^"“”']+)[“"']/);
  if (textQuote) {
    plan.addText = textQuote[1].trim();
  } else if (/(přidej\s+slogan|napiš\s+nadpis|navrhni\s+slogan|přidej\s+text)/.test(p)) {
    plan.addText = 'Profesionální řešení na míru';
  }

  const done: string[] = [];
  if (plan.removeBg) done.push('odstranění pozadí');
  if (plan.filter) done.push(`filtr ${plan.filter}`);
  if (plan.opacity !== null) done.push(`průhlednost ${Math.round(plan.opacity * 100)} %`);
  if (plan.rotate !== null) done.push(`otočení o ${plan.rotate}°`);
  if (plan.flipX) done.push('vodorovné překlopení');
  if (plan.flipY) done.push('svislé překlopení');
  if (plan.fitBackground) done.push('roztažení na pozadí');
  if (plan.center) done.push('vycentrování');
  if (plan.addText) done.push('přidání textu');

  plan.explanation = done.length > 0
    ? `Provedeno: ${done.join(', ')}.`
    : 'Nerozpoznal jsem konkrétní úpravu. Zkus třeba: „odstraň bílé pozadí a vycentruj“ nebo „černobílé, vyšší kontrast“.';

  return plan;
}

export async function parseImageCommand(prompt: string): Promise<ImageCommandPlan> {
  const aiCfg = await getAiConfig();
  if (aiCfg.enabled && aiCfg.apiKeyEnc) {
    try {
      const apiKey = decryptSecret(aiCfg.apiKeyEnc);
      const response = await fetch(`${aiCfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: aiCfg.model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'Převeď český příkaz pro úpravu obrázku v grafickém editoru na JSON objekt s klíči: ' +
                '"removeBg" (boolean), "removeBgColor" (hex řetězec nebo null), "tolerance" (číslo 15-100), ' +
                '"filter" ("enhance" | "grayscale" | "sepia" | "contrast" | "blur" | "invert" | "reset" | null), ' +
                '"opacity" (0.1 až 1.0 nebo null), "rotate" (úhel ve stupních nebo null), ' +
                '"flipX" (boolean), "flipY" (boolean), "center" (boolean), "fitBackground" (boolean), ' +
                '"addText" (text/slogan česky pokud uživatel chce přidat text, jinak null), ' +
                '"explanation" (1 krátká věta česky co provedeš). Vrať POUZE JSON.',
            },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (response.ok) {
        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = data.choices?.[0]?.message?.content;
        if (raw) {
          const p = JSON.parse(raw) as Partial<ImageCommandPlan>;
          const allowedFilters = new Set(['enhance', 'grayscale', 'sepia', 'contrast', 'blur', 'invert', 'reset']);
          return {
            removeBg: Boolean(p.removeBg),
            removeBgColor: typeof p.removeBgColor === 'string' && p.removeBgColor.startsWith('#') ? p.removeBgColor : null,
            tolerance: typeof p.tolerance === 'number' ? Math.min(120, Math.max(10, p.tolerance)) : 45,
            filter: p.filter && allowedFilters.has(p.filter) ? p.filter : null,
            opacity: typeof p.opacity === 'number' ? Math.min(1, Math.max(0.1, p.opacity)) : null,
            rotate: typeof p.rotate === 'number' ? p.rotate : null,
            flipX: Boolean(p.flipX),
            flipY: Boolean(p.flipY),
            center: Boolean(p.center),
            fitBackground: Boolean(p.fitBackground),
            addText: typeof p.addText === 'string' && p.addText.trim() ? p.addText.trim() : null,
            explanation: String(p.explanation || 'AI úprava byla provedena.'),
            source: 'ai',
          };
        }
      }
    } catch {
      // fallback to local Czech parser
    }
  }
  return heuristicImageCommand(prompt);
}
