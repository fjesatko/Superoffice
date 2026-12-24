'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { Clock, Play, Square, Plus, Download, Trash2 } from 'lucide-react';

interface TimeEntry {
  id: string;
  userName: string;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number | null;
  project: string | null;
  note: string | null;
  contactName: string | null;
}

interface TimesheetData {
  month: string;
  totalMinutes: number;
  totalHours: number;
  shiftsCount: number;
  activeEntry: { id: string; startedAt: string; project: string | null; note: string | null } | null;
  entries: TimeEntry[];
}

function formatDuration(minutes: number | null): string {
  if (minutes === null) return 'probíhá…';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h ${String(m).padStart(2, '0')} min`;
}

export default function TimesheetPage() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<TimesheetData | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [clockProject, setClockProject] = useState('');
  const [manual, setManual] = useState({
    date: new Date().toISOString().slice(0, 10),
    hours: '8',
    project: '',
    note: '',
  });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<TimesheetData>(`/timesheet?month=${encodeURIComponent(month)}`);
    setData(res);
  }, [month]);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  useEffect(() => {
    if (!data?.activeEntry) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [data?.activeEntry]);

  async function handleClockIn() {
    setBusy(true);
    try {
      await apiFetch('/timesheet/clock-in', {
        method: 'POST',
        body: JSON.stringify({ project: clockProject.trim() || null }),
      });
      setClockProject('');
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function handleClockOut() {
    setBusy(true);
    try {
      await apiFetch('/timesheet/clock-out', { method: 'POST' });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function handleManualAdd(e: FormEvent) {
    e.preventDefault();
    const hours = Number(manual.hours);
    if (!Number.isFinite(hours) || hours <= 0) return;
    setBusy(true);
    try {
      await apiFetch('/timesheet/manual', {
        method: 'POST',
        body: JSON.stringify({
          date: manual.date,
          hours,
          project: manual.project.trim() || null,
          note: manual.note.trim() || null,
        }),
      });
      setManual({ ...manual, project: '', note: '' });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Smazat tento záznam docházky?')) return;
    await apiFetch(`/timesheet/${id}`, { method: 'DELETE' }).catch(() => undefined);
    await load();
  }

  function exportCsv() {
    if (!data) return;
    const header = 'Datum;Příchod;Odchod;Minuty;Projekt;Poznámka\n';
    const lines = data.entries.map((e) => {
      const s = new Date(e.startedAt);
      const end = e.endedAt ? new Date(e.endedAt).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : '';
      return [
        s.toLocaleDateString('cs-CZ'),
        s.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }),
        end,
        e.durationMinutes ?? '',
        (e.project ?? '').replace(/;/g, ','),
        (e.note ?? '').replace(/;/g, ','),
      ].join(';');
    });
    const blob = new Blob(['\uFEFF' + header + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dochazka-${data.month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeElapsedSec = data?.activeEntry
    ? Math.max(0, Math.floor((nowMs - new Date(data.activeEntry.startedAt).getTime()) / 1000))
    : 0;
  const elapsedStr = `${String(Math.floor(activeElapsedSec / 3600)).padStart(2, '0')}:${String(
    Math.floor((activeElapsedSec % 3600) / 60)
  ).padStart(2, '0')}:${String(activeElapsedSec % 60).padStart(2, '0')}`;

  return (
    <AppShell fullWidth>
      <header className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Clock className="h-6 w-6 text-blue-600" aria-hidden="true" />
            Docházka a výkaz práce
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Evidence příchodů a odchodů, ruční zápis hodin a export CSV pro účetní.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
          />
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-1.5 text-xs font-medium cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </header>

      {/* Live Timer + Stats */}
      <section className="grid grid-cols-1 lg:grid-cols-4 gap-4 mb-6">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
          {data?.activeEntry ? (
            <>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">Směna právě běží</p>
                <p className="text-3xl font-mono font-bold mt-1">{elapsedStr}</p>
                {data.activeEntry.project && (
                  <p className="text-xs text-slate-500 mt-0.5">Projekt: {data.activeEntry.project}</p>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleClockOut}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 text-white px-5 py-3 text-sm font-semibold cursor-pointer"
              >
                <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                Odchod (ukončit)
              </button>
            </>
          ) : (
            <>
              <div className="flex-1 min-w-[200px]">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Příchod do práce</p>
                <input
                  value={clockProject}
                  onChange={(e) => setClockProject(e.target.value)}
                  placeholder="Projekt / zakázka (volitelné)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleClockIn}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-3 text-sm font-semibold cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                Zahájit směnu
              </button>
            </>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-500">Odpracováno za měsíc</p>
          <p className="text-3xl font-bold mt-2">{data ? `${data.totalHours} h` : '—'}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-500">Ukončené směny</p>
          <p className="text-3xl font-bold mt-2">{data ? data.shiftsCount : '—'}</p>
        </div>
      </section>

      {/* Manual Entry */}
      <section className="mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="font-semibold text-sm mb-3">Ruční zápis odpracovaných hodin</h2>
        <form onSubmit={handleManualAdd} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <input
            type="date"
            required
            value={manual.date}
            onChange={(e) => setManual({ ...manual, date: e.target.value })}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            type="number"
            step="0.25"
            min="0.25"
            max="24"
            required
            value={manual.hours}
            onChange={(e) => setManual({ ...manual, hours: e.target.value })}
            placeholder="Hodiny"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            value={manual.project}
            onChange={(e) => setManual({ ...manual, project: e.target.value })}
            placeholder="Projekt / zakázka"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            value={manual.note}
            onChange={(e) => setManual({ ...manual, note: e.target.value })}
            placeholder="Poznámka"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Přidat
          </button>
        </form>
      </section>

      {/* Entries Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Datum</th>
              <th className="px-4 py-3 font-semibold">Příchod – Odchod</th>
              <th className="px-4 py-3 font-semibold">Délka</th>
              <th className="px-4 py-3 font-semibold">Projekt</th>
              <th className="px-4 py-3 font-semibold">Poznámka</th>
              <th className="px-4 py-3 font-semibold text-right">Akce</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {!data || data.entries.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500 text-sm">
                  Za vybraný měsíc zatím nejsou žádné záznamy docházky.
                </td>
              </tr>
            ) : (
              data.entries.map((e) => {
                const s = new Date(e.startedAt);
                const end = e.endedAt ? new Date(e.endedAt) : null;
                return (
                  <tr key={e.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium whitespace-nowrap">
                      {s.toLocaleDateString('cs-CZ')}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {s.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })} –{' '}
                      {end ? end.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : 'běží'}
                    </td>
                    <td className="px-4 py-3 font-semibold whitespace-nowrap">
                      {formatDuration(e.durationMinutes)}
                    </td>
                    <td className="px-4 py-3 text-xs">{e.project ?? '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{e.note ?? '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(e.id)}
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
    </AppShell>
  );
}
