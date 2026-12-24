'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import {
  ServerCog,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Terminal,
  Copy,
  Check,
  Database,
} from 'lucide-react';

interface SetupCheck {
  id: string;
  name: string;
  image: string;
  ok: boolean;
  detail: string;
}

interface SetupStatus {
  checks: SetupCheck[];
  summary: {
    usersCount: number;
    mailAccountsCount: number;
    aiConfigured: boolean;
    publicWebUrl: string;
    publicApiUrl: string;
    publicOnlyOfficeUrl: string;
  };
}

const INSTALL_CMD = 'chmod +x install.sh && ./install.sh';
const INSTALL_AUTO_CMD = 'chmod +x install.sh && ./install.sh --yes';

export default function InstallPage() {
  const [data, setData] = useState<SetupStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setBusy(true);
    try {
      const res = await apiFetch<SetupStatus>('/setup/status');
      setData(res);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    loadStatus().catch(() => undefined);
  }, [loadStatus]);

  function copyText(text: string, key: string) {
    navigator.clipboard.writeText(text).catch(() => undefined);
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  }

  const allOk = data ? data.checks.every((c) => c.ok) : false;

  return (
    <AppShell fullWidth>
      <header className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <ServerCog className="h-6 w-6 text-blue-600" aria-hidden="true" />
            Instalátor a stav serverové infrastruktury
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Kontrola potřebných DB a serverových kontejnerů i návod pro nasazení nové instance (automaticky stáhne chybějící images).
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={loadStatus}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
          Znovu ověřit
        </button>
      </header>

      {/* Live Infrastructure Checks */}
      <section className="mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="font-semibold text-base flex items-center gap-2">
            <Database className="h-4 w-4 text-blue-600" aria-hidden="true" />
            Stav potřebných kontejnerů této instance
          </h2>
          {data && (
            <span
              className={`rounded-full px-3 py-0.5 text-xs font-semibold ${
                allOk
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              {allOk ? 'Vše běží v pořádku' : 'Některá služba vyžaduje zásah'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(data?.checks ?? []).map((chk) => (
            <div
              key={chk.id}
              className={`rounded-xl border p-4 ${
                chk.ok
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/30 dark:bg-emerald-950/15'
                  : 'border-red-200 dark:border-red-900/60 bg-red-50/30 dark:bg-red-950/15'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{chk.name}</p>
                  <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">{chk.image}</p>
                </div>
                {chk.ok ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" aria-hidden="true" />
                ) : (
                  <XCircle className="h-5 w-5 text-red-600 shrink-0" aria-hidden="true" />
                )}
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-2">{chk.detail}</p>
            </div>
          ))}
        </div>

        {data && (
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-3">
              <p className="text-slate-500">Uživatelé</p>
              <p className="text-lg font-bold mt-0.5">{data.summary.usersCount}</p>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-3">
              <p className="text-slate-500">E-mail účty</p>
              <p className="text-lg font-bold mt-0.5">{data.summary.mailAccountsCount}</p>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-3">
              <p className="text-slate-500">AI asistent</p>
              <p className="text-lg font-bold mt-0.5">{data.summary.aiConfigured ? 'Nastaven' : 'Volitelný'}</p>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-3">
              <p className="text-slate-500">Veřejná URL</p>
              <p className="text-xs font-mono font-semibold mt-1 truncate">{data.summary.publicWebUrl}</p>
            </div>
          </div>
        )}
      </section>

      {/* New Instance Installer Guide */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="h-5 w-5 text-blue-600" aria-hidden="true" />
          <h2 className="font-semibold text-base">Instalace nové instance na jiný server / Synology NAS</h2>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300">
          Skript <code>install.sh</code> v kořeni repozitáře automaticky ověří Docker, vygeneruje <code>.env</code> se silnými náhodnými hesly a pokud na cílovém serveru nenajde potřebné databázové nebo serverové kontejnery (<code>pgvector/pgvector:pg16</code>, <code>redis:7-alpine</code>, <code>onlyoffice/documentserver:latest</code>), <strong>sám je stáhne přes <code>docker pull</code></strong>, spustí stack a ověří <code>/health</code>.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold">Interaktivní instalace</span>
              <button
                type="button"
                onClick={() => copyText(INSTALL_CMD, 'int')}
                className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline cursor-pointer"
              >
                {copied === 'int' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied === 'int' ? 'Zkopírováno' : 'Kopírovat'}
              </button>
            </div>
            <pre className="text-xs font-mono bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto">
              {INSTALL_CMD}
            </pre>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold">Bezobslužná instalace (CI / NAS)</span>
              <button
                type="button"
                onClick={() => copyText(INSTALL_AUTO_CMD, 'auto')}
                className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline cursor-pointer"
              >
                {copied === 'auto' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied === 'auto' ? 'Zkopírováno' : 'Kopírovat'}
              </button>
            </div>
            <pre className="text-xs font-mono bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto">
              {INSTALL_AUTO_CMD}
            </pre>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
