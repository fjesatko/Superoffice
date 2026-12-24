'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { Megaphone, Plus, Pin, Trash2, X } from 'lucide-react';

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
  info: { label: 'Informace', cls: 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900', badge: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' },
  important: { label: 'Důležité', cls: 'border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/15', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  urgent: { label: 'Urgentní', cls: 'border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/15', badge: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
};

export default function BoardPage() {
  const [items, setItems] = useState<Announcement[]>([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: '',
    body: '',
    severity: 'info' as 'info' | 'important' | 'urgent',
    pinned: false,
  });
  const dialogRef = useRef<HTMLDialogElement>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<{ announcements: Announcement[] }>('/announcements');
    setItems(res.announcements);
  }, []);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/announcements', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setForm({ title: '', body: '', severity: 'info', pinned: false });
      dialogRef.current?.close();
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Smazat toto oznámení?')) return;
    await apiFetch(`/announcements/${id}`, { method: 'DELETE' }).catch(() => undefined);
    setItems((prev) => prev.filter((x) => x.id !== id));
  }

  return (
    <AppShell fullWidth>
      <header className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Megaphone className="h-6 w-6 text-blue-600" aria-hidden="true" />
            Firemní nástěnka
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Oznámení, důležité pokyny a zprávy pro celý tým na jednom místě.
          </p>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.showModal()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nové oznámení
        </button>
      </header>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-sm text-slate-500">
          Na nástěnce zatím nejsou žádná oznámení.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {items.map((item) => {
            const meta = SEV_META[item.severity];
            return (
              <article key={item.id} className={`rounded-2xl border p-5 ${meta.cls}`}>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.badge}`}>
                      {meta.label}
                    </span>
                    {item.pinned && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                        <Pin className="h-3 w-3" aria-hidden="true" />
                        Připnuto
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    className="p-1 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"
                    title="Smazat"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <h2 className="text-lg font-semibold leading-snug">{item.title}</h2>
                <p className="mt-2 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{item.body}</p>
                <p className="mt-4 text-xs text-slate-500">
                  {item.authorName} • {new Date(item.createdAt).toLocaleString('cs-CZ')}
                </p>
              </article>
            );
          })}
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="m-auto w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl backdrop:bg-slate-950/50"
      >
        <form onSubmit={handleCreate}>
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-semibold text-base">Nové oznámení</h2>
            <button type="button" onClick={() => dialogRef.current?.close()} className="cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="p-5 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Nadpis *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Text oznámení *</label>
              <textarea
                required
                rows={4}
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <select
                value={form.severity}
                onChange={(e) => setForm({ ...form, severity: e.target.value as 'info' | 'important' | 'urgent' })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="info">Informace</option>
                <option value="important">Důležité</option>
                <option value="urgent">Urgentní</option>
              </select>
              <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.pinned}
                  onChange={(e) => setForm({ ...form, pinned: e.target.checked })}
                />
                Připnout navrch
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800">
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
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              Publikovat
            </button>
          </div>
        </form>
      </dialog>
    </AppShell>
  );
}
