import { useEffect, useState } from 'react';

/**
 * Light / dark / system theme. The choice is kept in localStorage (wrapped in try/catch: storage can be blocked)
 * and applied as the `dark` class on <html>. index.html runs the same logic inline before the first paint, so the
 * page never flashes the wrong theme; keep STORAGE_KEY and the resolution rule in step with that script.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const STORAGE_KEY = 'vigil-theme';
export const THEME_CHOICES: ThemeChoice[] = ['light', 'dark', 'system'];
const EVENT = 'vigil-theme-change';

export function isThemeChoice(v: unknown): v is ThemeChoice {
  return v === 'light' || v === 'dark' || v === 'system';
}

/** Stored choice, or 'system' when nothing (or something invalid) is stored or storage is unavailable. */
export function readTheme(storage: Pick<Storage, 'getItem'> | null = safeStorage()): ThemeChoice {
  try {
    const v = storage?.getItem(STORAGE_KEY);
    return isThemeChoice(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function storeTheme(choice: ThemeChoice, storage: Pick<Storage, 'setItem' | 'removeItem'> | null = safeStorage()): void {
  try {
    if (choice === 'system') storage?.removeItem(STORAGE_KEY);
    else storage?.setItem(STORAGE_KEY, choice);
  } catch {
    /* storage blocked (private mode, policy): the choice still applies for this page view */
  }
}

export function resolveTheme(choice: ThemeChoice, systemPrefersDark: boolean): ResolvedTheme {
  if (choice === 'system') return systemPrefersDark ? 'dark' : 'light';
  return choice;
}

/** The next choice for the top-bar button: system -> light -> dark -> system. */
export function nextTheme(choice: ThemeChoice): ThemeChoice {
  return choice === 'system' ? 'light' : choice === 'light' ? 'dark' : 'system';
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function systemDark(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function applyTheme(choice: ThemeChoice): ResolvedTheme {
  const resolved = resolveTheme(choice, systemDark());
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    // Switch instantly: no colour transitions across the whole page.
    root.classList.add('vg-no-transitions');
    root.classList.toggle('dark', resolved === 'dark');
    root.dataset.theme = choice;
    window.setTimeout(() => root.classList.remove('vg-no-transitions'), 0);
  }
  return resolved;
}

export function setTheme(choice: ThemeChoice): void {
  storeTheme(choice);
  applyTheme(choice);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: choice }));
}

/** React hook: the stored choice, the theme actually shown, and a setter. Follows the OS while on 'system'. */
export function useTheme(): { choice: ThemeChoice; resolved: ResolvedTheme; setTheme: (c: ThemeChoice) => void } {
  const [choice, setChoice] = useState<ThemeChoice>(() => readTheme());
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(readTheme(), systemDark()));

  useEffect(() => {
    const sync = () => {
      const c = readTheme();
      setChoice(c);
      setResolved(applyTheme(c));
    };
    const onChange = (e: Event) => {
      const c = (e as CustomEvent).detail;
      if (isThemeChoice(c)) { setChoice(c); setResolved(resolveTheme(c, systemDark())); }
    };
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onSystem = () => { if (readTheme() === 'system') sync(); };
    window.addEventListener(EVENT, onChange);
    window.addEventListener('storage', sync);       // another tab changed it
    mq?.addEventListener?.('change', onSystem);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener('storage', sync);
      mq?.removeEventListener?.('change', onSystem);
    };
  }, []);

  return { choice, resolved, setTheme };
}

export const THEME_LABEL: Record<ThemeChoice, string> = {
  light: 'Light',
  dark: 'Dark',
  system: 'System',
};
