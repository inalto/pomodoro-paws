// See-through backgrounds for the desktop app: the page background of the main window, and the
// panel behind the character in the mini window, can let the desktop show through.
//
// Only background layers fade. The character, the digits, the text and the controls stay fully
// opaque, and text never sits directly on a faded layer:
//
// - Main window: the page background (BackgroundLayer, and the page colour under it) takes the
//   chosen opacity. Every surface that carries text (cards, the navigation, buttons, fields,
//   dialogs, toasts: everything painted with `--surface`) stays at least SURFACE_FLOOR opaque, and
//   the few texts that sit on the page itself (page titles and intros, the History day switcher, the
//   loading line) get a small plate of that same surface (components.css).
// - Mini window: the square panel takes the chosen opacity, down to nothing; the time and the
//   phase sit on a plate that is at least SURFACE_FLOOR opaque.
//
// Why SURFACE_FLOOR keeps AA whatever is behind the window: a translucent layer over the desktop
// shows `alpha × surface + (1 − alpha) × desktop` in every channel, so its luminance lies between
// the two extremes "surface over black" and "surface over white". In the light theme the text is
// darker than both, in the dark theme lighter than both, so the contrast is lowest at one of the
// two extremes. src/__tests__/translucency.test.ts computes both for every text colour of both
// themes (from tokens.css) at the floor: all reach 4.5:1 (the tightest, --danger on the light
// surface, needs 0.90). A blurred or busy desktop changes nothing: every pixel of it lies between
// black and white.
//
// Where it works: the desktop app only, never the browser build (a web page cannot be see-through)
// nor the phone apps (no desktop behind them). The mini window is transparent on every desktop
// system already; the main window is made transparent only on Windows (src-tauri/src/windows.rs),
// so the app slider is shown only there. Even there the window shows nothing of the desktop at
// 100 %: its webview has an opaque background (the page colour) from before the window first
// appears, and becomes see-through only while the opacity is below 100 % (`useTranslucency`).
import { onScopeDispose, watch, watchEffect, type Ref } from 'vue';
import { isDark } from '@/composables/useTheme';
import { IS_TAURI } from '@/config';
import { isMobileDevice } from '@/platform';
import { app } from '@/stores/app';

/** The lowest opacity (whole percent) of a surface that carries text. */
export const SURFACE_FLOOR = 92;

/** Which of the two sliders can work here. */
export interface TranslucencySupport {
  /** The main window can be see-through (desktop app on Windows). */
  app: boolean;
  /** The mini window's panel can fade (desktop app: the mini window is transparent everywhere). */
  mini: boolean;
}

/** The main window is created transparent only on Windows (see src-tauri/src/windows.rs). */
function isWindows(): boolean {
  return typeof navigator !== 'undefined' && /Windows NT/i.test(navigator.userAgent);
}

export function translucencySupport(): TranslucencySupport {
  const desktopApp = IS_TAURI && !isMobileDevice();
  return { app: desktopApp && isWindows(), mini: desktopApp };
}

/** The opacity (whole percent) of the surfaces that carry text, for a background opacity. */
export function surfaceOpacity(opacity: number): number {
  return Math.min(100, Math.max(SURFACE_FLOOR, Math.round(opacity)));
}

const ATTRIBUTE = 'translucent';
const BG_VAR = '--pk-bg-opacity';
const SURFACE_VAR = '--pk-surface-mix';

/** The main window's background opacity in effect here (100 = opaque, also where unsupported). */
export function appOpacityHere(support: TranslucencySupport = translucencySupport()): number {
  const value = app.prefs.appearance?.appOpacity;
  return support.app && typeof value === 'number' && value < 100 ? value : 100;
}

/** The mini window's panel opacity in effect here; `pip` = the browser Picture-in-Picture window
 *  (opaque by nature, so its panel stays as it always was). */
export function miniOpacityHere(pip: boolean, support: TranslucencySupport = translucencySupport()): number {
  const value = app.prefs.appearance?.miniOpacity;
  return support.mini && !pip && typeof value === 'number' && value < 100 ? Math.max(0, value) : 100;
}

/**
 * Keep `<html>` and the webview in step with the main window's opacity:
 * `data-translucent="true"`, `--pk-bg-opacity` (0.3 … 1) and `--pk-surface-mix` (92% … 100%)
 * while it is below 100 %; nothing at all at 100 %, so an opaque window is exactly what it always
 * was. `active` is false in the mini window (it handles its own panel) and until the route is known.
 */
export function useTranslucency(active: Ref<boolean>): void {
  const support = translucencySupport();
  if (!support.app) return;
  watchEffect(() => apply(active.value ? appOpacityHere(support) : 100), { flush: 'sync' });
  // The webview under the page: opaque (in the page colour) unless the page is see-through. The
  // host paints it opaque before the window first appears (src-tauri/src/windows.rs), so a 100 %
  // window never shows the desktop, not even while the page loads or the window is resized.
  // Only the main page touches it: the mini window runs this same App with `active` false, and
  // its webview must stay as the host built it, transparent (Windows refuses the call there).
  let touched = false;
  watch(
    [() => active.value && appOpacityHere(support) < 100, isDark],
    ([seeThrough, dark]) => {
      if (!active.value && !touched) return;
      touched = true;
      void setWebviewBackground(seeThrough, dark);
    },
  );
  onScopeDispose(() => {
    apply(100);
    if (touched) void setWebviewBackground(false, isDark.value);
  });
}

/** `--bg` of tokens.css, light and dark: what shows before the page paints. */
const PAGE_COLOUR = { light: [0xfb, 0xf3, 0xe6], dark: [0x24, 0x1f, 0x1b] } as const;

async function setWebviewBackground(seeThrough: boolean, dark: boolean): Promise<void> {
  try {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    const [r, g, b] = PAGE_COLOUR[dark ? 'dark' : 'light'];
    await getCurrentWebview().setBackgroundColor(seeThrough ? [0, 0, 0, 0] : [r, g, b, 255]);
  } catch (error) {
    console.error('[pk] could not change the window background', error);
  }
}

function apply(opacity: number): void {
  const root = document.documentElement;
  if (opacity < 100) {
    root.dataset[ATTRIBUTE] = 'true';
    root.style.setProperty(BG_VAR, String(opacity / 100));
    root.style.setProperty(SURFACE_VAR, `${surfaceOpacity(opacity)}%`);
  } else {
    delete root.dataset[ATTRIBUTE];
    root.style.removeProperty(BG_VAR);
    root.style.removeProperty(SURFACE_VAR);
  }
}
