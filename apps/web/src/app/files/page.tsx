'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { FileItem, FolderItem, MailAccountItem, ShareLinkItem } from '@superoffice/shared';
import { AppShell } from '@/components/AppShell';
import { API_URL, apiFetch, formatBytes } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import {
  Folder,
  FolderOpen,
  FolderPlus,
  FolderInput,
  ChevronRight,
  ChevronDown,
  PanelLeft,
  PanelRight,
  FilePlus2,
  Upload,
  FileText,
  FileSpreadsheet,
  Presentation,
  FileImage,
  FileArchive,
  FileCode2,
  FileVideo,
  FileAudio,
  Download,
  Printer,
  Share2,
  Trash2,
  ExternalLink,
  Search,
  X,
  Users,
  Send,
  Link2,
} from 'lucide-react';

function isSynologyOfficeFile(file: FileItem): boolean {
  const ext = (file.extension || file.name.split('.').pop() || '').toLowerCase();
  return ext === 'odoc' || ext === 'osheet' || ext === 'oslides';
}

function getFileIconMeta(file: FileItem): {
  icon: typeof FileText;
  cls: string;
  label: string;
} {
  const ext = (file.extension || file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'odoc') {
    return {
      icon: FileText,
      cls: 'bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300',
      label: 'Synology Doc',
    };
  }
  if (ext === 'osheet') {
    return {
      icon: FileSpreadsheet,
      cls: 'bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300',
      label: 'Synology Sheet',
    };
  }
  if (ext === 'oslides') {
    return {
      icon: Presentation,
      cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300',
      label: 'Synology Slides',
    };
  }
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) {
    return {
      icon: FileText,
      cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
      label: ext === 'odt' ? 'Writer' : 'Word',
    };
  }
  if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) {
    return {
      icon: FileSpreadsheet,
      cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
      label: ext === 'ods' ? 'Calc' : 'Excel',
    };
  }
  if (['ppt', 'pptx', 'odp'].includes(ext)) {
    return {
      icon: Presentation,
      cls: 'bg-orange-100 text-orange-700 dark:bg-orange-950/70 dark:text-orange-300',
      label: ext === 'odp' ? 'Impress' : 'Prezentace',
    };
  }
  if (ext === 'pdf') {
    return {
      icon: FileText,
      cls: 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300',
      label: 'PDF',
    };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico'].includes(ext)) {
    return {
      icon: FileImage,
      cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
      label: 'Obrázek',
    };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return {
      icon: FileArchive,
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
      label: 'Archiv',
    };
  }
  if (['json', 'xml', 'js', 'ts', 'tsx', 'jsx', 'html', 'css', 'sql', 'yml', 'yaml', 'sh'].includes(ext)) {
    return {
      icon: FileCode2,
      cls: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300',
      label: ext.toUpperCase(),
    };
  }
  if (['mp4', 'mov', 'mkv', 'webm', 'avi'].includes(ext)) {
    return {
      icon: FileVideo,
      cls: 'bg-pink-100 text-pink-700 dark:bg-pink-950/70 dark:text-pink-300',
      label: 'Video',
    };
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) {
    return {
      icon: FileAudio,
      cls: 'bg-purple-100 text-purple-700 dark:bg-purple-950/70 dark:text-purple-300',
      label: 'Audio',
    };
  }
  return {
    icon: FileText,
    cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    label: ext ? ext.toUpperCase() : 'Soubor',
  };
}

interface DirectoryUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

interface InternalShare {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  role: string;
  permission: 'view' | 'edit';
}

interface FileWithShares extends FileItem {
  sharedWith?: Array<{ userId: string; fullName: string; email: string; permission: 'view' | 'edit' }>;
  hasPublicLink?: boolean;
  permission?: 'view' | 'edit';
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'svg']);
function isDesignEditable(file: { name: string; extension: string }): boolean {
  return IMAGE_EXTS.has(file.extension.toLowerCase()) || file.name.toLowerCase().endsWith('.studio.json');
}

export default function FilesPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [viewScope, setViewScope] = useState<'mine' | 'shared'>('mine');
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [allFolders, setAllFolders] = useState<FolderItem[]>([]);
  const [expandedTreeIds, setExpandedTreeIds] = useState<Record<string, boolean>>({});
  const [treeSide, setTreeSide] = useState<'left' | 'right' | 'hidden'>('left');
  const [draggingFileId, setDraggingFileId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [movingFile, setMovingFile] = useState<FileItem | null>(null);
  const moveDialogRef = useRef<HTMLDialogElement>(null);
  const [files, setFiles] = useState<FileWithShares[]>([]);

  async function handleMoveFile(fileId: string, targetFolderId: string | null) {
    setBusy(true);
    setMessage(null);
    try {
      await apiFetch(`/files/${fileId}/move`, {
        method: 'PATCH',
        body: JSON.stringify({ folderId: targetFolderId }),
      });
      setMessage('Soubor byl přesunut.');
      moveDialogRef.current?.close();
      setMovingFile(null);
      await loadData(currentFolder?.id ?? null, search, viewScope);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Soubor se nepodařilo přesunout.');
    } finally {
      setBusy(false);
      setDraggingFileId(null);
      setDropTargetId(null);
    }
  }

  useEffect(() => {
    try {
      const savedSide = localStorage.getItem('superoffice.files.treeSide');
      if (savedSide === 'left' || savedSide === 'right' || savedSide === 'hidden') {
        setTreeSide(savedSide);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function updateTreeSide(next: 'left' | 'right' | 'hidden') {
    setTreeSide(next);
    try {
      localStorage.setItem('superoffice.files.treeSide', next);
    } catch {
      // ignore storage errors
    }
  }
  const [currentFolder, setCurrentFolder] = useState<FolderItem | null>(null);
  const [breadcrumb, setBreadcrumb] = useState<FolderItem[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Sharing Hub state
  const [sharingFile, setSharingFile] = useState<FileItem | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUser[]>([]);
  const [internalShares, setInternalShares] = useState<InternalShare[]>([]);
  const [shareTargetUserId, setShareTargetUserId] = useState('');
  const [sharePermission, setSharePermission] = useState<'view' | 'edit'>('view');
  const [mailAccounts, setMailAccounts] = useState<MailAccountItem[]>([]);
  const [sendAccountId, setSendAccountId] = useState('');
  const [sendToEmail, setSendToEmail] = useState('');
  const [sendNote, setSendNote] = useState('');
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  const folderDialogRef = useRef<HTMLDialogElement>(null);
  const docDialogRef = useRef<HTMLDialogElement>(null);
  const shareDialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [newFolderName, setNewFolderName] = useState('');
  const [newCustomerRef, setNewCustomerRef] = useState('');
  const [newOrderRef, setNewOrderRef] = useState('');
  const [newDocName, setNewDocName] = useState('');
  const [newDocType, setNewDocType] = useState<'docx' | 'xlsx' | 'pptx' | 'txt'>('docx');

  const loadData = useCallback(async (folderId: string | null, query: string, scope: 'mine' | 'shared') => {
    if (scope === 'shared') {
      const dRes = await apiFetch<{ files: FileItem[] }>('/files/shared-with-me');
      setFolders([]);
      const q = query.trim().toLowerCase();
      setFiles(q ? dRes.files.filter((f) => f.name.toLowerCase().includes(q)) : dRes.files);
      return;
    }

    const folderQuery = folderId ? `?parentId=${encodeURIComponent(folderId)}` : '';
    const fileParams = new URLSearchParams();
    if (query.trim()) {
      fileParams.set('q', query.trim());
    } else if (folderId) {
      fileParams.set('folderId', folderId);
    }

    const [fRes, dRes, allRes] = await Promise.all([
      apiFetch<{ folders: FolderItem[] }>(`/folders${folderQuery}`),
      apiFetch<{ files: FileItem[] }>(`/files${fileParams.toString() ? `?${fileParams}` : ''}`),
      apiFetch<{ folders: FolderItem[] }>('/folders?all=1').catch(() => ({ folders: [] })),
    ]);
    setFolders(query.trim() ? [] : fRes.folders);
    setFiles(dRes.files);
    setAllFolders(allRes.folders);
  }, []);

  function selectFolderFromTree(target: FolderItem | null) {
    setViewScope('mine');
    setSearch('');
    if (!target) {
      setCurrentFolder(null);
      setBreadcrumb([]);
      return;
    }
    const byId = new Map(allFolders.map((f) => [f.id, f]));
    const chain: FolderItem[] = [];
    let cur: FolderItem | undefined = target;
    let guard = 0;
    while (cur && guard < 20) {
      chain.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      guard++;
    }
    setCurrentFolder(target);
    setBreadcrumb(chain);
    setExpandedTreeIds((prev) => {
      const next = { ...prev };
      for (const item of chain) next[item.id] = true;
      return next;
    });
  }

  function renderTreeBranch(parentId: string | null, depth: number): React.ReactNode {
    const children = allFolders.filter((f) => (f.parentId ?? null) === parentId);
    if (children.length === 0) return null;
    return (
      <ul className={depth === 0 ? 'space-y-0.5' : 'space-y-0.5 mt-0.5'}>
        {children.map((folder) => {
          const hasKids = allFolders.some((f) => f.parentId === folder.id);
          const isExpanded = Boolean(expandedTreeIds[folder.id]);
          const isActive = viewScope === 'mine' && currentFolder?.id === folder.id;
          return (
            <li key={folder.id}>
              <div
                style={{ paddingLeft: `${8 + depth * 14}px` }}
                onDragOver={(e) => {
                  if (!draggingFileId) return;
                  e.preventDefault();
                  setDropTargetId(folder.id);
                }}
                onDragLeave={() => {
                  if (dropTargetId === folder.id) setDropTargetId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const fid = e.dataTransfer.getData('text/plain') || draggingFileId;
                  if (fid) handleMoveFile(fid, folder.id);
                }}
                className={`flex items-center gap-1 pr-2 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                  dropTargetId === folder.id
                    ? 'ring-2 ring-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-200 font-medium'
                    : isActive
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                }`}
                onClick={() => selectFolderFromTree(folder)}
              >
                {hasKids ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedTreeIds((prev) => ({ ...prev, [folder.id]: !prev[folder.id] }));
                    }}
                    className={`p-0.5 rounded shrink-0 cursor-pointer ${
                      isActive ? 'text-white/90 hover:bg-white/20' : 'text-slate-400 hover:text-slate-700 dark:hover:text-white'
                    }`}
                    aria-label={isExpanded ? 'Sbalit složku' : 'Rozbalit složku'}
                  >
                    {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  </button>
                ) : (
                  <span className="w-4 shrink-0" />
                )}
                {isExpanded || isActive ? (
                  <FolderOpen className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-white' : 'text-blue-600'}`} />
                ) : (
                  <Folder className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-white' : 'text-blue-600'}`} />
                )}
                <span className="truncate">{folder.name}</span>
              </div>
              {hasKids && isExpanded && renderTreeBranch(folder.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }

  useEffect(() => {
    loadData(currentFolder?.id ?? null, search, viewScope).catch(() => undefined);
  }, [currentFolder, search, viewScope, loadData]);

  function openFolder(folder: FolderItem) {
    setSearch('');
    setCurrentFolder(folder);
    setBreadcrumb((prev) => [...prev, folder]);
  }

  function jumpToCrumb(index: number) {
    if (index === -1) {
      setCurrentFolder(null);
      setBreadcrumb([]);
      return;
    }
    const target = breadcrumb[index];
    setCurrentFolder(target);
    setBreadcrumb((prev) => prev.slice(0, index + 1));
  }

  async function handleCreateFolder(e: FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setBusy(true);
    try {
      await apiFetch('/folders', {
        method: 'POST',
        body: JSON.stringify({
          name: newFolderName.trim(),
          parentId: currentFolder?.id ?? null,
          customerRef: newCustomerRef.trim() || null,
          orderRef: newOrderRef.trim() || null,
        }),
      });
      setNewFolderName('');
      setNewCustomerRef('');
      setNewOrderRef('');
      folderDialogRef.current?.close();
      await loadData(currentFolder?.id ?? null, search, viewScope);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Složku se nepodařilo vytvořit.');
    } finally {
      setBusy(false);
    }
  }

  async function quickCreateDocument(type: 'docx' | 'xlsx' | 'pptx' | 'txt') {
    const defaultNames = {
      docx: 'Nový dokument',
      xlsx: 'Nová tabulka',
      pptx: 'Nová prezentace',
      txt: 'Nový text',
    };
    const finalName = newDocName.trim() || defaultNames[type];
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ file: FileItem }>('/files/create', {
        method: 'POST',
        body: JSON.stringify({
          name: finalName,
          type,
          folderId: currentFolder?.id ?? null,
        }),
      });
      setNewDocName('');
      docDialogRef.current?.close();
      router.push(`/editor/${res.file.id}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Dokument se nepodařilo vytvořit.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDocument(e: FormEvent) {
    e.preventDefault();
    await quickCreateDocument(newDocType);
  }

  async function handleUpload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const form = new FormData();
      if (currentFolder?.id) form.append('folderId', currentFolder.id);
      form.append('file', file);
      await apiFetch('/files/upload', { method: 'POST', body: form });
      await loadData(currentFolder?.id ?? null, search, viewScope);
      setMessage(`Soubor „${file.name}“ byl nahrán.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Nahrání selhalo.');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleShare(file: FileItem) {
    setSharingFile(file);
    setShareStatus(null);
    setSendToEmail('');
    setSendNote('');
    setShareTargetUserId('');
    setSharePermission('view');
    try {
      const [sharesRes, usersRes, mailRes] = await Promise.all([
        apiFetch<{ userShares: InternalShare[]; links: ShareLinkItem[] }>(`/files/${file.id}/shares`),
        apiFetch<{ users: DirectoryUser[] }>('/users/directory'),
        apiFetch<{ accounts: MailAccountItem[] }>('/mail/accounts').catch(() => ({ accounts: [] as MailAccountItem[] })),
      ]);
      setInternalShares(sharesRes.userShares);
      setDirectoryUsers(usersRes.users);
      setMailAccounts(mailRes.accounts);
      if (mailRes.accounts.length > 0 && !sendAccountId) {
        setSendAccountId(mailRes.accounts[0].id);
      }

      if (sharesRes.links.length > 0) {
        setShareUrl(`${API_URL}/share/${sharesRes.links[0].token}`);
      } else {
        const created = await apiFetch<{ share: ShareLinkItem }>(`/files/${file.id}/share`, {
          method: 'POST',
          body: JSON.stringify({ expiresInDays: 7 }),
        });
        setShareUrl(`${API_URL}/share/${created.share.token}`);
      }
      shareDialogRef.current?.showModal();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Sdílení se nepodařilo otevřít.');
    }
  }

  async function handleAddUserShare(e: FormEvent) {
    e.preventDefault();
    if (!sharingFile || !shareTargetUserId) return;
    setBusy(true);
    setShareStatus(null);
    try {
      await apiFetch(`/files/${sharingFile.id}/shares/user`, {
        method: 'POST',
        body: JSON.stringify({ userId: shareTargetUserId, permission: sharePermission }),
      });
      const refreshed = await apiFetch<{ userShares: InternalShare[]; links: ShareLinkItem[] }>(
        `/files/${sharingFile.id}/shares`
      );
      setInternalShares(refreshed.userShares);
      setShareTargetUserId('');
      setShareStatus('Přístup pro uživatele byl uložen.');
      await loadData(currentFolder?.id ?? null, search, viewScope);
    } catch (err) {
      setShareStatus(err instanceof Error ? err.message : 'Sdílení selhalo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveUserShare(userId: string) {
    if (!sharingFile) return;
    await apiFetch(`/files/${sharingFile.id}/shares/user/${userId}`, { method: 'DELETE' });
    setInternalShares((prev) => prev.filter((s) => s.userId !== userId));
    await loadData(currentFolder?.id ?? null, search, viewScope);
  }

  async function handleSendShareLinkByEmail(e: FormEvent) {
    e.preventDefault();
    if (!sharingFile || !shareUrl || !sendAccountId || !sendToEmail.trim()) return;
    setBusy(true);
    setShareStatus(null);
    try {
      const noteHtml = sendNote.trim() ? `<p>${sendNote.trim().replace(/\n/g, '<br/>')}</p>` : '';
      await apiFetch(`/mail/accounts/${sendAccountId}/send`, {
        method: 'POST',
        body: JSON.stringify({
          to: sendToEmail.trim(),
          subject: `Sdílený dokument: ${sharingFile.name}`,
          text: `${sendNote ? `${sendNote}\n\n` : ''}Sdílím s vámi dokument "${sharingFile.name}":\n${shareUrl}`,
          html: `${noteHtml}<p>Sdílím s vámi dokument <strong>${sharingFile.name}</strong>:</p><p><a href="${shareUrl}">${shareUrl}</a></p>`,
        }),
      });
      setSendToEmail('');
      setSendNote('');
      setShareStatus('Odkaz byl odeslán e-mailem.');
    } catch (err) {
      setShareStatus(err instanceof Error ? err.message : 'Odeslání e-mailem selhalo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(file: FileItem) {
    if (!confirm(`Opravdu smazat soubor „${file.name}“?`)) return;
    try {
      await apiFetch(`/files/${file.id}`, { method: 'DELETE' });
      await loadData(currentFolder?.id ?? null, search, viewScope);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Soubor se nepodařilo smazat.');
    }
  }

  async function handleConvertSynology(file: FileItem) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ file: FileItem }>(`/files/${file.id}/convert`, {
        method: 'POST',
      });
      await loadData(currentFolder?.id ?? null, search, viewScope);
      router.push(`/editor/${res.file.id}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Převod souboru Synology Office selhal.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePrint(file: FileItem) {
    const ext = (file.extension || file.name.split('.').pop() || '').toLowerCase();
    const isImage = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext) || file.mimeType.startsWith('image/');
    const isBrowserPrintable =
      isImage ||
      ext === 'pdf' ||
      file.mimeType === 'application/pdf' ||
      ['txt', 'csv', 'log', 'json', 'xml', 'md', 'html'].includes(ext) ||
      file.mimeType.startsWith('text/');

    if (file.isOfficeEditable && ext !== 'pdf' && ext !== 'txt') {
      window.open(`/editor/${file.id}`, '_blank', 'noopener,noreferrer');
      return;
    }

    if (!isBrowserPrintable) {
      window.open(`${API_URL}/files/${file.id}/download?inline=1`, '_blank', 'noopener,noreferrer');
      return;
    }

    try {
      const res = await fetch(`${API_URL}/files/${file.id}/download?inline=1`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);

      if (isImage) {
        const win = window.open('', '_blank', 'noopener,noreferrer');
        if (!win) {
          URL.revokeObjectURL(blobUrl);
          window.open(`${API_URL}/files/${file.id}/download?inline=1`, '_blank', 'noopener,noreferrer');
          return;
        }
        win.document.write(
          `<!doctype html><html><head><title>${file.name.replace(/</g, '&lt;')}</title>` +
            `<style>body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh}` +
            `img{max-width:100%;max-height:100vh;object-fit:contain}@media print{body{margin:0}}</style>` +
            `</head><body><img src="${blobUrl}" onload="window.focus();window.print();" /></body></html>`
        );
        win.document.close();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        return;
      }

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.src = blobUrl;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.open(blobUrl, '_blank', 'noopener,noreferrer');
        }
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(blobUrl);
        }, 60_000);
      };
      document.body.appendChild(iframe);
    } catch {
      window.open(`${API_URL}/files/${file.id}/download?inline=1`, '_blank', 'noopener,noreferrer');
    }
  }

  return (
    <AppShell fullWidth>
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('files.title')}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setViewScope('mine')}
                className={`px-3 py-1 rounded-md cursor-pointer ${
                  viewScope === 'mine' ? 'bg-slate-900 text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t('files.mine')}
              </button>
              <button
                type="button"
                onClick={() => setViewScope('shared')}
                className={`px-3 py-1 rounded-md cursor-pointer ${
                  viewScope === 'shared' ? 'bg-slate-900 text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t('files.shared')}
              </button>
            </div>

            {viewScope === 'mine' && (
              <nav aria-label="Cesta složek" className="flex flex-wrap items-center gap-1 text-sm text-slate-500 ml-1">
                <button type="button" onClick={() => jumpToCrumb(-1)} className="hover:text-blue-600 cursor-pointer">
                  Úložiště
                </button>
                {breadcrumb.map((item, idx) => (
                  <span key={item.id} className="inline-flex items-center gap-1">
                    <span>/</span>
                    <button
                      type="button"
                      onClick={() => jumpToCrumb(idx)}
                      className="hover:text-blue-600 cursor-pointer"
                    >
                      {item.name}
                    </button>
                  </span>
                ))}
              </nav>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Desktop Folder Tree Position Switcher */}
          <div
            role="group"
            aria-label="Pozice stromu složek"
            className="hidden lg:inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
          >
            <button
              type="button"
              onClick={() => updateTreeSide('left')}
              title="Strom složek vlevo"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium cursor-pointer ${
                treeSide === 'left'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <PanelLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Vlevo
            </button>
            <button
              type="button"
              onClick={() => updateTreeSide('right')}
              title="Strom složek vpravo"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium cursor-pointer ${
                treeSide === 'right'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />
              Vpravo
            </button>
            {treeSide !== 'hidden' && (
              <button
                type="button"
                onClick={() => updateTreeSide('hidden')}
                title="Skrýt strom složek"
                className="rounded-md p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => docDialogRef.current?.showModal()}
            className="inline-flex items-center gap-2 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-3 py-2 text-sm font-medium hover:bg-blue-100 dark:hover:bg-blue-950/70 cursor-pointer"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            {t('files.newDoc')}
          </button>

          <button
            type="button"
            onClick={() => folderDialogRef.current?.showModal()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            {t('files.newFolder')}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-3 py-2 text-sm font-medium cursor-pointer"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {t('files.upload')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => handleUpload(e.target.files?.[0])}
          />
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2.5 mb-4">
        <div className="relative flex-1 min-w-[200px] sm:flex-none sm:w-80">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            placeholder="Hledat soubory podle názvu…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        {viewScope === 'mine' && (
          <div className="flex items-center gap-2 min-w-[200px]">
            <label htmlFor="folderCombo" className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
              Složka:
            </label>
            <select
              id="folderCombo"
              value={currentFolder?.id ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  selectFolderFromTree(null);
                  return;
                }
                const target = allFolders.find((f) => f.id === val) ?? null;
                selectFolderFromTree(target);
              }}
              aria-label="Vybrat složku"
              className="flex-1 min-w-[180px] sm:w-64 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Úložiště (kořen)</option>
              {allFolders.map((folder) => {
                const byId = new Map(allFolders.map((f) => [f.id, f]));
                let depth = 0;
                let cur: FolderItem | undefined = folder;
                while (cur?.parentId && depth < 8) {
                  depth++;
                  cur = byId.get(cur.parentId);
                }
                return (
                  <option key={folder.id} value={folder.id}>
                    {`${'\u00A0\u00A0'.repeat(depth)}${depth > 0 ? '└ ' : ''}${folder.name}`}
                  </option>
                );
              })}
            </select>
          </div>
        )}
      </div>

      {message && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 px-3 py-2 text-sm">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage(null)} aria-label="Zavřít zprávu" className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className={`flex flex-col lg:flex-row gap-4 items-start ${treeSide === 'right' ? 'lg:flex-row-reverse' : ''}`}>
        {treeSide !== 'hidden' && viewScope === 'mine' && (
          <aside className="hidden lg:flex flex-col w-64 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 sticky top-4 max-h-[calc(100vh-140px)] overflow-y-auto">
            <div className="flex items-center justify-between px-2 pb-2 mb-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Strom složek
              </span>
              <span className="text-[10px] text-slate-400">{allFolders.length}</span>
            </div>
            <button
              type="button"
              onClick={() => selectFolderFromTree(null)}
              onDragOver={(e) => {
                if (!draggingFileId) return;
                e.preventDefault();
                setDropTargetId('__root__');
              }}
              onDragLeave={() => {
                if (dropTargetId === '__root__') setDropTargetId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const fid = e.dataTransfer.getData('text/plain') || draggingFileId;
                if (fid) handleMoveFile(fid, null);
              }}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs mb-1 cursor-pointer transition-colors ${
                dropTargetId === '__root__'
                  ? 'ring-2 ring-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-200 font-medium'
                  : !currentFolder
                  ? 'bg-blue-600 text-white font-medium'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Úložiště</span>
            </button>
            {allFolders.length === 0 ? (
              <p className="px-2.5 py-3 text-[11px] text-slate-400">Zatím žádné složky.</p>
            ) : (
              renderTreeBranch(null, 0)
            )}
          </aside>
        )}

        <div className="flex-1 min-w-0 w-full">
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <table className="w-full text-sm text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3 font-medium">Název</th>
              <th className="px-4 py-3 font-medium">Velikost</th>
              <th className="px-4 py-3 font-medium">Verze</th>
              <th className="px-4 py-3 font-medium hidden md:table-cell">Sdíleno s</th>
              <th className="px-4 py-3 font-medium hidden sm:table-cell">Nahrál</th>
              <th className="px-4 py-3 font-medium text-right">Akce</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {files.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  Zatím tu nejsou žádné soubory. Nahraj první dokument (.docx, .xlsx, .pptx, .pdf…).
                </td>
              </tr>
            ) : (
              files.map((file) => {
                const iconMeta = getFileIconMeta(file);
                const FileIcon = iconMeta.icon;
                const openFile = () => {
                  if (file.isOfficeEditable) {
                    router.push(`/editor/${file.id}`);
                  } else if (isDesignEditable(file)) {
                    router.push(`/design?fileId=${file.id}&name=${encodeURIComponent(file.name)}`);
                  } else {
                    window.open(`${API_URL}/files/${file.id}/download`, '_blank', 'noopener,noreferrer');
                  }
                };
                return (
                <tr
                  key={file.id}
                  draggable={viewScope === 'mine'}
                  onDragStart={(e) => {
                    setDraggingFileId(file.id);
                    e.dataTransfer.setData('text/plain', file.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setDraggingFileId(null);
                    setDropTargetId(null);
                  }}
                  onClick={openFile}
                  className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors ${
                    draggingFileId === file.id ? 'opacity-50' : ''
                  }`}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconMeta.cls}`}
                        title={iconMeta.label}
                      >
                        <FileIcon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-medium truncate max-w-[260px] text-slate-900 dark:text-slate-100">
                          {file.name}
                        </div>
                        <div className="text-[11px] text-slate-400">{iconMeta.label}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500">{formatBytes(file.sizeBytes)}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500">v{file.version}</td>
                  <td className="px-4 py-3 hidden md:table-cell" onClick={(e) => e.stopPropagation()}>
                    {viewScope === 'shared' ? (
                      <span className="inline-flex items-center rounded-full bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                        Sdíleno se mnou ({file.permission === 'edit' ? 'úpravy' : 'čtení'})
                      </span>
                    ) : (file.sharedWith && file.sharedWith.length > 0) || file.hasPublicLink ? (
                      <button
                        type="button"
                        onClick={() => handleShare(file)}
                        className="flex flex-wrap items-center gap-1 text-left cursor-pointer"
                        title="Spravovat sdílení"
                      >
                        {(file.sharedWith ?? []).map((u) => (
                          <span
                            key={u.userId}
                            className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-200 hover:bg-blue-100 dark:hover:bg-blue-950"
                          >
                            <Users className="h-3 w-3 text-slate-500" aria-hidden="true" />
                            <span>{u.fullName}</span>
                          </span>
                        ))}
                        {file.hasPublicLink && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                            <Link2 className="h-3 w-3" aria-hidden="true" />
                            Odkaz
                          </span>
                        )}
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Pouze já</span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500 hidden sm:table-cell">
                    {file.uploadedBy}
                  </td>
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1.5">
                      {file.isOfficeEditable && (
                        <Link
                          href={`/editor/${file.id}`}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 px-2 py-1 text-xs font-medium hover:bg-blue-100 dark:hover:bg-blue-900"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Upravit
                        </Link>
                      )}
                      {isSynologyOfficeFile(file) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleConvertSynology(file)}
                          className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 px-2 py-1 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-900 cursor-pointer"
                          title="Převést Synology Office do .docx/.xlsx/.pptx a otevřít v editoru"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Převést a upravit
                        </button>
                      )}
                      {isDesignEditable(file) && (
                        <Link
                          href={`/design?fileId=${file.id}&name=${encodeURIComponent(file.name)}`}
                          className="inline-flex items-center gap-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2 py-1 text-xs font-medium hover:bg-indigo-100 dark:hover:bg-indigo-900"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Upravit
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => handlePrint(file)}
                        className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Tisknout"
                        aria-label={`Tisknout ${file.name}`}
                      >
                        <Printer className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <a
                        href={`${API_URL}/files/${file.id}/download`}
                        className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Stáhnout"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </a>
                      {viewScope === 'mine' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMovingFile(file);
                            moveDialogRef.current?.showModal();
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Přesunout do složky"
                          aria-label={`Přesunout ${file.name}`}
                        >
                          <FolderInput className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleShare(file)}
                        className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Vytvořit sdílený odkaz"
                      >
                        <Share2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(file)}
                        className="p-1.5 rounded-md text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        title="Smazat"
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
        </div>
      </div>

      {/* Move File Dialog */}
      <dialog
        ref={moveDialogRef}
        className="fixed inset-0 m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-semibold flex items-center gap-2 truncate">
            <FolderInput className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />
            <span className="truncate">Přesunout soubor</span>
          </h2>
          <button type="button" onClick={() => moveDialogRef.current?.close()} className="cursor-pointer p-1">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto text-sm">
          {movingFile && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 truncate">
              Soubor: <strong className="text-slate-700 dark:text-slate-200">{movingFile.name}</strong>
            </p>
          )}
          <button
            type="button"
            disabled={busy || !movingFile || movingFile.folderId === null}
            onClick={() => movingFile && handleMoveFile(movingFile.id, null)}
            className="w-full flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-left text-xs font-medium hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <FolderOpen className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />
            <span>Úložiště (kořen)</span>
          </button>
          {allFolders.map((folder) => {
            const isCurrent = movingFile?.folderId === folder.id;
            return (
              <button
                key={folder.id}
                type="button"
                disabled={busy || !movingFile || isCurrent}
                onClick={() => movingFile && handleMoveFile(movingFile.id, folder.id)}
                className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-left text-xs font-medium hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Folder className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
                  <span className="truncate">{folder.name}</span>
                </span>
                {isCurrent && <span className="text-[10px] text-slate-400 shrink-0">Aktuální</span>}
              </button>
            );
          })}
        </div>
      </dialog>

      {/* Native modal dialog: Nový dokument */}
      <dialog
        ref={docDialogRef}
        className="fixed inset-0 m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl backdrop:bg-slate-900/50 backdrop:backdrop-blur-[2px]"
      >
        <h2 className="text-lg font-semibold mb-1">Nový dokument</h2>
        <p className="text-xs text-slate-500 mb-4">Klikni na typ souboru — rovnou se vytvoří a otevře v ONLYOFFICE.</p>
        <form onSubmit={handleCreateDocument} className="space-y-4">
          <div>
            <label htmlFor="docName" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Název dokumentu (volitelný)
            </label>
            <input
              id="docName"
              value={newDocName}
              onChange={(e) => setNewDocName(e.target.value)}
              placeholder="např. Cenová nabídka (nebo nech prázdné)"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                { type: 'docx', label: 'Word', ext: '.docx', cls: 'border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200', icon: FileText },
                { type: 'xlsx', label: 'Excel', ext: '.xlsx', cls: 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200', icon: FileSpreadsheet },
                { type: 'pptx', label: 'Prezentace', ext: '.pptx', cls: 'border-orange-200 bg-orange-50/70 text-orange-800 hover:bg-orange-100 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200', icon: Presentation },
                { type: 'txt', label: 'Text', ext: '.txt', cls: 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200', icon: FileText },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.type}
                  type="button"
                  disabled={busy}
                  onClick={() => quickCreateDocument(opt.type)}
                  className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer disabled:opacity-50 ${opt.cls}`}
                >
                  <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
                  <div>
                    <div className="text-sm font-semibold leading-tight">{opt.label}</div>
                    <div className="text-[11px] opacity-75">{opt.ext}</div>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => docDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-sm cursor-pointer"
            >
              Zrušit
            </button>
          </div>
        </form>
      </dialog>

      {/* Native modal dialog: Nová složka */}
      <dialog
        ref={folderDialogRef}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-xl"
      >
        <h2 className="text-lg font-semibold mb-4">Nová složka</h2>
        <form onSubmit={handleCreateFolder} className="space-y-3">
          <div>
            <label htmlFor="folderName" className="block text-sm font-medium mb-1">
              Název složky
            </label>
            <input
              id="folderName"
              required
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="např. Dokumenty"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => folderDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-sm cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 text-sm font-medium cursor-pointer"
            >
              Vytvořit
            </button>
          </div>
        </form>
      </dialog>

      {/* Native modal dialog: Sdílení dokumentu (uživatelé + odkaz + odeslat e-mailem) */}
      <dialog
        ref={shareDialogRef}
        className="m-auto w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold truncate">
            Sdílení: {sharingFile?.name}
          </h2>
          <button
            type="button"
            onClick={() => shareDialogRef.current?.close()}
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {shareStatus && (
          <p className="mb-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 px-3 py-2 text-xs text-blue-800 dark:text-blue-200">
            {shareStatus}
          </p>
        )}

        {/* Section 1: Internal Portal Users */}
        <section className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            Sdílet s uživateli portálu
          </h3>
          <form onSubmit={handleAddUserShare} className="flex flex-wrap gap-2 text-sm">
            <select
              required
              value={shareTargetUserId}
              onChange={(e) => setShareTargetUserId(e.target.value)}
              className="flex-1 min-w-[180px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
            >
              <option value="">Vyber uživatele…</option>
              {directoryUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} ({u.email})
                </option>
              ))}
            </select>
            <select
              value={sharePermission}
              onChange={(e) => setSharePermission(e.target.value as 'view' | 'edit')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
            >
              <option value="view">Čtení</option>
              <option value="edit">Úpravy</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-sm font-medium cursor-pointer"
            >
              Přidat
            </button>
          </form>

          {internalShares.length > 0 && (
            <ul className="space-y-1.5">
              {internalShares.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
                >
                  <span>
                    <strong>{s.fullName}</strong> <span className="text-slate-500">({s.email})</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 text-[10px]">
                      {s.permission === 'edit' ? 'Úpravy' : 'Čtení'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveUserShare(s.userId)}
                      className="text-red-500 hover:underline cursor-pointer"
                    >
                      Odebrat
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Section 2: Public Link */}
        <section className="space-y-2 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            Veřejný odkaz (platnost 7 dní)
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl ?? ''}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => {
                if (shareUrl) {
                  navigator.clipboard.writeText(shareUrl).catch(() => undefined);
                  setShareStatus('Odkaz zkopírován do schránky.');
                }
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Kopírovat
            </button>
          </div>
        </section>

        {/* Section 3: Send Link by Email */}
        <section className="space-y-2 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Odeslat odkaz e-mailem
          </h3>
          {mailAccounts.length === 0 ? (
            <p className="text-xs text-slate-500">
              Pro odeslání odkazu e-mailem nejprve připoj schránku v sekci <strong>E-mail</strong>.
            </p>
          ) : (
            <form onSubmit={handleSendShareLinkByEmail} className="space-y-2 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={sendAccountId}
                  onChange={(e) => setSendAccountId(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                >
                  {mailAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      Z: {a.emailAddress}
                    </option>
                  ))}
                </select>
                <input
                  required
                  type="email"
                  placeholder="Komu (e-mail příjemce)"
                  value={sendToEmail}
                  onChange={(e) => setSendToEmail(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
              </div>
              <input
                placeholder="Volitelná zpráva…"
                value={sendNote}
                onChange={(e) => setSendNote(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              />
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  Odeslat odkaz e-mailem
                </button>
              </div>
            </form>
          )}
        </section>
      </dialog>
    </AppShell>
  );
}
