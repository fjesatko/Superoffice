'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { AuthUser, MailTriageItem, PermissionKey } from '@superoffice/shared';
import { AppShell } from '@/components/AppShell';
import { KanbanBoard } from '@/components/KanbanBoard';
import { apiFetch, formatBytes } from '@/lib/api';
import { useI18n, type TranslationKey } from '@/lib/i18n';
import {
  FolderOpen,
  FileText,
  HardDrive,
  ArrowRight,
  Sparkles,
  AlertTriangle,
  Inbox,
  MinusCircle,
  Check,
  CheckSquare,
  Users,
  Megaphone,
  Pin,
  Plus,
  Trash2,
  X,
  LayoutDashboard,
  LayoutGrid,
  BookOpen,
  Palette,
  Mail,
  MessageSquare,
  Video,
  CalendarDays,
  Clock,
  Settings,
  ServerCog,
  SlidersHorizontal,
} from 'lucide-react';

type HomeMode = 'dashboard' | 'launcher';
const HOME_MODE_STORAGE_KEY = 'superoffice_home_mode';
const DASHBOARD_CFG_KEY = 'superoffice_dashboard_config';
const LAUNCHER_CFG_KEY = 'superoffice_launcher_hidden';

interface DashboardConfig {
  stats: boolean;
  announcements: boolean;
  mailTriage: boolean;
  kanban: boolean;
  quickLinks: boolean;
}

const DEFAULT_DASHBOARD_CONFIG: DashboardConfig = {
  stats: true,
  announcements: true,
  mailTriage: true,
  kanban: true,
  quickLinks: true,
};

const LAUNCHER_APPS: Array<{
  href: string;
  labelKey: TranslationKey;
  descKey: TranslationKey;
  permission: PermissionKey;
  icon: typeof FolderOpen;
  color: string;
}> = [
  { href: '/files', labelKey: 'nav.files', descKey: 'home.desc.files', permission: 'files', icon: FolderOpen, color: 'bg-blue-600 text-white' },
  { href: '/design', labelKey: 'nav.design', descKey: 'home.desc.design', permission: 'design', icon: Palette, color: 'bg-pink-600 text-white' },
  { href: '/notes', labelKey: 'nav.notes', descKey: 'home.desc.notes', permission: 'notes', icon: BookOpen, color: 'bg-amber-500 text-white' },
  { href: '/mail', labelKey: 'nav.mail', descKey: 'home.desc.mail', permission: 'mail', icon: Mail, color: 'bg-sky-600 text-white' },
  { href: '/chat', labelKey: 'nav.chat', descKey: 'home.desc.chat', permission: 'chat', icon: MessageSquare, color: 'bg-emerald-600 text-white' },
  { href: '/meet', labelKey: 'nav.meet', descKey: 'home.desc.meet', permission: 'meet', icon: Video, color: 'bg-violet-600 text-white' },
  { href: '/contacts', labelKey: 'nav.contacts', descKey: 'home.desc.contacts', permission: 'contacts', icon: Users, color: 'bg-teal-600 text-white' },
  { href: '/calendar', labelKey: 'nav.calendar', descKey: 'home.desc.calendar', permission: 'calendar', icon: CalendarDays, color: 'bg-rose-600 text-white' },
  { href: '/tasks', labelKey: 'nav.tasks', descKey: 'home.desc.tasks', permission: 'tasks', icon: CheckSquare, color: 'bg-indigo-600 text-white' },
  { href: '/timesheet', labelKey: 'nav.timesheet', descKey: 'home.desc.timesheet', permission: 'timesheet', icon: Clock, color: 'bg-orange-500 text-white' },
  { href: '/settings', labelKey: 'nav.settings', descKey: 'home.desc.settings', permission: 'settings', icon: Settings, color: 'bg-slate-700 text-white' },
  { href: '/install', labelKey: 'nav.install', descKey: 'home.desc.install', permission: 'install', icon: ServerCog, color: 'bg-zinc-600 text-white' },
];

interface Overview {
  foldersCount: number;
  filesCount: number;
  activeSharesCount: number;
  totalBytes: number;
  assignedFolder?: string | null;
}

interface TriageSummary {
  counts: { high: number; normal: number; low: number };
  important: MailTriageItem[];
  lowPriority: MailTriageItem[];
}

interface TasksSummary {
  openCount: number;
  contactsCount: number;
  upcomingTasks: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    dueDate: string | null;
    assigneeName: string | null;
    contactName: string | null;
  }>;
}

interface Announcement {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'important' | 'urgent';
  pinned: boolean;
  authorName: string;
  createdAt: string;
}

const SEV_META = {
  info: { label: 'Informace', cls: 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30', badge: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' },
  important: { label: 'Důležité', cls: 'border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/15', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  urgent: { label: 'Urgentní', cls: 'border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/15', badge: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
};

export default function DashboardPage() {
  const { t } = useI18n();
  const [homeMode, setHomeMode] = useState<HomeMode>('dashboard');
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [triage, setTriage] = useState<TriageSummary | null>(null);
  const [tasksSummary, setTasksSummary] = useState<TasksSummary | null>(null);
  const [launcherBadges, setLauncherBadges] = useState<Record<string, number>>({});
  const [mailUnreadCount, setMailUnreadCount] = useState<number | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [annForm, setAnnForm] = useState({
    title: '',
    body: '',
    severity: 'info' as 'info' | 'important' | 'urgent',
    pinned: false,
  });
  const [annBusy, setAnnBusy] = useState(false);
  const annDialogRef = useRef<HTMLDialogElement>(null);
  const dashCfgDialogRef = useRef<HTMLDialogElement>(null);
  const launcherCfgDialogRef = useRef<HTMLDialogElement>(null);
  const [dashConfig, setDashConfig] = useState<DashboardConfig>(DEFAULT_DASHBOARD_CONFIG);
  const [hiddenLauncherHrefs, setHiddenLauncherHrefs] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(HOME_MODE_STORAGE_KEY);
      if (saved === 'launcher' || saved === 'dashboard') setHomeMode(saved);
      const savedCfg = window.localStorage.getItem(DASHBOARD_CFG_KEY);
      if (savedCfg) {
        const parsed = JSON.parse(savedCfg) as Partial<DashboardConfig>;
        setDashConfig({ ...DEFAULT_DASHBOARD_CONFIG, ...parsed });
      }
      const savedHidden = window.localStorage.getItem(LAUNCHER_CFG_KEY);
      if (savedHidden) {
        const parsedHidden = JSON.parse(savedHidden);
        if (Array.isArray(parsedHidden)) {
          setHiddenLauncherHrefs(parsedHidden.filter((h): h is string => typeof h === 'string'));
        }
      }
    } catch {
      // ignore storage errors
    }
    apiFetch<{ user: AuthUser }>('/auth/me').then((r) => setCurrentUser(r.user)).catch(() => undefined);
    apiFetch<Overview>('/files/overview').then(setOverview).catch(() => undefined);
    apiFetch<TriageSummary>('/mail/triage/summary').then(setTriage).catch(() => undefined);
    apiFetch<TasksSummary>('/tasks/summary').then(setTasksSummary).catch(() => undefined);
    apiFetch<{ announcements: Announcement[] }>('/announcements')
      .then((r) => setAnnouncements(r.announcements))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (homeMode !== 'launcher') return;
    let active = true;

    const loadBadges = () => {
      apiFetch<{ badges: Record<string, number> }>('/notifications/badges')
        .then((r) => {
          if (active && r.badges) setLauncherBadges(r.badges);
        })
        .catch(() => undefined);

      apiFetch<{ unreadCount: number }>('/mail/unread-count')
        .then((r) => {
          if (active && typeof r.unreadCount === 'number') setMailUnreadCount(r.unreadCount);
        })
        .catch(() => undefined);
    };

    loadBadges();
    const timer = window.setInterval(loadBadges, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [homeMode]);

  function switchHomeMode(next: HomeMode) {
    setHomeMode(next);
    try {
      window.localStorage.setItem(HOME_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  function toggleDashSection(key: keyof DashboardConfig) {
    setDashConfig((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(DASHBOARD_CFG_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  function toggleLauncherApp(href: string) {
    setHiddenLauncherHrefs((prev) => {
      const next = prev.includes(href) ? prev.filter((h) => h !== href) : [...prev, href];
      try {
        window.localStorage.setItem(LAUNCHER_CFG_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  const permittedLauncherApps = LAUNCHER_APPS.filter((app) => {
    if (!currentUser) return true;
    if (currentUser.role === 'admin') return true;
    if (!currentUser.permissions) return true;
    return currentUser.permissions.includes(app.permission);
  });

  const visibleLauncherApps = permittedLauncherApps.filter((app) => !hiddenLauncherHrefs.includes(app.href));

  async function handleCreateAnnouncement(e: FormEvent) {
    e.preventDefault();
    setAnnBusy(true);
    try {
      const res = await apiFetch<{ announcement: Announcement }>('/announcements', {
        method: 'POST',
        body: JSON.stringify(annForm),
      });
      setAnnouncements((prev) => [res.announcement, ...prev]);
      setAnnForm({ title: '', body: '', severity: 'info', pinned: false });
      annDialogRef.current?.close();
    } finally {
      setAnnBusy(false);
    }
  }

  async function handleDeleteAnnouncement(id: string) {
    if (!confirm('Smazat toto oznámení?')) return;
    await apiFetch(`/announcements/${id}`, { method: 'DELETE' }).catch(() => undefined);
    setAnnouncements((prev) => prev.filter((a) => a.id !== id));
  }

  function refreshTasksSummary() {
    apiFetch<TasksSummary>('/tasks/summary').then(setTasksSummary).catch(() => undefined);
  }

  const cards = [
    { label: 'Složky zakázek', value: overview?.foldersCount ?? '—', icon: FolderOpen },
    { label: 'Uložené soubory', value: overview?.filesCount ?? '—', icon: FileText },
    { label: 'Otevřené úkoly', value: tasksSummary?.openCount ?? '—', icon: CheckSquare },
    { label: 'Kontakty (CRM)', value: tasksSummary?.contactsCount ?? '—', icon: Users },
    { label: 'Využité úložiště', value: overview ? formatBytes(overview.totalBytes) : '—', icon: HardDrive },
  ];

  async function markImportantAsRead(item: MailTriageItem) {
    await apiFetch('/mail/triage/mark-read', {
      method: 'POST',
      body: JSON.stringify({
        accountId: item.accountId,
        folder: item.folder,
        uid: item.uid,
        isRead: true,
      }),
    }).catch(() => undefined);
    setTriage((prev) =>
      prev
        ? {
            ...prev,
            counts: { ...prev.counts, high: Math.max(0, prev.counts.high - 1) },
            important: prev.important.filter(
              (m) => !(m.accountId === item.accountId && m.folder === item.folder && m.uid === item.uid)
            ),
          }
        : prev
    );
  }

  return (
    <AppShell fullWidth>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {homeMode === 'launcher' ? t('home.launcherTitle') : t('home.dashboardTitle')}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {homeMode === 'launcher' ? t('home.launcherSubtitle') : t('home.dashboardSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              homeMode === 'dashboard'
                ? dashCfgDialogRef.current?.showModal()
                : launcherCfgDialogRef.current?.showModal()
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium shadow-xs cursor-pointer"
            title={homeMode === 'dashboard' ? 'Nastavit zobrazené sekce přehledu' : 'Nastavit ikony panelu funkcí'}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {homeMode === 'dashboard' ? 'Nastavit přehled' : 'Nastavit panel'}
          </button>
          <div
            className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-xs"
            role="group"
            aria-label="Přepínač úvodní obrazovky"
          >
            <button
              type="button"
              onClick={() => switchHomeMode('dashboard')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                homeMode === 'dashboard'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              {t('home.modeDashboard')}
            </button>
            <button
              type="button"
              onClick={() => switchHomeMode('launcher')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                homeMode === 'launcher'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              {t('home.modeLauncher')}
            </button>
          </div>
        </div>
      </header>

      {homeMode === 'launcher' ? (
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 gap-4 sm:gap-5 pb-8">
          {visibleLauncherApps.map((app) => {
            const Icon = app.icon;
            const badgeCount =
              app.href === '/mail'
                ? (mailUnreadCount ?? launcherBadges['/mail'] ?? 0)
                : (launcherBadges[app.href] ?? 0);
            const badgeLabel = badgeCount > 99 ? '99+' : String(badgeCount);
            const badgeTitle =
              app.href === '/mail'
                ? `${badgeCount} nepřečtených e-mailů`
                : app.href === '/tasks'
                ? `${badgeCount} otevřených úkolů / nových akcí`
                : app.href === '/calendar'
                ? `${badgeCount} dnešních událostí / upozornění`
                : `${badgeCount} nových akcí`;
            return (
              <Link
                key={app.href}
                href={app.href}
                className="group relative flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xs hover:shadow-md hover:border-blue-400 dark:hover:border-blue-600 hover:-translate-y-0.5 transition-all"
              >
                <span className="relative mb-4 inline-flex">
                  <span
                    className={`inline-flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-2xl shadow-sm transition-transform group-hover:scale-105 ${app.color}`}
                  >
                    <Icon className="h-8 w-8 sm:h-10 sm:w-10" aria-hidden="true" />
                  </span>
                  {badgeCount > 0 && (
                    <span
                      title={badgeTitle}
                      aria-label={badgeTitle}
                      className="absolute -top-2 -right-2 inline-flex min-w-[1.6rem] h-[1.6rem] items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold leading-none text-white shadow-md ring-2 ring-white dark:ring-slate-900"
                    >
                      {badgeLabel}
                    </span>
                  )}
                </span>
                <span className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {t(app.labelKey)}
                </span>
                <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {t(app.descKey)}
                </span>
              </Link>
            );
          })}
        </section>
      ) : (
      <>
      {dashConfig.stats && (
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        {cards.map((card) => {
          const Icon = card.icon;
          const isFileCard = card.icon === FolderOpen || card.icon === FileText || card.icon === HardDrive;
          const folderTitle = isFileCard
            ? overview?.assignedFolder
              ? `Počítáno pouze z přidělené složky: ${overview.assignedFolder}`
              : 'Uživatel nemá přidělenou složku na úložišti'
            : undefined;
          return (
            <div
              key={card.label}
              title={folderTitle}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-xs font-medium">{card.label}</span>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-2xl font-semibold">{card.value}</p>
            </div>
          );
        })}
      </section>
      )}

      {/* Firemní nástěnka a oznámení (sloučeno do Přehledu) */}
      {dashConfig.announcements && (
      <section className="mb-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
              <Megaphone className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-semibold text-base leading-tight">Firemní nástěnka a oznámení</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Důležité informace a pokyny pro celý tým
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => annDialogRef.current?.showModal()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Nové oznámení
          </button>
        </div>

        {announcements.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-500">
            Zatím nejsou zveřejněna žádná oznámení.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {announcements.slice(0, 6).map((item) => {
              const meta = SEV_META[item.severity];
              return (
                <article key={item.id} className={`rounded-xl border p-3.5 ${meta.cls}`}>
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>
                        {meta.label}
                      </span>
                      {item.pinned && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                          <Pin className="h-3 w-3" aria-hidden="true" />
                          Připnuto
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAnnouncement(item.id)}
                      className="p-0.5 rounded text-slate-400 hover:text-red-500 cursor-pointer"
                      title="Smazat oznámení"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <h3 className="font-semibold text-sm leading-snug">{item.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-3 whitespace-pre-wrap">
                    {item.body}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-2">
                    {item.authorName} • {new Date(item.createdAt).toLocaleString('cs-CZ')}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* AI přehled důležitých a nedůležitých e-mailů */}
      {dashConfig.mailTriage && (
      <section className="mb-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-semibold text-base leading-tight">AI přehled e-mailů</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Co je důležité k přečtení a co může počkat
              </p>
            </div>
          </div>

          <Link
            href="/mail"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-medium"
          >
            Otevřít e-maily
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-3 gap-3 mb-5">
          <div className="rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-300">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Důležité
            </div>
            <p className="text-2xl font-bold text-red-700 dark:text-red-300 mt-1">
              {triage?.counts.high ?? 0}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
              Běžné
            </div>
            <p className="text-2xl font-bold mt-1">{triage?.counts.normal ?? 0}</p>
          </div>
          <div className="rounded-xl bg-slate-50/60 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Nízká priorita
            </div>
            <p className="text-2xl font-bold text-slate-500 mt-1">{triage?.counts.low ?? 0}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-red-600 dark:text-red-400 mb-2">
              Důležité ke čtení
            </h3>
            {!triage || triage.important.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-500">
                Zatím nejsou roztříděny žádné důležité zprávy. Otevři <strong>E-mail</strong> a klikni na <strong>„Roztřídit AI“</strong>.
              </p>
            ) : (
              <ul className="space-y-2">
                {triage.important.map((item) => (
                  <li
                    key={`${item.accountId}-${item.folder}-${item.uid}`}
                    className="rounded-xl border border-red-100 dark:border-red-900/40 bg-red-50/30 dark:bg-red-950/10 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm truncate">{item.subject}</span>
                      <span className="shrink-0 rounded-full bg-red-100 dark:bg-red-950 px-2 py-0.5 text-[10px] font-medium text-red-700 dark:text-red-300">
                        {item.category}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{item.fromName}</p>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-1.5">{item.summary}</p>
                    {item.suggestedAction && (
                      <p className="text-[11px] text-indigo-700 dark:text-indigo-300 font-medium mt-1">
                        Doporučení: {item.suggestedAction}
                      </p>
                    )}
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => markImportantAsRead(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Označit jako přečtené
                      </button>
                      <Link
                        href={`/mail?accountId=${encodeURIComponent(item.accountId)}&folder=${encodeURIComponent(item.folder)}&uid=${item.uid}`}
                        className="text-[11px] font-medium text-blue-600 hover:underline"
                      >
                        Otevřít v poště
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Méně důležité / může počkat
            </h3>
            {!triage || triage.lowPriority.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-500">
                Zatím nebyly zachyceny žádné newslettery ani automatické notifikace.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {triage.lowPriority.map((item) => (
                  <li key={`${item.accountId}-${item.folder}-${item.uid}`} className="px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate text-slate-600 dark:text-slate-300">
                        {item.subject}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-400">{item.category}</span>
                    </div>
                    <p className="text-slate-400 truncate mt-0.5">{item.fromName}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
      )}

      {/* Živá Kanban tabule přímo na Dashboardu */}
      {dashConfig.kanban && <KanbanBoard onChange={refreshTasksSummary} />}

      {dashConfig.quickLinks && (
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link
          href="/contacts"
          className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-blue-400 transition-colors"
        >
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold">Kontakty a firmy (CRM)</h2>
            <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-blue-600 transition-colors" />
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Evidence zákazníků, dodavatelů a partnerů s IČO/DIČ, kontakty a návazností na úkoly i kalendář.
          </p>
        </Link>

        <Link
          href="/calendar"
          className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-blue-400 transition-colors"
        >
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold">Kalendář a plánování</h2>
            <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-blue-600 transition-colors" />
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Měsíční a týdenní rozvrh, Ganttův diagram, synchronizace iCloud / Google Calendar a odesílání pozvánek (.ics) účastníkům.
          </p>
        </Link>

        <Link
          href="/files"
          className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-blue-400 transition-colors"
        >
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold">Soubory a MS Office dokumenty</h2>
            <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-blue-600 transition-colors" />
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Spravuj složky zákazníků a zakázek, nahrávej soubory, vytvářej sdílené odkazy a edituj
            <code className="mx-1 text-xs">.docx / .xlsx / .pptx / .pdf</code> přímo v editoru SuperOffice.
          </p>
        </Link>
      </section>
      )}
      <dialog
        ref={dashCfgDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-semibold text-base">Nastavení přehledu</h2>
          <button type="button" onClick={() => dashCfgDialogRef.current?.close()} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 space-y-2.5 text-sm">
          {(
            [
              ['stats', 'Horní karty statistik', 'Počet složek, souborů (jen z přidělené složky), úkolů, kontaktů a úložiště'],
              ['announcements', 'Firemní nástěnka a oznámení', 'Oznámení a pokyny pro tým'],
              ['mailTriage', 'AI přehled e-mailů', 'Důležité a méně důležité zprávy'],
              ['kanban', 'Živá Kanban tabule', 'Přehled a přesouvání úkolů'],
              ['quickLinks', 'Rychlé odkazy na moduly', 'Karty Kontakty, Kalendář a Soubory'],
            ] as Array<[keyof DashboardConfig, string, string]>
          ).map(([key, title, desc]) => (
            <label
              key={key}
              className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <input
                type="checkbox"
                checked={dashConfig[key]}
                onChange={() => toggleDashSection(key)}
                className="mt-0.5 h-4 w-4 accent-blue-600"
              />
              <span>
                <span className="block font-medium text-sm">{title}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">{desc}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setDashConfig(DEFAULT_DASHBOARD_CONFIG);
              try {
                window.localStorage.setItem(DASHBOARD_CFG_KEY, JSON.stringify(DEFAULT_DASHBOARD_CONFIG));
              } catch {
                // ignore
              }
            }}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            Obnovit výchozí
          </button>
          <button
            type="button"
            onClick={() => dashCfgDialogRef.current?.close()}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 text-xs font-medium cursor-pointer"
          >
            Hotovo
          </button>
        </div>
      </dialog>
      <dialog
        ref={annDialogRef}
        className="m-auto w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl"
      >
        <form onSubmit={handleCreateAnnouncement}>
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-semibold text-base">Nové oznámení na nástěnku</h2>
            <button type="button" onClick={() => annDialogRef.current?.close()} className="cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="p-5 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Nadpis *</label>
              <input
                required
                value={annForm.title}
                onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Text oznámení *</label>
              <textarea
                required
                rows={4}
                value={annForm.body}
                onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <select
                value={annForm.severity}
                onChange={(e) => setAnnForm({ ...annForm, severity: e.target.value as 'info' | 'important' | 'urgent' })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="info">Informace</option>
                <option value="important">Důležité</option>
                <option value="urgent">Urgentní</option>
              </select>
              <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={annForm.pinned}
                  onChange={(e) => setAnnForm({ ...annForm, pinned: e.target.checked })}
                />
                Připnout navrch
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => annDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={annBusy}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 text-xs font-medium cursor-pointer"
            >
              {annBusy ? 'Publikuji…' : 'Publikovat'}
            </button>
          </div>
        </form>
      </dialog>
      </>
      )}
      <dialog
        ref={launcherCfgDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-semibold text-base">Nastavení panelu funkcí</h2>
          <button type="button" onClick={() => launcherCfgDialogRef.current?.close()} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 space-y-2 text-sm max-h-[60vh] overflow-y-auto">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
            Vyber ikony, které chceš zobrazovat v panelu funkcí.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {permittedLauncherApps.map((app) => {
              const Icon = app.icon;
              const visible = !hiddenLauncherHrefs.includes(app.href);
              return (
                <button
                  key={app.href}
                  type="button"
                  onClick={() => toggleLauncherApp(app.href)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                    visible
                      ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(app.labelKey)}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setHiddenLauncherHrefs([]);
              try {
                window.localStorage.setItem(LAUNCHER_CFG_KEY, JSON.stringify([]));
              } catch {
                // ignore
              }
            }}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            Obnovit výchozí
          </button>
          <button
            type="button"
            onClick={() => launcherCfgDialogRef.current?.close()}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 text-xs font-medium cursor-pointer"
          >
            Hotovo
          </button>
        </div>
      </dialog>
    </AppShell>
  );
}
