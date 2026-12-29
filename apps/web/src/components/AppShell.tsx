'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { AuthUser, PermissionKey } from '@superoffice/shared';
import {
  LayoutDashboard,
  FolderOpen,
  Mail,
  Palette,
  CalendarDays,
  PlugZap,
  Settings,
  LogOut,
  ChevronRight,
  SlidersHorizontal,
  Users,
  CheckSquare,
  MessageSquare,
  Video,
  Camera,
  ServerCog,
  Fingerprint,
  Trash2,
  X,
  Bell,
  CheckCheck,
  BookOpen,
  Clock,
  Search,
  Menu,
  Smartphone,
} from 'lucide-react';

const MOBILE_NAV_STORAGE_KEY = 'superoffice.mobileNavItems';
const DEFAULT_MOBILE_NAV_HREFS = ['/', '/files', '/mail', '/settings'];

const MOBILE_SHORTCUT_CANDIDATES: Array<{
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  permission?: PermissionKey;
}> = [
  { href: '/', label: 'Přehled', icon: LayoutDashboard, permission: 'dashboard' },
  { href: '/mail', label: 'E-mail', icon: Mail, permission: 'mail' },
  { href: '/files', label: 'Soubory', icon: FolderOpen, permission: 'files' },
  { href: '/chat', label: 'Chat', icon: MessageSquare, permission: 'chat' },
  { href: '/calendar', label: 'Kalendář', icon: CalendarDays, permission: 'calendar' },
  { href: '/tasks', label: 'Úkoly', icon: CheckSquare, permission: 'tasks' },
  { href: '/contacts', label: 'Kontakty', icon: Users, permission: 'contacts' },
  { href: '/notes', label: 'Poznámky', icon: BookOpen, permission: 'notes' },
  { href: '/design', label: 'Design', icon: Palette, permission: 'design' },
  { href: '/meet', label: 'Meet', icon: Video, permission: 'meet' },
  { href: '/timesheet', label: 'Docházka', icon: Clock, permission: 'timesheet' },
  { href: '/settings', label: 'Nastavení', icon: Settings, permission: 'settings' },
];
import { apiFetch } from '@/lib/api';
import { resizeAvatarToDataUrl } from '@/lib/avatar';
import { registerBiometricPasskey } from '@/lib/webauthn';
import { LanguageToggle, useI18n, type TranslationKey } from '@/lib/i18n';
import { ThemeControls } from '@/lib/theme';

interface NavItem {
  href: string;
  labelKey: TranslationKey;
  icon: typeof LayoutDashboard;
  permission?: PermissionKey;
  soon?: boolean;
}

interface NavGroup {
  titleKey: TranslationKey;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    titleKey: 'nav.group.office',
    items: [
      { href: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, permission: 'dashboard' },
      { href: '/files', labelKey: 'nav.files', icon: FolderOpen, permission: 'files' },
      { href: '/design', labelKey: 'nav.design', icon: Palette, permission: 'design' },
      { href: '/notes', labelKey: 'nav.notes', icon: BookOpen, permission: 'notes' },
      { href: '/mail', labelKey: 'nav.mail', icon: Mail, permission: 'mail' },
      { href: '/chat', labelKey: 'nav.chat', icon: MessageSquare, permission: 'chat' },
      { href: '/meet', labelKey: 'nav.meet', icon: Video, permission: 'meet' },
      { href: '/contacts', labelKey: 'nav.contacts', icon: Users, permission: 'contacts' },
    ],
  },
  {
    titleKey: 'nav.group.planning',
    items: [
      { href: '/calendar', labelKey: 'nav.calendar', icon: CalendarDays, permission: 'calendar' },
      { href: '/tasks', labelKey: 'nav.tasks', icon: CheckSquare, permission: 'tasks' },
      { href: '/timesheet', labelKey: 'nav.timesheet', icon: Clock, permission: 'timesheet' },
    ],
  },
  {
    titleKey: 'nav.group.admin',
    items: [
      { href: '/settings', labelKey: 'nav.settings', icon: Settings, permission: 'settings' },
      { href: '/install', labelKey: 'nav.install', icon: ServerCog, permission: 'install' },
    ],
  },
];

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'U';
}

export function AppShell({ children, fullWidth = false }: { children: React.ReactNode; fullWidth?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, setLang } = useI18n();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileNavHrefs, setMobileNavHrefs] = useState<string[]>(DEFAULT_MOBILE_NAV_HREFS);
  const mobileNavDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MOBILE_NAV_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter((h): h is string => typeof h === 'string' && MOBILE_SHORTCUT_CANDIDATES.some((c) => c.href === h));
          if (valid.length > 0) setMobileNavHrefs(valid.slice(0, 5));
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function toggleMobileNavHref(href: string) {
    setMobileNavHrefs((prev) => {
      let next: string[];
      if (prev.includes(href)) {
        if (prev.length <= 1) return prev;
        next = prev.filter((h) => h !== href);
      } else {
        if (prev.length >= 5) return prev;
        next = [...prev, href];
      }
      try {
        window.localStorage.setItem(MOBILE_NAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }
  const [integrations, setIntegrations] = useState({ revizorEnabled: false, workproEnabled: false });
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const passkeyDialogRef = useRef<HTMLDialogElement>(null);
  const [passkeys, setPasskeys] = useState<Array<{ id: string; deviceName: string; createdAt: string; lastUsedAt: string | null }>>([]);
  const [passkeyName, setPasskeyName] = useState('');
  const [passkeyMsg, setPasskeyMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  const notifDialogRef = useRef<HTMLDialogElement>(null);
  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      actorName: string | null;
      title: string;
      body: string | null;
      href: string | null;
      kind: string;
      isRead: boolean;
      createdAt: string;
    }>
  >([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const searchDialogRef = useRef<HTMLDialogElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    Array<{ id: string; type: string; title: string; subtitle: string; href: string }>
  >([]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchDialogRef.current?.showModal();
        setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      apiFetch<{ results: Array<{ id: string; type: string; title: string; subtitle: string; href: string }> }>(
        `/search?q=${encodeURIComponent(q)}`
      )
        .then((r) => setSearchResults(r.results))
        .catch(() => setSearchResults([]));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  async function loadNotifications() {
    try {
      const res = await apiFetch<{
        unreadCount: number;
        notifications: Array<{
          id: string;
          actorName: string | null;
          title: string;
          body: string | null;
          href: string | null;
          kind: string;
          isRead: boolean;
          createdAt: string;
        }>;
      }>('/notifications');
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!user) return;
    loadNotifications().catch(() => undefined);
    const id = window.setInterval(() => {
      loadNotifications().catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(id);
  }, [user]);

  async function openNotifications() {
    notifDialogRef.current?.showModal();
    await loadNotifications();
  }

  async function markNotificationRead(id: string) {
    await apiFetch(`/notifications/${id}/read`, { method: 'POST' }).catch(() => undefined);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
  }

  async function markAllNotificationsRead() {
    await apiFetch('/notifications/read-all', { method: 'POST' }).catch(() => undefined);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
  }

  async function openPasskeyDialog() {
    setPasskeyMsg(null);
    passkeyDialogRef.current?.showModal();
    try {
      const res = await apiFetch<{ passkeys: Array<{ id: string; deviceName: string; createdAt: string; lastUsedAt: string | null }> }>('/auth/passkeys');
      setPasskeys(res.passkeys);
    } catch {
      setPasskeys([]);
    }
  }

  async function handleRegisterPasskey() {
    setPasskeyBusy(true);
    setPasskeyMsg(null);
    try {
      const res = await registerBiometricPasskey(passkeyName || 'Můj počítač / telefon');
      setPasskeys((prev) => [res.passkey, ...prev]);
      setPasskeyName('');
      setPasskeyMsg({ kind: 'ok', text: 'Biometrické přihlášení bylo úspěšně aktivováno.' });
    } catch (err) {
      setPasskeyMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Registrace selhala.' });
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleDeletePasskey(id: string) {
    await apiFetch(`/auth/passkeys/${id}`, { method: 'DELETE' }).catch(() => undefined);
    setPasskeys((prev) => prev.filter((p) => p.id !== id));
  }

  async function handleAvatarChange(file: File | undefined) {
    if (!file || !user) return;
    try {
      const dataUrl = await resizeAvatarToDataUrl(file);
      await apiFetch('/auth/me/avatar', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: dataUrl }),
      });
      setUser({ ...user, avatarUrl: dataUrl });
    } catch {
      // ignore avatar upload errors silently in sidebar
    } finally {
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  }

  useEffect(() => {
    let active = true;
    apiFetch<{ user: AuthUser }>('/auth/me')
      .then((res) => {
        if (active) {
          setUser(res.user);
          if (res.user.language === 'en' || res.user.language === 'cs') {
            setLang(res.user.language, false);
          }
          setChecking(false);
          apiFetch<{ revizorEnabled: boolean; workproEnabled: boolean }>('/settings/integrations')
            .then((cfg) => {
              if (active) setIntegrations(cfg);
            })
            .catch(() => undefined);
        }
      })
      .catch(() => {
        if (active) {
          router.replace('/login');
        }
      });
    return () => {
      active = false;
    };
  }, [router]);

  const canViewItem = (item: NavItem) => {
    if (!user) return false;
    if (user.role === 'admin') return true;
    if (!item.permission) return true;
    if (!user.permissions) return true;
    return user.permissions.includes(item.permission);
  };

  const navGroups = NAV_GROUPS.map((group) => {
    const items =
      group.titleKey === 'nav.group.planning' && (integrations.revizorEnabled || integrations.workproEnabled)
        ? [...group.items, { href: '/integrations', labelKey: 'nav.integrations' as TranslationKey, icon: PlugZap, soon: true }]
        : group.items;
    return {
      ...group,
      items: items.filter(canViewItem),
    };
  }).filter((group) => group.items.length > 0);

  async function handleLogout() {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        {t('nav.loadingPortal')}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950">
      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 h-14 px-3 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur flex items-center justify-between gap-2 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Otevřít menu"
            className="p-2 -ml-1 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link href="/" className="flex items-center gap-2 min-w-0">
            <img
              src="/brand/superoffice-icon.svg"
              alt="SuperOffice"
              className="h-7 w-7 shrink-0 rounded-lg"
            />
            <span className="font-semibold text-[15px] tracking-tight truncate">SuperOffice</span>
          </Link>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              searchDialogRef.current?.showModal();
              setTimeout(() => searchInputRef.current?.focus(), 0);
            }}
            aria-label="Hledat"
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Search className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={openNotifications}
            aria-label={`Notifikace (${unreadCount} nepřečtených)`}
            className="relative p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Bell className="h-5 w-5" aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-[280px] max-w-[85vw] flex-col h-full bg-slate-900 text-slate-200 shadow-2xl">
            <div className="px-4 py-3.5 flex items-center justify-between border-b border-slate-800/80">
              <Link
                href="/"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 min-w-0"
              >
                <img
                  src="/brand/superoffice-icon.svg"
                  alt="SuperOffice"
                  className="h-8 w-8 rounded-lg shrink-0"
                />
                <span className="font-semibold text-[15px] text-white truncate">SuperOffice</span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Zavřít menu"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Mobilní hlavní navigace" className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
              {navGroups.map((group) => (
                <div key={group.titleKey}>
                  <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                    {t(group.titleKey)}
                  </div>
                  <ul className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active =
                        pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={() => setMobileMenuOpen(false)}
                            aria-current={active ? 'page' : undefined}
                            className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                              active
                                ? 'bg-blue-600/20 text-white ring-1 ring-inset ring-blue-500/30'
                                : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-3 min-w-0">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`}
                                aria-hidden="true"
                              />
                              <span className="truncate">{t(item.labelKey)}</span>
                            </span>
                            {active && <ChevronRight className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>

            {user && (
              <div className="p-3 border-t border-slate-800/80 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <div className="rounded-xl bg-slate-800/60 p-3 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 shrink-0 rounded-full bg-slate-700 text-white text-xs font-semibold flex items-center justify-center overflow-hidden">
                      {user.avatarUrl ? (
                        <img src={user.avatarUrl} alt={user.fullName} className="h-full w-full object-cover" />
                      ) : (
                        getInitials(user.fullName)
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">{user.fullName}</p>
                      <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-700/60">
                    <ThemeControls />
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-700/60">
                    <LanguageToggle />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          mobileNavDialogRef.current?.showModal();
                        }}
                        title="Nastavit ikony na mobilní liště"
                        className="p-2 rounded-lg text-slate-300 hover:text-blue-400 hover:bg-slate-700/70 cursor-pointer"
                      >
                        <Smartphone className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          openPasskeyDialog();
                        }}
                        title="Biometrické přihlašování"
                        className="p-2 rounded-lg text-slate-300 hover:text-blue-400 hover:bg-slate-700/70 cursor-pointer"
                      >
                        <Fingerprint className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:bg-red-500/20 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        Odhlásit
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-[260px] md:shrink-0 md:flex-col sticky top-0 h-screen bg-slate-900 text-slate-200 border-r border-slate-800/80 select-none">
        {/* Brand Header */}
        <div className="px-4 pt-5 pb-4 flex items-center justify-between gap-2">
          <Link
            href="/"
            className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-slate-800/60 transition-colors min-w-0 flex-1"
          >
            <img
              src="/brand/superoffice-icon.svg"
              alt="SuperOffice"
              className="h-9 w-9 shrink-0 rounded-xl shadow-lg shadow-blue-950/50"
            />
            <div className="min-w-0">
              <div className="font-semibold text-[15px] text-white leading-tight tracking-tight truncate">
                SuperOffice
              </div>
              <div className="text-[11px] text-slate-400 leading-tight mt-0.5 truncate">
                Firemní PWA portál
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={openNotifications}
            title="Notifikace"
            aria-label={`Notifikace (${unreadCount} nepřečtených)`}
            className="relative p-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer shrink-0"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </div>

        {/* Global Search Trigger */}
        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={() => {
              searchDialogRef.current?.showModal();
              setTimeout(() => searchInputRef.current?.focus(), 0);
            }}
            className="w-full flex items-center justify-between gap-2 rounded-lg bg-slate-800/70 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Hledat všude…
            </span>
            <kbd className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-mono text-slate-400">⌘K</kbd>
          </button>
        </div>

        {/* Navigation Groups */}
        <nav aria-label="Hlavní navigace" className="flex-1 overflow-y-auto px-3 py-2 space-y-5">
          {navGroups.map((group) => (
            <div key={group.titleKey}>
              <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                {t(group.titleKey)}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={`group relative flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-all ${
                          active
                            ? 'bg-blue-600/20 text-white ring-1 ring-inset ring-blue-500/30'
                            : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-blue-400"
                          />
                        )}
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`h-4 w-4 shrink-0 transition-colors ${
                              active ? 'text-blue-400' : 'text-slate-400 group-hover:text-slate-200'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{t(item.labelKey)}</span>
                        </span>
                        {item.soon ? (
                          <span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                            brzy
                          </span>
                        ) : active ? (
                          <ChevronRight className="h-3.5 w-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* User Footer Card */}
        <div className="p-3 mt-auto border-t border-slate-800/80">
          {user && (
            <div className="rounded-xl bg-slate-800/60 p-3">
              <div className="flex items-center gap-2.5">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleAvatarChange(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  title="Klikni pro změnu avatara"
                  className="group relative h-9 w-9 shrink-0 rounded-full bg-gradient-to-br from-slate-600 to-slate-700 text-white text-xs font-semibold flex items-center justify-center ring-1 ring-white/10 overflow-hidden cursor-pointer"
                >
                  {user.avatarUrl ? (
                    <img src={user.avatarUrl} alt={user.fullName} className="h-full w-full object-cover" />
                  ) : (
                    getInitials(user.fullName)
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Camera className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white truncate">{user.fullName}</p>
                  <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
                </div>
              </div>

              <div className="mt-2.5 pt-2.5 border-t border-slate-700/60 space-y-2">
                <ThemeControls />
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-md bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-300 ring-1 ring-inset ring-blue-500/20 truncate">
                    {user.roleName ?? user.role}
                  </span>
                  <LanguageToggle />
                </div>
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => mobileNavDialogRef.current?.showModal()}
                      title="Nastavit funkce na mobilní liště"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-blue-400 hover:bg-slate-700/70 transition-colors cursor-pointer"
                    >
                      <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={openPasskeyDialog}
                      title="Biometrické přihlašování (Touch ID / Face ID)"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-blue-400 hover:bg-slate-700/70 transition-colors cursor-pointer"
                    >
                      <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <Link
                      href="/settings"
                      title="Nastavení systému"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/70 transition-colors"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    title="Odhlásit se"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-300 hover:text-white hover:bg-red-500/20 transition-colors cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Odhlásit
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-[calc(4.25rem+env(safe-area-inset-bottom))] md:pb-0">
        <div className={fullWidth ? 'w-full px-2 sm:px-4 md:px-6 py-2 sm:py-4' : 'max-w-6xl mx-auto p-3 sm:p-6 lg:p-8'}>
          {children}
        </div>
      </main>

      {/* Mobile Bottom Navigation (user-configurable) */}
      <nav
        aria-label="Mobilní navigace"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur flex justify-around pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]"
      >
        {mobileNavHrefs
          .map((href) => MOBILE_SHORTCUT_CANDIDATES.find((c) => c.href === href))
          .filter((item): item is (typeof MOBILE_SHORTCUT_CANDIDATES)[number] => {
            if (!item) return false;
            if (!user) return false;
            if (user.role === 'admin' || !item.permission || !user.permissions) return true;
            return user.permissions.includes(item.permission);
          })
          .map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[11px] font-medium min-w-0 flex-1 ${
                  active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-full">{item.label}</span>
              </Link>
            );
          })}
      </nav>

      {/* Mobile Bottom Bar Configuration Dialog */}
      <dialog
        ref={mobileNavDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-blue-600" aria-hidden="true" />
            Funkce na mobilní liště
          </h2>
          <button type="button" onClick={() => mobileNavDialogRef.current?.close()} className="cursor-pointer p-1">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Vyber 1 až 5 funkcí, které chceš mít vždy po ruce ve spodní liště na mobilu ({mobileNavHrefs.length}/5).
          </p>
          <div className="grid grid-cols-2 gap-2 max-h-[55vh] overflow-y-auto">
            {MOBILE_SHORTCUT_CANDIDATES.filter((c) => {
              if (!user) return false;
              if (user.role === 'admin' || !c.permission || !user.permissions) return true;
              return user.permissions.includes(c.permission);
            }).map((item) => {
              const Icon = item.icon;
              const checked = mobileNavHrefs.includes(item.href);
              const disabled = !checked && mobileNavHrefs.length >= 5;
              return (
                <button
                  key={item.href}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleMobileNavHref(item.href)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    checked
                      ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setMobileNavHrefs(DEFAULT_MOBILE_NAV_HREFS);
              try {
                window.localStorage.setItem(MOBILE_NAV_STORAGE_KEY, JSON.stringify(DEFAULT_MOBILE_NAV_HREFS));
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
            onClick={() => mobileNavDialogRef.current?.close()}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 text-xs font-medium cursor-pointer"
          >
            Hotovo
          </button>
        </div>
      </dialog>
      {/* Global Search Command Palette (Cmd/Ctrl+K) */}
      <dialog
        ref={searchDialogRef}
        className="m-auto w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Hledat soubory, firmy, IČO, úkoly, poznámky nebo události…"
            className="flex-1 bg-transparent text-sm focus:outline-none"
          />
          <button type="button" onClick={() => searchDialogRef.current?.close()} className="cursor-pointer p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {searchQuery.trim().length < 2 ? (
            <p className="p-6 text-center text-xs text-slate-400">
              Napiš alespoň 2 znaky pro vyhledávání napříč celým portálem SuperOffice.
            </p>
          ) : searchResults.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">
              Žádné výsledky pro „{searchQuery}“.
            </p>
          ) : (
            searchResults.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                onClick={() => {
                  searchDialogRef.current?.close();
                  setSearchQuery('');
                }}
                className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{item.title}</p>
                  <p className="text-[11px] text-slate-500 truncate">{item.subtitle}</p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-medium uppercase text-slate-500">
                  {item.type}
                </span>
              </Link>
            ))
          )}
        </div>
      </dialog>

      {/* Notifications Center Dialog */}
      <dialog
        ref={notifDialogRef}
        className="m-auto w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Bell className="h-4 w-4 text-blue-600" aria-hidden="true" />
            Notifikace
            {unreadCount > 0 && (
              <span className="rounded-full bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 px-2 py-0.5 text-[11px] font-semibold">
                {unreadCount} nových
              </span>
            )}
          </h2>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllNotificationsRead}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Vše přečteno
              </button>
            )}
            <button type="button" onClick={() => notifDialogRef.current?.close()} className="cursor-pointer p-1">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {notifications.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              Zatím žádné notifikace. Jakmile ti někdo přiřadí úkol, upraví ho, nasdílí soubor nebo tě pozve na hovor, zobrazí se tady.
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`px-5 py-3 flex items-start justify-between gap-3 ${
                  n.isRead ? '' : 'bg-blue-50/50 dark:bg-blue-950/20'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {!n.isRead && <span className="h-2 w-2 rounded-full bg-blue-600 shrink-0" />}
                    {n.href ? (
                      <Link
                        href={n.href}
                        onClick={() => {
                          if (!n.isRead) markNotificationRead(n.id);
                          notifDialogRef.current?.close();
                        }}
                        className="text-xs font-semibold hover:text-blue-600 hover:underline"
                      >
                        {n.title}
                      </Link>
                    ) : (
                      <span className="text-xs font-semibold">{n.title}</span>
                    )}
                  </div>
                  {n.body && <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">{n.body}</p>}
                  <p className="text-[10px] text-slate-400 mt-1">
                    {n.actorName ? `${n.actorName} • ` : ''}
                    {new Date(n.createdAt).toLocaleString('cs-CZ')}
                  </p>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className="shrink-0 text-[10px] font-medium text-blue-600 hover:underline cursor-pointer"
                  >
                    Přečteno
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </dialog>

      {/* Biometric Passkey Dialog */}
      <dialog
        ref={passkeyDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Fingerprint className="h-5 w-5 text-blue-600" aria-hidden="true" />
            Biometrické přihlašování
          </h2>
          <button type="button" onClick={() => passkeyDialogRef.current?.close()} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-xs text-slate-500 mb-4">
          Registruj Touch ID, Face ID nebo Windows Hello (WebAuthn Passkey) pro rychlé přihlášení bez hesla.
        </p>

        <div className="flex gap-2 mb-3">
          <input
            type="text"
            value={passkeyName}
            onChange={(e) => setPasskeyName(e.target.value)}
            placeholder="Název zařízení (např. MacBook Touch ID)"
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={passkeyBusy}
            onClick={handleRegisterPasskey}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 text-xs font-medium cursor-pointer disabled:opacity-60 shrink-0"
          >
            {passkeyBusy ? 'Aktivuji…' : 'Aktivovat'}
          </button>
        </div>

        {passkeyMsg && (
          <p className={`text-xs mb-3 ${passkeyMsg.kind === 'ok' ? 'text-emerald-600' : 'text-red-500'}`}>
            {passkeyMsg.text}
          </p>
        )}

        <div className="space-y-2 max-h-56 overflow-y-auto">
          {passkeys.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              Zatím nemáš registrované žádné biometrické zařízení.
            </p>
          ) : (
            passkeys.map((pk) => (
              <div
                key={pk.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold truncate">{pk.deviceName}</p>
                  <p className="text-[10px] text-slate-500">
                    Přidáno: {new Date(pk.createdAt).toLocaleDateString('cs-CZ')}
                    {pk.lastUsedAt ? ` • Naposledy: ${new Date(pk.lastUsedAt).toLocaleString('cs-CZ')}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeletePasskey(pk.id)}
                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  title="Odebrat zařízení"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))
          )}
        </div>
      </dialog>
    </div>
  );
}
