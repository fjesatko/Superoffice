'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemePalette = 'blue' | 'emerald' | 'violet' | 'rose' | 'amber';

const MODE_KEY = 'superoffice.themeMode';
const PALETTE_KEY = 'superoffice.themePalette';

export const THEME_PALETTES: Array<{ id: ThemePalette; label: string; swatch: string }> = [
  { id: 'blue', label: 'Modrá', swatch: 'bg-blue-600' },
  { id: 'emerald', label: 'Zelená', swatch: 'bg-emerald-600' },
  { id: 'violet', label: 'Fialová', swatch: 'bg-violet-600' },
  { id: 'rose', label: 'Červená', swatch: 'bg-rose-600' },
  { id: 'amber', label: 'Oranžová', swatch: 'bg-amber-500' },
];

function applyThemeToDocument(mode: ThemeMode, palette: ThemePalette) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = mode === 'dark' || (mode === 'system' && prefersDark);

  root.classList.toggle('dark', isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';
  root.dataset.theme = palette;
  root.dataset.themeMode = mode;
}

interface ThemeContextValue {
  mode: ThemeMode;
  palette: ThemePalette;
  setMode: (mode: ThemeMode) => void;
  setPalette: (palette: ThemePalette) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'system',
  palette: 'blue',
  setMode: () => undefined,
  setPalette: () => undefined,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [palette, setPaletteState] = useState<ThemePalette>('blue');

  useEffect(() => {
    try {
      const savedMode = localStorage.getItem(MODE_KEY) as ThemeMode | null;
      const savedPalette = localStorage.getItem(PALETTE_KEY) as ThemePalette | null;
      const nextMode: ThemeMode =
        savedMode === 'light' || savedMode === 'dark' || savedMode === 'system' ? savedMode : 'system';
      const nextPalette: ThemePalette =
        savedPalette && THEME_PALETTES.some((p) => p.id === savedPalette) ? savedPalette : 'blue';
      setModeState(nextMode);
      setPaletteState(nextPalette);
      applyThemeToDocument(nextMode, nextPalette);
    } catch {
      applyThemeToDocument('system', 'blue');
    }
  }, []);

  useEffect(() => {
    applyThemeToDocument(mode, palette);
    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyThemeToDocument('system', palette);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [mode, palette]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setPalette = useCallback((next: ThemePalette) => {
    setPaletteState(next);
    try {
      localStorage.setItem(PALETTE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ mode, palette, setMode, setPalette }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeControls({ compact = false }: { compact?: boolean }) {
  const { mode, palette, setMode, setPalette } = useTheme();
  const modes: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
    { id: 'light', label: 'Světlý', icon: Sun },
    { id: 'dark', label: 'Tmavý', icon: Moon },
    { id: 'system', label: 'Systém', icon: Monitor },
  ];

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2'}>
      <div className="flex items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Režim zobrazení"
          className="inline-flex w-full items-center rounded-lg bg-slate-900/60 p-0.5 ring-1 ring-inset ring-slate-700/60"
        >
          {modes.map((m) => {
            const Icon = m.icon;
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                title={m.label}
                aria-label={m.label}
                aria-pressed={active}
                className={`flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1 text-[10px] font-medium transition-colors cursor-pointer ${
                  active ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                {!compact && <span className="truncate">{m.label}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between gap-1.5 px-0.5">
        <span className="text-[10px] text-slate-400">Vzhled</span>
        <div role="group" aria-label="Barevný vzhled aplikace" className="flex items-center gap-1.5">
          {THEME_PALETTES.map((p) => {
            const active = palette === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPalette(p.id)}
                title={p.label}
                aria-label={`Vzhled ${p.label}`}
                aria-pressed={active}
                className={`h-4 w-4 rounded-full transition-transform cursor-pointer ${p.swatch} ${
                  active ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-800 scale-110' : 'opacity-70 hover:opacity-100'
                }`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
