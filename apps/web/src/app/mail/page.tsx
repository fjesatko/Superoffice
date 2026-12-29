'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type {
  AuthUser,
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
import { useI18n } from '@/lib/i18n';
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

const AVATAR_PALETTE = [
  'bg-blue-600 text-white',
  'bg-indigo-600 text-white',
  'bg-violet-600 text-white',
  'bg-emerald-600 text-white',
  'bg-teal-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-sky-600 text-white',
];

function getAvatarProps(nameOrEmail: string): { initials: string; cls: string } {
  const clean = (nameOrEmail || '?').replace(/["'<>]/g, '').trim();
  const parts = clean.split(/[\s.@_-]+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase() || '?';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  }
  return {
    initials,
    cls: AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length],
  };
}

function formatSmartDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return 'Včera';
  }
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' });
  }
  return d.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });
}

export default function MailPage() {
  const { t } = useI18n();
  const [accounts, setAccounts] = useState<MailAccountItem[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [folders, setFolders] = useState<MailFolderItem[]>([]);
  const [activeFolder, setActiveFolder] = useState('INBOX');
  const [messages, setMessages] = useState<MailMessageWithTriage[]>([]);
  const [activeMessage, setActiveMessage] = useState<MailMessageDetail | null>(null);
  const [mobileView, setMobileView] = useState<'folders' | 'list' | 'message'>('list');
  const [isDesktop, setIsDesktop] = useState(true);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [groupConversations, setGroupConversations] = useState(true);
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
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
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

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
      if (Number.isFinite(savedW) && savedW >= 180 && savedW <= 5000) setListWidth(savedW);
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
        const maxW = Math.max(180, Math.floor(rect.width - 60));
        const nextW = Math.round(Math.min(maxW, Math.max(180, e.clientX - rect.left)));
        setListWidth(nextW);
        try {
          localStorage.setItem('superoffice.mail.listWidth', String(nextW));
        } catch {
          // ignore
        }
      } else if (layout === 'horizontal') {
        const pct = Math.round(Math.min(88, Math.max(12, ((e.clientY - rect.top) / rect.height) * 100)));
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
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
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
  const nasAttachDialogRef = useRef<HTMLDialogElement>(null);
  const [nasBrowseStack, setNasBrowseStack] = useState<Array<{ id: string; name: string }>>([]);
  const [nasBrowseFolders, setNasBrowseFolders] = useState<FolderItem[]>([]);
  const [nasBrowseFiles, setNasBrowseFiles] = useState<FileItem[]>([]);
  const [nasBrowseQuery, setNasBrowseQuery] = useState('');
  const [nasAttachBusyId, setNasAttachBusyId] = useState<string | null>(null);
  const [nasBrowseLoading, setNasBrowseLoading] = useState(false);

  // Auto-reply rules state
  const autoReplyDialogRef = useRef<HTMLDialogElement>(null);
  interface AutoReplyRuleItem {
    id: string;
    name: string;
    enabled: boolean;
    keywords: string;
    matchField: 'any' | 'subject' | 'body' | 'from';
    categories: string;
    replySubject: string;
    replyBody: string;
  }
  interface AutoReplyLogItem {
    id: string;
    senderEmail: string;
    originalSubject: string | null;
    sentAt: string;
  }
  const [autoRules, setAutoRules] = useState<AutoReplyRuleItem[]>([]);
  const [autoLog, setAutoLog] = useState<AutoReplyLogItem[]>([]);
  const [autoRuleBusy, setAutoRuleBusy] = useState(false);
  const [autoRuleMsg, setAutoRuleMsg] = useState<string | null>(null);
  const [ruleForm, setRuleForm] = useState({
    name: '',
    keywords: '',
    matchField: 'any' as 'any' | 'subject' | 'body' | 'from',
    categories: '',
    replySubject: 'Potvrzení přijetí: {{subject}}',
    replyBody: 'Dobrý den,\n\npotvrzujeme přijetí Vašeho e-mailu „{{subject}}“ ze dne {{date}}.\n\nS pozdravem',
  });

  async function loadAutoReplies(accountId: string) {
    try {
      const res = await apiFetch<{ rules: AutoReplyRuleItem[]; log: AutoReplyLogItem[] }>(
        `/mail/accounts/${accountId}/auto-replies`
      );
      setAutoRules(res.rules);
      setAutoLog(res.log);
    } catch {
      setAutoRules([]);
      setAutoLog([]);
    }
  }

  function openAutoRepliesDialog() {
    if (!selectedAccountId) return;
    setAutoRuleMsg(null);
    autoReplyDialogRef.current?.showModal();
    loadAutoReplies(selectedAccountId).catch(() => undefined);
  }

  function applyRulePreset(kind: 'invoice' | 'order' | 'business') {
    if (kind === 'invoice') {
      setRuleForm({
        name: 'Faktura',
        keywords: 'faktura, invoice, daňový doklad, danovy doklad, výzva k platbě',
        matchField: 'any',
        categories: 'faktura,invoice',
        replySubject: 'Potvrzení přijetí faktury: {{subject}}',
        replyBody: 'Dobrý den,\n\npotvrzujeme přijetí Vaší faktury „{{subject}}“ ze dne {{date}}. Zprávu jsme předali ke zpracování.\n\nS pozdravem',
      });
    } else if (kind === 'order') {
      setRuleForm({
        name: 'Objednávka',
        keywords: 'objednávka, objednavka, order, poptávka, poptavka',
        matchField: 'any',
        categories: 'objednavka,order',
        replySubject: 'Potvrzení přijetí objednávky: {{subject}}',
        replyBody: 'Dobrý den,\n\nděkujeme, potvrzujeme přijetí Vaší objednávky „{{subject}}“ ze dne {{date}}. Brzy se Vám ozveme.\n\nS pozdravem',
      });
    } else {
      setRuleForm({
        name: 'Obchodní e-mail',
        keywords: 'nabídka, nabidka, spolupráce, spoluprace, smlouva, obchodní, obchodni, quote',
        matchField: 'any',
        categories: 'obchod,business',
        replySubject: 'Potvrzení přijetí zprávy: {{subject}}',
        replyBody: 'Dobrý den,\n\npotvrzujeme přijetí Vašeho obchodního e-mailu „{{subject}}“ ze dne {{date}}. Odpovíme v nejbližším možném termínu.\n\nS pozdravem',
      });
    }
  }

  async function handleCreateAutoRule(e: FormEvent) {
    e.preventDefault();
    if (!selectedAccountId) return;
    setAutoRuleBusy(true);
    setAutoRuleMsg(null);
    try {
      const res = await apiFetch<{ rule: AutoReplyRuleItem }>(
        `/mail/accounts/${selectedAccountId}/auto-replies`,
        { method: 'POST', body: JSON.stringify(ruleForm) }
      );
      setAutoRules((prev) => [res.rule, ...prev]);
      setRuleForm({
        name: '',
        keywords: '',
        matchField: 'any',
        categories: '',
        replySubject: 'Potvrzení přijetí: {{subject}}',
        replyBody: 'Dobrý den,\n\npotvrzujeme přijetí Vašeho e-mailu „{{subject}}“ ze dne {{date}}.\n\nS pozdravem',
      });
      setAutoRuleMsg('Pravidlo bylo přidáno.');
    } catch (err) {
      setAutoRuleMsg(err instanceof Error ? err.message : 'Uložení pravidla selhalo.');
    } finally {
      setAutoRuleBusy(false);
    }
  }

  async function handleToggleAutoRule(rule: AutoReplyRuleItem) {
    if (!selectedAccountId) return;
    await apiFetch(`/mail/accounts/${selectedAccountId}/auto-replies/${rule.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: !rule.enabled }),
    }).catch(() => undefined);
    setAutoRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r)));
  }

  async function handleDeleteAutoRule(ruleId: string) {
    if (!selectedAccountId) return;
    await apiFetch(`/mail/accounts/${selectedAccountId}/auto-replies/${ruleId}`, {
      method: 'DELETE',
    }).catch(() => undefined);
    setAutoRules((prev) => prev.filter((r) => r.id !== ruleId));
  }

  async function handleRunAutoRepliesNow() {
    if (!selectedAccountId) return;
    setAutoRuleBusy(true);
    setAutoRuleMsg(null);
    try {
      const res = await apiFetch<{ checked: number; sent: number }>(
        `/mail/accounts/${selectedAccountId}/auto-replies/run`,
        { method: 'POST' }
      );
      setAutoRuleMsg(`Zkontrolováno: ${res.checked}, odesláno potvrzení: ${res.sent}`);
      await loadAutoReplies(selectedAccountId);
    } catch (err) {
      setAutoRuleMsg(err instanceof Error ? err.message : 'Kontrola pošty selhala.');
    } finally {
      setAutoRuleBusy(false);
    }
  }

  async function loadNasBrowser(parentId: string | null, query: string) {
    setNasBrowseLoading(true);
    try {
      const trimmed = query.trim();
      if (trimmed) {
        const res = await apiFetch<{ files: FileItem[] }>(`/files?q=${encodeURIComponent(trimmed)}`);
        setNasBrowseFolders([]);
        setNasBrowseFiles(res.files);
      } else {
        const [fRes, fileRes] = await Promise.all([
          apiFetch<{ folders: FolderItem[] }>(parentId ? `/folders?parentId=${encodeURIComponent(parentId)}` : '/folders'),
          apiFetch<{ files: FileItem[] }>(parentId ? `/files?folderId=${encodeURIComponent(parentId)}` : '/files'),
        ]);
        setNasBrowseFolders(fRes.folders);
        setNasBrowseFiles(fileRes.files);
      }
    } catch {
      setNasBrowseFolders([]);
      setNasBrowseFiles([]);
    } finally {
      setNasBrowseLoading(false);
    }
  }

  function openNasAttachmentPicker() {
    setNasBrowseStack([]);
    setNasBrowseQuery('');
    nasAttachDialogRef.current?.showModal();
    loadNasBrowser(null, '').catch(() => undefined);
  }

  async function handleAttachFromNas(file: FileItem) {
    setNasAttachBusyId(file.id);
    try {
      const res = await fetch(`${API_URL}/files/${file.id}/download`, { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      setAttachments((prev) => [
        ...prev,
        {
          filename: file.name,
          contentType: file.mimeType || 'application/octet-stream',
          size: file.sizeBytes || bytes.byteLength,
          contentBase64: btoa(binary),
        },
      ]);
      nasAttachDialogRef.current?.close();
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Soubor z NAS se nepodařilo přiložit.' });
    } finally {
      setNasAttachBusyId(null);
    }
  }

  // New account form
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [sigDrafts, setSigDrafts] = useState<Record<string, string>>({});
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
    signature: '',
  });

  useEffect(() => {
    apiFetch<{ user: AuthUser }>('/auth/me').then((r) => setCurrentUser(r.user)).catch(() => undefined);
  }, []);

  const DEFAULT_SIGNATURE_TEMPLATE = 'S pozdravem,\n{{name}}\n{{email}}';

  function resolveSignatureHtml(account?: MailAccountItem | null): string {
    const raw = (account?.signature ?? '').trim();
    if (!raw) return '';
    const filled = raw
      .replace(/^[ \t]*\{\{\s*role\s*\}\}[ \t]*\r?\n?/gim, '')
      .replace(/\{\{\s*role\s*\}\}/gi, '')
      .replace(/\{\{\s*name\s*\}\}/gi, currentUser?.fullName ?? '')
      .replace(/\{\{\s*email\s*\}\}/gi, currentUser?.email ?? account?.emailAddress ?? '')
      .trim();
    if (!filled) return '';
    const safeLines = escapeHtml(filled).replace(/\n/g, '<br/>');
    return `<p><br></p><div style="color:#475569;font-size:13px;border-top:1px solid #e2e8f0;padding-top:8px;margin-top:8px">${safeLines}</div>`;
  }

  async function handleSaveSignature(accountId: string) {
    setBusy(true);
    setStatus(null);
    try {
      const signature = sigDrafts[accountId] ?? '';
      await apiFetch(`/mail/accounts/${accountId}/signature`, {
        method: 'PATCH',
        body: JSON.stringify({ signature }),
      });
      setAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, signature } : a)));
      setStatus({ kind: 'ok', text: 'Podpis e-mailu byl uložen.' });
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : 'Uložení podpisu selhalo.' });
    } finally {
      setBusy(false);
    }
  }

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

  const threadRows = useMemo(() => {
    if (!groupConversations) {
      return filteredMessages.map((msg) => ({
        key: `msg-${msg.uid}`,
        latest: msg,
        items: [msg],
      }));
    }
    const groups = new Map<string, MailMessageWithTriage[]>();
    for (const msg of filteredMessages) {
      const normalized = (msg.subject || '(bez předmětu)')
        .replace(/^\s*((re|fwd?|aw|odp|sv)\s*:\s*)+/gi, '')
        .trim()
        .toLowerCase();
      const key = normalized || `uid-${msg.uid}`;
      const list = groups.get(key) ?? [];
      list.push(msg);
      groups.set(key, list);
    }
    return Array.from(groups.entries()).map(([key, items]) => {
      const sorted = [...items].sort((a, b) => {
        const ta = a.date ? new Date(a.date).getTime() : 0;
        const tb = b.date ? new Date(b.date).getTime() : 0;
        return tb - ta;
      });
      return { key, latest: sorted[0], items: sorted };
    });
  }, [filteredMessages, groupConversations]);

  const loadAccounts = useCallback(async () => {
    const res = await apiFetch<{ accounts: MailAccountItem[] }>('/mail/accounts');
    setAccounts(res.accounts);
    const nextDrafts: Record<string, string> = {};
    for (const a of res.accounts) nextDrafts[a.id] = a.signature ?? '';
    setSigDrafts(nextDrafts);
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
        setMobileView('message');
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
      setMobileView('message');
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

    const sigHtml = resolveSignatureHtml(selectedAccount);

    if (mode === 'new' || !source) {
      setTo('');
      setCc('');
      setShowCc(false);
      setSubject('');
      setInReplyTo(undefined);
      setReferences([]);
      composerDialogRef.current?.showModal();
      setTimeout(() => {
        if (editorRef.current) editorRef.current.innerHTML = `<p><br></p>${sigHtml}`;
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
      const sanitizeHtmlForEditor = (raw: string) =>
        raw
          .replace(/<\s*(script|iframe|object|embed|style|form|meta|link|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
          .replace(/<\s*(script|iframe|object|embed|style|form|meta|link|base)[^>]*\/?>/gi, '')
          .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
          .replace(/(href|src)\s*=\s*(['"])\s*(javascript:|data:\s*text\/html)[\s\S]*?\2/gi, '$1=$2#$2');
      const safeQuotedBody = sanitizeHtmlForEditor(quotedBody);
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = `<p><br></p>${sigHtml}<blockquote style="border-left:3px solid #cbd5e1;margin:12px 0;padding-left:12px;color:#475569"><p style="font-size:12px;margin:0 0 6px">${quotedMeta}</p>${safeQuotedBody}</blockquote>`;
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
      const sanitizeHtmlForEditor = (raw: string) =>
        raw
          .replace(/<\s*(script|iframe|object|embed|style|form|meta|link|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
          .replace(/<\s*(script|iframe|object|embed|style|form|meta|link|base)[^>]*\/?>/gi, '')
          .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
          .replace(/(href|src)\s*=\s*(['"])\s*(javascript:|data:\s*text\/html)[\s\S]*?\2/gi, '$1=$2#$2');
      const safeQuotedBody = sanitizeHtmlForEditor(quotedBody);
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = `<p><br></p><div style="border-top:1px solid #cbd5e1;margin-top:12px;padding-top:8px;color:#475569"><p style="font-size:12px;margin:0 0 6px"><strong>---------- Přeposlaná zpráva ----------</strong><br/>Od: ${escapeHtml(source.from)} &lt;${escapeHtml(source.fromAddress)}&gt;<br/>Předmět: ${escapeHtml(source.subject)}</p>${safeQuotedBody}</div>`;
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
        signature: '',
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
      {/* Top toolbar (desktop only; mobile uses iOS Mail bars inside panes) */}
      <header className="hidden lg:flex flex-wrap items-center justify-between gap-3 mb-3">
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

          {selectedAccount && (
            <button
              type="button"
              onClick={openAutoRepliesDialog}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-3 py-1.5 text-xs font-medium hover:bg-emerald-100 dark:hover:bg-emerald-950 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Automatické odpovědi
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
        /* Modern 3-pane Pro Mail Client (desktop) / iOS Mail Stack (mobile) */
        <div className="relative flex flex-col lg:flex-row rounded-xl lg:rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden h-[calc(100dvh-136px-env(safe-area-inset-bottom))] lg:h-[calc(100vh-118px)] min-h-[420px] lg:min-h-[580px]">
          {/* Pane 1: Compose, Account & Folders */}
          <aside className={`${mobileView === 'folders' ? 'flex flex-1 w-full' : 'hidden'} lg:flex lg:flex-none lg:w-60 shrink-0 lg:border-r border-slate-200/80 dark:border-slate-800 p-3.5 bg-slate-50/90 dark:bg-slate-950/60 flex-col gap-4 overflow-y-auto`}>
            {/* iOS Mail Folders Header */}
            <div className="lg:hidden flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
              <h1 className="text-xl font-bold tracking-tight">Schránky</h1>
              <button
                type="button"
                onClick={() => setMobileView('list')}
                className="text-sm font-semibold text-blue-600 dark:text-blue-400 cursor-pointer"
              >
                Hotovo
              </button>
            </div>
            {selectedAccount && (
              <button
                type="button"
                onClick={() => openComposer('new')}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-all cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('mail.new')}
              </button>
            )}

            <div>
              <label htmlFor="accSelect" className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5 px-1.5">
                {t('mail.activeAccount')}
              </label>
              <select
                id="accSelect"
                value={selectedAccountId ?? ''}
                onChange={(e) => {
                  setSelectedAccountId(e.target.value);
                  setActiveFolder('INBOX');
                }}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5 px-1.5">
                {t('mail.folders')}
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
                        onClick={() => {
                          setActiveFolder(f.path);
                          setMobileView('list');
                        }}
                        className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 lg:py-2 text-sm lg:text-xs font-medium transition-all cursor-pointer ${
                          active
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800/80'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} aria-hidden="true" />
                          <span className="truncate">{f.name}</span>
                        </span>
                        {f.unseen > 0 && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] leading-none font-bold ${
                              active
                                ? 'bg-white/25 text-white'
                                : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                            }`}
                          >
                            {f.unseen}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <button
              type="button"
              onClick={() => accountsDialogRef.current?.showModal()}
              className="mt-auto w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('mail.manageAccounts')} ({accounts.length})
            </button>
          </aside>

          {/* Content wrapper switching between vertical / horizontal / list */}
          <div
            ref={splitContainerRef}
            className={`flex-1 min-w-0 min-h-0 flex ${
              layout === 'horizontal' ? 'flex-col' : 'flex-col lg:flex-row'
            } ${isDraggingSplit ? 'select-none' : ''}`}
          >
            {/* Pane 2: Message List */}
            {!(isDesktop && layout === 'list' && activeMessage) && (
              <section
                style={
                  isDesktop && layout === 'vertical'
                    ? { width: `${listWidth}px`, maxWidth: 'calc(100% - 60px)' }
                    : isDesktop && layout === 'horizontal'
                    ? { height: `${listHeightPct}%` }
                    : undefined
                }
                className={`${mobileView === 'list' ? 'flex flex-1 w-full' : 'hidden'} lg:flex flex-col min-h-0 min-w-0 ${
                  layout === 'list' ? 'lg:flex-1' : 'lg:flex-none lg:shrink-0 lg:w-auto'
                }`}
              >
                {/* iOS Mail Navigation Bar (mobile only) */}
                <div className="lg:hidden flex items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMobileView('folders')}
                    className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 dark:text-blue-400 cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Schránky
                  </button>
                  <span className="font-semibold text-sm truncate">
                    {folders.find((f) => f.path === activeFolder)?.name ??
                      (activeFolder === 'INBOX' ? 'Doručená pošta' : activeFolder)}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {selectedAccount && (
                      <button
                        type="button"
                        disabled={aiBusy || busy}
                        onClick={runAiTriage}
                        title="Roztřídit AI"
                        className="p-1.5 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 cursor-pointer"
                      >
                        <Sparkles className={`h-4 w-4 ${aiBusy ? 'animate-pulse' : ''}`} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => accountsDialogRef.current?.showModal()}
                      title="Účty"
                      className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Settings2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="search"
                        placeholder="Hledat v seznamu…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-2.5 py-2 lg:py-1.5 text-sm lg:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => selectedAccountId && loadMessages(selectedAccountId, activeFolder, filter)}
                      className="p-2 lg:p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="Obnovit"
                    >
                      <RefreshCw className={`h-4 w-4 lg:h-3.5 lg:w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 overflow-x-auto pb-0.5">
                    <div className="flex items-center gap-1 shrink-0">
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
                    <button
                      type="button"
                      onClick={() => setGroupConversations((v) => !v)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border cursor-pointer transition-colors ${
                        groupConversations
                          ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Seskupovat zprávy se stejným předmětem do konverzací"
                    >
                      Konverzace
                    </button>
                  </div>
                </div>

                {/* Column header row (desktop only) */}
                <div className="hidden lg:grid grid-cols-[minmax(110px,30%)_1fr_auto] items-center gap-2 px-3.5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">
                  <span className="pl-5">Odesílatel</span>
                  <span>Předmět</span>
                  <span>Datum</span>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                  {threadRows.length === 0 ? (
                    <div className="p-10 text-center">
                      <Inbox className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" aria-hidden="true" />
                      <p className="text-xs font-medium text-slate-500">
                        {busy ? 'Načítám zprávy…' : 'Žádné zprávy v této složce.'}
                      </p>
                    </div>
                  ) : (
                    threadRows.map((thread, rowIdx) => {
                      const msg = thread.latest;
                      const selected = activeMessage?.uid === msg.uid;
                      const hasUnread = thread.items.some((i) => !i.seen);
                      const isExpanded = Boolean(expandedThreads[thread.key]);
                      const hasMultiple = groupConversations && thread.items.length > 1;
                      const isEven = rowIdx % 2 === 1;
                      return (
                        <div key={thread.key}>
                          <div
                            onClick={() => openMessage(msg)}
                            onDoubleClick={() => openReplyForMessage(msg)}
                            title="Dvojklikem otevřeš okno pro odpověď"
                            className={`group flex flex-col gap-1 px-3.5 py-3 lg:py-0 lg:grid lg:grid-cols-[minmax(110px,30%)_1fr_auto] lg:items-center lg:gap-2 cursor-pointer transition-colors border-l-[3px] ${
                              density === 'compact' ? 'lg:py-2' : 'lg:py-2.5'
                            } ${
                              selected
                                ? 'bg-blue-50/90 dark:bg-blue-950/50 border-l-blue-600'
                                : isEven
                                ? 'bg-slate-50/80 dark:bg-slate-800/35 border-l-transparent hover:bg-blue-50/40 dark:hover:bg-slate-800/60'
                                : 'bg-white dark:bg-slate-900 border-l-transparent hover:bg-blue-50/40 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            {/* Mobile iOS Mail 2-line row */}
                            <div className="flex lg:hidden items-start gap-2.5 min-w-0">
                              <div className="pt-1.5 shrink-0 w-2.5 flex justify-center">
                                {hasUnread && (
                                  <span className="h-2.5 w-2.5 rounded-full bg-blue-600" aria-label="Nepřečteno" />
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span
                                    className={`text-[15px] leading-snug truncate ${
                                      hasUnread
                                        ? 'font-bold text-slate-950 dark:text-white'
                                        : 'font-semibold text-slate-800 dark:text-slate-200'
                                    }`}
                                  >
                                    {msg.from}
                                  </span>
                                  <span
                                    className={`text-xs whitespace-nowrap tabular-nums shrink-0 ${
                                      hasUnread
                                        ? 'font-semibold text-blue-600 dark:text-blue-400'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {formatSmartDate(msg.date)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                  <span
                                    className={`text-sm truncate flex-1 ${
                                      hasUnread
                                        ? 'font-medium text-slate-800 dark:text-slate-100'
                                        : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {msg.subject}
                                  </span>
                                  {hasMultiple && (
                                    <span className="shrink-0 rounded-full bg-slate-200/90 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-1.5 py-0.5 text-[10px] font-bold leading-none">
                                      {thread.items.length}
                                    </span>
                                  )}
                                  {msg.triage?.priority === 'high' && (
                                    <span className="shrink-0 rounded-full bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300 px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none">
                                      !
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => toggleFlag(msg, e)}
                                    className={`shrink-0 p-0.5 rounded cursor-pointer ${
                                      msg.flagged ? 'text-amber-500' : 'text-slate-300 dark:text-slate-600'
                                    }`}
                                    aria-label={msg.flagged ? 'Odebrat hvězdičku' : 'Označit hvězdičkou'}
                                  >
                                    <Star
                                      className={`h-4 w-4 ${msg.flagged ? 'fill-amber-400 text-amber-500' : ''}`}
                                      aria-hidden="true"
                                    />
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Desktop Column 1: Star + unread dot + Sender */}
                            <div className="hidden lg:flex items-center gap-1.5 min-w-0">
                              <button
                                type="button"
                                onClick={(e) => toggleFlag(msg, e)}
                                className={`shrink-0 p-0.5 rounded cursor-pointer ${
                                  msg.flagged
                                    ? 'text-amber-500'
                                    : 'text-slate-300 dark:text-slate-600 hover:text-amber-500'
                                }`}
                                title={msg.flagged ? 'Odebrat hvězdičku' : 'Označit hvězdičkou'}
                              >
                                <Star
                                  className={`h-3.5 w-3.5 ${msg.flagged ? 'fill-amber-400 text-amber-500' : ''}`}
                                  aria-hidden="true"
                                />
                              </button>
                              {hasUnread && (
                                <span className="h-2 w-2 rounded-full bg-blue-600 shrink-0" aria-label="Nepřečteno" />
                              )}
                              <span
                                className={`text-xs truncate ${
                                  hasUnread
                                    ? 'font-bold text-slate-950 dark:text-white'
                                    : 'font-medium text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {msg.from}
                              </span>
                            </div>

                            {/* Desktop Column 2: Subject + conversation count + AI badge */}
                            <div className="hidden lg:flex items-center gap-1.5 min-w-0">
                              <span
                                className={`text-xs truncate ${
                                  hasUnread
                                    ? 'font-semibold text-slate-900 dark:text-slate-100'
                                    : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {msg.subject}
                              </span>
                              {hasMultiple && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedThreads((prev) => ({
                                      ...prev,
                                      [thread.key]: !prev[thread.key],
                                    }));
                                  }}
                                  className="shrink-0 rounded-full bg-slate-200/90 dark:bg-slate-700 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-slate-700 dark:text-slate-200 px-1.5 py-0.5 text-[10px] font-bold leading-none cursor-pointer"
                                  title="Rozbalit / sbalit konverzaci"
                                >
                                  {thread.items.length}
                                </button>
                              )}
                              {msg.triage?.priority === 'high' && (
                                <span className="shrink-0 rounded-full bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300 px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none">
                                  !
                                </span>
                              )}
                            </div>

                            {/* Desktop Column 3: Date */}
                            <span
                              className={`hidden lg:inline text-[11px] whitespace-nowrap tabular-nums ${
                                hasUnread
                                  ? 'font-semibold text-blue-600 dark:text-blue-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {formatSmartDate(msg.date)}
                            </span>
                          </div>

                          {/* Expanded conversation items */}
                          {hasMultiple && isExpanded && (
                            <div className="bg-slate-100/60 dark:bg-slate-950/60 border-t border-slate-200/70 dark:border-slate-800 divide-y divide-slate-200/50 dark:divide-slate-800/60">
                              {thread.items.map((sub) => {
                                const subSelected = activeMessage?.uid === sub.uid;
                                return (
                                  <div
                                    key={sub.uid}
                                    onClick={() => openMessage(sub)}
                                    className={`grid grid-cols-[minmax(110px,30%)_1fr_auto] items-center gap-2 pl-9 pr-3.5 py-1.5 text-[11px] cursor-pointer ${
                                      subSelected
                                        ? 'bg-blue-100/70 dark:bg-blue-950/60 font-semibold'
                                        : 'hover:bg-slate-200/50 dark:hover:bg-slate-800/50'
                                    }`}
                                  >
                                    <span className="truncate text-slate-700 dark:text-slate-300">{sub.from}</span>
                                    <span className="truncate text-slate-500">{sub.subject}</span>
                                    <span className="text-[10px] text-slate-400 whitespace-nowrap tabular-nums">
                                      {formatSmartDate(sub.date)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            )}

            {/* Draggable Splitter Handle (desktop only) */}
            {layout !== 'list' && (
              <div
                role="separator"
                aria-orientation={layout === 'vertical' ? 'vertical' : 'horizontal'}
                aria-label="Změnit velikost seznamu zpráv"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setIsDraggingSplit(true);
                }}
                className={`hidden lg:flex shrink-0 items-center justify-center transition-colors select-none touch-none ${
                  layout === 'vertical'
                    ? 'w-2 cursor-col-resize bg-slate-200/80 dark:bg-slate-800 hover:bg-blue-500/70'
                    : 'h-2 cursor-row-resize bg-slate-200/80 dark:bg-slate-800 hover:bg-blue-500/70'
                } ${isDraggingSplit ? 'bg-blue-600' : ''}`}
                title="Tažením změň šířku / výšku panelu"
              />
            )}

            {/* Full-screen drag shield so iframes never swallow pointermove/pointerup */}
            {isDraggingSplit && (
              <div
                className={`fixed inset-0 z-50 ${
                  layout === 'vertical' ? 'cursor-col-resize' : 'cursor-row-resize'
                }`}
                aria-hidden="true"
              />
            )}

            {/* Pane 3: Reading Pane */}
            {!(isDesktop && layout === 'list' && !activeMessage) && (
              <section className={`${mobileView === 'message' ? 'flex flex-1 w-full' : 'hidden'} lg:flex flex-1 min-w-0 min-h-0 flex-col bg-white dark:bg-slate-900`}>
                {!activeMessage ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
                    <span className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 mb-3">
                      <MailOpen className="h-8 w-8" aria-hidden="true" />
                    </span>
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Žádná zpráva nevybrána</p>
                    <p className="text-xs text-slate-400 mt-1 max-w-xs">
                      Klikni na e-mail v seznamu vlevo pro zobrazení obsahu, nebo použij tlačítko Nový e-mail.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Action toolbar */}
                    <div className="px-3 lg:px-5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-1.5 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileView('list');
                          if (isDesktop && layout === 'list') setActiveMessage(null);
                        }}
                        className={`${layout === 'list' ? 'inline-flex' : 'inline-flex lg:hidden'} items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium mr-1 cursor-pointer`}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        Zpět
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer('reply', activeMessage)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-semibold shadow-xs cursor-pointer"
                      >
                        <Reply className="h-3.5 w-3.5" aria-hidden="true" />
                        Odpovědět
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer('replyAll', activeMessage)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ReplyAll className="h-3.5 w-3.5" aria-hidden="true" />
                        Všem
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer('forward', activeMessage)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Forward className="h-3.5 w-3.5" aria-hidden="true" />
                        Přeposlat
                      </button>

                      <div className="ml-auto flex items-center gap-1">
                        {activeMessage.html && (
                          <button
                            type="button"
                            onClick={() => setViewMode(viewMode === 'html' ? 'text' : 'html')}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                          >
                            {viewMode === 'html' ? 'Prostý text' : 'HTML'}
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
                      <div className="mx-5 mt-4 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-r from-indigo-50 to-blue-50/60 dark:from-indigo-950/40 dark:to-blue-950/20 px-4 py-3 flex items-start gap-3 shrink-0">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <div className="text-xs min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-indigo-950 dark:text-indigo-200">
                              AI shrnutí · {activeTriage.category}
                            </span>
                            <span className="rounded-full bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 ring-1 ring-inset ring-indigo-200 dark:ring-indigo-800">
                              {activeTriage.priority === 'high'
                                ? 'Důležité'
                                : activeTriage.priority === 'low'
                                ? 'Nízká priorita'
                                : 'Běžné'}
                            </span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">{activeTriage.summary}</p>
                          {activeTriage.suggestedAction && (
                            <p className="text-indigo-700 dark:text-indigo-300 font-medium mt-1">
                              → {activeTriage.suggestedAction}
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Header */}
                    <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
                      <h2 className="text-xl font-bold tracking-tight leading-snug text-slate-950 dark:text-white">
                        {activeMessage.subject}
                      </h2>
                      <div className="mt-3 flex items-start gap-3">
                        <span
                          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold shadow-xs ${
                            getAvatarProps(activeMessage.from || activeMessage.fromAddress || '?').cls
                          }`}
                        >
                          {getAvatarProps(activeMessage.from || activeMessage.fromAddress || '?').initials}
                        </span>
                        <div className="min-w-0 flex-1 text-xs">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                              {activeMessage.from}{' '}
                              {activeMessage.fromAddress && (
                                <span className="font-normal text-xs text-slate-400">
                                  &lt;{activeMessage.fromAddress}&gt;
                                </span>
                              )}
                            </p>
                            <span className="text-[11px] text-slate-400 whitespace-nowrap">
                              {activeMessage.date ? new Date(activeMessage.date).toLocaleString('cs-CZ') : '—'}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-slate-500 dark:text-slate-400">
                            {activeMessage.to.length > 0 && (
                              <p className="truncate max-w-full">
                                <span className="font-medium text-slate-600 dark:text-slate-300">Komu:</span>{' '}
                                {activeMessage.to.join(', ')}
                              </p>
                            )}
                            {activeMessage.cc.length > 0 && (
                              <p className="truncate max-w-full">
                                <span className="font-medium text-slate-600 dark:text-slate-300">Kopie:</span>{' '}
                                {activeMessage.cc.join(', ')}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {activeMessage.attachments.length > 0 && (
                        <div className="mt-3.5 flex flex-wrap gap-2">
                          {activeMessage.attachments.map((att) => (
                            <div
                              key={att.index}
                              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5 text-xs shadow-2xs"
                            >
                              <Paperclip className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                              <span className="max-w-[190px] truncate font-medium">{att.filename}</span>
                              <span className="text-[11px] text-slate-400">{formatBytes(att.size)}</span>
                              <button
                                type="button"
                                onClick={() => openSaveToNasDialog(att)}
                                className="inline-flex items-center gap-1 ml-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                                title="Uložit přílohu přímo do NAS úložiště"
                              >
                                <HardDrive className="h-3 w-3" aria-hidden="true" />
                                Na NAS
                              </button>
                              <a
                                href={`${API_URL}/mail/accounts/${selectedAccountId}/messages/${activeMessage.uid}/attachments/${att.index}?folder=${encodeURIComponent(activeFolder)}`}
                                className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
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

          {/* Mobile Floating Compose Button (iOS Mail style) */}
          {selectedAccount && mobileView !== 'message' && (
            <button
              type="button"
              onClick={() => openComposer('new')}
              aria-label="Nový e-mail"
              className="lg:hidden absolute bottom-4 right-4 z-20 h-14 w-14 rounded-full bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-900/30 flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="h-6 w-6" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Rich Text Composer Dialog */}
      <dialog
        ref={composerDialogRef}
        className="m-auto w-full h-[100dvh] max-h-[100dvh] lg:h-auto lg:max-h-[90vh] lg:max-w-3xl lg:rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <form onSubmit={handleSendMail} className="flex flex-col h-full lg:h-auto lg:max-h-[90vh]">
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
              Přiložit z počítače
            </button>
            <button
              type="button"
              onClick={openNasAttachmentPicker}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
            >
              <HardDrive className="h-3.5 w-3.5" />
              Přiložit z NAS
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

      {/* Auto-Reply & Auto-Fetch Rules Dialog */}
      <dialog
        ref={autoReplyDialogRef}
        className="m-auto w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60">
          <div>
            <h2 className="text-base font-semibold">Automatické stahování a pravidla</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pošta se na pozadí kontroluje každé 2 minuty a při shodě pravidla odešle potvrzení o přijetí.
            </p>
          </div>
          <button type="button" onClick={() => autoReplyDialogRef.current?.close()} className="cursor-pointer p-1">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-500 font-medium">Šablona pravidla:</span>
              <button
                type="button"
                onClick={() => applyRulePreset('invoice')}
                className="rounded-full border border-slate-300 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Faktura
              </button>
              <button
                type="button"
                onClick={() => applyRulePreset('order')}
                className="rounded-full border border-slate-300 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Objednávka
              </button>
              <button
                type="button"
                onClick={() => applyRulePreset('business')}
                className="rounded-full border border-slate-300 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Obchodní e-mail
              </button>
            </div>
            <button
              type="button"
              disabled={autoRuleBusy}
              onClick={handleRunAutoRepliesNow}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-medium cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${autoRuleBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
              Zkontrolovat poštu nyní
            </button>
          </div>

          {autoRuleMsg && (
            <p className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 px-3 py-2">
              {autoRuleMsg}
            </p>
          )}

          <form onSubmit={handleCreateAutoRule} className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
            <h3 className="font-semibold text-sm">Přidat nové pravidlo</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Název pravidla (např. Faktura)"
                value={ruleForm.name}
                onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
              />
              <select
                value={ruleForm.matchField}
                onChange={(e) =>
                  setRuleForm({ ...ruleForm, matchField: e.target.value as 'any' | 'subject' | 'body' | 'from' })
                }
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
              >
                <option value="any">Hledat všude</option>
                <option value="subject">Hledat v předmětu</option>
                <option value="body">Hledat v textu</option>
                <option value="from">Hledat v odesílateli</option>
              </select>
            </div>
            <input
              placeholder="Klíčová slova (oddělená čárkou, např. faktura, objednávka)"
              value={ruleForm.keywords}
              onChange={(e) => setRuleForm({ ...ruleForm, keywords: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
            />
            <input
              required
              placeholder="Předmět potvrzení (proměnné: {{subject}}, {{from}}, {{date}})"
              value={ruleForm.replySubject}
              onChange={(e) => setRuleForm({ ...ruleForm, replySubject: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
            />
            <textarea
              required
              rows={3}
              placeholder="Text potvrzení o přijetí…"
              value={ruleForm.replyBody}
              onChange={(e) => setRuleForm({ ...ruleForm, replyBody: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={autoRuleBusy}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 font-medium cursor-pointer"
              >
                Uložit pravidlo
              </button>
            </div>
          </form>

          <div className="space-y-2">
            <h3 className="font-semibold text-sm">Aktivní pravidla ({autoRules.length})</h3>
            {autoRules.length === 0 ? (
              <p className="text-slate-400">Zatím nejsou nastavena žádná pravidla.</p>
            ) : (
              <div className="space-y-2">
                {autoRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-semibold text-sm">{rule.name}</p>
                      <p className="text-slate-500 truncate">{rule.keywords || '—'}</p>
                      <p className="text-slate-400 truncate">{rule.replySubject}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleAutoRule(rule)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                          rule.enabled
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {rule.enabled ? 'Aktivní' : 'Vypnuto'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAutoRule(rule.id)}
                        className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                        title="Smazat"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {autoLog.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm">Poslední odeslaná potvrzení</h3>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                {autoLog.slice(0, 10).map((entry) => (
                  <li key={entry.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{entry.senderEmail}</p>
                      <p className="text-slate-400 truncate">{entry.originalSubject || '—'}</p>
                    </div>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">
                      {new Date(entry.sentAt).toLocaleString('cs-CZ')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </dialog>

      {/* Attach File from NAS Dialog */}
      <dialog
        ref={nasAttachDialogRef}
        className="m-auto w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-blue-600" aria-hidden="true" />
            Přiložit soubor z NAS
          </h2>
          <button type="button" onClick={() => nasAttachDialogRef.current?.close()} className="cursor-pointer p-1">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 space-y-3">
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={nasBrowseQuery}
              onChange={(e) => {
                const q = e.target.value;
                setNasBrowseQuery(q);
                const parentId = nasBrowseStack.length > 0 ? nasBrowseStack[nasBrowseStack.length - 1].id : null;
                loadNasBrowser(parentId, q).catch(() => undefined);
              }}
              placeholder="Hledat soubor na NAS…"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {nasBrowseStack.length > 0 && !nasBrowseQuery.trim() && (
              <button
                type="button"
                onClick={() => {
                  const next = nasBrowseStack.slice(0, -1);
                  setNasBrowseStack(next);
                  const parentId = next.length > 0 ? next[next.length - 1].id : null;
                  loadNasBrowser(parentId, '').catch(() => undefined);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Zpět
              </button>
            )}
          </div>

          {nasBrowseStack.length > 0 && !nasBrowseQuery.trim() && (
            <p className="text-[11px] text-slate-500 truncate">
              Složka: {nasBrowseStack.map((s) => s.name).join(' / ')}
            </p>
          )}

          <div className="max-h-[50vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
            {nasBrowseLoading ? (
              <p className="p-6 text-center text-xs text-slate-400">Načítám soubory z NAS…</p>
            ) : nasBrowseFolders.length === 0 && nasBrowseFiles.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">Žádné složky ani soubory nenalezeny.</p>
            ) : (
              <>
                {nasBrowseFolders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => {
                      setNasBrowseStack((prev) => [...prev, { id: folder.id, name: folder.name }]);
                      loadNasBrowser(folder.id, '').catch(() => undefined);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                  >
                    <Folder className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
                    <span className="font-medium truncate">{folder.name}</span>
                  </button>
                ))}
                {nasBrowseFiles.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    disabled={nasAttachBusyId === file.id}
                    onClick={() => handleAttachFromNas(file)}
                    className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-left text-sm hover:bg-blue-50/60 dark:hover:bg-blue-950/40 cursor-pointer disabled:opacity-60"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Paperclip className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />
                      <span className="truncate">{file.name}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {nasAttachBusyId === file.id ? 'Přikládám…' : formatBytes(file.sizeBytes)}
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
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
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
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
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-semibold text-slate-600 dark:text-slate-300">
                      Podpis (proměnné: {'{{name}}'}, {'{{email}}'})
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setSigDrafts((prev) => ({
                          ...prev,
                          [acc.id]: DEFAULT_SIGNATURE_TEMPLATE,
                        }))
                      }
                      className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Vložit údaje z profilu
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={sigDrafts[acc.id] ?? acc.signature ?? ''}
                    onChange={(e) => setSigDrafts((prev) => ({ ...prev, [acc.id]: e.target.value }))}
                    placeholder={'S pozdravem,\n{{name}}\n{{email}}'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSaveSignature(acc.id)}
                      className="rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white px-3 py-1 text-[11px] font-medium cursor-pointer"
                    >
                      Uložit podpis
                    </button>
                  </div>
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
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Podpis e-mailu (volitelný)
              </label>
              <button
                type="button"
                onClick={() => setAccForm({ ...accForm, signature: DEFAULT_SIGNATURE_TEMPLATE })}
                className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Vložit údaje z profilu
              </button>
            </div>
            <textarea
              rows={3}
              value={accForm.signature}
              onChange={(e) => setAccForm({ ...accForm, signature: e.target.value })}
              placeholder={'S pozdravem,\n{{name}}\n{{email}}'}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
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
