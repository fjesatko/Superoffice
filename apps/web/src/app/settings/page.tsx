'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { AiSettings, StorageSettings, UserRole } from '@superoffice/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, formatBytes } from '@/lib/api';
import { resizeAvatarToDataUrl } from '@/lib/avatar';
import {
  Building2,
  HardDrive,
  Users,
  FileCode2,
  ShieldCheck,
  Sparkles,
  Save,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  PlugZap,
  Pencil,
  Trash2,
} from 'lucide-react';

type TabKey = 'general' | 'storage' | 'users' | 'ai' | 'modules' | 'office' | 'audit';

interface GeneralSettings {
  companyName: string;
  portalTitle: string;
  defaultTimezone: string;
  allowExternalSharing: boolean;
  requireSharePassword: boolean;
  sessionTtlDays: number;
  onlyOfficeUrl: string;
  publicWebUrl: string;
  publicApiUrl: string;
}

interface AdminUserRow {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  avatarUrl?: string | null;
  isActive: boolean;
  createdAt: string;
}

interface AuditEntry {
  id: number;
  action: string;
  entityType: string;
  entityId: string | null;
  userName: string;
  userEmail: string | null;
  createdAt: string;
}

const TABS: Array<{ key: TabKey; label: string; icon: typeof Building2 }> = [
  { key: 'general', label: 'Obecné', icon: Building2 },
  { key: 'storage', label: 'NAS úložiště', icon: HardDrive },
  { key: 'users', label: 'Uživatelé a role', icon: Users },
  { key: 'ai', label: 'AI asistent', icon: Sparkles },
  { key: 'modules', label: 'Moduly a integrace', icon: PlugZap },
  { key: 'office', label: 'SuperOffice & URL', icon: FileCode2 },
  { key: 'audit', label: 'Auditní log', icon: ShieldCheck },
];

export default function SettingsPage() {
  const [tab, setTab] = useState<TabKey>('general');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // General settings
  const [general, setGeneral] = useState<GeneralSettings | null>(null);

  // Storage settings
  const [storage, setStorage] = useState<StorageSettings | null>(null);
  const [nasLabel, setNasLabel] = useState('');
  const [activeSubpath, setActiveSubpath] = useState('');
  const [maxUploadMb, setMaxUploadMb] = useState(100);
  const [quotaGb, setQuotaGb] = useState('');

  // Users
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const userDialogRef = useRef<HTMLDialogElement>(null);
  const editUserDialogRef = useRef<HTMLDialogElement>(null);
  const [newUser, setNewUser] = useState({
    fullName: '',
    email: '',
    password: '',
    role: 'technician' as UserRole,
  });
  const [editingUser, setEditingUser] = useState<{
    id: string;
    fullName: string;
    email: string;
    role: UserRole;
    avatarUrl: string | null;
    isActive: boolean;
    password: string;
  } | null>(null);

  // Audit
  const [audit, setAudit] = useState<AuditEntry[]>([]);

  // AI settings
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [aiApiKey, setAiApiKey] = useState('');

  // Optional modules / integrations
  const [modules, setModules] = useState({ revizorEnabled: false, workproEnabled: false });

  const loadModules = useCallback(async () => {
    const data = await apiFetch<{ revizorEnabled: boolean; workproEnabled: boolean }>('/settings/integrations');
    setModules(data);
  }, []);

  const loadAi = useCallback(async () => {
    const data = await apiFetch<AiSettings>('/settings/ai');
    setAi(data);
  }, []);

  const loadGeneral = useCallback(async () => {
    const data = await apiFetch<GeneralSettings>('/settings/general');
    setGeneral(data);
  }, []);

  const loadStorage = useCallback(async () => {
    const data = await apiFetch<StorageSettings>('/settings/storage');
    setStorage(data);
    setNasLabel(data.nasLabel);
    setActiveSubpath(data.activeSubpath);
    setMaxUploadMb(data.maxUploadMb);
    setQuotaGb(data.quotaGb ? String(data.quotaGb) : '');
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const data = await apiFetch<{ users: AdminUserRow[] }>('/auth/users');
      setUsers(data.users);
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Nelze načíst uživatele.' });
    }
  }, []);

  const loadAudit = useCallback(async () => {
    try {
      const data = await apiFetch<{ entries: AuditEntry[] }>('/settings/audit');
      setAudit(data.entries);
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Nelze načíst auditní log.' });
    }
  }, []);

  useEffect(() => {
    setStatus(null);
    if (tab === 'general' || tab === 'office') loadGeneral().catch(() => undefined);
    if (tab === 'storage') loadStorage().catch(() => undefined);
    if (tab === 'users') loadUsers().catch(() => undefined);
    if (tab === 'ai') loadAi().catch(() => undefined);
    if (tab === 'modules') loadModules().catch(() => undefined);
    if (tab === 'audit') loadAudit().catch(() => undefined);
  }, [tab, loadGeneral, loadStorage, loadUsers, loadAi, loadModules, loadAudit]);

  async function saveModules(next: { revizorEnabled: boolean; workproEnabled: boolean }) {
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch('/settings/integrations', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      setModules(next);
      setStatus({ kind: 'ok', text: 'Nastavení volitelných modulů bylo uloženo. Změna se projeví po obnovení stránky.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function saveAi(e: FormEvent) {
    e.preventDefault();
    if (!ai) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await apiFetch<AiSettings>('/settings/ai', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: ai.enabled,
          baseUrl: ai.baseUrl,
          model: ai.model,
          apiKey: aiApiKey.trim() || undefined,
        }),
      });
      setAi(res);
      setAiApiKey('');
      setStatus({ kind: 'ok', text: 'Nastavení AI asistenta bylo uloženo.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení AI selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function saveGeneral(e: FormEvent) {
    e.preventDefault();
    if (!general) return;
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch('/settings/general', {
        method: 'PUT',
        body: JSON.stringify({
          companyName: general.companyName,
          portalTitle: general.portalTitle,
          defaultTimezone: general.defaultTimezone,
          allowExternalSharing: general.allowExternalSharing,
          requireSharePassword: general.requireSharePassword,
          sessionTtlDays: Number(general.sessionTtlDays),
        }),
      });
      setStatus({ kind: 'ok', text: 'Obecné nastavení jádra bylo uloženo.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function testAiConnection() {
    if (!ai) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        latencyMs?: number;
        reply?: string;
        error?: string;
      }>('/settings/ai/test', {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: ai.baseUrl,
          model: ai.model,
          apiKey: aiApiKey.trim() || undefined,
        }),
      });
      if (res.ok) {
        setStatus({
          kind: 'ok',
          text: `AI spojení funguje (${res.latencyMs ?? 0} ms). Odpověď modelu: „${res.reply ?? 'OK'}“.`,
        });
      } else {
        setStatus({
          kind: 'err',
          text: `Test AI selhal: ${res.error ?? 'neznámá chyba'}`,
        });
      }
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Test AI selhal.' });
    } finally {
      setBusy(false);
    }
  }

  async function saveStorage(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch('/settings/storage', {
        method: 'PUT',
        body: JSON.stringify({
          nasLabel,
          activeSubpath,
          maxUploadMb: Number(maxUploadMb),
          quotaGb: quotaGb.trim() ? Number(quotaGb) : null,
        }),
      });
      await loadStorage();
      setStatus({ kind: 'ok', text: 'Nastavení NAS úložiště bylo uloženo.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch('/auth/users', {
        method: 'POST',
        body: JSON.stringify(newUser),
      });
      userDialogRef.current?.close();
      setNewUser({ fullName: '', email: '', password: '', role: 'technician' });
      await loadUsers();
      setStatus({ kind: 'ok', text: 'Nový uživatel byl založen.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Založení uživatele selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function updateUser(id: string, patch: { role?: UserRole; isActive?: boolean }) {
    try {
      await apiFetch(`/auth/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadUsers();
      setStatus({ kind: 'ok', text: 'Změna uživatele byla uložena.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Změna selhala.' });
    }
  }

  function openEditUser(u: AdminUserRow) {
    setEditingUser({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      role: u.role,
      avatarUrl: u.avatarUrl ?? null,
      isActive: u.isActive,
      password: '',
    });
    editUserDialogRef.current?.showModal();
  }

  async function handleSaveEditUser(e: FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch(`/auth/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editingUser.fullName,
          email: editingUser.email,
          role: editingUser.role,
          isActive: editingUser.isActive,
          avatarUrl: editingUser.avatarUrl,
          ...(editingUser.password.trim() ? { password: editingUser.password.trim() } : {}),
        }),
      });
      editUserDialogRef.current?.close();
      await loadUsers();
      setStatus({ kind: 'ok', text: `Uživatel „${editingUser.fullName}“ byl aktualizován.` });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení změn selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUser(u: AdminUserRow) {
    if (!confirm(`Opravdu smazat uživatele „${u.fullName}“ (${u.email})?`)) return;
    try {
      await apiFetch(`/auth/users/${u.id}`, { method: 'DELETE' });
      await loadUsers();
      setStatus({ kind: 'ok', text: 'Uživatel byl smazán.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Smazání selhalo.' });
    }
  }

  const diskUsed =
    storage?.diskTotalBytes && storage?.diskFreeBytes
      ? storage.diskTotalBytes - storage.diskFreeBytes
      : null;
  const usedPct =
    storage?.diskTotalBytes && diskUsed !== null
      ? Math.min(100, Math.round((diskUsed / storage.diskTotalBytes) * 100))
      : null;

  return (
    <AppShell fullWidth>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Nastavení systému</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Správa jádra portálu, NAS úložiště, uživatelů, rolí, propojených služeb a auditního logu.
        </p>
      </header>

      {/* Tabs */}
      <div className="mb-6 flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {status && (
        <div
          role="status"
          className={`mb-5 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${
            status.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
          }`}
        >
          {status.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{status.text}</span>
        </div>
      )}

      {/* TAB: GENERAL */}
      {tab === 'general' && general && (
        <form
          onSubmit={saveGeneral}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-sm"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="companyName" className="block font-medium mb-1">
                Název firmy
              </label>
              <input
                id="companyName"
                required
                value={general.companyName}
                onChange={(e) => setGeneral({ ...general, companyName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="portalTitle" className="block font-medium mb-1">
                Název portálu
              </label>
              <input
                id="portalTitle"
                required
                value={general.portalTitle}
                onChange={(e) => setGeneral({ ...general, portalTitle: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="timezone" className="block font-medium mb-1">
                Časové pásmo
              </label>
              <select
                id="timezone"
                value={general.defaultTimezone}
                onChange={(e) => setGeneral({ ...general, defaultTimezone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="Europe/Prague">Europe/Prague (CET/CEST)</option>
                <option value="Europe/Bratislava">Europe/Bratislava</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <div>
              <label htmlFor="sessionTtlDays" className="block font-medium mb-1">
                Platnost přihlášení (dny)
              </label>
              <input
                id="sessionTtlDays"
                type="number"
                min={1}
                max={90}
                value={general.sessionTtlDays}
                onChange={(e) => setGeneral({ ...general, sessionTtlDays: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={general.allowExternalSharing}
                onChange={(e) => setGeneral({ ...general, allowExternalSharing: e.target.checked })}
              />
              <span>Povolit vytváření veřejných sdílených odkazů na soubory</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={general.requireSharePassword}
                onChange={(e) => setGeneral({ ...general, requireSharePassword: e.target.checked })}
              />
              <span>Vyžadovat heslo u nově vytvářených sdílených odkazů</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 font-medium cursor-pointer"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            Uložit obecné nastavení
          </button>
        </form>
      )}

      {/* TAB: STORAGE */}
      {tab === 'storage' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center gap-2 font-semibold">
              <HardDrive className="h-5 w-5 text-blue-600" aria-hidden="true" />
              Stav disku / volume
            </div>

            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Mount v kontejneru</dt>
                <dd className="font-mono text-xs break-all">{storage?.baseStorageDir ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Aktivní cesta</dt>
                <dd className="font-mono text-xs break-all">{storage?.resolvedPath ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Využito dokumenty portálu</dt>
                <dd className="font-medium">{storage ? formatBytes(storage.usedByPortalBytes) : '—'}</dd>
              </div>
            </dl>

            {storage?.diskTotalBytes && storage?.diskFreeBytes !== null && usedPct !== null && (
              <div>
                <div className="flex justify-between text-xs text-slate-500 mb-1">
                  <span>Zaplnění svazku</span>
                  <span>{usedPct} %</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-blue-600 rounded-full" style={{ width: `${usedPct}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Volné: {formatBytes(storage.diskFreeBytes)} z {formatBytes(storage.diskTotalBytes)}
                </p>
              </div>
            )}

            {storage && storage.availableDirs.length > 0 && (
              <div>
                <p className="text-xs text-slate-500 mb-1.5">Podsložky na volume</p>
                <div className="flex flex-wrap gap-1.5">
                  {storage.availableDirs.map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setActiveSubpath(dir)}
                      className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-mono hover:bg-blue-100 dark:hover:bg-blue-950 cursor-pointer"
                    >
                      {dir}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          <form
            onSubmit={saveStorage}
            className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-sm"
          >
            <h2 className="font-semibold text-base">Konfigurace NAS úložiště</h2>
            <div>
              <label htmlFor="nasLabel" className="block font-medium mb-1">
                Označení NAS úložiště
              </label>
              <input
                id="nasLabel"
                required
                value={nasLabel}
                onChange={(e) => setNasLabel(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>

            <div>
              <label htmlFor="activeSubpath" className="block font-medium mb-1">
                Aktivní podsložka v rámci připojeného NAS svazku
              </label>
              <input
                id="activeSubpath"
                placeholder="prázdné = kořen volume (např. firemni-dokumenty)"
                value={activeSubpath}
                onChange={(e) => setActiveSubpath(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="maxUploadMb" className="block font-medium mb-1">
                  Max. velikost souboru (MB)
                </label>
                <input
                  id="maxUploadMb"
                  type="number"
                  min={1}
                  max={2048}
                  required
                  value={maxUploadMb}
                  onChange={(e) => setMaxUploadMb(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="quotaGb" className="block font-medium mb-1">
                  Kvóta portálu v GB (volitelné)
                </label>
                <input
                  id="quotaGb"
                  type="number"
                  min={1}
                  placeholder="bez limitu"
                  value={quotaGb}
                  onChange={(e) => setQuotaGb(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 font-medium cursor-pointer"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              Uložit nastavení
            </button>
          </form>
        </div>
      )}

      {/* TAB: USERS */}
      {tab === 'users' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Uživatelé a role ({users.length})</h2>
            <button
              type="button"
              onClick={() => userDialogRef.current?.showModal()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 text-sm font-medium cursor-pointer"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Nový uživatel
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Jméno</th>
                  <th className="px-4 py-3 font-medium">E-mail</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Stav</th>
                  <th className="px-4 py-3 font-medium text-right">Akce</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">
                      <span className="inline-flex items-center gap-2.5">
                        <span className="h-8 w-8 shrink-0 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-100 text-[11px] font-semibold flex items-center justify-center overflow-hidden">
                          {u.avatarUrl ? (
                            <img src={u.avatarUrl} alt={u.fullName} className="h-full w-full object-cover" />
                          ) : (
                            u.fullName
                              .split(/\s+/)
                              .filter(Boolean)
                              .slice(0, 2)
                              .map((p) => p[0]?.toUpperCase() ?? '')
                              .join('') || 'U'
                          )}
                        </span>
                        <span>{u.fullName}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{u.email}</td>
                    <td className="px-4 py-3">
                      <select
                        value={u.role}
                        onChange={(e) => updateUser(u.id, { role: e.target.value as UserRole })}
                        className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                      >
                        <option value="admin">Admin</option>
                        <option value="dispatcher">Dispečink</option>
                        <option value="technician">Technik</option>
                        <option value="accountant">Účetní</option>
                        <option value="external">Externí</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => updateUser(u.id, { isActive: !u.isActive })}
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium cursor-pointer ${
                          u.isActive
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {u.isActive ? 'Aktivní' : 'Neaktivní'}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditUser(u)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Upravit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          className="p-1.5 rounded-md text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          title="Smazat uživatele"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB: AI */}
      {tab === 'ai' && ai && (
        <form
          onSubmit={saveAi}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-sm"
        >
          <div className="flex items-start gap-3">
            <Sparkles className="h-5 w-5 text-indigo-600 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-semibold text-base">AI třídění a shrnutí e-mailů</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pokud není API klíč nastavený nebo je AI vypnuté, portál automaticky používá vestavěnou chytrou heuristiku v češtině (zdarma, bez odchodu dat mimo firmu).
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-2">
            <input
              type="checkbox"
              checked={ai.enabled}
              onChange={(e) => setAi({ ...ai, enabled: e.target.checked })}
            />
            <span>Povolit externí OpenAI-kompatibilní AI API (např. OpenAI, Gemini, lokální Ollama)</span>
          </label>

          <div>
            <label className="block font-medium mb-1">Base URL API</label>
            <input
              required
              value={ai.baseUrl}
              onChange={(e) => setAi({ ...ai, baseUrl: e.target.value })}
              placeholder="https://api.openai.com/v1"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Model</label>
              <input
                required
                value={ai.model}
                onChange={(e) => setAi({ ...ai, model: e.target.value })}
                placeholder="gpt-4o-mini"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">
                API klíč {ai.hasApiKey ? '(uložen – vyplň jen pro změnu)' : '(volitelné)'}
              </label>
              <input
                type="password"
                value={aiApiKey}
                onChange={(e) => setAiApiKey(e.target.value)}
                placeholder={ai.hasApiKey ? '••••••••••••' : 'sk-...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-2 font-medium cursor-pointer"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              Uložit nastavení AI
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={testAiConnection}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 px-4 py-2 font-medium cursor-pointer"
            >
              <PlugZap className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              Otestovat spojení
            </button>
          </div>
        </form>
      )}

      {/* TAB: MODULES & INTEGRATIONS */}
      {tab === 'modules' && (
        <section className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h2 className="font-semibold text-base">Volitelné moduly a externí integrace</h2>
              <p className="text-xs text-slate-500 mt-1">
                Tyto moduly jsou ve výchozím nastavení vypnuté a nikde v portálu ani v kalendáři se nezobrazují, dokud je administrátor ručně nezapne.
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-sm">Revizor</p>
                  <p className="text-xs text-slate-500">
                    Kategorie revizí v kalendáři, archivace revizních zpráv a notifikace expirací (integrace v přípravě).
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={modules.revizorEnabled}
                    onChange={(e) => saveModules({ ...modules, revizorEnabled: e.target.checked })}
                  />
                  <span>{modules.revizorEnabled ? 'Zapnuto' : 'Vypnuto'}</span>
                </label>
              </div>

              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-sm">WorkPro</p>
                  <p className="text-xs text-slate-500">
                    Kategorie výjezdů v kalendáři a synchronizace zakázek/protokolů (integrace v přípravě).
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={modules.workproEnabled}
                    onChange={(e) => saveModules({ ...modules, workproEnabled: e.target.checked })}
                  />
                  <span>{modules.workproEnabled ? 'Zapnuto' : 'Vypnuto'}</span>
                </label>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB: ONLYOFFICE & URLs */}
      {tab === 'office' && general && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-sm">
          <h2 className="font-semibold text-base">Konfigurace služeb a URL (z `.env`)</h2>
          <dl className="space-y-3">
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
              <dt className="text-xs text-slate-500">SuperOffice Document Server</dt>
              <dd className="font-mono text-xs mt-0.5">{general.onlyOfficeUrl}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
              <dt className="text-xs text-slate-500">Veřejná URL portálu (Web PWA)</dt>
              <dd className="font-mono text-xs mt-0.5">{general.publicWebUrl}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
              <dt className="text-xs text-slate-500">Veřejná URL API serveru</dt>
              <dd className="font-mono text-xs mt-0.5">{general.publicApiUrl}</dd>
            </div>
          </dl>
          <p className="text-xs text-slate-500">
            Tyto adresy a JWT tajné klíče se nastavují v souboru <code className="font-mono">.env</code> (na Synology přes Reverse Proxy / Cloudflare Tunnel s HTTPS).
          </p>
        </section>
      )}

      {/* TAB: AUDIT */}
      {tab === 'audit' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Auditní log (posledních 50 akcí)</h2>
            <button
              type="button"
              onClick={() => loadAudit()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Obnovit
            </button>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Čas</th>
                  <th className="px-4 py-2.5">Uživatel</th>
                  <th className="px-4 py-2.5">Akce</th>
                  <th className="px-4 py-2.5">Objekt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {audit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-4 py-2 whitespace-nowrap text-slate-500">
                      {new Date(entry.createdAt).toLocaleString('cs-CZ')}
                    </td>
                    <td className="px-4 py-2">{entry.userName}</td>
                    <td className="px-4 py-2 font-mono text-blue-600 dark:text-blue-400">{entry.action}</td>
                    <td className="px-4 py-2 text-slate-500">{entry.entityType}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Dialog: Upravit uživatele */}
      <dialog
        ref={editUserDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-xl"
      >
        <h2 className="text-lg font-semibold mb-4">Upravit uživatele</h2>
        {editingUser && (
          <form onSubmit={handleSaveEditUser} className="space-y-3 text-sm">
            <div className="flex items-center gap-3 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="h-14 w-14 shrink-0 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-100 text-base font-semibold flex items-center justify-center overflow-hidden">
                {editingUser.avatarUrl ? (
                  <img src={editingUser.avatarUrl} alt={editingUser.fullName} className="h-full w-full object-cover" />
                ) : (
                  editingUser.fullName
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase() ?? '')
                    .join('') || 'U'
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  Nahrát avatara
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const dataUrl = await resizeAvatarToDataUrl(f);
                        setEditingUser((prev) => (prev ? { ...prev, avatarUrl: dataUrl } : prev));
                      } catch {
                        setStatus({ kind: 'err', text: 'Obrázek avatara nelze zpracovat.' });
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
                {editingUser.avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setEditingUser({ ...editingUser, avatarUrl: null })}
                    className="rounded-lg border border-red-200 dark:border-red-900 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    Odebrat
                  </button>
                )}
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">Celé jméno</label>
              <input
                required
                value={editingUser.fullName}
                onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">E-mail</label>
              <input
                required
                type="email"
                value={editingUser.email}
                onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Role</label>
              <select
                value={editingUser.role}
                onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value as UserRole })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="admin">Admin</option>
                <option value="dispatcher">Dispečink</option>
                <option value="technician">Technik</option>
                <option value="accountant">Účetní</option>
                <option value="external">Externí</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Nové heslo (volitelné, min. 8 znaků)</label>
              <input
                minLength={8}
                type="password"
                placeholder="nech prázdné pro zachování stávajícího"
                value={editingUser.password}
                onChange={(e) => setEditingUser({ ...editingUser, password: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={editingUser.isActive}
                onChange={(e) => setEditingUser({ ...editingUser, isActive: e.target.checked })}
              />
              <span>Účet je aktivní</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => editUserDialogRef.current?.close()}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 cursor-pointer"
              >
                Zrušit
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 font-medium cursor-pointer"
              >
                Uložit změny
              </button>
            </div>
          </form>
        )}
      </dialog>

      {/* Dialog: Nový uživatel */}
      <dialog
        ref={userDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-xl"
      >
        <h2 className="text-lg font-semibold mb-4">Založit nového uživatele</h2>
        <form onSubmit={handleCreateUser} className="space-y-3 text-sm">
          <div>
            <label className="block font-medium mb-1">Celé jméno</label>
            <input
              required
              value={newUser.fullName}
              onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">E-mail</label>
            <input
              required
              type="email"
              value={newUser.email}
              onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Heslo (min. 8 znaků)</label>
            <input
              required
              minLength={8}
              type="password"
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Role</label>
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            >
              <option value="admin">Admin</option>
              <option value="dispatcher">Dispečink</option>
              <option value="technician">Technik</option>
              <option value="accountant">Účetní</option>
              <option value="external">Externí</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => userDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 font-medium cursor-pointer"
            >
              Založit
            </button>
          </div>
        </form>
      </dialog>
    </AppShell>
  );
}
