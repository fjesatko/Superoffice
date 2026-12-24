'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import {
  MessageSquare,
  Hash,
  Plus,
  Send,
  Video,
  Trash2,
  X,
} from 'lucide-react';

interface ChatChannel {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  messageCount: number;
  lastMessageAt: string | null;
}

interface ChatMessage {
  id: string;
  channelId: string;
  userId: string | null;
  authorName: string;
  body: string;
  kind: 'text' | 'meeting';
  meta?: { roomName?: string; meetingTitle?: string };
  createdAt: string;
}

function getInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'U'
  );
}

export default function ChatPage() {
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const channelDialogRef = useRef<HTMLDialogElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadChannels = useCallback(async () => {
    const res = await apiFetch<{ channels: ChatChannel[] }>('/chat/channels');
    setChannels(res.channels);
    setActiveChannelId((prev) => prev ?? res.channels[0]?.id ?? null);
  }, []);

  const loadMessages = useCallback(async (channelId: string) => {
    const res = await apiFetch<{ messages: ChatMessage[] }>(`/chat/channels/${channelId}/messages`);
    setMessages(res.messages);
  }, []);

  useEffect(() => {
    loadChannels().catch(() => undefined);
  }, [loadChannels]);

  useEffect(() => {
    if (!activeChannelId) return;
    loadMessages(activeChannelId).catch(() => undefined);
    const id = window.setInterval(() => {
      loadMessages(activeChannelId).catch(() => undefined);
    }, 3500);
    return () => window.clearInterval(id);
  }, [activeChannelId, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeChannelId]);

  const activeChannel = channels.find((c) => c.id === activeChannelId) ?? null;

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!activeChannelId || !draft.trim()) return;
    setBusy(true);
    try {
      await apiFetch(`/chat/channels/${activeChannelId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: draft.trim(), kind: 'text' }),
      });
      setDraft('');
      await loadMessages(activeChannelId);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartMeeting() {
    if (!activeChannelId || !activeChannel) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ meeting: { roomName: string; title: string } }>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title: `Schůzka – #${activeChannel.name}`,
          channelId: activeChannelId,
        }),
      });
      await loadMessages(activeChannelId);
      window.open(`/meet?room=${encodeURIComponent(res.meeting.roomName)}&title=${encodeURIComponent(res.meeting.title)}`, '_self');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateChannel(e: FormEvent) {
    e.preventDefault();
    if (!newChannelName.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ channel: ChatChannel }>('/chat/channels', {
        method: 'POST',
        body: JSON.stringify({
          name: newChannelName.trim(),
          description: newChannelDesc.trim() || null,
        }),
      });
      setNewChannelName('');
      setNewChannelDesc('');
      channelDialogRef.current?.close();
      await loadChannels();
      setActiveChannelId(res.channel.id);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMessage(id: string) {
    await apiFetch(`/chat/messages/${id}`, { method: 'DELETE' }).catch(() => undefined);
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }

  return (
    <AppShell fullWidth>
      <div className="flex flex-col h-[calc(100vh-48px)] min-h-[560px]">
        <header className="flex flex-wrap items-center justify-between gap-3 mb-3 shrink-0">
          <div>
            <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-blue-600" aria-hidden="true" />
              Týmový chat
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Interní kanály, rychlá komunikace a spouštění videohovorů přímo z diskuze.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => channelDialogRef.current?.showModal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Nový kanál
            </button>
            {activeChannel && (
              <button
                type="button"
                disabled={busy}
                onClick={handleStartMeeting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                Spustit videohovor
              </button>
            )}
          </div>
        </header>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {/* Channels Sidebar */}
          <aside className="md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 overflow-y-auto">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-2 px-2">
              Kanály ({channels.length})
            </p>
            <ul className="space-y-0.5">
              {channels.map((ch) => {
                const active = ch.id === activeChannelId;
                return (
                  <li key={ch.id}>
                    <button
                      type="button"
                      onClick={() => setActiveChannelId(ch.id)}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Hash className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                        <span className="truncate">{ch.name}</span>
                      </span>
                      {ch.messageCount > 0 && (
                        <span className="text-[10px] text-slate-400">{ch.messageCount}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Messages Area */}
          <section className="flex-1 min-w-0 min-h-0 flex flex-col">
            {activeChannel && (
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <h2 className="font-semibold text-sm flex items-center gap-1.5">
                  <Hash className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  {activeChannel.name}
                </h2>
                {activeChannel.description && (
                  <p className="text-xs text-slate-500">{activeChannel.description}</p>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 text-sm">
                  <MessageSquare className="h-8 w-8 mb-2 opacity-50" aria-hidden="true" />
                  Zatím žádné zprávy. Napiš první zprávu do tohoto kanálu.
                </div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="group flex items-start gap-3">
                    <div className="h-8 w-8 shrink-0 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-xs font-semibold flex items-center justify-center">
                      {getInitials(m.authorName)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          {m.authorName}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(m.createdAt).toLocaleString('cs-CZ', {
                            day: 'numeric',
                            month: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(m.id)}
                          className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-red-500 cursor-pointer transition-opacity"
                          title="Smazat zprávu"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>

                      {m.kind === 'meeting' && m.meta?.roomName ? (
                        <div className="mt-1 inline-flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5">
                          <Video className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
                          <div className="text-xs">
                            <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                              {m.meta.meetingTitle || m.body}
                            </p>
                            <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              Místnost: {m.meta.roomName}
                            </p>
                          </div>
                          <Link
                            href={`/meet?room=${encodeURIComponent(m.meta.roomName)}&title=${encodeURIComponent(m.meta.meetingTitle || m.body)}`}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 text-xs font-medium"
                          >
                            Připojit se
                          </Link>
                        </div>
                      ) : (
                        <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words mt-0.5">
                          {m.body}
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}
              <div ref={bottomRef} />
            </div>

            <form
              onSubmit={handleSend}
              className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                placeholder={activeChannel ? `Napsat zprávu do #${activeChannel.name}…` : 'Vyber kanál…'}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                disabled={!activeChannelId || busy}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={!activeChannelId || !draft.trim() || busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Odeslat
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* New Channel Dialog */}
      <dialog
        ref={channelDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-0 shadow-2xl backdrop:bg-slate-950/50"
      >
        <form onSubmit={handleCreateChannel}>
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-semibold text-base">Nový chatovací kanál</h2>
            <button type="button" onClick={() => channelDialogRef.current?.close()} className="cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="p-5 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Název kanálu *</label>
              <input
                type="text"
                required
                placeholder="např. Obchod a nabídky"
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Popis</label>
              <input
                type="text"
                value={newChannelDesc}
                onChange={(e) => setNewChannelDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => channelDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              Vytvořit kanál
            </button>
          </div>
        </form>
      </dialog>
    </AppShell>
  );
}
