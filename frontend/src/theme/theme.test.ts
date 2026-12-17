import { describe, expect, it } from 'vitest';
import html from '../../index.html?raw';
import { STORAGE_KEY, isThemeChoice, nextTheme, readTheme, resolveTheme, storeTheme } from './theme';

const memory = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  };
};
const throwing = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
  removeItem: () => { throw new Error('blocked'); },
};

describe('theme choice', () => {
  it('defaults to system when nothing, junk or a blocked store is there', () => {
    expect(readTheme(memory())).toBe('system');
    const s = memory(); s.setItem(STORAGE_KEY, 'purple');
    expect(readTheme(s)).toBe('system');
    expect(readTheme(throwing)).toBe('system');
    expect(readTheme(null)).toBe('system');
  });

  it('stores light and dark, and clears the key for system', () => {
    const s = memory();
    storeTheme('dark', s); expect(readTheme(s)).toBe('dark');
    storeTheme('light', s); expect(readTheme(s)).toBe('light');
    storeTheme('system', s); expect(s.m.has(STORAGE_KEY)).toBe(false);
  });

  it('never throws when storage is blocked', () => {
    expect(() => storeTheme('dark', throwing)).not.toThrow();
  });

  it('resolves system from the OS preference and leaves explicit choices alone', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('cycles system -> light -> dark -> system', () => {
    expect(nextTheme('system')).toBe('light');
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('system');
    expect(isThemeChoice('dark')).toBe(true);
    expect(isThemeChoice('x')).toBe(false);
  });

  it('index.html applies the stored theme before first paint, with the same key and rule', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const inline = head.match(/<script>([\s\S]*?)<\/script>/);
    expect(inline, 'an inline (non-module) script in <head>').toBeTruthy();
    const src = inline![1];
    expect(src).toContain(`'${STORAGE_KEY}'`);
    expect(src).toContain('prefers-color-scheme: dark');
    expect(src).toContain("classList.toggle('dark'");
    expect(src).toMatch(/try\s*\{/);
    // It must run before the app bundle.
    expect(head.indexOf('<script>')).toBeLessThan(html.indexOf('type="module"'));
  });
});
