'use client';

import { AppShell } from '@/components/AppShell';
import { PlugZap } from 'lucide-react';

export default function IntegrationsPlaceholderPage() {
  return (
    <AppShell>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8">
        <PlugZap className="h-8 w-8 text-blue-600 mb-3" aria-hidden="true" />
        <h1 className="text-xl font-semibold mb-2">Integrace Revizor & WorkPro (Fáze 2)</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xl">
          Jednotné přihlášení (SSO / OIDC), obousměrná synchronizace zakázek a expirací revizí a
          automatické ukládání vygenerovaných PDF protokolů přímo do složek zákazníků v DMS.
        </p>
      </div>
    </AppShell>
  );
}
