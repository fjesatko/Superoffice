'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import {
  CheckSquare,
  Plus,
  Calendar,
  CalendarDays,
  User,
  Building2,
  ArrowLeft,
  ArrowRight,
  Trash2,
  X,
  ExternalLink,
  Pencil,
} from 'lucide-react';

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface KanbanTaskItem {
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
  calendarEventId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

interface UserOption {
  id: string;
  fullName: string;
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

export function KanbanBoard({ onChange }: { onChange?: () => void }) {
  const [tasks, setTasks] = useState<KanbanTaskItem[]>([]);
  const [doneMonth, setDoneMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [users, setUsers] = useState<UserOption[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    status: 'todo' as TaskStatus,
    priority: 'normal' as TaskPriority,
    dueDate: '',
    assigneeId: '',
    contactId: '',
  });
  const dialogRef = useRef<HTMLDialogElement>(null);

  const loadTasks = useCallback(async () => {
    const res = await apiFetch<{ tasks: KanbanTaskItem[] }>('/tasks');
    setTasks(res.tasks);
  }, []);

  useEffect(() => {
    loadTasks().catch(() => undefined);
    apiFetch<{ users: UserOption[] }>('/users/directory')
      .then((r) => setUsers(r.users))
      .catch(() => undefined);
    apiFetch<{ contacts: ContactOption[] }>('/contacts')
      .then((r) => setContacts(r.contacts))
      .catch(() => undefined);
  }, [loadTasks]);

  const grouped = useMemo(() => {
    const map: Record<TaskStatus, KanbanTaskItem[]> = {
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

  function openNew(status: TaskStatus = 'todo') {
    setEditingId(null);
    setForm({
      title: '',
      description: '',
      status,
      priority: 'normal',
      dueDate: '',
      assigneeId: '',
      contactId: '',
    });
    dialogRef.current?.showModal();
  }

  function openEdit(t: KanbanTaskItem) {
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
      } else {
        await apiFetch('/tasks', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      dialogRef.current?.close();
      await loadTasks();
      onChange?.();
    } finally {
      setBusy(false);
    }
  }

  async function moveTask(t: KanbanTaskItem, delta: -1 | 1) {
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
      onChange?.();
    } catch {
      await loadTasks();
    }
  }

  async function handleDelete(t: KanbanTaskItem) {
    if (!confirm(`Smazat úkol „${t.title}“? (Smaže se i propojená událost v kalendáři.)`)) return;
    await apiFetch(`/tasks/${t.id}`, { method: 'DELETE' }).catch(() => undefined);
    setTasks((prev) => prev.filter((x) => x.id !== t.id));
    onChange?.();
  }

  return (
    <section className="mb-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
            <CheckSquare className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-semibold text-base leading-tight">Kanban tabule úkolů</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Úkoly s termínem se automaticky zapisují a aktualizují v Kalendáři (včetně Ganttu).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span>Hotové za měsíc:</span>
            <input
              type="month"
              value={doneMonth}
              onChange={(e) => setDoneMonth(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
            />
          </label>
          <Link
            href="/calendar"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            Otevřít v kalendáři
          </Link>
          <Link
            href="/tasks"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Detailní správa
          </Link>
          <button
            type="button"
            onClick={() => openNew('todo')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Nový úkol
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start">
        {COLUMNS.map((col, colIdx) => {
          const list = grouped[col.key];
          return (
            <div
              key={col.key}
              className={`rounded-xl border border-slate-200 dark:border-slate-800 border-t-4 ${col.accent} bg-slate-50/80 dark:bg-slate-950/40 p-2.5 min-h-[200px]`}
            >
              <div className="flex items-center justify-between px-1 mb-2.5">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-semibold text-xs">{col.label}</h3>
                  <span className="rounded-full bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                    {list.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openNew(col.key)}
                  title="Přidat úkol do sloupce"
                  className="p-0.5 rounded hover:bg-white dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-2">
                {list.map((t) => {
                  const pr = PRIORITY_META[t.priority];
                  return (
                    <article
                      key={t.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 hover:border-blue-300 dark:hover:border-blue-800 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${pr.badge}`}>
                          {pr.label}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => openEdit(t)}
                            className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 cursor-pointer"
                            title="Upravit úkol"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(t)}
                            className="p-0.5 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500 cursor-pointer"
                            title="Smazat"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openEdit(t)}
                        className="w-full text-left font-semibold text-xs mt-1.5 leading-snug hover:text-blue-600 cursor-pointer"
                      >
                        {t.title}
                      </button>

                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-slate-500">
                        {t.dueDate && (
                          <Link
                            href="/calendar"
                            title="Synchronizováno s kalendářem"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                          >
                            <Calendar className="h-3 w-3" aria-hidden="true" />
                            {new Date(t.dueDate + 'T00:00:00').toLocaleDateString('cs-CZ')}
                          </Link>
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

                      <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                        <button
                          type="button"
                          disabled={colIdx === 0}
                          onClick={() => moveTask(t, -1)}
                          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-default"
                        >
                          <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                          Zpět
                        </button>
                        <button
                          type="button"
                          disabled={colIdx === COLUMNS.length - 1}
                          onClick={() => moveTask(t, 1)}
                          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-blue-600 hover:text-blue-700 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                        >
                          Posunout
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
                {list.length === 0 && (
                  <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-3 text-center text-[11px] text-slate-400">
                    Prázdné
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Create Dialog */}
      <dialog
        ref={dialogRef}
        className="m-auto w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl backdrop:bg-slate-950/50"
      >
        <form onSubmit={handleSave}>
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-base font-semibold">
              {editingId ? 'Upravit úkol' : 'Nový úkol (s propojením do kalendáře)'}
            </h3>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Zavřít"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Termín (vytvoří událost v kalendáři)
              </label>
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
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Poznámka</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 text-xs font-medium disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Ukládám…' : editingId ? 'Uložit změny' : 'Vytvořit úkol'}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
