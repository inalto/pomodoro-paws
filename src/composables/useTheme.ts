// Resolves the theme and motion preferences against the operating system and publishes the result where
// the stylesheet expects it (see src/styles/tokens.css):
//   <html data-theme="light|dark" data-phase="focus|short_break|long_break" data-motion="reduced|full">
// plus <meta name="theme-color">, so the browser chrome matches the page background.
import { computed, effectScope, ref, watchEffect } from 'vue';
import type { ComputedRef, EffectScope } from 'vue';
import { app } from '@/stores/app';

const DARK_QUERY = '(prefers-color-scheme: dark)';
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
/** The token used as page background; its value becomes the theme color. */
const THEME_COLOR_TOKEN = '--bg';

const osDark = ref(false);
const osReduced = ref(false);

/** True when the dark theme is in effect (the user's choice, or the OS setting when "system"). */
export const isDark: ComputedRef<boolean> = computed(() =>
  app.prefs.theme === 'dark' || (app.prefs.theme === 'system' && osDark.value));

/** True when animations must be kept to a minimum (the user's choice, or the OS setting when "system"). */
export const reducedMotion: ComputedRef<boolean> = computed(() =>
  app.prefs.motion === 'reduced' || (app.prefs.motion === 'system' && osReduced.value));

let scope: EffectScope | null = null;
let cleanups: (() => void)[] = [];

function track(query: string, target: { value: boolean }): void {
  if (typeof window.matchMedia !== 'function') return;
  const media = window.matchMedia(query);
  const sync = (): void => {
    target.value = media.matches;
  };
  sync();
  media.addEventListener('change', sync);
  cleanups.push(() => media.removeEventListener('change', sync));
}

function syncThemeColor(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) return;
  const color = getComputedStyle(document.documentElement).getPropertyValue(THEME_COLOR_TOKEN).trim();
  if (color !== '' && meta.content !== color) meta.content = color;
}

function install(): void {
  track(DARK_QUERY, osDark);
  track(REDUCED_QUERY, osReduced);
  // Synchronous, so a change of preference is on screen in the same frame.
  watchEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = isDark.value ? 'dark' : 'light';
    root.dataset.phase = app.timer.phase;
    root.dataset.motion = reducedMotion.value ? 'reduced' : 'full';
    syncThemeColor();
  }, { flush: 'sync' });
}

/**
 * Start keeping `<html>` in sync (once per window; later calls only return the refs).
 * Components that just need the values can import `isDark` / `reducedMotion` directly.
 */
export function useTheme(): { isDark: ComputedRef<boolean>; reducedMotion: ComputedRef<boolean> } {
  if (!scope) {
    scope = effectScope(true);
    scope.run(install);
  }
  return { isDark, reducedMotion };
}

/** Tests only: stop syncing and forget the OS settings. */
export function __resetThemeForTests(): void {
  scope?.stop();
  scope = null;
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  osDark.value = false;
  osReduced.value = false;
}
