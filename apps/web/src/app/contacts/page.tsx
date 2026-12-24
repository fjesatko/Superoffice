'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import {
  Users,
  Building2,
  User,
  Plus,
  Search,
  Mail,
  Phone,
  MapPin,
  Globe,
  Pencil,
  Trash2,
  X,
  CalendarPlus,
  CheckCircle2,
  AlertCircle,
  SearchCheck,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';

type ContactKind = 'company' | 'person';
type ContactCategory = 'customer' | 'supplier' | 'partner' | 'lead' | 'other';

interface ContactItem {
  id: string;
  kind: ContactKind;
  name: string;
  companyName: string | null;
  ico: string | null;
  dic: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
  category: ContactCategory;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

const CATEGORY_META: Record<ContactCategory, { label: string; badge: string }> = {
  customer: {
    label: 'Zákazník',
    badge: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  },
  supplier: {
    label: 'Dodavatel',
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  partner: {
    label: 'Partner',
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  lead: {
    label: 'Potenciální',
    badge: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
  },
  other: {
    label: 'Ostatní',
    badge: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  },
};

const EMPTY_FORM = {
  kind: 'company' as ContactKind,
  name: '',
  companyName: '',
  ico: '',
  dic: '',
  email: '',
  phone: '',
  address: '',
  website: '',
  category: 'customer' as ContactCategory,
  notes: '',
};

interface AresRegistryInfo {
  code: string;
  name: string;
  state: 'active' | 'none' | 'warning' | 'other' | 'unknown';
  raw: string | null;
  url: string;
}

interface AresResult {
  ico: string;
  dic: string | null;
  name: string;
  address: string | null;
  legalForm: string | null;
  createdDate: string | null;
  vatUnreliable: boolean | null;
  aresUrl: string;
  registries: AresRegistryInfo[];
}

export default function ContactsPage() {
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [aresBusy, setAresBusy] = useState(false);
  const [aresError, setAresError] = useState<string | null>(null);
  const [aresResult, setAresResult] = useState<AresResult | null>(null);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const dialogRef = useRef<HTMLDialogElement>(null);

  const loadContacts = useCallback(async () => {
    const params = new URLSearchParams();
    if (categoryFilter !== 'all') params.set('category', categoryFilter);
    if (search.trim()) params.set('q', search.trim());
    const qs = params.toString();
    const res = await apiFetch<{ contacts: ContactItem[] }>(`/contacts${qs ? `?${qs}` : ''}`);
    setContacts(res.contacts);
  }, [categoryFilter, search]);

  useEffect(() => {
    loadContacts().catch(() => undefined);
  }, [loadContacts]);

  function openNew() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setAresResult(null);
    setAresError(null);
    dialogRef.current?.showModal();
  }

  function openEdit(c: ContactItem) {
    setEditingId(c.id);
    setAresResult(null);
    setAresError(null);
    setForm({
      kind: c.kind,
      name: c.name,
      companyName: c.companyName ?? '',
      ico: c.ico ?? '',
      dic: c.dic ?? '',
      email: c.email ?? '',
      phone: c.phone ?? '',
      address: c.address ?? '',
      website: c.website ?? '',
      category: c.category,
      notes: c.notes ?? '',
    });
    dialogRef.current?.showModal();
  }

  async function handleAresLookup() {
    const clean = form.ico.replace(/\D/g, '');
    if (clean.length < 7 || clean.length > 8) {
      setAresError('Nejprve zadej platné 8místné IČO.');
      return;
    }
    setAresBusy(true);
    setAresError(null);
    setAresResult(null);
    try {
      const res = await apiFetch<{ subject: AresResult }>(`/contacts/ares/${encodeURIComponent(clean)}`);
      const s = res.subject;
      setAresResult(s);
      setForm((prev) => ({
        ...prev,
        kind: 'company',
        ico: s.ico,
        dic: s.dic ?? prev.dic,
        name: s.name || prev.name,
        address: s.address ?? prev.address,
      }));
    } catch (err) {
      setAresError(err instanceof Error ? err.message : 'Načtení z ARES selhalo.');
    } finally {
      setAresBusy(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const payload = {
        kind: form.kind,
        name: form.name.trim(),
        companyName: form.companyName.trim() || null,
        ico: form.ico.trim() || null,
        dic: form.dic.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        website: form.website.trim() || null,
        category: form.category,
        notes: form.notes.trim() || null,
      };
      if (editingId) {
        await apiFetch(`/contacts/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setStatus({ kind: 'ok', text: 'Kontakt byl upraven.' });
      } else {
        await apiFetch('/contacts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setStatus({ kind: 'ok', text: 'Nový kontakt byl přidán.' });
      }
      dialogRef.current?.close();
      await loadContacts();
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(c: ContactItem) {
    if (!confirm(`Opravdu smazat kontakt „${c.name}“?`)) return;
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch(`/contacts/${c.id}`, { method: 'DELETE' });
      setStatus({ kind: 'ok', text: `Kontakt „${c.name}“ byl smazán.` });
      await loadContacts();
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Smazání selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell fullWidth>
      <header className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Users className="h-6 w-6 text-blue-600" aria-hidden="true" />
            Kontakty a firmy (CRM)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Centrální firemní adresář zákazníků, dodavatelů a partnerů s rychlými akcemi.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nový kontakt
        </button>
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
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Hledat firmu, jméno, IČO, e-mail, telefon…"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            ['all', 'Vše'],
            ['customer', 'Zákazníci'],
            ['supplier', 'Dodavatelé'],
            ['partner', 'Partneři'],
            ['lead', 'Potenciální'],
            ['other', 'Ostatní'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategoryFilter(key)}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer transition-colors ${
                categoryFilter === key
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Firma / Jméno</th>
              <th className="px-4 py-3 font-semibold">Typ</th>
              <th className="px-4 py-3 font-semibold">IČO / DIČ</th>
              <th className="px-4 py-3 font-semibold">Kontakt</th>
              <th className="px-4 py-3 font-semibold">Adresa</th>
              <th className="px-4 py-3 font-semibold text-right">Akce</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {contacts.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-slate-500 text-sm">
                  Zatím žádné kontakty. Klikni na <strong>„Nový kontakt“</strong> pro přidání první firmy nebo osoby.
                </td>
              </tr>
            ) : (
              contacts.map((c) => {
                const cat = CATEGORY_META[c.category] ?? CATEGORY_META.other;
                return (
                  <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {c.kind === 'company' ? (
                            <Building2 className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <User className="h-4 w-4" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white">{c.name}</div>
                          {c.companyName && (
                            <div className="text-xs text-slate-500">{c.companyName}</div>
                          )}
                          {c.website && (
                            <a
                              href={c.website.startsWith('http') ? c.website : `https://${c.website}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline mt-0.5"
                            >
                              <Globe className="h-3 w-3" aria-hidden="true" />
                              {c.website}
                            </a>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${cat.badge}`}>
                        {cat.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {c.ico ? <div>IČO: {c.ico}</div> : <div className="text-slate-400">—</div>}
                      {c.dic && <div className="text-slate-500">DIČ: {c.dic}</div>}
                    </td>
                    <td className="px-4 py-3 align-top text-xs space-y-1">
                      {c.email && (
                        <a
                          href={`mailto:${c.email}`}
                          className="flex items-center gap-1.5 text-blue-600 hover:underline"
                        >
                          <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {c.email}
                        </a>
                      )}
                      {c.phone && (
                        <a
                          href={`tel:${c.phone.replace(/\s+/g, '')}`}
                          className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:underline"
                        >
                          <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                          {c.phone}
                        </a>
                      )}
                      {!c.email && !c.phone && <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-slate-600 dark:text-slate-300 max-w-xs">
                      {c.address ? (
                        <span className="inline-flex items-start gap-1">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400 mt-0.5" aria-hidden="true" />
                          {c.address}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href="/calendar"
                          title="Naplánovat schůzku"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                        >
                          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          title="Upravit"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(c)}
                          title="Smazat"
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Dialog */}
      <dialog
        ref={dialogRef}
        className="m-auto w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl backdrop:bg-slate-950/50"
      >
        <form onSubmit={handleSave}>
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-lg font-semibold">{editingId ? 'Upravit kontakt' : 'Nový kontakt'}</h2>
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
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Druh záznamu</label>
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value as ContactKind })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="company">Firma / organizace</option>
                <option value="person">Kontaktní osoba</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Kategorie</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ContactCategory })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="customer">Zákazník</option>
                <option value="supplier">Dodavatel</option>
                <option value="partner">Partner</option>
                <option value="lead">Potenciální</option>
                <option value="other">Ostatní</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {form.kind === 'company' ? 'Název firmy *' : 'Jméno a příjmení *'}
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {form.kind === 'company' ? 'Kontaktní osoba' : 'Firma / společnost'}
              </label>
              <input
                type="text"
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                IČO — načtení z ARES a ověření ve všech registrech
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={form.ico}
                  onChange={(e) => setForm({ ...form, ico: e.target.value })}
                  placeholder="např. 27082440"
                  className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
                <button
                  type="button"
                  disabled={aresBusy}
                  onClick={handleAresLookup}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-2 text-xs font-medium disabled:opacity-60 cursor-pointer shrink-0"
                >
                  <SearchCheck className={`h-4 w-4 ${aresBusy ? 'animate-pulse' : ''}`} aria-hidden="true" />
                  {aresBusy ? 'Ověřuji ARES…' : 'Načíst z ARES a ověřit'}
                </button>
              </div>
              {aresError && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{aresError}</p>}
              {aresResult && (
                <div className="mt-2.5 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20 p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-900 dark:text-indigo-200">
                      <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      Ověřeno v ARES ({aresResult.ico})
                      {aresResult.createdDate && (
                        <span className="font-normal text-slate-500">
                          • vznik {new Date(aresResult.createdDate).toLocaleDateString('cs-CZ')}
                        </span>
                      )}
                    </span>
                    <a
                      href={aresResult.aresUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                    >
                      Otevřít v ARES
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {aresResult.registries.map((reg) => {
                      const cls =
                        reg.state === 'warning'
                          ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
                          : reg.state === 'active'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 text-slate-500';
                      const label =
                        reg.state === 'warning'
                          ? 'Upozornění'
                          : reg.state === 'active'
                          ? 'Aktivní'
                          : reg.state === 'none'
                          ? 'Neveden'
                          : reg.raw || '—';
                      return (
                        <a
                          key={reg.code}
                          href={reg.url}
                          target="_blank"
                          rel="noreferrer"
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 hover:opacity-90 ${cls}`}
                        >
                          <span className="inline-flex items-center gap-1.5 truncate font-medium">
                            {reg.state === 'warning' && <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                            <span className="truncate">{reg.name}</span>
                          </span>
                          <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold">
                            {label}
                            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                          </span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">DIČ</label>
              <input
                type="text"
                value={form.dic}
                onChange={(e) => setForm({ ...form, dic: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">E-mail</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Telefon</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Adresa</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Web</label>
              <input
                type="text"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                placeholder="https://..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Poznámky</label>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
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
              {busy ? 'Ukládám…' : 'Uložit kontakt'}
            </button>
          </div>
        </form>
      </dialog>
    </AppShell>
  );
}
