'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { OnlyOfficeEditorConfig } from '@superoffice/shared';
import { apiFetch } from '@/lib/api';
import { ArrowLeft } from 'lucide-react';

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (id: string, config: Record<string, unknown>) => { destroyEditor?: () => void };
    };
  }
}

export default function OnlyOfficeEditorPage() {
  const { fileId } = useParams<{ fileId: string }>();
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('Dokument');
  const [isPdf, setIsPdf] = useState(false);

  useEffect(() => {
    let mounted = true;
    let editorInstance: { destroyEditor?: () => void } | null = null;

    async function init() {
      try {
        const data = await apiFetch<OnlyOfficeEditorConfig>(`/onlyoffice/config/${fileId}`);
        if (!mounted) return;
        setTitle(data.config.document.title);
        setIsPdf(data.config.documentType === 'pdf');

        const rawDocUrl = (data.documentServerUrl ?? '').replace(/\/$/, '');
        const isEnvLocal = !rawDocUrl || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawDocUrl);
        const isBrowserLocal = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
        const docServerUrl =
          isEnvLocal && !isBrowserLocal
            ? `${window.location.protocol}//${window.location.hostname}:6702`
            : rawDocUrl;
        const scriptUrl = `${docServerUrl}/web-apps/apps/api/documents/api.js`;
        await new Promise<void>((resolve, reject) => {
          if (window.DocsAPI) return resolve();
          const script = document.createElement('script');
          script.src = scriptUrl;
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error(`Nepodařilo se načíst SuperOffice Editor z ${scriptUrl}`));
          document.body.appendChild(script);
        });

        if (!mounted || !window.DocsAPI) return;
        editorInstance = new window.DocsAPI.DocEditor('onlyoffice-editor-root', {
          ...data.config,
          width: '100%',
          height: '100%',
        });
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Chyba při otevírání editoru.');
      }
    }

    init();
    return () => {
      mounted = false;
      editorInstance?.destroyEditor?.();
    };
  }, [fileId]);

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-white">
      <header className="h-12 px-4 flex items-center gap-3 border-b border-slate-800 shrink-0">
        <Link href="/files" className="inline-flex items-center gap-1.5 text-sm text-slate-300 hover:text-white shrink-0">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Zpět na soubory
        </Link>
        <span className="text-slate-600">|</span>
        <span className="text-sm font-medium truncate">{title}</span>
        {isPdf && (
          <span className="ml-auto hidden sm:inline-flex items-center rounded-md bg-blue-500/20 text-blue-200 px-2.5 py-1 text-xs">
            Pro úpravu textu klikni v SuperOffice Editoru na <strong className="mx-1">„Upravit PDF“</strong> (nebo přepínač vpravo nahoře)
          </span>
        )}
      </header>

      <div className="flex-1 min-h-0 relative">
        {error ? (
          <div className="p-8 text-sm text-red-400">
            <p className="font-semibold mb-1">Editor nelze otevřít</p>
            <p>{error}</p>
          </div>
        ) : (
          <div id="onlyoffice-editor-root" className="w-full h-full" />
        )}
      </div>
    </div>
  );
}
