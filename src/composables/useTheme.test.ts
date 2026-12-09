import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendForTests } from '@/backend';
import { createFakeBackend } from '@/backend/fake';
import { __resetForTests, initApp, savePrefs, selectPhase } from '@/stores/app';
import { __resetThemeForTests, isDark, reducedMotion, useTheme } from './useTheme';

const DARK = '(prefers-color-scheme: dark)';
const REDUCED = '(prefers-reduced-motion: reduce)';

/** A controllable `window.matchMedia`. */
function stubMatchMedia(initial: Record<string, boolean>) {
  const state = new Map(Object.entries(initial));
  const listeners = new Map<string, Set<() => void>>();
  const matchMedia = vi.fn((query: string) => ({
    media: query,
    get matches() {
      return state.get(query) ?? false;
    },
    addEventListener: (_type: string, listener: () => void) => {
      if (!listeners.has(query)) listeners.set(query, new Set());
      listeners.get(query)?.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.get(query)?.delete(listener);
    },
  }));
  vi.stubGlobal('matchMedia', matchMedia);
  return {
    set(query: string, matches: boolean) {
      state.set(query, matches);
      for (const listener of listeners.get(query) ?? []) listener();
    },
    listenerCount: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
  };
}

const root = document.documentElement;

describe('useTheme', () => {
  let style: HTMLStyleElement;
  let meta: HTMLMetaElement;

  beforeEach(async () => {
    setBackendForTests(createFakeBackend());
    await initApp();
    // The two values of the page background token, as in tokens.css.
    style = document.createElement('style');
    style.textContent = ":root { --bg: #fbf3e6; } :root[data-theme='dark'] { --bg: #241f1b; }";
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#000000';
    document.head.append(style, meta);
  });

  afterEach(() => {
    __resetThemeForTests();
    __resetForTests();
    setBackendForTests(null);
    style.remove();
    meta.remove();
    for (const name of ['theme', 'phase', 'motion']) delete root.dataset[name];
    vi.unstubAllGlobals();
  });

  it('follows the operating system while the preference is "system"', () => {
    const media = stubMatchMedia({ [DARK]: true, [REDUCED]: false });
    const theme = useTheme();

    expect(theme.isDark.value).toBe(true);
    expect(theme.reducedMotion.value).toBe(false);
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.motion).toBe('full');

    media.set(DARK, false);
    media.set(REDUCED, true);
    expect(root.dataset.theme).toBe('light');
    expect(root.dataset.motion).toBe('reduced');
    expect(isDark.value).toBe(false);
    expect(reducedMotion.value).toBe(true);
  });

  it('lets the user override the operating system, at once', async () => {
    const media = stubMatchMedia({ [DARK]: true, [REDUCED]: true });
    useTheme();

    const saving = savePrefs({ theme: 'light', motion: 'full' });
    expect(root.dataset.theme).toBe('light'); // before the core has even answered
    expect(root.dataset.motion).toBe('full');
    await saving;

    media.set(DARK, false);
    await savePrefs({ theme: 'dark', motion: 'reduced' });
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.motion).toBe('reduced');

    media.set(REDUCED, false);
    expect(root.dataset.motion).toBe('reduced');
  });

  it('publishes the current phase', async () => {
    stubMatchMedia({});
    useTheme();
    expect(root.dataset.phase).toBe('focus');

    await selectPhase('short_break');
    expect(root.dataset.phase).toBe('short_break');
    await selectPhase('long_break');
    expect(root.dataset.phase).toBe('long_break');
  });

  it('keeps <meta name="theme-color"> equal to the page background', async () => {
    stubMatchMedia({ [DARK]: false });
    useTheme();
    expect(meta.content).toBe('#fbf3e6');

    await savePrefs({ theme: 'dark' });
    expect(meta.content).toBe('#241f1b');
  });

  it('leaves the theme color alone when the token cannot be read', () => {
    style.remove();
    stubMatchMedia({});
    useTheme();
    expect(meta.content).toBe('#000000');
  });

  it('installs once per window, however many components call it', () => {
    const media = stubMatchMedia({ [DARK]: true });
    useTheme();
    useTheme();
    useTheme();
    expect(media.listenerCount()).toBe(2);

    __resetThemeForTests();
    expect(media.listenerCount()).toBe(0);
  });

  it('works where matchMedia does not exist', () => {
    vi.stubGlobal('matchMedia', undefined);
    useTheme();
    expect(root.dataset.theme).toBe('light');
    expect(root.dataset.motion).toBe('full');
  });
});
