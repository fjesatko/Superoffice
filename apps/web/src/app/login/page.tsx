'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Fingerprint, Sparkles } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { isBiometricSupported, loginWithBiometricPasskey } from '@/lib/webauthn';
import { StarryNightCanvas } from '@/components/StarryNightCanvas';
import { LanguageToggle, useI18n } from '@/lib/i18n';

export default function LoginPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [email, setEmail] = useState('admin@firma.cz');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [bioLoading, setBioLoading] = useState(false);
  const [bioSupported, setBioSupported] = useState(false);

  useEffect(() => {
    setBioSupported(isBiometricSupported());
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      router.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Přihlášení se nezdařilo.');
    } finally {
      setLoading(false);
    }
  }

  async function handleBiometricLogin() {
    setError(null);
    setBioLoading(true);
    try {
      await loginWithBiometricPasskey(email);
      router.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometrické přihlášení se nezdařilo.');
    } finally {
      setBioLoading(false);
    }
  }

  return (
    <main className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden bg-slate-950 text-white">
      <StarryNightCanvas />

      {/* Subtle horizon silhouette glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 h-48 bg-gradient-to-t from-indigo-950/60 via-slate-950/20 to-transparent"
      />

      {/* Frosted glass login card */}
      <div className="relative z-10 w-full max-w-sm rounded-3xl bg-slate-900/55 backdrop-blur-xl border border-white/15 p-7 shadow-[0_24px_80px_rgba(2,6,23,0.75)]">
        <div className="flex items-start justify-between gap-3 mb-7">
          <div className="flex items-center gap-3.5">
            <img
              src="/brand/superoffice-icon.svg"
              alt="SuperOffice"
              className="h-11 w-11 shrink-0 rounded-2xl shadow-lg shadow-blue-500/30 ring-1 ring-white/20"
            />
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-white flex items-center gap-1.5">
                SuperOffice
                <Sparkles className="h-4 w-4 text-sky-300" aria-hidden="true" />
              </h1>
              <p className="text-xs text-slate-300/80">{t('auth.subtitle')}</p>
            </div>
          </div>
          <LanguageToggle />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-medium text-slate-200 mb-1.5">
              {t('auth.email')}
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="username webauthn"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400/70 focus:border-sky-400/70 transition"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-medium text-slate-200 mb-1.5">
              {t('auth.password')}
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400/70 focus:border-sky-400/70 transition"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-400/30 bg-red-950/50 px-3 py-2 text-xs text-red-200"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || bioLoading}
            className="w-full rounded-xl bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 hover:from-sky-400 hover:via-blue-500 hover:to-indigo-500 disabled:opacity-60 text-white font-semibold py-2.5 text-sm shadow-lg shadow-blue-900/40 transition-all cursor-pointer"
          >
            {loading ? 'Přihlašuji…' : 'Přihlásit se'}
          </button>
        </form>

        {bioSupported && (
          <div className="mt-4 pt-4 border-t border-white/10">
            <button
              type="button"
              disabled={loading || bioLoading}
              onClick={handleBiometricLogin}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/12 text-slate-100 font-medium py-2.5 text-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              <Fingerprint className="h-4 w-4 text-sky-300" aria-hidden="true" />
              {bioLoading ? 'Ověřuji biometriku…' : 'Přihlásit biometrikou (Touch ID / Face ID)'}
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
