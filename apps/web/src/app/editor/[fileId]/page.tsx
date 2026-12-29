'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { OnlyOfficeEditorConfig } from '@superoffice/shared';
import { apiFetch } from '@/lib/api';
import { ArrowLeft, Check, Copy, Sparkles, Wand2, X } from 'lucide-react';

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (id: string, config: Record<string, unknown>) => { destroyEditor?: () => void };
    };
  }
}

const AI_PRESETS = [
  {
    label: 'Obchodní nabídka',
    prompt: 'Napiš profesionální obchodní nabídku na dodávku služeb včetně úvodu, rozsahu prací, orientační ceny, termínu dodání a závěru.',
  },
  {
    label: 'Smlouva',
    prompt: 'Napiš jednoduchý návrh smlouvy o poskytnutí služeb (smluvní strany, předmět, cena a platební podmínky, termín, závěrečná ustanovení).',
  },
  {
    label: 'Zápis z porady',
    prompt: 'Vytvoř strukturovaný zápis z porady (datum, účastníci, projednávaná témata, přijatá rozhodnutí, úkoly a termíny).',
  },
  {
    label: 'Oficiální dopis',
    prompt: 'Napiš formální obchodní dopis zákazníkovi s poděkováním za spolupráci a návrhem dalšího postupu.',
  },
];

export default function OnlyOfficeEditorPage() {
  const { fileId } = useParams<{ fileId: string }>();
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('Dokument');
  const [docType, setDocType] = useState<'word' | 'cell' | 'slide' | 'pdf'>('word');
  const [reloadNonce, setReloadNonce] = useState(0);
  const editorHostRef = useRef<HTMLDivElement>(null);

  // AI Assistant state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiFormatStyle, setAiFormatStyle] = useState<'standard' | 'formal' | 'proposal' | 'concise'>('standard');
  const [aiResult, setAiResult] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const canDirectInsert = /\.docx$|\.txt$/i.test(title);

  useEffect(() => {
    let mounted = true;
    let editorInstance: { destroyEditor?: () => void } | null = null;

    async function init() {
      try {
        setError(null);
        const data = await apiFetch<OnlyOfficeEditorConfig>(`/onlyoffice/config/${fileId}`);
        if (!mounted) return;
        setTitle(data.config.document.title);
        setDocType(data.config.documentType as 'word' | 'cell' | 'slide' | 'pdf');

        const rawDocUrl = (data.documentServerUrl ?? '').replace(/\/$/, '');
        const isEnvLocal = !rawDocUrl || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawDocUrl);
        const isBrowserLocal = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
        const docServerUrl =
          isEnvLocal && !isBrowserLocal
            ? `${window.location.protocol}//${window.location.hostname}:6702`
            : rawDocUrl;
        const scriptUrl = `${docServerUrl}/web-apps/apps/api/documents/api.js`;
        await new Promise<void>((resolve, reject) => {
          if (window.DocsAPI) return resolve();
          const script = document.createElement('script');
          script.src = scriptUrl;
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error(`Nepodařilo se načíst SuperOffice Editor z ${scriptUrl}`));
          document.body.appendChild(script);
        });

        if (!mounted || !window.DocsAPI || !editorHostRef.current) return;
        const mountEl = document.createElement('div');
        const mountId = `onlyoffice-editor-mount-${reloadNonce}`;
        mountEl.id = mountId;
        mountEl.style.width = '100%';
        mountEl.style.height = '100%';
        editorHostRef.current.innerHTML = '';
        editorHostRef.current.appendChild(mountEl);

        editorInstance = new window.DocsAPI.DocEditor(mountId, {
          ...data.config,
          width: '100%',
          height: '100%',
        });
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Chyba při otevírání editoru.');
      }
    }

    init();
    return () => {
      mounted = false;
      try {
        editorInstance?.destroyEditor?.();
      } catch {
        // ONLYOFFICE may already have detached its iframe
      }
      if (editorHostRef.current) {
        editorHostRef.current.innerHTML = '';
      }
    };
  }, [fileId, reloadNonce]);

  async function handleGenerateAi() {
    if (aiPrompt.trim().length < 3) {
      setAiMsg({ kind: 'err', text: 'Napiš, jaký dokument chceš vytvořit nebo doplnit.' });
      return;
    }
    setAiBusy(true);
    setAiMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; text: string }>('/ai/generate-document', {
        method: 'POST',
        body: JSON.stringify({
          prompt: aiPrompt.trim(),
          documentTitle: title,
          documentType: docType,
          formatStyle: aiFormatStyle,
        }),
      });
      setAiResult(res.text);
      setAiMsg({ kind: 'ok', text: 'Text byl vygenerován. Můžeš ho upravit a vložit do dokumentu.' });
    } catch (err) {
      setAiMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Generování textu selhalo.' });
    } finally {
      setAiBusy(false);
    }
  }

  async function handleInsertIntoDoc() {
    if (!aiResult.trim()) return;
    setAiBusy(true);
    setAiMsg(null);
    try {
      await apiFetch(`/files/${fileId}/append-text`, {
        method: 'POST',
        body: JSON.stringify({ text: aiResult }),
      });
      setAiMsg({ kind: 'ok', text: 'Text byl vložen přímo do dokumentu. Obnovuji editor…' });
      setReloadNonce((n) => n + 1);
    } catch (err) {
      setAiMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Vložení textu selhalo.' });
    } finally {
      setAiBusy(false);
    }
  }

  async function handleCopy() {
    if (!aiResult) return;
    await navigator.clipboard.writeText(aiResult).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-white">
      <header className="h-12 px-4 flex items-center gap-3 border-b border-slate-800 shrink-0">
        <Link href="/files" className="inline-flex items-center gap-1.5 text-sm text-slate-300 hover:text-white shrink-0">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Zpět na soubory
        </Link>
        <span className="text-slate-600">|</span>
        <span className="text-sm font-medium truncate">{title}</span>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          {docType === 'pdf' && (
            <span className="hidden lg:inline-flex items-center rounded-md bg-blue-500/20 text-blue-200 px-2.5 py-1 text-xs">
              Pro úpravu textu klikni v SuperOffice Editoru na <strong className="mx-1">„Upravit PDF“</strong>
            </span>
          )}
          <button
            type="button"
            onClick={() => setAiOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              aiOpen
                ? 'bg-indigo-600 text-white'
                : 'bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30 ring-1 ring-inset ring-indigo-400/30'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            AI Asistent
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 relative">
          {error ? (
            <div className="p-8 text-sm text-red-400">
              <p className="font-semibold mb-1">Editor nelze otevřít</p>
              <p>{error}</p>
            </div>
          ) : (
            <div ref={editorHostRef} className="w-full h-full" />
          )}
        </div>

        {aiOpen && (
          <aside className="w-96 max-w-[92vw] shrink-0 border-l border-slate-800 bg-slate-900 flex flex-col h-full shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold">AI Asistent dokumentu</h2>
              </div>
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
                aria-label="Zavřít"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              <div>
                <p className="text-[11px] font-medium text-slate-400 mb-1.5">Rychlé šablony</p>
                <div className="flex flex-wrap gap-1.5">
                  {AI_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setAiPrompt(preset.prompt)}
                      className="rounded-full border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-200 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="aiFormatStyle" className="block text-[11px] font-medium text-slate-400 mb-1">
                  Styl formátování
                </label>
                <select
                  id="aiFormatStyle"
                  value={aiFormatStyle}
                  onChange={(e) => setAiFormatStyle(e.target.value as 'standard' | 'formal' | 'proposal' | 'concise')}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="standard">Standardní (nadpisy, tučné, odrážky)</option>
                  <option value="formal">Formální dopis / smlouva</option>
                  <option value="proposal">Obchodní nabídka (citace, oddělovače)</option>
                  <option value="concise">Stručný přehled (body)</option>
                </select>
              </div>

              <div>
                <label htmlFor="aiDocPrompt" className="block text-[11px] font-medium text-slate-400 mb-1">
                  Jaký dokument nebo text chceš vytvořit?
                </label>
                <textarea
                  id="aiDocPrompt"
                  rows={4}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="např. Napiš cenovou nabídku na instalaci kamerového systému pro firmu Novák s.r.o.…"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <button
                type="button"
                disabled={aiBusy}
                onClick={handleGenerateAi}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                <Wand2 className={`h-3.5 w-3.5 ${aiBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                {aiBusy ? 'Generuji…' : 'Vygenerovat text'}
              </button>

              {aiMsg && (
                <p
                  className={`rounded-lg border px-3 py-2 text-[11px] ${
                    aiMsg.kind === 'ok'
                      ? 'border-emerald-800 bg-emerald-950/50 text-emerald-300'
                      : 'border-red-800 bg-red-950/50 text-red-300'
                  }`}
                >
                  {aiMsg.text}
                </p>
              )}

              {aiResult && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <label htmlFor="aiDocResult" className="block text-[11px] font-medium text-slate-400">
                    Vygenerovaný text (můžeš před vložením upravit)
                  </label>
                  <p className="text-[10px] text-slate-500">
                    Podporované značky: # H1, ## H2, ### H3, **tučné**, *kurzíva*, __podtržené__, ~~přeškrtnuté~~, - odrážka, 1. seznam, &gt; citace, --- čára
                  </p>
                  <textarea
                    id="aiDocResult"
                    rows={10}
                    value={aiResult}
                    onChange={(e) => setAiResult(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />

                  <div className="flex items-center gap-2">
                    {canDirectInsert && (
                      <button
                        type="button"
                        disabled={aiBusy}
                        onClick={handleInsertIntoDoc}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-3 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        Doplnit do dokumentu
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-2 text-xs font-medium cursor-pointer"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Zkopírováno' : 'Kopírovat'}
                    </button>
                  </div>
                  {!canDirectInsert && (
                    <p className="text-[10px] text-slate-400">
                      Pro tento typ souboru zkopíruj text a vlož ho na požadované místo (Ctrl+V / ⌘V).
                    </p>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
