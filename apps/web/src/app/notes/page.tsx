'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { BookOpen, Plus, Search, Pin, Pencil, Trash2, X } from 'lucide-react';

interface WikiNote {
  id: string;
  title: string;
  content: string;
  category: string;
  pinned: boolean;
  authorName: string;
  updatedAt: string;
}

const CATEGORIES = ['Obecné', 'Návody', 'Zápisy ze schůzek', 'BOZP', 'IT', 'Obchod'];

export default function NotesPage() {
  const [notes, setNotes] = useState<WikiNote[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', content: '', category: 'Obecné', pinned: false });
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const loadNotes = useCallback(async () => {
    const params = new URLSearchParams();
    if (categoryFilter !== 'all') params.set('category', categoryFilter);
    if (search.trim()) params.set('q', search.trim());
    const qs = params.toString();
    const res = await apiFetch<{ notes: WikiNote[] }>(`/notes${qs ? `?${qs}` : ''}`);
    setNotes(res.notes);
  }, [categoryFilter, search]);

  useEffect(() => {
    loadNotes().catch(() => undefined);
  }, [loadNotes]);

  function openNew() {
    setEditingId(null);
    setForm({ title: '', content: '', category: 'Obecné', pinned: false });
    dialogRef.current?.showModal();
  }

  function openEdit(n: WikiNote) {
    setEditingId(n.id);
    setForm({ title: n.title, content: n.content, category: n.category, pinned: n.pinned });
    dialogRef.current?.showModal();
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingId) {
        await apiFetch(`/notes/${editingId}`, { method: 'PATCH', body: JSON.stringify(form) });
      } else {
        await apiFetch('/notes', { method: 'POST', body: JSON.stringify(form) });
      }
      dialogRef.current?.close();
      await loadNotes();
    } finally {
      setBusy(false);
    }
  }

  async function togglePin(n: WikiNote) {
    await apiFetch(`/notes/${n.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ pinned: !n.pinned }),
    }).catch(() => undefined);
    await loadNotes();
  }

  async function handleDelete(n: WikiNote) {
    if (!confirm(`Smazat poznámku „${n.title}“?`)) return;
    await apiFetch(`/notes/${n.id}`, { method: 'DELETE' }).catch(() => undefined);
    setNotes((prev) => prev.filter((x) => x.id !== n.id));
  }

  return (
    <AppShell fullWidth>
      <header className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-blue-600" aria-hidden="true" />
            Firemní poznámky a znalostní báze (Wiki)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Návody, zápisy ze schůzek, firemní postupy a důležité dokumenty týmu na jednom místě.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nová poznámka
        </button>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Hledat v poznámkách a návodech…"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            Vše
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {notes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-sm text-slate-500">
          Zatím žádné poznámky. Klikni na <strong>„Nová poznámka“</strong> pro vytvoření prvního návodu nebo zápisu.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {notes.map((n) => (
            <article
              key={n.id}
              className={`rounded-2xl border p-5 flex flex-col bg-white dark:bg-slate-900 ${
                n.pinned ? 'border-blue-300 dark:border-blue-800' : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {n.category}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => togglePin(n)}
                    className={`p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ${
                      n.pinned ? 'text-blue-600' : 'text-slate-400'
                    }`}
                    title={n.pinned ? 'Odepnout' : 'Připnout'}
                  >
                    <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(n)}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 cursor-pointer"
                    title="Upravit"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(n)}
                    className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500 cursor-pointer"
                    title="Smazat"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <h2 className="font-semibold text-base leading-snug">{n.title}</h2>
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap line-clamp-6 flex-1">
                {n.content}
              </p>
              <p className="mt-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
                {n.authorName} • {new Date(n.updatedAt).toLocaleString('cs-CZ')}
              </p>
            </article>
          ))}
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="m-auto w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl"
      >
        <form onSubmit={handleSave}>
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-semibold text-base">{editingId ? 'Upravit poznámku' : 'Nová poznámka'}</h2>
            <button type="button" onClick={() => dialogRef.current?.close()} className="cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="p-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Název *</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Kategorie</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Obsah</label>
              <textarea
                rows={10}
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={form.pinned}
                onChange={(e) => setForm({ ...form, pinned: e.target.checked })}
              />
              Připnout na začátek
            </label>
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
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 text-xs font-medium cursor-pointer"
            >
              {busy ? 'Ukládám…' : 'Uložit'}
            </button>
          </div>
        </form>
      </dialog>
    </AppShell>
  );
}
