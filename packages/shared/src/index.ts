export type UserRole = string;

export const APP_PERMISSIONS = [
  { key: 'dashboard', label: 'Přehled', group: 'Kancelář' },
  { key: 'files', label: 'Soubory a Office', group: 'Kancelář' },
  { key: 'files_edit', label: 'Úprava dokumentů v Office', group: 'Kancelář' },
  { key: 'notes', label: 'Poznámky a Wiki', group: 'Kancelář' },
  { key: 'design', label: 'Grafický editor', group: 'Kancelář' },
  { key: 'mail', label: 'E-mail', group: 'Kancelář' },
  { key: 'chat', label: 'Týmový chat', group: 'Kancelář' },
  { key: 'meet', label: 'Videomeeting', group: 'Kancelář' },
  { key: 'contacts', label: 'Kontakty (CRM)', group: 'Kancelář' },
  { key: 'calendar', label: 'Kalendář', group: 'Plánování' },
  { key: 'tasks', label: 'Úkoly a Kanban', group: 'Plánování' },
  { key: 'timesheet', label: 'Docházka a výkazy', group: 'Plánování' },
  { key: 'settings', label: 'Nastavení systému a role', group: 'Správa' },
  { key: 'install', label: 'Instalátor a stav', group: 'Správa' },
] as const;

export type PermissionKey = (typeof APP_PERMISSIONS)[number]['key'];

export const ALL_PERMISSION_KEYS: PermissionKey[] = APP_PERMISSIONS.map((p) => p.key);

export interface RoleDefinition {
  id: string;
  slug: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
  isSystem: boolean;
  userCount?: number;
  createdAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  roleName?: string;
  permissions?: PermissionKey[];
  nasFolder?: string | null;
  language?: 'cs' | 'en';
  avatarUrl?: string | null;
  createdAt: string;
}

export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  customerRef: string | null;
  orderRef: string | null;
  createdAt: string;
}

export interface FileItem {
  id: string;
  folderId: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  extension: string;
  isOfficeEditable: boolean;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShareLinkItem {
  id: string;
  token: string;
  fileId: string;
  expiresAt: string | null;
  hasPassword: boolean;
  createdAt: string;
}

export interface OnlyOfficeEditorConfig {
  documentServerUrl: string;
  config: {
    documentType: 'word' | 'cell' | 'slide' | 'pdf';
    document: {
      fileType: string;
      key: string;
      title: string;
      url: string;
    };
    editorConfig: {
      callbackUrl: string;
      lang: string;
      mode: 'edit' | 'view';
      user: {
        id: string;
        name: string;
      };
    };
    token: string;
  };
}

export interface StorageSettings {
  baseStorageDir: string;
  activeSubpath: string;
  resolvedPath: string;
  nasLabel: string;
  maxUploadMb: number;
  quotaGb: number | null;
  availableDirs: string[];
  diskTotalBytes: number | null;
  diskFreeBytes: number | null;
  usedByPortalBytes: number;
}

export interface MailAccountItem {
  id: string;
  label: string;
  emailAddress: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  username: string;
  isShared: boolean;
  signature?: string;
  lastTestOk: boolean | null;
  lastError: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
}

export interface MailMessageSummary {
  uid: number;
  subject: string;
  from: string;
  fromAddress: string;
  date: string | null;
  seen: boolean;
  flagged: boolean;
  messageId: string | null;
}

export interface MailFolderItem {
  path: string;
  name: string;
  specialUse: string | null;
  unseen: number;
}

export interface MailAttachmentItem {
  index: number;
  filename: string;
  contentType: string;
  size: number;
}

export interface MailMessageDetail {
  uid: number;
  folder: string;
  subject: string;
  from: string;
  fromAddress: string;
  to: string[];
  cc: string[];
  date: string | null;
  messageId: string | null;
  references: string[];
  seen: boolean;
  flagged: boolean;
  text: string;
  html: string | null;
  attachments: MailAttachmentItem[];
}

export type MailPriority = 'high' | 'normal' | 'low';

export interface MailTriageItem {
  accountId: string;
  folder: string;
  uid: number;
  subject: string;
  fromName: string;
  fromAddress: string;
  messageDate: string | null;
  priority: MailPriority;
  category: string;
  summary: string;
  suggestedAction: string | null;
  source: 'ai' | 'heuristic';
  analyzedAt: string;
}

export interface AiSettings {
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
}
