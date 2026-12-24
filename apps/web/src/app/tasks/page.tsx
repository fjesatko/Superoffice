'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import {
  CheckSquare,
  Plus,
  Search,
  LayoutGrid,
  List,
  Calendar,
  User,
  Building2,
  ArrowLeft,
  ArrowRight,
  Pencil,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';

interface TaskItem {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  contactId: string | null;
  contactName: string | null;
  createdAt: string;
  updatedAt?: string;
}

interface UserOption {
  id: string;
  fullName: string;
  email: string;
}

interface ContactOption {
  id: string;
  name: string;
}

const COLUMNS: Array<{ key: TaskStatus; label: string; accent: string }> = [
  { key: 'todo', label: 'K udělání', accent: 'border-t-slate-400' },
  { key: 'in_progress', label: 'Rozpracováno', accent: 'border-t-blue-500' },
  { key: 'review', label: 'Ke kontrole', accent: 'border-t-amber-500' },
  { key: 'done', label: 'Hotovo', accent: 'border-t-emerald-500' },
];

const PRIORITY_META: Record<TaskPriority, { label: string; badge: string }> = {
  urgent: { label: 'Urgentní', badge: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
  high: { label: 'Vysoká', badge: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300' },
  normal: { label: 'Normální', badge: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' },
  low: { label: 'Nízká', badge: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
};

const EMPTY_FORM = {
  title: '',
  description: '',
  status: 'todo' as TaskStatus,
  priority: 'normal' as TaskPriority,
  dueDate: '',
  assigneeId: '',
  contactId: '',
};

export default function TasksPage() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [doneMonth, setDoneMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const dialogRef = useRef<HTMLDialogElement>(null);

  const loadTasks = useCallback(async () => {
    const params = new URLSearchParams();
    if (priorityFilter !== 'all') params.set('priority', priorityFilter);
    if (search.trim()) params.set('q', search.trim());
    const qs = params.toString();
    const res = await apiFetch<{ tasks: TaskItem[] }>(`/tasks${qs ? `?${qs}` : ''}`);
    setTasks(res.tasks);
  }, [priorityFilter, search]);

  useEffect(() => {
    loadTasks().catch(() => undefined);
  }, [loadTasks]);

  useEffect(() => {
    apiFetch<{ users: UserOption[] }>('/users/directory')
      .then((r) => setUsers(r.users))
      .catch(() => undefined);
    apiFetch<{ contacts: ContactOption[] }>('/contacts')
      .then((r) => setContacts(r.contacts))
      .catch(() => undefined);
  }, []);

  const grouped = useMemo(() => {
    const map: Record<TaskStatus, TaskItem[]> = {
      todo: [],
      in_progress: [],
      review: [],
      done: [],
    };
    for (const t of tasks) {
      if (t.status === 'done') {
        const refDate = (t.dueDate || t.updatedAt || t.createdAt || '').slice(0, 7);
        if (doneMonth && refDate && refDate !== doneMonth) continue;
      }
      map[t.status].push(t);
    }
    return map;
  }, [tasks, doneMonth]);

  function openNew(defaultStatus: TaskStatus = 'todo') {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, status: defaultStatus });
    dialogRef.current?.showModal();
  }

  function openEdit(t: TaskItem) {
    setEditingId(t.id);
    setForm({
      title: t.title,
      description: t.description ?? '',
      status: t.status,
      priority: t.priority,
      dueDate: t.dueDate ?? '',
      assigneeId: t.assigneeId ?? '',
      contactId: t.contactId ?? '',
    });
    dialogRef.current?.showModal();
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        status: form.status,
        priority: form.priority,
        dueDate: form.dueDate || null,
        assigneeId: form.assigneeId || null,
        contactId: form.contactId || null,
      };
      if (editingId) {
        await apiFetch(`/tasks/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setStatus({ kind: 'ok', text: 'Úkol byl upraven.' });
      } else {
        await apiFetch('/tasks', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setStatus({ kind: 'ok', text: 'Nový úkol byl vytvořen.' });
      }
      dialogRef.current?.close();
      await loadTasks();
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function moveTask(t: TaskItem, delta: -1 | 1) {
    const order: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
    const idx = order.indexOf(t.status);
    const next = order[idx + delta];
    if (!next) return;
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: next } : x)));
    try {
      await apiFetch(`/tasks/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
    } catch {
      await loadTasks();
    }
  }

  async function handleDelete(t: TaskItem) {
    if (!confirm(`Smazat úkol „${t.title}“?`)) return;
    try {
      await apiFetch(`/tasks/${t.id}`, { method: 'DELETE' });
      setTasks((prev) => prev.filter((x) => x.id !== t.id));
      setStatus({ kind: 'ok', text: 'Úkol byl smazán.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Smazání selhalo.' });
    }
  }

  return (
    <AppShell fullWidth>
      <header className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <CheckSquare className="h-6 w-6 text-blue-600" aria-hidden="true" />
            Úkoly a projekty (Kanban)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Přehled firemních úkolů s přiřazením kolegům, návazností na kontakty a termíny.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => setView('kanban')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                view === 'kanban'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                view === 'list'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              Seznam
            </button>
          </div>
          <button
            type="button"
            onClick={() => openNew('todo')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nový úkol
          </button>
        </div>
      </header>

      {status && (
        <div
          role="status"
          className={`mb-4 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-sm ${
            status.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
          }`}
        >
          <span className="flex items-center gap-2">
            {status.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            {status.text}
          </span>
          <button type="button" onClick={() => setStatus(null)} className="cursor-pointer" aria-label="Zavřít">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Hledat úkol…"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
        >
          <option value="all">Všechny priority</option>
          <option value="urgent">Urgentní</option>
          <option value="high">Vysoká</option>
          <option value="normal">Normální</option>
          <option value="low">Nízká</option>
        </select>
        <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span>Dokončené za měsíc:</span>
          <input
            type="month"
            value={doneMonth}
            onChange={(e) => setDoneMonth(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
          />
        </label>
      </div>

      {view === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {COLUMNS.map((col, colIdx) => {
            const list = grouped[col.key];
            return (
              <section
                key={col.key}
                className={`rounded-2xl border border-slate-200 dark:border-slate-800 border-t-4 ${col.accent} bg-slate-100/70 dark:bg-slate-900/60 p-3 min-h-[280px]`}
              >
                <div className="flex items-center justify-between px-1 mb-3">
                  <div className="flex items-center gap-2">
                    <h2 className="font-semibold text-sm">{col.label}</h2>
                    <span className="rounded-full bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {list.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNew(col.key)}
                    title="Přidat úkol do sloupce"
                    className="p-1 rounded-lg hover:bg-white dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-2.5">
                  {list.map((t) => {
                    const pr = PRIORITY_META[t.priority];
                    return (
                      <article
                        key={t.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-xs hover:border-blue-300 dark:hover:border-blue-800 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${pr.badge}`}>
                            {pr.label}
                          </span>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => openEdit(t)}
                              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 cursor-pointer"
                              title="Upravit"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(t)}
                              className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500 cursor-pointer"
                              title="Smazat"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <h3 className="font-semibold text-sm mt-2 leading-snug">{t.title}</h3>
                        {t.description && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                            {t.description}
                          </p>
                        )}

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                          {t.dueDate && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" aria-hidden="true" />
                              {new Date(t.dueDate + 'T00:00:00').toLocaleDateString('cs-CZ')}
                            </span>
                          )}
                          {t.assigneeName && (
                            <span className="inline-flex items-center gap-1">
                              <User className="h-3 w-3" aria-hidden="true" />
                              {t.assigneeName}
                            </span>
                          )}
                          {t.contactName && (
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3 w-3" aria-hidden="true" />
                              {t.contactName}
                            </span>
                          )}
                        </div>

                        <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                          <button
                            type="button"
                            disabled={colIdx === 0}
                            onClick={() => moveTask(t, -1)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-default"
                          >
                            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                            Zpět
                          </button>
                          <button
                            type="button"
                            disabled={colIdx === COLUMNS.length - 1}
                            onClick={() => moveTask(t, 1)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                          >
                            Posunout
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}

                  {list.length === 0 && (
                    <p className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-400">
                      Prázdný sloupec
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Úkol</th>
                <th className="px-4 py-3 font-semibold">Stav</th>
                <th className="px-4 py-3 font-semibold">Priorita</th>
                <th className="px-4 py-3 font-semibold">Řešitel</th>
                <th className="px-4 py-3 font-semibold">Kontakt</th>
                <th className="px-4 py-3 font-semibold">Termín</th>
                <th className="px-4 py-3 font-semibold text-right">Akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {tasks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500 text-sm">
                    Zatím žádné úkoly.
                  </td>
                </tr>
              ) : (
                tasks.map((t) => {
                  const pr = PRIORITY_META[t.priority];
                  const colLabel = COLUMNS.find((c) => c.key === t.status)?.label ?? t.status;
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="font-semibold">{t.title}</div>
                        {t.description && (
                          <div className="text-xs text-slate-500 line-clamp-1">{t.description}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">{colLabel}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${pr.badge}`}>
                          {pr.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">{t.assigneeName ?? '—'}</td>
                      <td className="px-4 py-3 text-xs">{t.contactName ?? '—'}</td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {t.dueDate ? new Date(t.dueDate + 'T00:00:00').toLocaleDateString('cs-CZ') : '—'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Upravit"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(t)}
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          title="Smazat"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Task Dialog */}
      <dialog
        ref={dialogRef}
        className="m-auto w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl backdrop:bg-slate-950/50"
      >
        <form onSubmit={handleSave}>
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-lg font-semibold">{editingId ? 'Upravit úkol' : 'Nový úkol'}</h2>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Zavřít"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Název úkolu *</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Popis</label>
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Stav</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {COLUMNS.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Priorita</label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value as TaskPriority })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="low">Nízká</option>
                <option value="normal">Normální</option>
                <option value="high">Vysoká</option>
                <option value="urgent">Urgentní</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Termín dokončení</label>
              <input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Řešitel</label>
              <select
                value={form.assigneeId}
                onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">— Nepřiřazeno —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Vazba na kontakt / firmu
              </label>
              <select
                value={form.contactId}
                onChange={(e) => setForm({ ...form, contactId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">— Bez vazby —</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Ukládám…' : 'Uložit úkol'}
            </button>
          </div>
        </form>
      </dialog>
    </AppShell>
  );
}
