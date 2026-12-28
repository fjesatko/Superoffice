'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { applyDomTranslation } from './autoTranslate';
import { apiFetch } from './api';

export type AppLang = 'cs' | 'en';

const USER_LANG_KEY = 'superoffice_lang';
const DEFAULT_LANG_KEY = 'superoffice_default_lang';

export const TRANSLATIONS = {
  cs: {
    // Common
    'common.save': 'Uložit',
    'common.cancel': 'Zrušit',
    'common.delete': 'Smazat',
    'common.edit': 'Upravit',
    'common.create': 'Vytvořit',
    'common.close': 'Zavřít',
    'common.search': 'Hledat…',
    'common.loading': 'Načítám…',
    'common.back': 'Zpět',
    'common.download': 'Stáhnout',
    'common.share': 'Sdílet',
    'common.logout': 'Odhlásit se',
    'common.notifications': 'Oznámení',
    'common.all': 'Vše',
    'common.new': 'Nový',
    'common.yes': 'Ano',
    'common.no': 'Ne',
    'common.language': 'Jazyk',

    // Navigation groups
    'nav.group.office': 'Kancelář',
    'nav.group.planning': 'Plánování',
    'nav.group.admin': 'Správa',

    // Navigation items
    'nav.dashboard': 'Přehled',
    'nav.files': 'Soubory a Office',
    'nav.notes': 'Poznámky a Wiki',
    'nav.design': 'Grafický editor',
    'nav.mail': 'E-mail',
    'nav.chat': 'Týmový chat',
    'nav.meet': 'Videomeeting',
    'nav.contacts': 'Kontakty (CRM)',
    'nav.calendar': 'Kalendář',
    'nav.tasks': 'Úkoly a Kanban',
    'nav.timesheet': 'Docházka a výkazy',
    'nav.settings': 'Nastavení systému',
    'nav.install': 'Instalátor a stav',
    'nav.integrations': 'Externí integrace',
    'nav.loadingPortal': 'Načítám portál SuperOffice…',

    // Auth / Login
    'auth.subtitle': 'Přihlášení do firemního portálu',
    'auth.email': 'E-mail',
    'auth.password': 'Heslo',
    'auth.submit': 'Přihlásit se',
    'auth.submitting': 'Přihlašuji…',

    // Home / Dashboard / Launcher
    'home.dashboardTitle': 'Přehled portálu',
    'home.dashboardSubtitle': 'Rychlý přehled souborů, nástěnky, e-mailů a úkolů.',
    'home.launcherTitle': 'Rozcestník funkcí',
    'home.launcherSubtitle': 'Vyber modul, se kterým chceš pracovat.',
    'home.modeDashboard': 'Dashboard',
    'home.modeLauncher': 'Panel funkcí',
    'home.desc.files': 'DMS složky a editor dokumentů',
    'home.desc.notes': 'Firemní znalostní báze',
    'home.desc.design': 'Šablony a vizuály',
    'home.desc.mail': 'Pošta a AI třídění zpráv',
    'home.desc.chat': 'Kanály a rychlé zprávy',
    'home.desc.meet': 'Online schůzky a hovory',
    'home.desc.contacts': 'Zákazníci, firmy a dodavatelé',
    'home.desc.calendar': 'Plánování akcí a schůzek',
    'home.desc.tasks': 'Správa úkolů a projektů',
    'home.desc.timesheet': 'Evidence pracovní doby',
    'home.desc.settings': 'Uživatelé, vlastní role a NAS',
    'home.desc.install': 'Stav služeb a diagnostika',

    // Files
    'files.title': 'Soubory a Office',
    'files.mine': 'Moje úložiště',
    'files.shared': 'Sdíleno se mnou',
    'files.newDoc': 'Nový dokument',
    'files.newFolder': 'Nová složka',
    'files.upload': 'Nahrát soubor',
    'files.modalTitle': 'Nový dokument',
    'files.modalSubtitle': 'Klikni na typ souboru — rovnou se vytvoří a otevře v ONLYOFFICE.',
    'files.docNameLabel': 'Název dokumentu (volitelný)',
    'files.docNamePlaceholder': 'např. Cenová nabídka (nebo nech prázdné)',
    'files.colName': 'Název',
    'files.colSize': 'Velikost',
    'files.colVersion': 'Verze',
    'files.colShared': 'Sdíleno s',
    'files.colUploadedBy': 'Nahrál',
    'files.colActions': 'Akce',
    'files.onlyMe': 'Pouze já',
    'files.empty': 'Zatím tu nejsou žádné soubory. Nahraj první dokument (.docx, .xlsx, .pptx, .pdf…).',

    // Mail
    'mail.new': 'Nový e-mail',
    'mail.activeAccount': 'Aktivní schránka',
    'mail.folders': 'Složky',
    'mail.manageAccounts': 'Spravovat účty',
    'mail.searchPlaceholder': 'Hledat v seznamu…',
    'mail.filterAll': 'Vše',
    'mail.filterImportant': 'Důležité (AI)',
    'mail.filterUnseen': 'Nepřečtené',
    'mail.filterFlagged': 'S hvězdičkou',
    'mail.reply': 'Odpovědět',
    'mail.replyAll': 'Všem',
    'mail.forward': 'Přeposlat',
    'mail.noSelection': 'Žádná zpráva nevybrána',
    'mail.noSelectionHint': 'Klikni na e-mail v seznamu vlevo pro zobrazení obsahu, nebo použij tlačítko Nový e-mail.',
    'mail.emptyFolder': 'Žádné zprávy v této složce.',
    'mail.saveToNas': 'Na NAS',
    'mail.plainText': 'Prostý text',
    'mail.aiSort': 'Roztřídit AI',
    'mail.aiSorting': 'Třídím…',

    // Design studio
    'design.new': 'Nový',
    'design.openNas': 'Otevřít z NAS',
    'design.printExport': 'Tisk & Export',
    'design.saveProject': 'Uložit projekt',
    'design.saveNas': 'Uložit na NAS',
    'design.tabTemplates': 'Šablony',
    'design.tabPhotos': 'Fotky',
    'design.tabElements': 'Prvky',
    'design.tabAi': 'AI & Foto',
    'design.tabStyle': 'Styl',
    'design.tabLayers': 'Vrstvy',
    'design.toolSelect': 'Výběr',
    'design.toolBrush': 'Štětec',
    'design.toolCrop': 'Ořez',
    'design.toolBgErase': 'Pozadí pryč',
    'design.applyCrop': 'Použít ořez',
    'design.addPage': 'Přidat stránku',
    'design.duplicatePage': 'Duplikovat',

    // Settings
    'settings.tabGeneral': 'Obecné',
    'settings.tabStorage': 'NAS úložiště',
    'settings.tabUsers': 'Uživatelé a role',
    'settings.tabAi': 'AI asistent',
    'settings.tabModules': 'Moduly a integrace',
    'settings.tabOffice': 'SuperOffice & URL',
    'settings.tabAudit': 'Auditní log',
    'settings.defaultLanguage': 'Výchozí jazyk systému',
    'settings.defaultLanguageHint': 'Použije se pro uživatele, kteří si nezvolili vlastní jazyk.',
    'settings.userLanguage': 'Tvůj osobní jazyk',
    'settings.userLanguageHint': 'Přepne celé rozhraní jen pro tvůj prohlížeč.',
  },
  en: {
    // Common
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.delete': 'Delete',
    'common.edit': 'Edit',
    'common.create': 'Create',
    'common.close': 'Close',
    'common.search': 'Search…',
    'common.loading': 'Loading…',
    'common.back': 'Back',
    'common.download': 'Download',
    'common.share': 'Share',
    'common.logout': 'Sign out',
    'common.notifications': 'Notifications',
    'common.all': 'All',
    'common.new': 'New',
    'common.yes': 'Yes',
    'common.no': 'No',
    'common.language': 'Language',

    // Navigation groups
    'nav.group.office': 'Office',
    'nav.group.planning': 'Planning',
    'nav.group.admin': 'Administration',

    // Navigation items
    'nav.dashboard': 'Overview',
    'nav.files': 'Files & Office',
    'nav.notes': 'Notes & Wiki',
    'nav.design': 'Design Studio',
    'nav.mail': 'Mail',
    'nav.chat': 'Team Chat',
    'nav.meet': 'Video Meet',
    'nav.contacts': 'Contacts (CRM)',
    'nav.calendar': 'Calendar',
    'nav.tasks': 'Tasks & Kanban',
    'nav.timesheet': 'Timesheet',
    'nav.settings': 'System Settings',
    'nav.install': 'Installer & Status',
    'nav.integrations': 'External Integrations',
    'nav.loadingPortal': 'Loading SuperOffice portal…',

    // Auth / Login
    'auth.subtitle': 'Sign in to the company portal',
    'auth.email': 'Email',
    'auth.password': 'Password',
    'auth.submit': 'Sign in',
    'auth.submitting': 'Signing in…',

    // Home / Dashboard / Launcher
    'home.dashboardTitle': 'Portal Overview',
    'home.dashboardSubtitle': 'Quick overview of files, announcements, emails, and tasks.',
    'home.launcherTitle': 'App Launcher',
    'home.launcherSubtitle': 'Choose a module to start working.',
    'home.modeDashboard': 'Dashboard',
    'home.modeLauncher': 'App Launcher',
    'home.desc.files': 'DMS folders and document editor',
    'home.desc.notes': 'Company knowledge base',
    'home.desc.design': 'Templates and visuals',
    'home.desc.mail': 'Email and AI triage',
    'home.desc.chat': 'Channels and direct messages',
    'home.desc.meet': 'Online meetings and calls',
    'home.desc.contacts': 'Customers, companies & vendors',
    'home.desc.calendar': 'Schedule events and meetings',
    'home.desc.tasks': 'Task management and boards',
    'home.desc.timesheet': 'Work hours and logs',
    'home.desc.settings': 'Users, custom roles & NAS',
    'home.desc.install': 'Service status & diagnostics',

    // Files
    'files.title': 'Files & Office',
    'files.mine': 'My Storage',
    'files.shared': 'Shared with me',
    'files.newDoc': 'New document',
    'files.newFolder': 'New folder',
    'files.upload': 'Upload file',
    'files.modalTitle': 'New document',
    'files.modalSubtitle': 'Click a file type — it will be created and opened in ONLYOFFICE right away.',
    'files.docNameLabel': 'Document name (optional)',
    'files.docNamePlaceholder': 'e.g. Price quote (or leave blank)',
    'files.colName': 'Name',
    'files.colSize': 'Size',
    'files.colVersion': 'Version',
    'files.colShared': 'Shared with',
    'files.colUploadedBy': 'Uploaded by',
    'files.colActions': 'Actions',
    'files.onlyMe': 'Only me',
    'files.empty': 'No files yet. Upload your first document (.docx, .xlsx, .pptx, .pdf…).',

    // Mail
    'mail.new': 'New email',
    'mail.activeAccount': 'Active account',
    'mail.folders': 'Folders',
    'mail.manageAccounts': 'Manage accounts',
    'mail.searchPlaceholder': 'Search messages…',
    'mail.filterAll': 'All',
    'mail.filterImportant': 'Important (AI)',
    'mail.filterUnseen': 'Unread',
    'mail.filterFlagged': 'Starred',
    'mail.reply': 'Reply',
    'mail.replyAll': 'Reply all',
    'mail.forward': 'Forward',
    'mail.noSelection': 'No message selected',
    'mail.noSelectionHint': 'Select an email from the list on the left or click New email.',
    'mail.emptyFolder': 'No messages in this folder.',
    'mail.saveToNas': 'To NAS',
    'mail.plainText': 'Plain text',
    'mail.aiSort': 'AI Sort',
    'mail.aiSorting': 'Sorting…',

    // Design studio
    'design.new': 'New',
    'design.openNas': 'Open from NAS',
    'design.printExport': 'Print & Export',
    'design.saveProject': 'Save project',
    'design.saveNas': 'Save to NAS',
    'design.tabTemplates': 'Templates',
    'design.tabPhotos': 'Photos',
    'design.tabElements': 'Elements',
    'design.tabAi': 'AI & Photo',
    'design.tabStyle': 'Style',
    'design.tabLayers': 'Layers',
    'design.toolSelect': 'Select',
    'design.toolBrush': 'Brush',
    'design.toolCrop': 'Crop',
    'design.toolBgErase': 'Erase bg',
    'design.applyCrop': 'Apply crop',
    'design.addPage': 'Add page',
    'design.duplicatePage': 'Duplicate',

    // Settings
    'settings.tabGeneral': 'General',
    'settings.tabStorage': 'NAS Storage',
    'settings.tabUsers': 'Users & Roles',
    'settings.tabAi': 'AI Assistant',
    'settings.tabModules': 'Modules & Integrations',
    'settings.tabOffice': 'SuperOffice & URLs',
    'settings.tabAudit': 'Audit Log',
    'settings.defaultLanguage': 'System default language',
    'settings.defaultLanguageHint': 'Used for users who have not picked a personal language.',
    'settings.userLanguage': 'Your personal language',
    'settings.userLanguageHint': 'Switches the interface language for your browser.',
  },
} as const;

export type TranslationKey = keyof (typeof TRANSLATIONS)['cs'];

interface I18nContextValue {
  lang: AppLang;
  defaultLang: AppLang;
  setLang: (next: AppLang, persistToServer?: boolean) => void;
  setDefaultLang: (next: AppLang) => void;
  t: (key: TranslationKey) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [defaultLang, setDefaultLangState] = useState<AppLang>('cs');
  const [lang, setLangState] = useState<AppLang>('cs');

  useEffect(() => {
    try {
      const savedDefault = window.localStorage.getItem(DEFAULT_LANG_KEY);
      const def: AppLang = savedDefault === 'en' ? 'en' : 'cs';
      setDefaultLangState(def);
      const savedUser = window.localStorage.getItem(USER_LANG_KEY);
      const initial: AppLang = savedUser === 'en' || savedUser === 'cs' ? savedUser : def;
      setLangState(initial);
      document.documentElement.lang = initial;
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    applyDomTranslation(lang);
    if (lang !== 'en') return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new MutationObserver(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        applyDomTranslation('en');
      }, 60);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [lang]);

  const setLang = useCallback((next: AppLang, persistToServer = true) => {
    setLangState(next);
    try {
      window.localStorage.setItem(USER_LANG_KEY, next);
      document.documentElement.lang = next;
    } catch {
      // ignore
    }
    if (persistToServer) {
      apiFetch('/auth/me/language', {
        method: 'PATCH',
        body: JSON.stringify({ language: next }),
      }).catch(() => undefined);
    }
  }, []);

  const setDefaultLang = useCallback((next: AppLang) => {
    setDefaultLangState(next);
    try {
      window.localStorage.setItem(DEFAULT_LANG_KEY, next);
      const savedUser = window.localStorage.getItem(USER_LANG_KEY);
      if (!savedUser) {
        setLangState(next);
        document.documentElement.lang = next;
      }
    } catch {
      // ignore
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey): string => {
      return TRANSLATIONS[lang][key] ?? TRANSLATIONS.cs[key] ?? key;
    },
    [lang]
  );

  const value = useMemo(
    () => ({ lang, defaultLang, setLang, setDefaultLang, t }),
    [lang, defaultLang, setLang, setDefaultLang, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      lang: 'cs',
      defaultLang: 'cs',
      setLang: () => undefined,
      setDefaultLang: () => undefined,
      t: (key) => TRANSLATIONS.cs[key] ?? key,
    };
  }
  return ctx;
}

export function LanguageToggle({ className = '' }: { className?: string }) {
  const { lang, setLang } = useI18n();
  return (
    <div
      className={`inline-flex items-center rounded-lg border border-slate-700/70 bg-slate-800/80 p-0.5 text-[10px] font-bold ${className}`}
      role="group"
      aria-label="Language switcher"
    >
      <button
        type="button"
        onClick={() => setLang('cs')}
        className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
          lang === 'cs' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
        }`}
      >
        CZ
      </button>
      <button
        type="button"
        onClick={() => setLang('en')}
        className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
          lang === 'en' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
        }`}
      >
        EN
      </button>
    </div>
  );
}
