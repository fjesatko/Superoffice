'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type {
  FileItem,
  FolderItem,
  MailAccountItem,
  MailAttachmentItem,
  MailFolderItem,
  MailMessageDetail,
  MailMessageSummary,
} from '@superoffice/shared';
import { AppShell } from '@/components/AppShell';
import { API_URL, apiFetch, formatBytes } from '@/lib/api';
import {
  Mail,
  Inbox,
  Send,
  FileEdit,
  Trash2,
  AlertOctagon,
  Folder,
  Plus,
  RefreshCw,
  Reply,
  ReplyAll,
  Forward,
  Star,
  MailOpen,
  Paperclip,
  Search,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  RemoveFormatting,
  PlugZap,
  CheckCircle2,
  AlertCircle,
  Settings2,
  X,
  Download,
  Sparkles,
  Columns3,
  Rows2,
  LayoutList,
  ArrowLeft,
  HardDrive,
} from 'lucide-react';

type FilterMode = 'all' | 'important' | 'unseen' | 'flagged';
type LayoutMode = 'vertical' | 'horizontal' | 'list';
type DensityMode = 'comfortable' | 'compact';
type ComposerMode = 'new' | 'reply' | 'replyAll' | 'forward';

interface MessageTriageMeta {
  priority: 'high' | 'normal' | 'low';
  category: string;
  summary: string;
  suggestedAction: string | null;
  source: 'ai' | 'heuristic';
}

interface MailMessageWithTriage extends MailMessageSummary {
  triage?: MessageTriageMeta | null;
}

interface PendingAttachment {
  filename: string;
  contentType: string;
  size: number;
  contentBase64: string;
}

function getFolderIcon(folder: MailFolderItem) {
  switch (folder.specialUse) {
    case '\\Inbox':
      return Inbox;
    case '\\Sent':
      return Send;
    case '\\Drafts':
      return FileEdit;
    case '\\Trash':
      return Trash2;
    case '\\Junk':
      return AlertOctagon;
    default:
      return folder.path.toUpperCase() === 'INBOX' ? Inbox : Folder;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function MailPage() {
  const [accounts, setAccounts] = useState<MailAccountItem[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [folders, setFolders] = useState<MailFolderItem[]>([]);
  const [activeFolder, setActiveFolder] = useState('INBOX');
  const [messages, setMessages] = useState<MailMessageWithTriage[]>([]);
  const [activeMessage, setActiveMessage] = useState<MailMessageDetail | null>(null);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [layout, setLayout] = useState<LayoutMode>('vertical');
  const [density, setDensity] = useState<DensityMode>('comfortable');
  const [listWidth, setListWidth] = useState<number>(380);
  const [listHeightPct, setListHeightPct] = useState<number>(42);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'html' | 'text'>('html');
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    try {
      const savedLayout = localStorage.getItem('superoffice.mail.layout') as LayoutMode | null;
      const savedDensity = localStorage.getItem('superoffice.mail.density') as DensityMode | null;
      const savedW = Number(localStorage.getItem('superoffice.mail.listWidth'));
      const savedH = Number(localStorage.getItem('superoffice.mail.listHeightPct'));
      if (savedLayout === 'vertical' || savedLayout === 'horizontal' || savedLayout === 'list') {
        setLayout(savedLayout);
      }
      if (savedDensity === 'comfortable' || savedDensity === 'compact') {
        setDensity(savedDensity);
      }
      if (Number.isFinite(savedW) && savedW >= 260 && savedW <= 760) setListWidth(savedW);
      if (Number.isFinite(savedH) && savedH >= 18 && savedH <= 75) setListHeightPct(savedH);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!isDraggingSplit) return;

    function handleMove(e: PointerEvent) {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (layout === 'vertical') {
        const nextW = Math.round(Math.min(760, Math.max(260, e.clientX - rect.left)));
        setListWidth(nextW);
        try {
          localStorage.setItem('superoffice.mail.listWidth', String(nextW));
        } catch {
          // ignore
        }
      } else if (layout === 'horizontal') {
        const pct = Math.round(Math.min(75, Math.max(18, ((e.clientY - rect.top) / rect.height) * 100)));
        setListHeightPct(pct);
        try {
          localStorage.setItem('superoffice.mail.listHeightPct', String(pct));
        } catch {
          // ignore
        }
      }
    }

    function handleUp() {
      setIsDraggingSplit(false);
    }

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [isDraggingSplit, layout]);

  function updateLayout(next: LayoutMode) {
    setLayout(next);
    try {
      localStorage.setItem('superoffice.mail.layout', next);
    } catch {
      // ignore
    }
  }

  function updateDensity(next: DensityMode) {
    setDensity(next);
    try {
      localStorage.setItem('superoffice.mail.density', next);
    } catch {
      // ignore
    }
  }

  const accountsDialogRef = useRef<HTMLDialogElement>(null);
  const composerDialogRef = useRef<HTMLDialogElement>(null);
  const saveNasDialogRef = useRef<HTMLDialogElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const pendingOpenRef = useRef<{ accountId: string; folder: string; uid: number } | null>(null);
  const skipClearActiveRef = useRef(false);
  const didReadUrlRef = useRef(false);

  // Save attachment to NAS state
  const [nasFolders, setNasFolders] = useState<FolderItem[]>([]);
  const [pendingNasAtt, setPendingNasAtt] = useState<MailAttachmentItem | null>(null);
  const [targetNasFolderId, setTargetNasFolderId] = useState<string>('');
  const [savedNasFile, setSavedNasFile] = useState<FileItem | null>(null);

  // Composer state
  const [composerMode, setComposerMode] = useState<ComposerMode>('new');
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [subject, setSubject] = useState('');
  const [inReplyTo, setInReplyTo] = useState<string | undefined>(undefined);
  const [references, setReferences] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);

  // New account form
  const [accForm, setAccForm] = useState({
    label: '',
    emailAddress: '',
    imapHost: '',
    imapPort: 993,
    imapSecure: true,
    smtpHost: '',
    smtpPort: 465,
    smtpSecure: true,
    username: '',
    password: '',
    isShared: false,
  });

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId]
  );

  const filteredMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.subject.toLowerCase().includes(q) ||
        m.from.toLowerCase().includes(q) ||
        m.fromAddress.toLowerCase().includes(q)
    );
  }, [messages, search]);

  const loadAccounts = useCallback(async () => {
    const res = await apiFetch<{ accounts: MailAccountItem[] }>('/mail/accounts');
    setAccounts(res.accounts);
    if (!selectedAccountId && res.accounts.length > 0) {
      setSelectedAccountId(res.accounts[0].id);
    }
  }, [selectedAccountId]);

  const loadFolders = useCallback(async (accountId: string) => {
    try {
      const res = await apiFetch<{ folders: MailFolderItem[] }>(`/mail/accounts/${accountId}/folders`);
      setFolders(res.folders);
    } catch {
      setFolders([{ path: 'INBOX', name: 'Doručená pošta', specialUse: '\\Inbox', unseen: 0 }]);
    }
  }, []);

  const loadMessages = useCallback(
    async (accountId: string, folder: string, currentFilter: FilterMode) => {
      setBusy(true);
      setStatus(null);
      try {
        const res = await apiFetch<{ messages: MailMessageSummary[] }>(
          `/mail/accounts/${accountId}/messages?folder=${encodeURIComponent(folder)}&filter=${currentFilter}`
        );
        setMessages(res.messages);
      } catch (err) {
        setMessages([]);
        setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Nepodařilo se načíst zprávy.' });
      } finally {
        setBusy(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!didReadUrlRef.current) {
      didReadUrlRef.current = true;
      try {
        const params = new URLSearchParams(window.location.search);
        const qAccountId = params.get('accountId');
        const qFolder = params.get('folder') || 'INBOX';
        const qUid = Number(params.get('uid'));
        if (qAccountId && Number.isFinite(qUid) && qUid > 0) {
          pendingOpenRef.current = { accountId: qAccountId, folder: qFolder, uid: qUid };
          skipClearActiveRef.current = true;
          setSelectedAccountId(qAccountId);
          setActiveFolder(qFolder);
        }
      } catch {
        // ignore URL errors
      }
    }
    loadAccounts().catch(() => undefined);
  }, [loadAccounts]);

  useEffect(() => {
    if (!selectedAccountId) return;
    if (skipClearActiveRef.current) {
      skipClearActiveRef.current = false;
    } else {
      setActiveMessage(null);
    }
    loadFolders(selectedAccountId).catch(() => undefined);
    loadMessages(selectedAccountId, activeFolder, filter).catch(() => undefined);
  }, [selectedAccountId, activeFolder, filter, loadFolders, loadMessages]);

  useEffect(() => {
    const pending = pendingOpenRef.current;
    if (!pending) return;
    if (selectedAccountId !== pending.accountId || activeFolder !== pending.folder) return;
    pendingOpenRef.current = null;
    try {
      window.history.replaceState({}, '', '/mail');
    } catch {
      // ignore history errors
    }
    setBusy(true);
    apiFetch<{ message: MailMessageDetail }>(
      `/mail/accounts/${pending.accountId}/messages/${pending.uid}?folder=${encodeURIComponent(pending.folder)}`
    )
      .then((res) => {
        setActiveMessage(res.message);
        setViewMode(res.message.html ? 'html' : 'text');
        setMessages((prev) => prev.map((m) => (m.uid === pending.uid ? { ...m, seen: true } : m)));
      })
      .catch((err) => {
        setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Zprávu nelze otevřít.' });
      })
      .finally(() => {
        setBusy(false);
      });
  }, [selectedAccountId, activeFolder]);

  async function openMessage(msg: MailMessageSummary): Promise<MailMessageDetail | null> {
    if (!selectedAccountId) return null;
    setBusy(true);
    try {
      const res = await apiFetch<{ message: MailMessageDetail }>(
        `/mail/accounts/${selectedAccountId}/messages/${msg.uid}?folder=${encodeURIComponent(activeFolder)}`
      );
      setActiveMessage(res.message);
      setViewMode(res.message.html ? 'html' : 'text');
      setMessages((prev) => prev.map((m) => (m.uid === msg.uid ? { ...m, seen: true } : m)));
      return res.message;
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Zprávu nelze otevřít.' });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function openReplyForMessage(msg: MailMessageSummary) {
    if (activeMessage && activeMessage.uid === msg.uid) {
      openComposer('reply', activeMessage);
      return;
    }
    const detail = await openMessage(msg);
    if (detail) {
      openComposer('reply', detail);
    }
  }

  async function toggleFlag(msg: { uid: number; flagged: boolean }, e?: React.MouseEvent) {
    e?.stopPropagation();
    if (!selectedAccountId) return;
    const next = !msg.flagged;
    await apiFetch(`/mail/accounts/${selectedAccountId}/messages/${msg.uid}/flags`, {
      method: 'POST',
      body: JSON.stringify({ folder: activeFolder, flagged: next }),
    }).catch(() => undefined);
    setMessages((prev) => prev.map((m) => (m.uid === msg.uid ? { ...m, flagged: next } : m)));
    if (activeMessage?.uid === msg.uid) {
      setActiveMessage({ ...activeMessage, flagged: next });
    }
  }

  async function toggleSeen(msg: MailMessageDetail) {
    if (!selectedAccountId) return;
    const next = !msg.seen;
    await apiFetch(`/mail/accounts/${selectedAccountId}/messages/${msg.uid}/flags`, {
      method: 'POST',
      body: JSON.stringify({ folder: activeFolder, seen: next }),
    }).catch(() => undefined);
    setMessages((prev) => prev.map((m) => (m.uid === msg.uid ? { ...m, seen: next } : m)));
    setActiveMessage({ ...msg, seen: next });
  }

  async function deleteMessage(msg: MailMessageDetail) {
    if (!selectedAccountId) return;
    if (!confirm(`Smazat zprávu „${msg.subject}“?`)) return;
    try {
      await apiFetch(
        `/mail/accounts/${selectedAccountId}/messages/${msg.uid}?folder=${encodeURIComponent(activeFolder)}`,
        { method: 'DELETE' }
      );
      setMessages((prev) => prev.filter((m) => m.uid !== msg.uid));
      setActiveMessage(null);
      setStatus({ kind: 'ok', text: 'Zpráva byla smazána.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Smazání selhalo.' });
    }
  }

  function openComposer(mode: ComposerMode, source?: MailMessageDetail) {
    setComposerMode(mode);
    setAttachments([]);
    setShowBcc(false);
    setBcc('');

    if (mode === 'new' || !source) {
      setTo('');
      setCc('');
      setShowCc(false);
      setSubject('');
      setInReplyTo(undefined);
      setReferences([]);
      composerDialogRef.current?.showModal();
      setTimeout(() => {
        if (editorRef.current) editorRef.current.innerHTML = '<p><br></p>';
      }, 0);
      return;
    }

    const quotedMeta = `Dne ${source.date ? new Date(source.date).toLocaleString('cs-CZ') : ''} napsal(a) ${escapeHtml(source.from)} &lt;${escapeHtml(source.fromAddress)}&gt;:`;
    const quotedBody = source.html
      ? source.html
      : `<pre style="white-space:pre-wrap;font-family:inherit;margin:0">${escapeHtml(source.text)}</pre>`;

    if (mode === 'reply' || mode === 'replyAll') {
      const cleanSubj = /^re:/i.test(source.subject) ? source.subject : `Re: ${source.subject}`;
      setTo(source.fromAddress || source.from);
      if (mode === 'replyAll') {
        const others = [...source.to, ...source.cc].filter(
          (addr) => !selectedAccount || !addr.toLowerCase().includes(selectedAccount.emailAddress.toLowerCase())
        );
        setCc(others.join(', '));
        setShowCc(others.length > 0);
      } else {
        setCc('');
        setShowCc(false);
      }
      setSubject(cleanSubj);
      setInReplyTo(source.messageId ?? undefined);
      setReferences(
        source.messageId ? [...source.references, source.messageId] : source.references
      );
      composerDialogRef.current?.showModal();
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = `<p><br></p><blockquote style="border-left:3px solid #cbd5e1;margin:12px 0;padding-left:12px;color:#475569"><p style="font-size:12px;margin:0 0 6px">${quotedMeta}</p>${quotedBody}</blockquote>`;
          editorRef.current.focus();
        }
      }, 0);
    } else {
      const cleanSubj = /^fwd?:/i.test(source.subject) ? source.subject : `Fwd: ${source.subject}`;
      setTo('');
      setCc('');
      setShowCc(false);
      setSubject(cleanSubj);
      setInReplyTo(undefined);
      setReferences([]);
      composerDialogRef.current?.showModal();
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = `<p><br></p><div style="border-top:1px solid #cbd5e1;margin-top:12px;padding-top:8px;color:#475569"><p style="font-size:12px;margin:0 0 6px"><strong>---------- Přeposlaná zpráva ----------</strong><br/>Od: ${escapeHtml(source.from)} &lt;${escapeHtml(source.fromAddress)}&gt;<br/>Předmět: ${escapeHtml(source.subject)}</p>${quotedBody}</div>`;
          editorRef.current.focus();
        }
      }, 0);
    }
  }

  function execFormat(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
  }

  function handleInsertLink() {
    const url = prompt('Zadej URL odkazu (https://...):');
    if (url) execFormat('createLink', url);
  }

  async function handleAttachFiles(fileList: FileList | null) {
    if (!fileList) return;
    const next: PendingAttachment[] = [];
    for (const file of Array.from(fileList)) {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      next.push({
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        size: file.size,
        contentBase64: btoa(binary),
      });
    }
    setAttachments((prev) => [...prev, ...next]);
    if (attachInputRef.current) attachInputRef.current.value = '';
  }

  async function handleSendMail(e: FormEvent) {
    e.preventDefault();
    if (!selectedAccountId) return;
    const html = editorRef.current?.innerHTML ?? '';
    const text = editorRef.current?.innerText ?? '';
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch(`/mail/accounts/${selectedAccountId}/send`, {
        method: 'POST',
        body: JSON.stringify({
          to,
          cc: cc.trim() || undefined,
          bcc: bcc.trim() || undefined,
          subject,
          html,
          text,
          inReplyTo,
          references,
          attachments: attachments.map((a) => ({
            filename: a.filename,
            contentType: a.contentType,
            contentBase64: a.contentBase64,
          })),
        }),
      });
      composerDialogRef.current?.close();
      setStatus({ kind: 'ok', text: 'E-mail byl úspěšně odeslán.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Odeslání selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAccount(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ account: MailAccountItem }>('/mail/accounts', {
        method: 'POST',
        body: JSON.stringify({
          ...accForm,
          imapPort: Number(accForm.imapPort),
          smtpPort: Number(accForm.smtpPort),
          username: accForm.username || accForm.emailAddress,
        }),
      });
      setAccForm({
        label: '',
        emailAddress: '',
        imapHost: '',
        imapPort: 993,
        imapSecure: true,
        smtpHost: '',
        smtpPort: 465,
        smtpSecure: true,
        username: '',
        password: '',
        isShared: false,
      });
      await loadAccounts();
      setSelectedAccountId(res.account.id);
      setStatus({ kind: 'ok', text: `Schránka „${res.account.emailAddress}“ byla přidána.` });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení účtu selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestAccount(id: string) {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; imapOk: boolean; smtpOk: boolean; error: string | null }>(
        `/mail/accounts/${id}/test`,
        { method: 'POST' }
      );
      await loadAccounts();
      setStatus({
        kind: res.ok ? 'ok' : 'err',
        text: res.ok
          ? 'Spojení funguje (IMAP OK, SMTP OK).'
          : `Test selhal (IMAP: ${res.imapOk ? 'OK' : 'chyba'}, SMTP: ${res.smtpOk ? 'OK' : 'chyba'}). ${res.error ?? ''}`,
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount(id: string) {
    if (!confirm('Opravdu odebrat tuto schránku?')) return;
    await apiFetch(`/mail/accounts/${id}`, { method: 'DELETE' });
    if (selectedAccountId === id) {
      setSelectedAccountId(null);
      setMessages([]);
      setFolders([]);
      setActiveMessage(null);
    }
    await loadAccounts();
  }

  async function runAiTriage() {
    if (!selectedAccountId) return;
    setAiBusy(true);
    setStatus({ kind: 'ok', text: 'AI analyzuje a třídí posledních 20 zpráv… prosím počkej.' });
    try {
      const res = await apiFetch<{ ok: boolean; analyzed: number; mode: 'ai' | 'heuristic' }>(
        `/mail/accounts/${selectedAccountId}/triage`,
        {
          method: 'POST',
          body: JSON.stringify({ folder: activeFolder }),
        }
      );
      await loadMessages(selectedAccountId, activeFolder, filter);
      setStatus({
        kind: 'ok',
        text: `Roztříděno ${res.analyzed} zpráv (${res.mode === 'ai' ? 'AI model' : 'chytrá lokální heuristika'}). Přehled je k dispozici i na Dashboardu.`,
      });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'AI třídění selhalo.' });
    } finally {
      setAiBusy(false);
    }
  }

  async function openSaveToNasDialog(att: MailAttachmentItem) {
    setPendingNasAtt(att);
    setTargetNasFolderId('');
    setSavedNasFile(null);
    try {
      const res = await apiFetch<{ folders: FolderItem[] }>('/folders');
      setNasFolders(res.folders);
    } catch {
      setNasFolders([]);
    }
    saveNasDialogRef.current?.showModal();
  }

  async function handleConfirmSaveToNas(e: FormEvent) {
    e.preventDefault();
    if (!selectedAccountId || !activeMessage || !pendingNasAtt) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ file: FileItem }>(
        `/mail/accounts/${selectedAccountId}/messages/${activeMessage.uid}/attachments/${pendingNasAtt.index}/save-to-nas`,
        {
          method: 'POST',
          body: JSON.stringify({
            folder: activeFolder,
            targetFolderId: targetNasFolderId || null,
          }),
        }
      );
      setSavedNasFile(res.file);
      saveNasDialogRef.current?.close();
      setStatus({
        kind: 'ok',
        text: `Příloha „${res.file.name}“ byla uložena na NAS.`,
      });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení na NAS selhalo.' });
    } finally {
      setBusy(false);
    }
  }

  const activeTriage = useMemo(
    () => (activeMessage ? messages.find((m) => m.uid === activeMessage.uid)?.triage ?? null : null),
    [activeMessage, messages]
  );

  return (
    <AppShell fullWidth>
      {/* Top toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">E-mailový klient</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {selectedAccount
              ? `${selectedAccount.label} (${selectedAccount.emailAddress})`
              : 'Připoj firemní IMAP/SMTP schránku bez vlastního mailserveru.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Layout switcher */}
          <div
            role="group"
            aria-label="Rozložení e-mailového klienta"
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
          >
            <button
              type="button"
              onClick={() => updateLayout('vertical')}
              title="3 sloupce vedle sebe"
              className={`p-1.5 rounded-md cursor-pointer ${
                layout === 'vertical'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => updateLayout('horizontal')}
              title="Seznam nahoře, zpráva dole"
              className={`p-1.5 rounded-md cursor-pointer ${
                layout === 'horizontal'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Rows2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => updateLayout('list')}
              title="Pouze seznam / celá šířka zprávy"
              className={`p-1.5 rounded-md cursor-pointer ${
                layout === 'list'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => updateDensity(density === 'compact' ? 'comfortable' : 'compact')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {density === 'compact' ? 'Kompaktní' : 'Vzdušné'}
          </button>

          {selectedAccount && (
            <button
              type="button"
              disabled={aiBusy || busy}
              onClick={runAiTriage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 px-3 py-1.5 text-xs font-medium hover:bg-indigo-100 dark:hover:bg-indigo-950 disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className={`h-3.5 w-3.5 ${aiBusy ? 'animate-pulse' : ''}`} aria-hidden="true" />
              {aiBusy ? 'Třídím…' : 'Roztřídit AI'}
            </button>
          )}

          <button
            type="button"
            onClick={() => accountsDialogRef.current?.showModal()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            Účty ({accounts.length})
          </button>
          {selectedAccount && (
            <button
              type="button"
              onClick={() => openComposer('new')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Nový e-mail
            </button>
          )}
        </div>
      </header>

      {status && (
        <div
          role="status"
          className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-sm ${
            status.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
          }`}
        >
          <span className="flex flex-wrap items-center gap-2">
            {status.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{status.text}</span>
            {savedNasFile && status.kind === 'ok' && (
              <span className="inline-flex items-center gap-2 ml-2">
                {savedNasFile.isOfficeEditable && (
                  <Link
                    href={`/editor/${savedNasFile.id}`}
                    className="rounded-md bg-blue-600 text-white px-2 py-0.5 text-xs font-medium hover:bg-blue-700"
                  >
                    Otevřít v SuperOffice
                  </Link>
                )}
                <Link
                  href="/files"
                  className="underline text-xs font-medium"
                >
                  Zobrazit v souborech
                </Link>
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setStatus(null);
              setSavedNasFile(null);
            }}
            className="cursor-pointer"
            aria-label="Zavřít"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {accounts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center">
          <Mail className="h-10 w-10 mx-auto text-blue-600 mb-3" aria-hidden="true" />
          <h2 className="text-lg font-semibold mb-1">Žádná připojená schránka</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto mb-5">
            Přidej svůj IMAP/SMTP účet (Wedos, Seznam, Google, Microsoft 365, vlastní IceWarp…). Hesla se ukládají šifrovaně pomocí AES-256-GCM.
          </p>
          <button
            type="button"
            onClick={() => accountsDialogRef.current?.showModal()}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Přidat první schránku
          </button>
        </div>
      ) : (
        /* Full-width Configurable Mail Client */
        <div className="flex flex-col lg:flex-row rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden h-[calc(100vh-118px)] min-h-[540px]">
          {/* Pane 1: Account & Folders */}
          <aside className="lg:w-56 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-950/40 space-y-4 overflow-y-auto">
            <div>
              <label htmlFor="accSelect" className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5 px-1">
                Schránka
              </label>
              <select
                id="accSelect"
                value={selectedAccountId ?? ''}
                onChange={(e) => {
                  setSelectedAccountId(e.target.value);
                  setActiveFolder('INBOX');
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5 px-1">
                Složky
              </p>
              <ul className="space-y-0.5">
                {(folders.length > 0
                  ? folders
                  : [{ path: 'INBOX', name: 'Doručená pošta', specialUse: '\\Inbox', unseen: 0 }]
                ).map((f) => {
                  const Icon = getFolderIcon(f);
                  const active = activeFolder === f.path;
                  return (
                    <li key={f.path}>
                      <button
                        type="button"
                        onClick={() => setActiveFolder(f.path)}
                        className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{f.name}</span>
                        </span>
                        {f.unseen > 0 && (
                          <span className="rounded-full bg-blue-600 text-white px-1.5 py-0.5 text-[10px] leading-none font-semibold">
                            {f.unseen}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>

          {/* Content wrapper switching between vertical / horizontal / list */}
          <div
            ref={splitContainerRef}
            className={`flex-1 min-w-0 min-h-0 flex ${
              layout === 'horizontal' ? 'flex-col' : 'flex-col lg:flex-row'
            } ${isDraggingSplit ? 'select-none' : ''}`}
          >
            {/* Pane 2: Message List */}
            {!(layout === 'list' && activeMessage) && (
              <section
                style={
                  layout === 'vertical'
                    ? { width: `${listWidth}px`, maxWidth: '100%' }
                    : layout === 'horizontal'
                    ? { height: `${listHeightPct}%` }
                    : undefined
                }
                className={`flex flex-col min-h-0 min-w-0 shrink-0 ${
                  layout === 'list' ? 'flex-1' : ''
                }`}
              >
                <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="search"
                        placeholder="Hledat v seznamu…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => selectedAccountId && loadMessages(selectedAccountId, activeFolder, filter)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Obnovit"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        ['all', 'Vše'],
                        ['important', 'Důležité (AI)'],
                        ['unseen', 'Nepřečtené'],
                        ['flagged', 'S hvězdičkou'],
                      ] as Array<[FilterMode, string]>
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilter(key)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                          filter === key
                            ? key === 'important'
                              ? 'bg-red-600 text-white'
                              : 'bg-slate-900 text-white dark:bg-blue-600'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredMessages.length === 0 ? (
                    <p className="p-8 text-center text-xs text-slate-500">
                      {busy ? 'Načítám zprávy…' : 'Žádné zprávy v této složce.'}
                    </p>
                  ) : (
                    filteredMessages.map((msg) => {
                      const selected = activeMessage?.uid === msg.uid;
                      return (
                        <div
                          key={msg.uid}
                          onClick={() => openMessage(msg)}
                          onDoubleClick={() => openReplyForMessage(msg)}
                          title="Dvojklikem otevřeš okno pro odpověď"
                          className={`px-3 cursor-pointer transition-colors ${
                            density === 'compact' ? 'py-1.5' : 'py-2.5'
                          } ${
                            selected
                              ? 'bg-blue-50 dark:bg-blue-950/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              {!msg.seen && (
                                <span className="h-2 w-2 rounded-full bg-blue-600 shrink-0" aria-label="Nepřečteno" />
                              )}
                              <span className={`text-xs truncate ${msg.seen ? 'font-medium text-slate-700 dark:text-slate-300' : 'font-bold text-slate-900 dark:text-white'}`}>
                                {msg.from}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={(e) => toggleFlag(msg, e)}
                              className="shrink-0 text-slate-400 hover:text-amber-500 cursor-pointer"
                              title={msg.flagged ? 'Odebrat hvězdičku' : 'Označit hvězdičkou'}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${msg.flagged ? 'fill-amber-400 text-amber-500' : ''}`}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <p className={`text-xs truncate flex-1 ${msg.seen ? 'text-slate-600 dark:text-slate-400' : 'font-semibold text-slate-900 dark:text-white'}`}>
                              {msg.subject}
                            </p>
                            {msg.triage && (
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                                  msg.triage.priority === 'high'
                                    ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                    : msg.triage.priority === 'low'
                                    ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                    : 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
                                }`}
                              >
                                {msg.triage.priority === 'high'
                                  ? 'Důležité'
                                  : msg.triage.priority === 'low'
                                  ? 'Nízká'
                                  : 'Běžné'}
                              </span>
                            )}
                          </div>
                          {density === 'comfortable' && (
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {msg.date ? new Date(msg.date).toLocaleString('cs-CZ') : ''}
                            </p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            )}

            {/* Draggable Splitter Handle */}
            {layout !== 'list' && (
              <div
                role="separator"
                aria-orientation={layout === 'vertical' ? 'vertical' : 'horizontal'}
                aria-label="Změnit velikost seznamu zpráv"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setIsDraggingSplit(true);
                }}
                className={`shrink-0 flex items-center justify-center transition-colors ${
                  layout === 'vertical'
                    ? 'w-1.5 cursor-col-resize bg-slate-200/80 dark:bg-slate-800 hover:bg-blue-500/70'
                    : 'h-1.5 cursor-row-resize bg-slate-200/80 dark:bg-slate-800 hover:bg-blue-500/70'
                } ${isDraggingSplit ? 'bg-blue-600' : ''}`}
                title="Tažením změň šířku / výšku panelu"
              />
            )}

            {/* Pane 3: Reading Pane */}
            {!(layout === 'list' && !activeMessage) && (
              <section className="flex-1 min-w-0 min-h-0 flex flex-col">
                {!activeMessage ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                    <MailOpen className="h-10 w-10 mb-2 opacity-60" aria-hidden="true" />
                    <p className="text-sm">Vyber zprávu ze seznamu pro zobrazení.</p>
                  </div>
                ) : (
                  <>
                    {/* Action toolbar */}
                    <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1.5 bg-slate-50/50 dark:bg-slate-950/30 shrink-0">
                      {layout === 'list' && (
                        <button
                          type="button"
                          onClick={() => setActiveMessage(null)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium mr-1 cursor-pointer"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          Zpět
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openComposer('reply', activeMessage)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                      >
                        <Reply className="h-3.5 w-3.5" aria-hidden="true" />
                        Odpovědět
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer('replyAll', activeMessage)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ReplyAll className="h-3.5 w-3.5" aria-hidden="true" />
                        Všem
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer('forward', activeMessage)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Forward className="h-3.5 w-3.5" aria-hidden="true" />
                        Přeposlat
                      </button>

                      <div className="ml-auto flex items-center gap-1">
                        {activeMessage.html && (
                          <button
                            type="button"
                            onClick={() => setViewMode(viewMode === 'html' ? 'text' : 'html')}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium cursor-pointer"
                          >
                            {viewMode === 'html' ? 'Text' : 'HTML'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleFlag(activeMessage)}
                          className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                          title="Hvězdička"
                        >
                          <Star
                            className={`h-4 w-4 ${activeMessage.flagged ? 'fill-amber-400 text-amber-500' : 'text-slate-500'}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSeen(activeMessage)}
                          className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer text-slate-500"
                          title={activeMessage.seen ? 'Označit jako nepřečtené' : 'Označit jako přečtené'}
                        >
                          <Mail className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMessage(activeMessage)}
                          className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer text-red-500"
                          title="Smazat zprávu"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {/* AI Summary Banner */}
                    {activeTriage && (
                      <div className="px-5 py-2.5 border-b border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/70 dark:bg-indigo-950/30 flex items-start gap-2.5 shrink-0">
                        <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" aria-hidden="true" />
                        <div className="text-xs min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-indigo-900 dark:text-indigo-200">
                              AI hodnocení: {activeTriage.category}
                            </span>
                            <span className="rounded bg-white/80 dark:bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                              {activeTriage.priority === 'high'
                                ? 'Důležité'
                                : activeTriage.priority === 'low'
                                ? 'Nízká priorita'
                                : 'Běžné'}
                            </span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 mt-0.5">{activeTriage.summary}</p>
                          {activeTriage.suggestedAction && (
                            <p className="text-indigo-700 dark:text-indigo-300 font-medium mt-0.5">
                              Doporučená akce: {activeTriage.suggestedAction}
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Header */}
                    <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
                      <h2 className="text-lg font-semibold leading-snug">{activeMessage.subject}</h2>
                      <div className="mt-1.5 space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                        <p>
                          <strong className="text-slate-900 dark:text-slate-200">Od:</strong>{' '}
                          {activeMessage.from} {activeMessage.fromAddress && `<${activeMessage.fromAddress}>`}
                        </p>
                        {activeMessage.to.length > 0 && (
                          <p>
                            <strong className="text-slate-900 dark:text-slate-200">Komu:</strong>{' '}
                            {activeMessage.to.join(', ')}
                          </p>
                        )}
                        {activeMessage.cc.length > 0 && (
                          <p>
                            <strong className="text-slate-900 dark:text-slate-200">Kopie:</strong>{' '}
                            {activeMessage.cc.join(', ')}
                          </p>
                        )}
                        <p>
                          <strong className="text-slate-900 dark:text-slate-200">Datum:</strong>{' '}
                          {activeMessage.date ? new Date(activeMessage.date).toLocaleString('cs-CZ') : '—'}
                        </p>
                      </div>

                      {activeMessage.attachments.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {activeMessage.attachments.map((att) => (
                            <div
                              key={att.index}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1 text-xs"
                            >
                              <Paperclip className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                              <span className="max-w-[180px] truncate font-medium">{att.filename}</span>
                              <span className="text-slate-400">({formatBytes(att.size)})</span>
                              <button
                                type="button"
                                onClick={() => openSaveToNasDialog(att)}
                                className="inline-flex items-center gap-1 ml-1 rounded bg-blue-600 hover:bg-blue-700 text-white px-2 py-0.5 text-[11px] font-medium cursor-pointer"
                                title="Uložit přílohu přímo do NAS úložiště"
                              >
                                <HardDrive className="h-3 w-3" aria-hidden="true" />
                                Na NAS
                              </button>
                              <a
                                href={`${API_URL}/mail/accounts/${selectedAccountId}/messages/${activeMessage.uid}/attachments/${att.index}?folder=${encodeURIComponent(activeFolder)}`}
                                className="p-1 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                                title="Stáhnout do počítače"
                              >
                                <Download className="h-3 w-3" aria-hidden="true" />
                              </a>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Body */}
                    <div className="flex-1 min-h-0 overflow-auto bg-white">
                      {viewMode === 'html' && activeMessage.html ? (
                        <iframe
                          title="Obsah e-mailu"
                          sandbox=""
                          srcDoc={activeMessage.html}
                          className="w-full h-full min-h-[280px] border-0 bg-white"
                        />
                      ) : (
                        <pre className="p-5 text-sm text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
                          {activeMessage.text || '(prázdná zpráva)'}
                        </pre>
                      )}
                    </div>
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      {/* Rich Text Composer Dialog */}
      <dialog
        ref={composerDialogRef}
        className="m-auto w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <form onSubmit={handleSendMail} className="flex flex-col max-h-[90vh]">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
            <h2 className="font-semibold text-sm">
              {composerMode === 'new' && 'Nová zpráva'}
              {composerMode === 'reply' && 'Odpovědět na zprávu'}
              {composerMode === 'replyAll' && 'Odpovědět všem'}
              {composerMode === 'forward' && 'Přeposlat zprávu'}
            </h2>
            <button
              type="button"
              onClick={() => composerDialogRef.current?.close()}
              className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Zavřít"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="px-5 py-3 space-y-2 text-sm border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <label className="w-16 text-xs text-slate-500">Komu:</label>
              <input
                required
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="prijemce@domena.cz"
                className="flex-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowCc((v) => !v)}
                className="text-xs text-blue-600 hover:underline cursor-pointer"
              >
                Kopie
              </button>
              <button
                type="button"
                onClick={() => setShowBcc((v) => !v)}
                className="text-xs text-blue-600 hover:underline cursor-pointer"
              >
                Skrytá
              </button>
            </div>

            {showCc && (
              <div className="flex items-center gap-2">
                <label className="w-16 text-xs text-slate-500">Kopie:</label>
                <input
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  className="flex-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm"
                />
              </div>
            )}

            {showBcc && (
              <div className="flex items-center gap-2">
                <label className="w-16 text-xs text-slate-500">Skrytá:</label>
                <input
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                  className="flex-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm"
                />
              </div>
            )}

            <div className="flex items-center gap-2">
              <label className="w-16 text-xs text-slate-500">Předmět:</label>
              <input
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="flex-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm font-medium"
              />
            </div>
          </div>

          {/* Formatting Toolbar */}
          <div className="px-4 py-1.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1 bg-slate-50/70 dark:bg-slate-950/30">
            <button type="button" onClick={() => execFormat('bold')} title="Tučně" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
              <Bold className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => execFormat('italic')} title="Kurzíva" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
              <Italic className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => execFormat('underline')} title="Podtrženo" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
              <Underline className="h-4 w-4" />
            </button>
            <span className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-1" />
            <button type="button" onClick={() => execFormat('insertUnorderedList')} title="Odrážky" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
              <List className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => execFormat('insertOrderedList')} title="Číslovaný seznam" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
              <ListOrdered className="h-4 w-4" />
            </button>
            <button type="button" onClick={handleInsertLink} title="Vložit odkaz" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
              <Link2 className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => execFormat('removeFormat')} title="Zrušit formátování" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
              <RemoveFormatting className="h-4 w-4" />
            </button>
            <span className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-1" />
            <button
              type="button"
              onClick={() => attachInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Paperclip className="h-3.5 w-3.5" />
              Přiložit soubor
            </button>
            <input
              ref={attachInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => handleAttachFiles(e.target.files)}
            />
          </div>

          {/* Rich Text Editable Area */}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            className="flex-1 min-h-[260px] max-h-[45vh] overflow-y-auto px-5 py-4 text-sm leading-relaxed focus:outline-none bg-white dark:bg-slate-900"
          />

          {attachments.length > 0 && (
            <div className="px-5 py-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
              {attachments.map((att, idx) => (
                <span
                  key={`${att.filename}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs"
                >
                  <Paperclip className="h-3 w-3" />
                  <span>{att.filename}</span>
                  <span className="text-slate-400">({formatBytes(att.size)})</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-red-500 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50 dark:bg-slate-950/60">
            <button
              type="button"
              onClick={() => composerDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-sm cursor-pointer"
            >
              Zahodit
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-1.5 text-sm font-medium cursor-pointer"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Odeslat e-mail
            </button>
          </div>
        </form>
      </dialog>

      {/* Save Attachment to NAS Dialog */}
      <dialog
        ref={saveNasDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <h2 className="text-lg font-semibold mb-2">Uložit přílohu na NAS</h2>
        <p className="text-xs text-slate-500 mb-4 truncate">
          Soubor: <strong>{pendingNasAtt?.filename}</strong>
        </p>
        <form onSubmit={handleConfirmSaveToNas} className="space-y-4 text-sm">
          <div>
            <label htmlFor="nasTargetFolder" className="block font-medium mb-1">
              Cílová složka v úložišti
            </label>
            <select
              id="nasTargetFolder"
              value={targetNasFolderId}
              onChange={(e) => setTargetNasFolderId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            >
              <option value="">Kořenová složka úložiště</option>
              {nasFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                  {f.orderRef ? ` (${f.orderRef})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => saveNasDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 font-medium cursor-pointer"
            >
              <HardDrive className="h-4 w-4" aria-hidden="true" />
              Uložit na NAS
            </button>
          </div>
        </form>
      </dialog>

      {/* Accounts Management Dialog */}
      <dialog
        ref={accountsDialogRef}
        className="m-auto w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Správa IMAP/SMTP účtů</h2>
          <button
            type="button"
            onClick={() => accountsDialogRef.current?.close()}
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {accounts.length > 0 && (
          <div className="mb-5 space-y-2">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{acc.label}</p>
                  <p className="text-slate-500">
                    {acc.emailAddress} · IMAP {acc.imapHost}:{acc.imapPort} · SMTP {acc.smtpHost}:{acc.smtpPort}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTestAccount(acc.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <PlugZap className="h-3.5 w-3.5 text-blue-600" />
                    Test
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteAccount(acc.id)}
                    className="p-1.5 rounded-md text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAddAccount} className="space-y-3 text-sm pt-4 border-t border-slate-200 dark:border-slate-800">
          <h3 className="font-semibold">Přidat novou schránku</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder="Název (např. Servis)"
              value={accForm.label}
              onChange={(e) => setAccForm({ ...accForm, label: e.target.value })}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
            <input
              required
              type="email"
              placeholder="E-mail (servis@firma.cz)"
              value={accForm.emailAddress}
              onChange={(e) =>
                setAccForm({ ...accForm, emailAddress: e.target.value, username: accForm.username || e.target.value })
              }
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <input
              required
              placeholder="IMAP server"
              value={accForm.imapHost}
              onChange={(e) => setAccForm({ ...accForm, imapHost: e.target.value })}
              className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
            <input
              required
              type="number"
              value={accForm.imapPort}
              onChange={(e) => setAccForm({ ...accForm, imapPort: Number(e.target.value) })}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <input
              required
              placeholder="SMTP server"
              value={accForm.smtpHost}
              onChange={(e) => setAccForm({ ...accForm, smtpHost: e.target.value })}
              className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
            <input
              required
              type="number"
              value={accForm.smtpPort}
              onChange={(e) => setAccForm({ ...accForm, smtpPort: Number(e.target.value) })}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder="Uživatelské jméno"
              value={accForm.username}
              onChange={(e) => setAccForm({ ...accForm, username: e.target.value })}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
            <input
              required
              type="password"
              placeholder="Heslo / aplikační heslo"
              value={accForm.password}
              onChange={(e) => setAccForm({ ...accForm, password: e.target.value })}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={accForm.isShared}
                onChange={(e) => setAccForm({ ...accForm, isShared: e.target.checked })}
              />
              <span>Sdílená firemní schránka</span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 font-medium cursor-pointer"
            >
              Uložit účet
            </button>
          </div>
        </form>
      </dialog>
    </AppShell>
  );
}
