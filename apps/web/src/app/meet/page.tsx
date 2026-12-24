'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import {
  Video,
  Plus,
  Copy,
  Check,
  ArrowLeft,
  ExternalLink,
  Clock,
  MonitorUp,
  MonitorOff,
  Users,
  Building2,
  Mail,
  MessageSquare,
} from 'lucide-react';

interface MeetingItem {
  id: string;
  title: string;
  roomName: string;
  hostName: string;
  targetName: string | null;
  targetEmail: string | null;
  createdAt: string;
}

interface UserOption {
  id: string;
  fullName: string;
  email: string;
}

interface ContactOption {
  id: string;
  name: string;
  email: string | null;
}

interface ChannelOption {
  id: string;
  name: string;
}

type TargetKind = 'user' | 'contact' | 'email';

const JITSI_DOMAIN = process.env.NEXT_PUBLIC_JITSI_DOMAIN || 'meet.jit.si';

export default function MeetPage() {
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [channels, setChannels] = useState<ChannelOption[]>([]);

  const [activeRoom, setActiveRoom] = useState<{
    roomName: string;
    title: string;
    targetName?: string | null;
    screenMode?: boolean;
  } | null>(null);
  const [title, setTitle] = useState('');
  const [targetKind, setTargetKind] = useState<TargetKind>('user');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedContactId, setSelectedContactId] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualName, setManualName] = useState('');
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedRoom, setCopiedRoom] = useState<string | null>(null);

  // Local instant screen preview using native getDisplayMedia
  const [isLocalSharing, setIsLocalSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const loadMeetings = useCallback(async () => {
    const res = await apiFetch<{ meetings: MeetingItem[] }>('/meetings');
    setMeetings(res.meetings);
  }, []);

  useEffect(() => {
    loadMeetings().catch(() => undefined);
    apiFetch<{ users: UserOption[] }>('/users/directory')
      .then((r) => setUsers(r.users))
      .catch(() => undefined);
    apiFetch<{ contacts: ContactOption[] }>('/contacts')
      .then((r) => setContacts(r.contacts))
      .catch(() => undefined);
    apiFetch<{ channels: ChannelOption[] }>('/chat/channels')
      .then((r) => setChannels(r.channels))
      .catch(() => undefined);
    try {
      const params = new URLSearchParams(window.location.search);
      const room = params.get('room');
      const t = params.get('title') || 'Videohovor SuperOffice';
      if (room) setActiveRoom({ roomName: room, title: t });
    } catch {
      // ignore
    }
    return () => {
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, [loadMeetings]);

  function resolveTarget(): { targetName: string | null; targetEmail: string | null } {
    if (targetKind === 'user') {
      const u = users.find((x) => x.id === selectedUserId);
      return { targetName: u?.fullName ?? null, targetEmail: u?.email ?? null };
    }
    if (targetKind === 'contact') {
      const c = contacts.find((x) => x.id === selectedContactId);
      return { targetName: c?.name ?? null, targetEmail: c?.email ?? null };
    }
    return {
      targetName: manualName.trim() || null,
      targetEmail: manualEmail.trim() || null,
    };
  }

  async function startLocalScreenShare() {
    setShareError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setShareError('Tvůj prohlížeč nepodporuje sdílení obrazovky (vyžaduje HTTPS nebo localhost).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: true,
      });
      screenStreamRef.current = stream;
      setIsLocalSharing(true);
      setTimeout(() => {
        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = stream;
        }
      }, 0);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopLocalScreenShare();
      });
    } catch (err) {
      if (err instanceof Error && err.name !== 'NotAllowedError') {
        setShareError(`Sdílení obrazovky se nezdařilo: ${err.message}`);
      }
    }
  }

  function stopLocalScreenShare() {
    screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    screenStreamRef.current = null;
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    setIsLocalSharing(false);
  }

  async function createAndJoin(meetingTitle: string, screenMode = false) {
    const { targetName, targetEmail } = resolveTarget();
    if (screenMode && !targetName && !targetEmail) {
      setNotice({
        kind: 'err',
        text: 'Vyber uživatele systému, zákazníka z CRM nebo zadej e-mail příjemce, se kterým chceš plochu sdílet.',
      });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch<{
        meeting: MeetingItem;
        inviteUrl: string;
        emailSent: boolean;
        emailError: string | null;
      }>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title: meetingTitle,
          targetName,
          targetEmail,
          channelId: selectedChannelId || null,
          sendEmail: Boolean(sendEmail && targetEmail),
        }),
      });
      setTitle('');
      await loadMeetings();
      if (res.emailError) {
        setNotice({ kind: 'err', text: `Místnost vytvořena, ale pozvánku e-mailem se nepodařilo poslat: ${res.emailError}` });
      } else if (res.emailSent) {
        setNotice({ kind: 'ok', text: `Pozvánka ke sdílení obrazovky byla odeslána na ${targetEmail}.` });
      }
      setActiveRoom({
        roomName: res.meeting.roomName,
        title: res.meeting.title,
        targetName: res.meeting.targetName,
        screenMode,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Nepodařilo se vytvořit místnost.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateMeeting(e: FormEvent) {
    e.preventDefault();
    await createAndJoin(title.trim() || 'Rychlá porada', false);
  }

  async function handleShareScreenToTeam() {
    await createAndJoin(title.trim() || 'Sdílení obrazovky', true);
  }

  function copyLink(roomName: string, meetingTitle: string) {
    const url = `${window.location.origin}/meet?room=${encodeURIComponent(roomName)}&title=${encodeURIComponent(meetingTitle)}`;
    navigator.clipboard.writeText(url).catch(() => undefined);
    setCopiedRoom(roomName);
    setTimeout(() => setCopiedRoom(null), 2000);
  }

  if (activeRoom) {
    const hashConfig = activeRoom.screenMode
      ? 'config.prejoinPageEnabled=false&config.defaultLanguage=cs&config.startWithVideoMuted=true&config.desktopSharingFrameRate.min=15&config.desktopSharingFrameRate.max=30'
      : 'config.prejoinPageEnabled=false&config.defaultLanguage=cs';
    const embedUrl = `https://${JITSI_DOMAIN}/${encodeURIComponent(activeRoom.roomName)}#${hashConfig}`;
    return (
      <AppShell fullWidth>
        <div className="flex flex-col h-[calc(100vh-48px)] min-h-[560px]">
          <header className="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setActiveRoom(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Ukončit pohled
              </button>
              <div>
                <h1 className="text-base font-semibold leading-tight flex items-center gap-2">
                  {activeRoom.screenMode && <MonitorUp className="h-4 w-4 text-blue-600" aria-hidden="true" />}
                  {activeRoom.title}
                </h1>
                <p className="text-[11px] text-slate-500">
                  <span className="font-mono">{activeRoom.roomName}</span>
                  {activeRoom.targetName ? ` • Sdíleno s: ${activeRoom.targetName}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {activeRoom.screenMode && (
                <span className="hidden sm:inline-flex items-center rounded-lg bg-blue-50 dark:bg-blue-950/60 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                  Klikni na ikonu monitoru ve spodní liště pro zahájení sdílení plochy
                </span>
              )}
              <button
                type="button"
                onClick={() => copyLink(activeRoom.roomName, activeRoom.title)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                {copiedRoom === activeRoom.roomName ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    Odkaz zkopírován
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Kopírovat pozvánku
                  </>
                )}
              </button>
              <a
                href={`https://${JITSI_DOMAIN}/${encodeURIComponent(activeRoom.roomName)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 text-white px-3 py-1.5 text-xs font-medium"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Otevřít v novém okně
              </a>
            </div>
          </header>

          <div className="flex-1 min-h-0 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
            <iframe
              title={activeRoom.title}
              src={embedUrl}
              allow="camera; microphone; fullscreen; display-capture; autoplay; clipboard-write"
              className="w-full h-full border-0"
            />
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell fullWidth>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Video className="h-6 w-6 text-emerald-600" aria-hidden="true" />
          Videomeeting a sdílení plochy
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Sdílej obrazovku přímo s konkrétním uživatelem systému nebo zákazníkem z CRM a pošli mu pozvánku e-mailem nebo do týmového chatu.
        </p>
      </header>

      {notice && (
        <div
          className={`mb-4 rounded-xl border px-4 py-2.5 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      <section className="mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="font-semibold text-base mb-3">S kým chceš sdílet plochu / volat?</h2>
        <form onSubmit={handleCreateMeeting} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTargetKind('user')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer border ${
                targetKind === 'user'
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Uživatel systému
            </button>
            <button
              type="button"
              onClick={() => setTargetKind('contact')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer border ${
                targetKind === 'contact'
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              Zákazník (CRM)
            </button>
            <button
              type="button"
              onClick={() => setTargetKind('email')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer border ${
                targetKind === 'email'
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              Jiný e-mail zákazníka
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {targetKind === 'user' && (
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">— Vyber kolegu / uživatele —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.email})
                  </option>
                ))}
              </select>
            )}

            {targetKind === 'contact' && (
              <select
                value={selectedContactId}
                onChange={(e) => setSelectedContactId(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">— Vyber zákazníka / firmu —</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.email ? `(${c.email})` : '(bez e-mailu)'}
                  </option>
                ))}
              </select>
            )}

            {targetKind === 'email' && (
              <>
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Jméno / firma zákazníka"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  value={manualEmail}
                  onChange={(e) => setManualEmail(e.target.value)}
                  placeholder="zakaznik@firma.cz"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </>
            )}

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Název / téma (např. Ukázka nabídky)"
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />

            <select
              value={selectedChannelId}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">— Neposílat do týmového chatu —</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Sdílet do chatu: #{ch.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={sendEmail}
                onChange={(e) => setSendEmail(e.target.checked)}
              />
              <Mail className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              Odeslat odkaz na sdílení plochy vybranému uživateli / zákazníkovi e-mailem
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleShareScreenToTeam}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium cursor-pointer"
              >
                <MonitorUp className="h-4 w-4" aria-hidden="true" />
                Sdílet plochu s vybraným
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 text-sm font-medium cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {busy ? 'Vytvářím…' : 'Vytvořit videohovor'}
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Instant local screen capture preview */}
      <section className="mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-semibold text-base flex items-center gap-2">
              <MonitorUp className="h-4 w-4 text-blue-600" aria-hidden="true" />
              Rychlý náhled vlastní obrazovky
            </h2>
            <p className="text-xs text-slate-500">
              Vyzkoušej sdílení monitoru, okna nebo záložky před zahájením sdílení s uživatelem / zákazníkem.
            </p>
          </div>
          {isLocalSharing ? (
            <button
              type="button"
              onClick={stopLocalScreenShare}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-xs font-medium cursor-pointer"
            >
              <MonitorOff className="h-4 w-4" aria-hidden="true" />
              Zastavit náhled
            </button>
          ) : (
            <button
              type="button"
              onClick={startLocalScreenShare}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 px-4 py-2 text-xs font-medium cursor-pointer"
            >
              <MonitorUp className="h-4 w-4" aria-hidden="true" />
              Otestovat obrazovku
            </button>
          )}
        </div>
        {shareError && <p className="text-xs text-red-600 dark:text-red-400 mb-2">{shareError}</p>}
        {isLocalSharing && (
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 aspect-video max-h-[420px] mx-auto">
            <video ref={screenVideoRef} autoPlay playsInline muted className="w-full h-full object-contain" />
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="font-semibold text-base mb-3">Nedávná sdílení a místnosti</h2>
        {meetings.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            Zatím žádné vytvořené relace. Vyber uživatele nebo zákazníka výše a klikni na <strong>„Sdílet plochu s vybraným“</strong>.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {meetings.map((m) => (
              <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-sm flex flex-wrap items-center gap-2">
                    <span>{m.title}</span>
                    {m.targetName && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                        <MessageSquare className="h-3 w-3" aria-hidden="true" />
                        Sdíleno s: {m.targetName}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                    <span className="font-mono">{m.roomName}</span>
                    <span>•</span>
                    <span>{m.hostName}</span>
                    {m.targetEmail && (
                      <>
                        <span>•</span>
                        <span>{m.targetEmail}</span>
                      </>
                    )}
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {new Date(m.createdAt).toLocaleString('cs-CZ')}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyLink(m.roomName, m.title)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    {copiedRoom === m.roomName ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Odkaz
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveRoom({
                        roomName: m.roomName,
                        title: m.title,
                        targetName: m.targetName,
                        screenMode: true,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                    Vstoupit
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
