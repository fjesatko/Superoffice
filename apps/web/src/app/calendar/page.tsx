'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { API_URL, apiFetch } from '@/lib/api';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  X,
  RefreshCw,
  CalendarRange,
  CalendarDays,
  GanttChart,
  ListFilter,
  CloudCog,
  CheckCircle2,
  AlertCircle,
  SlidersHorizontal,
  Send,
  Bell,
  MapPin,
  Navigation,
  Search,
} from 'lucide-react';
import type { MailAccountItem } from '@superoffice/shared';

type EventCategory = 'company' | 'meeting' | 'revision' | 'dispatch' | 'task';
type ViewMode = 'month' | 'week' | 'gantt' | 'agenda';
type SyncProvider = 'icloud' | 'google' | 'caldav' | 'ics';

interface CalendarSettings {
  workdayStartHour: number;
  workdayEndHour: number;
  showWeekends: boolean;
  defaultView: ViewMode;
  defaultDurationMinutes: number;
  defaultReminderMinutes: number;
  defaultMailAccountId: string | null;
}

interface CalendarEvent {
  id: string;
  title: string;
  description: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  location: string | null;
  category: EventCategory;
  ownerId: string | null;
  ownerName: string;
  source: string;
  progress: number;
  attendees: string[];
  reminderMinutes: number | null;
  latitude: number | null;
  longitude: number | null;
}

interface CalendarSource {
  id: string;
  name: string;
  provider: SyncProvider;
  url: string;
  username: string | null;
  hasPassword: boolean;
  defaultCategory: EventCategory;
  lastSyncAt: string | null;
  lastError: string | null;
}

interface DirectoryUser {
  id: string;
  fullName: string;
  email: string;
}

const CATEGORY_META: Record<EventCategory, { label: string; pill: string; bar: string; dot: string }> = {
  company: {
    label: 'Firemní akce',
    pill: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-200',
    bar: 'bg-blue-600',
    dot: 'bg-blue-600',
  },
  meeting: {
    label: 'Schůzka',
    pill: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200',
    bar: 'bg-indigo-600',
    dot: 'bg-indigo-600',
  },
  revision: {
    label: 'Revize (Revizor)',
    pill: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200',
    bar: 'bg-amber-500',
    dot: 'bg-amber-500',
  },
  dispatch: {
    label: 'Výjezd (WorkPro)',
    pill: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200',
    bar: 'bg-emerald-600',
    dot: 'bg-emerald-600',
  },
  task: {
    label: 'Termín / Úkol',
    pill: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200',
    bar: 'bg-rose-500',
    dot: 'bg-rose-500',
  },
};

const WEEKDAYS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const HOURS = Array.from({ length: 14 }, (_, i) => i + 7); // 07:00 - 20:00

function getIsoWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function startOfWeek(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - weekday);
  return d;
}

export default function CalendarPage() {
  const now = new Date();
  const [view, setView] = useState<ViewMode>('month');
  const [cursorDate, setCursorDate] = useState(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [sources, setSources] = useState<CalendarSource[]>([]);
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [mailAccounts, setMailAccounts] = useState<MailAccountItem[]>([]);
  const [integrations, setIntegrations] = useState({ revizorEnabled: false, workproEnabled: false });
  const [calSettings, setCalSettings] = useState<CalendarSettings>({
    workdayStartHour: 7,
    workdayEndHour: 20,
    showWeekends: true,
    defaultView: 'month',
    defaultDurationMinutes: 60,
    defaultReminderMinutes: 30,
    defaultMailAccountId: null,
  });
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | 'all'>('all');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const eventDialogRef = useRef<HTMLDialogElement>(null);
  const syncDialogRef = useRef<HTMLDialogElement>(null);
  const settingsDialogRef = useRef<HTMLDialogElement>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    startAt: toLocalInputValue(new Date()),
    endAt: toLocalInputValue(new Date(Date.now() + 3600000)),
    allDay: false,
    location: '',
    category: 'company' as EventCategory,
    ownerId: '',
    progress: 0,
    attendeesText: '',
    reminderMinutes: 30,
    latitude: '',
    longitude: '',
  });
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);

  const [srcForm, setSrcForm] = useState({
    name: '',
    provider: 'icloud' as SyncProvider,
    url: 'https://caldav.icloud.com/',
    calendarId: 'primary',
    username: '',
    password: '',
    accessToken: '',
    refreshToken: '',
    clientId: '',
    clientSecret: '',
    defaultCategory: 'company' as EventCategory,
  });

  const viewYear = cursorDate.getFullYear();
  const viewMonth = cursorDate.getMonth();

  const monthGridDays = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const start = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [viewYear, viewMonth]);

  const monthDaysOnly = useMemo(() => {
    const count = new Date(viewYear, viewMonth + 1, 0).getDate();
    return Array.from({ length: count }, (_, i) => new Date(viewYear, viewMonth, i + 1));
  }, [viewYear, viewMonth]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(cursorDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursorDate]);

  const loadEvents = useCallback(async () => {
    const from = monthGridDays[0].toISOString();
    const toDate = new Date(monthGridDays[41]);
    toDate.setHours(23, 59, 59, 999);
    const res = await apiFetch<{ events: CalendarEvent[] }>(
      `/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(toDate.toISOString())}`
    );
    setEvents(res.events);
  }, [monthGridDays]);

  const loadSources = useCallback(async () => {
    const res = await apiFetch<{ sources: CalendarSource[] }>('/calendar/sources');
    setSources(res.sources);
  }, []);

  useEffect(() => {
    loadEvents().catch(() => undefined);
  }, [loadEvents]);

  useEffect(() => {
    loadSources().catch(() => undefined);
    apiFetch<{ users: DirectoryUser[] }>('/users/directory')
      .then((r) => setUsers(r.users))
      .catch(() => undefined);
    apiFetch<{ accounts: MailAccountItem[] }>('/mail/accounts')
      .then((r) => setMailAccounts(r.accounts))
      .catch(() => undefined);
    apiFetch<CalendarSettings>('/calendar/settings')
      .then((cfg) => {
        setCalSettings(cfg);
        setView(cfg.defaultView);
      })
      .catch(() => undefined);
    apiFetch<{ revizorEnabled: boolean; workproEnabled: boolean }>('/settings/integrations')
      .then(setIntegrations)
      .catch(() => undefined);
  }, [loadSources]);

  const availableCategories = useMemo(() => {
    const list: EventCategory[] = ['company', 'meeting', 'task'];
    if (integrations.revizorEnabled) list.push('revision');
    if (integrations.workproEnabled) list.push('dispatch');
    return list;
  }, [integrations]);

  const dynamicHours = useMemo(() => {
    const start = Math.max(0, Math.min(12, calSettings.workdayStartHour));
    const end = Math.max(start + 1, Math.min(23, calSettings.workdayEndHour));
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [calSettings.workdayStartHour, calSettings.workdayEndHour]);

  const visibleEvents = useMemo(
    () => (categoryFilter === 'all' ? events : events.filter((e) => e.category === categoryFilter)),
    [events, categoryFilter]
  );

  function shiftRange(delta: number) {
    const next = new Date(cursorDate);
    if (view === 'week') next.setDate(cursorDate.getDate() + delta * 7);
    else next.setMonth(cursorDate.getMonth() + delta);
    setCursorDate(next);
  }

  function openNewEvent(date?: Date, hour = 9) {
    const base = date ?? cursorDate;
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, 0);
    const end = new Date(start.getTime() + calSettings.defaultDurationMinutes * 60 * 1000);
    setEditingId(null);
    setForm({
      title: '',
      description: '',
      startAt: toLocalInputValue(start),
      endAt: toLocalInputValue(end),
      allDay: false,
      location: '',
      category: 'company',
      ownerId: '',
      progress: 0,
      attendeesText: '',
      reminderMinutes: calSettings.defaultReminderMinutes,
      latitude: '',
      longitude: '',
    });
    setGeoMsg(null);
    eventDialogRef.current?.showModal();
  }

  function openEditEvent(ev: CalendarEvent) {
    setEditingId(ev.id);
    setForm({
      title: ev.title,
      description: ev.description ?? '',
      startAt: toLocalInputValue(new Date(ev.startAt)),
      endAt: toLocalInputValue(new Date(ev.endAt)),
      allDay: ev.allDay,
      location: ev.location ?? '',
      category: ev.category,
      ownerId: ev.ownerId ?? '',
      progress: ev.progress ?? 0,
      attendeesText: (ev.attendees ?? []).join(', '),
      reminderMinutes: ev.reminderMinutes ?? calSettings.defaultReminderMinutes,
      latitude: ev.latitude !== null && ev.latitude !== undefined ? String(ev.latitude) : '',
      longitude: ev.longitude !== null && ev.longitude !== undefined ? String(ev.longitude) : '',
    });
    setGeoMsg(null);
    eventDialogRef.current?.showModal();
  }

  async function lookupAddressOnOsm() {
    const query = form.location.trim();
    if (!query) {
      setGeoMsg('Zadej nejdřív adresu nebo místo.');
      return;
    }
    // Support pasted coordinates directly e.g. "50.0755, 14.4378"
    const coordMatch = query.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coordMatch) {
      setForm((prev) => ({
        ...prev,
        latitude: Number(coordMatch[1]).toFixed(6),
        longitude: Number(coordMatch[2]).toFixed(6),
      }));
      setGeoMsg('Souřadnice byly rozpoznány a nastaveny na mapě.');
      return;
    }
    setGeoBusy(true);
    setGeoMsg(null);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=cs&q=${encodeURIComponent(query)}`
      );
      const data = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
      if (!data.length) {
        setGeoMsg('Adresa nebyla v OpenStreetMap nalezena. Zkus ji upřesnit nebo zadej GPS souřadnice ručně.');
        return;
      }
      setForm((prev) => ({
        ...prev,
        latitude: Number(data[0].lat).toFixed(6),
        longitude: Number(data[0].lon).toFixed(6),
      }));
      setGeoMsg(`Nalezeno: ${data[0].display_name}`);
    } catch {
      setGeoMsg('Nepodařilo se kontaktovat OpenStreetMap. Souřadnice můžeš zadat ručně.');
    } finally {
      setGeoBusy(false);
    }
  }

  function parseAttendees(raw: string): string[] {
    return Array.from(
      new Set(
        raw
          .split(/[,;\s]+/)
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s.includes('@') && s.includes('.'))
      )
    );
  }

  function addAttendeeEmail(email: string) {
    const current = parseAttendees(form.attendeesText);
    if (!current.includes(email.toLowerCase())) {
      setForm({ ...form, attendeesText: [...current, email.toLowerCase()].join(', ') });
    }
  }

  async function handleSaveEvent(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        title: form.title,
        description: form.description.trim() || null,
        startAt: new Date(form.startAt).toISOString(),
        endAt: new Date(form.endAt).toISOString(),
        allDay: form.allDay,
        location: form.location.trim() || null,
        category: form.category,
        ownerId: form.ownerId || null,
        progress: Number(form.progress),
        attendees: parseAttendees(form.attendeesText),
        reminderMinutes: Number(form.reminderMinutes),
        latitude: form.latitude.trim() !== '' && Number.isFinite(Number(form.latitude)) ? Number(form.latitude) : null,
        longitude: form.longitude.trim() !== '' && Number.isFinite(Number(form.longitude)) ? Number(form.longitude) : null,
      };
      if (editingId) {
        await apiFetch(`/calendar/events/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/calendar/events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      eventDialogRef.current?.close();
      await loadEvents();
    } finally {
      setBusy(false);
    }
  }

  async function handleNotifyAttendees(mode: 'invite' | 'reminder') {
    if (!editingId) return;
    setBusy(true);
    setStatus(null);
    try {
      // Save latest attendees before sending
      await apiFetch(`/calendar/events/${editingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ attendees: parseAttendees(form.attendeesText) }),
      });
      const res = await apiFetch<{ ok: boolean; sentTo: number }>(`/calendar/events/${editingId}/notify`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      setStatus({
        kind: 'ok',
        text:
          mode === 'invite'
            ? `Pozvánka (.ics) odeslána ${res.sentTo} účastníkům.`
            : `Notifikace / připomínka odeslána ${res.sentTo} účastníkům.`,
      });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Odeslání selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCalSettings(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch('/calendar/settings', {
        method: 'PUT',
        body: JSON.stringify(calSettings),
      });
      settingsDialogRef.current?.close();
      setStatus({ kind: 'ok', text: 'Nastavení kalendáře bylo uloženo.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení nastavení selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteEvent() {
    if (!editingId || !confirm('Opravdu smazat tuto událost?')) return;
    await apiFetch(`/calendar/events/${editingId}`, { method: 'DELETE' });
    eventDialogRef.current?.close();
    await loadEvents();
  }

  function handleProviderPreset(provider: SyncProvider) {
    setSrcForm((prev) => ({
      ...prev,
      provider,
      url:
        provider === 'icloud'
          ? 'https://caldav.icloud.com/'
          : provider === 'google'
          ? 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
          : prev.url,
    }));
  }

  async function handleAddSource(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const resolvedName =
        srcForm.name.trim() ||
        (srcForm.provider === 'icloud' ? `iCloud (${srcForm.username.trim()})` : srcForm.provider === 'google' ? 'Google Calendar' : 'CalDAV Kalendář');
      await apiFetch('/calendar/sources', {
        method: 'POST',
        body: JSON.stringify({
          name: resolvedName,
          provider: srcForm.provider,
          url: srcForm.provider === 'google' ? undefined : srcForm.provider === 'icloud' ? 'https://caldav.icloud.com/' : srcForm.url,
          calendarId: srcForm.provider === 'google' ? srcForm.calendarId.trim() || 'primary' : undefined,
          username: srcForm.username.trim() || null,
          password: srcForm.password.trim() || null,
          accessToken: srcForm.accessToken.trim() || null,
          refreshToken: srcForm.refreshToken.trim() || null,
          clientId: srcForm.clientId.trim() || null,
          clientSecret: srcForm.clientSecret.trim() || null,
          defaultCategory: srcForm.defaultCategory,
        }),
      });
      setSrcForm({
        name: '',
        provider: 'google',
        url: 'https://caldav.icloud.com/',
        calendarId: 'primary',
        username: '',
        password: '',
        accessToken: '',
        refreshToken: '',
        clientId: '',
        clientSecret: '',
        defaultCategory: 'company',
      });
      await loadSources();
      setStatus({ kind: 'ok', text: 'API integrace kalendáře byla přidána. Klikni na „Test API“ nebo „Synchronizovat“.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Přidání zdroje selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestSource(id: string) {
    setBusy(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ ok: boolean; count: number; calendars?: string[] }>(`/calendar/sources/${id}/test`, {
        method: 'POST',
      });
      await loadSources();
      const calInfo = res.calendars?.length ? ` (kalendáře: ${res.calendars.join(', ')})` : '';
      setStatus({ kind: 'ok', text: `API spojení funguje. Nalezeno ${res.count} událostí${calInfo}.` });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Test API spojení selhal.' });
      await loadSources();
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncSource(id: string) {
    setBusy(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ ok: boolean; synced: number; calendars?: string[] }>(`/calendar/sources/${id}/sync`, {
        method: 'POST',
      });
      await Promise.all([loadSources(), loadEvents()]);
      const calInfo = res.calendars?.length ? ` (${res.calendars.join(', ')})` : '';
      setStatus({ kind: 'ok', text: `Synchronizace dokončena: načteno ${res.synced} událostí${calInfo}.` });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Synchronizace selhala.' });
      await loadSources();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSource(id: string) {
    if (!confirm('Odebrat tento externí kalendář i jeho synchronizované události?')) return;
    await apiFetch(`/calendar/sources/${id}`, { method: 'DELETE' });
    await Promise.all([loadSources(), loadEvents()]);
  }

  const headerLabel =
    view === 'week'
      ? `${weekDays[0].toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' })} – ${weekDays[6].toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' })}`
      : new Date(viewYear, viewMonth, 1).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });

  // Gantt calculations for current month
  const monthStartMs = new Date(viewYear, viewMonth, 1, 0, 0, 0).getTime();
  const monthEndMs = new Date(viewYear, viewMonth + 1, 0, 23, 59, 59).getTime();
  const monthSpanMs = Math.max(1, monthEndMs - monthStartMs);
  const todayPct = ((Date.now() - monthStartMs) / monthSpanMs) * 100;

  return (
    <AppShell fullWidth>
      <div className="flex flex-col h-[calc(100vh-36px)] min-h-[600px]">
        {/* Toolbar */}
        <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 pb-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight capitalize min-w-[165px]">
              {headerLabel}
            </h1>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
              <button
                type="button"
                onClick={() => shiftRange(-1)}
                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Předchozí"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setCursorDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()))}
                className="px-3 text-xs font-medium border-x border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Dnes
              </button>
              <button
                type="button"
                onClick={() => shiftRange(1)}
                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Další"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* View Switcher */}
            <div
              role="group"
              aria-label="Zobrazení kalendáře"
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-medium"
            >
              {(
                [
                  ['month', 'Měsíc', CalendarDays],
                  ['week', 'Týden', CalendarRange],
                  ['gantt', 'Gantt', GanttChart],
                  ['agenda', 'Agenda', ListFilter],
                ] as Array<[ViewMode, string, typeof CalendarDays]>
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setView(key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md cursor-pointer ${
                    view === key
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtr kategorie"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as EventCategory | 'all')}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Všechny kategorie</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_META[cat].label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => settingsDialogRef.current?.showModal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Nastavení
            </button>

            <button
              type="button"
              onClick={() => syncDialogRef.current?.showModal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <CloudCog className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              iCloud / Google ({sources.length})
            </button>

            <button
              type="button"
              onClick={() => openNewEvent()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Nová událost
            </button>
          </div>
        </header>

        {status && (
          <div
            role="status"
            className={`shrink-0 mb-2 flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs ${
              status.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {status.kind === 'ok' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
              {status.text}
            </span>
            <button type="button" onClick={() => setStatus(null)} className="cursor-pointer"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        {/* Main Full-Height View */}
        <div className="flex-1 min-h-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          {/* === MONTH VIEW === */}
          {view === 'month' && (
            <>
              <div className="shrink-0 grid grid-cols-[44px_repeat(7,minmax(0,1fr))] border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <div className="py-2 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400 border-r border-slate-200 dark:border-slate-800">
                  Týd.
                </div>
                {WEEKDAYS.map((day, idx) => {
                  const isWeekend = idx >= 5;
                  return (
                    <div
                      key={day}
                      className={`py-2 text-center text-xs font-semibold ${
                        isWeekend
                          ? 'bg-rose-50/70 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {day}
                    </div>
                  );
                })}
              </div>
              <div className="flex-1 grid grid-rows-6 divide-y divide-slate-100 dark:divide-slate-800 min-h-0">
                {Array.from({ length: 6 }, (_, rowIdx) => {
                  const weekRow = monthGridDays.slice(rowIdx * 7, rowIdx * 7 + 7);
                  const weekNo = weekRow[0] ? getIsoWeekNumber(weekRow[0]) : 0;
                  return (
                    <div key={rowIdx} className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] divide-x divide-slate-100 dark:divide-slate-800 min-h-0">
                      <div
                        className="flex items-start justify-center pt-2 bg-slate-50/80 dark:bg-slate-950/40 text-[11px] font-semibold text-slate-400 select-none"
                        title={`Týden č. ${weekNo}`}
                      >
                        {weekNo}
                      </div>
                      {weekRow.map((day) => {
                        const inMonth = day.getMonth() === viewMonth;
                        const isToday = sameDay(day, now);
                        const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                        const dayEvents = visibleEvents.filter((ev) => sameDay(new Date(ev.startAt), day));
                        return (
                          <div
                            key={day.toISOString()}
                            onClick={() => openNewEvent(day)}
                            className={`p-1.5 flex flex-col min-h-0 overflow-hidden cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                              isWeekend
                                ? inMonth
                                  ? 'bg-rose-50/40 dark:bg-rose-950/10'
                                  : 'bg-rose-50/20 dark:bg-rose-950/5 text-slate-400'
                                : inMonth
                                ? ''
                                : 'bg-slate-50/50 dark:bg-slate-950/40 text-slate-400'
                            }`}
                          >
                            <div className="flex justify-end shrink-0 mb-0.5">
                              <span
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium ${
                                  isToday
                                    ? 'bg-blue-600 text-white'
                                    : isWeekend && inMonth
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : ''
                                }`}
                              >
                                {day.getDate()}
                              </span>
                            </div>
                            <div className="flex-1 space-y-0.5 overflow-y-auto min-h-0">
                              {dayEvents.map((ev) => (
                                <button
                                  key={ev.id}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditEvent(ev);
                                  }}
                                  className={`w-full text-left truncate rounded px-1.5 py-0.5 text-[11px] font-medium cursor-pointer ${CATEGORY_META[ev.category].pill}`}
                                >
                                  {!ev.allDay && (
                                    <span className="opacity-70 mr-1">
                                      {new Date(ev.startAt).toLocaleTimeString('cs-CZ', {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  )}
                                  {ev.title}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* === WEEK VIEW === */}
          {view === 'week' && (
            <div className="flex-1 overflow-auto flex flex-col">
              <div className="sticky top-0 z-10 grid grid-cols-8 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <div className="py-2 text-center text-[11px] font-semibold text-slate-500">
                  T{getIsoWeekNumber(weekDays[0])}
                </div>
                {weekDays.map((day, idx) => {
                  const isToday = sameDay(day, now);
                  const isWeekend = idx >= 5;
                  return (
                    <div
                      key={day.toISOString()}
                      className={`py-2 text-center text-xs font-semibold border-l border-slate-200 dark:border-slate-800 ${
                        isToday
                          ? 'text-blue-600'
                          : isWeekend
                          ? 'bg-rose-50/70 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {WEEKDAYS[idx]} {day.getDate()}.{day.getMonth() + 1}.
                    </div>
                  );
                })}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {dynamicHours.map((hour) => (
                  <div key={hour} className="grid grid-cols-8 min-h-[54px]">
                    <div className="px-2 py-1 text-right text-[11px] text-slate-400">
                      {String(hour).padStart(2, '0')}:00
                    </div>
                    {weekDays.map((day, idx) => {
                      const isWeekend = idx >= 5;
                      const slotEvents = visibleEvents.filter((ev) => {
                        const s = new Date(ev.startAt);
                        return sameDay(s, day) && s.getHours() === hour;
                      });
                      return (
                        <div
                          key={`${day.toISOString()}-${hour}`}
                          onClick={() => openNewEvent(day, hour)}
                          className={`border-l border-slate-100 dark:border-slate-800 p-0.5 cursor-pointer hover:bg-blue-50/40 dark:hover:bg-blue-950/20 space-y-0.5 ${
                            isWeekend ? 'bg-rose-50/30 dark:bg-rose-950/10' : ''
                          }`}
                        >
                          {slotEvents.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditEvent(ev);
                              }}
                              className={`w-full text-left truncate rounded px-1.5 py-0.5 text-[11px] font-medium cursor-pointer ${CATEGORY_META[ev.category].pill}`}
                            >
                              {ev.title}
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* === GANTT VIEW === */}
          {view === 'gantt' && (
            <div className="flex-1 overflow-auto flex flex-col">
              {/* Timeline header */}
              <div className="sticky top-0 z-10 flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 min-w-[980px]">
                <div className="w-64 shrink-0 px-3 py-2 text-xs font-semibold text-slate-500 border-r border-slate-200 dark:border-slate-800">
                  Událost / Úkol
                </div>
                <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${monthDaysOnly.length}, minmax(0, 1fr))` }}>
                  {monthDaysOnly.map((d) => {
                    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                    const isToday = sameDay(d, now);
                    return (
                      <div
                        key={d.toISOString()}
                        className={`py-2 text-center text-[10px] font-medium border-r border-slate-100 dark:border-slate-800 ${
                          isToday
                            ? 'bg-blue-600 text-white font-bold'
                            : isWeekend
                            ? 'bg-slate-100/80 dark:bg-slate-900 text-slate-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {d.getDate()}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Gantt rows */}
              {visibleEvents.length === 0 ? (
                <p className="p-10 text-center text-sm text-slate-500">
                  V tomto měsíci nejsou žádné události pro zobrazení v Ganttově diagramu.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 min-w-[980px]">
                  {visibleEvents.map((ev) => {
                    const sMs = Math.max(new Date(ev.startAt).getTime(), monthStartMs);
                    const eMs = Math.min(new Date(ev.endAt).getTime(), monthEndMs);
                    const leftPct = Math.max(0, ((sMs - monthStartMs) / monthSpanMs) * 100);
                    const widthPct = Math.max(2.2, ((Math.max(eMs, sMs + 3600000) - sMs) / monthSpanMs) * 100);
                    return (
                      <div
                        key={ev.id}
                        onClick={() => openEditEvent(ev)}
                        className="flex items-center hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <div className="w-64 shrink-0 px-3 py-2.5 border-r border-slate-200 dark:border-slate-800 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`h-2 w-2 rounded-full shrink-0 ${CATEGORY_META[ev.category].dot}`} />
                            <span className="text-xs font-medium truncate">{ev.title}</span>
                          </div>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {ev.ownerName} · {ev.progress} %
                          </p>
                        </div>
                        <div className="relative flex-1 h-10">
                          {/* Today vertical line */}
                          {todayPct >= 0 && todayPct <= 100 && (
                            <div
                              style={{ left: `${todayPct}%` }}
                              className="absolute top-0 bottom-0 w-px bg-red-500/70 z-10 pointer-events-none"
                            />
                          )}
                          <div
                            style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                            className={`absolute top-2 h-6 rounded-md overflow-hidden text-white text-[10px] font-medium flex items-center px-2 shadow-sm ${CATEGORY_META[ev.category].bar}`}
                            title={`${ev.title} (${ev.progress} %)`}
                          >
                            <div
                              style={{ width: `${ev.progress}%` }}
                              className="absolute inset-y-0 left-0 bg-black/20"
                            />
                            <span className="relative truncate">{ev.title}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* === AGENDA VIEW === */}
          {view === 'agenda' && (
            <div className="flex-1 overflow-auto">
              <table className="w-full text-sm text-left">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Událost</th>
                    <th className="px-4 py-2.5">Začátek</th>
                    <th className="px-4 py-2.5">Konec</th>
                    <th className="px-4 py-2.5">Kategorie</th>
                    <th className="px-4 py-2.5">Zdroj</th>
                    <th className="px-4 py-2.5">Postup</th>
                    <th className="px-4 py-2.5">Odpovědný</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleEvents.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                        Žádné události.
                      </td>
                    </tr>
                  ) : (
                    visibleEvents.map((ev) => (
                      <tr
                        key={ev.id}
                        onClick={() => openEditEvent(ev)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <td className="px-4 py-2.5 font-medium">{ev.title}</td>
                        <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                          {new Date(ev.startAt).toLocaleString('cs-CZ')}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                          {new Date(ev.endAt).toLocaleString('cs-CZ')}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${CATEGORY_META[ev.category].pill}`}>
                            {CATEGORY_META[ev.category].label}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-xs uppercase text-slate-400">{ev.source}</td>
                        <td className="px-4 py-2.5 text-xs">{ev.progress} %</td>
                        <td className="px-4 py-2.5 text-xs text-slate-500">{ev.ownerName}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Event Dialog */}
      <dialog
        ref={eventDialogRef}
        className="m-auto w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{editingId ? 'Upravit událost' : 'Nová událost'}</h2>
          <button type="button" onClick={() => eventDialogRef.current?.close()} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSaveEvent} className="space-y-3 text-sm">
          <input
            required
            autoFocus
            placeholder="Název události / úkolu"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Začátek</label>
              <input
                required
                type="datetime-local"
                value={form.startAt}
                onChange={(e) => setForm({ ...form, startAt: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Konec</label>
              <input
                required
                type="datetime-local"
                value={form.endAt}
                onChange={(e) => setForm({ ...form, endAt: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as EventCategory })}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_META[cat].label}
                </option>
              ))}
            </select>
            <select
              value={form.ownerId}
              onChange={(e) => setForm({ ...form, ownerId: e.target.value })}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="">Odpovědný: já</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <MapPin className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              Místo, souřadnice a mapa (OpenStreetMap)
            </label>
            <div className="flex gap-1.5">
              <input
                placeholder="Adresa nebo GPS (např. Václavské náměstí, Praha)"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={geoBusy}
                onClick={lookupAddressOnOsm}
                className="inline-flex items-center gap-1 shrink-0 rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                {geoBusy ? 'Hledám…' : 'Najít'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="Zem. šířka (lat), např. 50.0755"
                value={form.latitude}
                onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-[11px] font-mono"
              />
              <input
                placeholder="Zem. délka (lng), např. 14.4378"
                value={form.longitude}
                onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-[11px] font-mono"
              />
            </div>
            {geoMsg && <p className="text-[10px] text-slate-500">{geoMsg}</p>}
            {form.latitude.trim() !== '' &&
              form.longitude.trim() !== '' &&
              Number.isFinite(Number(form.latitude)) &&
              Number.isFinite(Number(form.longitude)) && (() => {
                const lat = Number(form.latitude);
                const lng = Number(form.longitude);
                const bbox = `${(lng - 0.008).toFixed(5)},${(lat - 0.005).toFixed(5)},${(lng + 0.008).toFixed(5)},${(lat + 0.005).toFixed(5)}`;
                return (
                  <div className="space-y-1.5">
                    <iframe
                      title="OpenStreetMap náhled"
                      src={`https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${lat},${lng}`}
                      className="w-full h-40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
                    />
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Navigation className="h-3 w-3" /> Navigace:
                      </span>
                      <a
                        href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline font-medium"
                      >
                        OpenStreetMap
                      </a>
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline font-medium"
                      >
                        Google Maps
                      </a>
                      <a
                        href={`https://waze.com/ul?ll=${lat},${lng}&navigate=yes`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline font-medium"
                      >
                        Waze
                      </a>
                      <a
                        href={`https://maps.apple.com/?daddr=${lat},${lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline font-medium"
                      >
                        Apple Mapy
                      </a>
                    </div>
                  </div>
                );
              })()}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-500">
              Účastníci (e-maily oddělené čárkou)
            </label>
            <input
              placeholder="jan.novak@firma.cz, klient@zakaznik.cz"
              value={form.attendeesText}
              onChange={(e) => setForm({ ...form, attendeesText: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
            />
            {users.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {users.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => addAttendeeEmail(u.email)}
                    className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] hover:bg-blue-100 dark:hover:bg-blue-950 cursor-pointer"
                  >
                    + {u.fullName}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Připomínka předem</label>
              <select
                value={form.reminderMinutes}
                onChange={(e) => setForm({ ...form, reminderMinutes: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                <option value={0}>Bez připomínky</option>
                <option value={15}>15 minut předem</option>
                <option value={30}>30 minut předem</option>
                <option value={60}>1 hodinu předem</option>
                <option value={1440}>1 den předem</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Postup pro Gantt: {form.progress} %
              </label>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={form.progress}
                onChange={(e) => setForm({ ...form, progress: Number(e.target.value) })}
                className="w-full mt-2"
              />
            </div>
          </div>

          {editingId && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleNotifyAttendees('invite')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                Odeslat pozvánku (.ics)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleNotifyAttendees('reminder')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Bell className="h-3.5 w-3.5" />
                Poslat notifikaci
              </button>
            </div>
          )}

          <textarea
            rows={2}
            placeholder="Poznámka"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
          />

          <div className="flex items-center justify-between pt-2">
            {editingId ? (
              <button
                type="button"
                onClick={handleDeleteEvent}
                className="inline-flex items-center gap-1 text-xs text-red-500 hover:underline cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Smazat
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => eventDialogRef.current?.close()} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs cursor-pointer">
                Zrušit
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 text-xs font-medium cursor-pointer">
                Uložit
              </button>
            </div>
          </div>
        </form>
      </dialog>

      {/* Calendar Settings Dialog */}
      <dialog
        ref={settingsDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Nastavení kalendáře</h2>
          <button type="button" onClick={() => settingsDialogRef.current?.close()} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={handleSaveCalSettings} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Pracovní doba od (h)</label>
              <input
                type="number"
                min={0}
                max={12}
                value={calSettings.workdayStartHour}
                onChange={(e) => setCalSettings({ ...calSettings, workdayStartHour: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Pracovní doba do (h)</label>
              <input
                type="number"
                min={13}
                max={23}
                value={calSettings.workdayEndHour}
                onChange={(e) => setCalSettings({ ...calSettings, workdayEndHour: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Výchozí zobrazení</label>
              <select
                value={calSettings.defaultView}
                onChange={(e) => setCalSettings({ ...calSettings, defaultView: e.target.value as ViewMode })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                <option value="month">Měsíc</option>
                <option value="week">Týden</option>
                <option value="gantt">Gantt</option>
                <option value="agenda">Agenda</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Výchozí délka (min)</label>
              <select
                value={calSettings.defaultDurationMinutes}
                onChange={(e) => setCalSettings({ ...calSettings, defaultDurationMinutes: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                <option value={30}>30 minut</option>
                <option value={60}>60 minut</option>
                <option value={90}>90 minut</option>
                <option value={120}>120 minut</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Výchozí e-mail pro pozvánky a notifikace</label>
            <select
              value={calSettings.defaultMailAccountId ?? ''}
              onChange={(e) => setCalSettings({ ...calSettings, defaultMailAccountId: e.target.value || null })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
            >
              <option value="">Automaticky (první dostupný účet)</option>
              {mailAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({a.emailAddress})
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              checked={calSettings.showWeekends}
              onChange={(e) => setCalSettings({ ...calSettings, showWeekends: e.target.checked })}
            />
            <span>Zobrazovat víkendy (So/Ne)</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => settingsDialogRef.current?.close()} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 cursor-pointer">
              Zrušit
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 font-medium cursor-pointer">
              Uložit nastavení
            </button>
          </div>
        </form>
      </dialog>

      {/* Sync Dialog: Pure API Integration (Google Calendar REST API v3 / iCloud CalDAV API / CalDAV API) */}
      <dialog
        ref={syncDialogRef}
        className="m-auto w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold">Připojení kalendářů</h2>
            <p className="text-xs text-slate-500">
              Synchronizace s Apple iCloud Calendar a Google Calendar API v3.
            </p>
          </div>
          <button type="button" onClick={() => syncDialogRef.current?.close()} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        {sources.length > 0 && (
          <div className="mb-4 space-y-2">
            {sources.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-sm">
                    {s.name}{' '}
                    <span className="text-[10px] uppercase text-blue-600 dark:text-blue-400">
                      ({s.provider === 'google' ? 'Google API v3' : 'Apple iCloud'})
                    </span>
                  </p>
                  <p className="text-slate-500 truncate max-w-sm font-mono text-[11px]">{s.url}</p>
                  {s.lastSyncAt && (
                    <p className="text-emerald-600 text-[10px]">
                      Naposledy synchronizováno: {new Date(s.lastSyncAt).toLocaleString('cs-CZ')}
                    </p>
                  )}
                  {s.lastError && <p className="text-red-500 text-[10px]">{s.lastError}</p>}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTestSource(s.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Test API
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSyncSource(s.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 text-white px-2.5 py-1 font-medium cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                    Synchronizovat
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSource(s.id)}
                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAddSource} className="space-y-3 text-xs pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-sm flex items-center gap-1.5">
              <CloudCog className="h-4 w-4 text-blue-600" aria-hidden="true" />
              {srcForm.provider === 'icloud'
                ? 'iCloud Synchronizace (Obousměrná)'
                : 'Google Calendar API v3'}
            </h3>
            <select
              value={srcForm.provider}
              onChange={(e) => handleProviderPreset(e.target.value as SyncProvider)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="icloud">Apple iCloud</option>
              <option value="google">Google Calendar API v3</option>
            </select>
          </div>

          {srcForm.provider === 'icloud' ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                Připojte se k iCloud Calendar pro synchronizaci událostí. Změny provedené v Apple Calendar se projeví v SuperOffice.
              </p>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/60 p-3 text-xs">
                <p className="font-semibold text-slate-800 dark:text-slate-200 mb-0.5">Požadavky</p>
                <p className="text-slate-600 dark:text-slate-400">
                  Pro připojení k iCloud potřebujete App-Specific heslo. Vytvořte ho na{' '}
                  <a
                    href="https://appleid.apple.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 hover:underline font-medium"
                  >
                    appleid.apple.com
                  </a>{' '}
                  → Zabezpečení → Hesla pro aplikace.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Apple ID (email)
                  </label>
                  <input
                    required
                    type="email"
                    placeholder="vas-email@icloud.com"
                    value={srcForm.username}
                    onChange={(e) => setSrcForm({ ...srcForm, username: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    App-Specific heslo
                  </label>
                  <input
                    required
                    type="password"
                    placeholder="xxxx-xxxx-xxxx-xxxx"
                    value={srcForm.password}
                    onChange={(e) => setSrcForm({ ...srcForm, password: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <CloudCog className="h-4 w-4" aria-hidden="true" />
                    {busy ? 'Připojuji…' : 'Připojit k iCloud'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <input
                required
                placeholder="Název (např. Firemní Google)"
                value={srcForm.name}
                onChange={(e) => setSrcForm({ ...srcForm, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  placeholder="Calendar ID (výchozí: primary)"
                  value={srcForm.calendarId}
                  onChange={(e) => setSrcForm({ ...srcForm, calendarId: e.target.value })}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                />
                <input
                  type="password"
                  placeholder="OAuth2 Access Token (šifrováno AES-256)"
                  value={srcForm.accessToken}
                  onChange={(e) => setSrcForm({ ...srcForm, accessToken: e.target.value })}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Volitelné pro automatickou obnovu tokenu (bez nutnosti ruční obměny):
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="password"
                  placeholder="Refresh Token"
                  value={srcForm.refreshToken}
                  onChange={(e) => setSrcForm({ ...srcForm, refreshToken: e.target.value })}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                />
                <input
                  placeholder="OAuth2 Client ID"
                  value={srcForm.clientId}
                  onChange={(e) => setSrcForm({ ...srcForm, clientId: e.target.value })}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                />
                <input
                  type="password"
                  placeholder="OAuth2 Client Secret"
                  value={srcForm.clientSecret}
                  onChange={(e) => setSrcForm({ ...srcForm, clientSecret: e.target.value })}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                />
              </div>
              <div className="flex justify-end pt-1">
                <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 font-medium cursor-pointer">
                  Připojit Google Calendar
                </button>
              </div>
            </div>
          )}
        </form>
      </dialog>
    </AppShell>
  );
}
