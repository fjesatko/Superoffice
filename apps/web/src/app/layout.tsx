import type { Metadata, Viewport } from 'next';
import './globals.css';
import { PwaRegister } from '@/components/PwaRegister';
import { LanguageProvider } from '@/lib/i18n';

export const metadata: Metadata = {
  title: 'SuperOffice – Firemní portál',
  description: 'Firemní PWA kancelářský portál s ONLYOFFICE Docs, DMS a integrací Revizor a WorkPro.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#2563eb',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="cs">
      <body className="bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 antialiased">
        <LanguageProvider>
          <PwaRegister />
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
