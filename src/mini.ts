// The mini view: a small always-on-top square with only the character and the time.
// Desktop (Tauri): a second native window managed by the Rust host. Browser: Document Picture-in-Picture.
import { createApp, type App as VueApp } from 'vue';
import { IS_TAURI } from '@/config';
import { t } from '@/i18n';

interface DocumentPictureInPictureApi {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

/** What is needed to tear the browser mini view down. */
interface PipSession {
  win: Window;
  dispose: () => void;
}

const STYLE_MARK = 'data-pk-mini-style';
const MOUNT_ID = 'pk-mini-app';

let pip: PipSession | null = null;

function pipApi(): DocumentPictureInPictureApi | null {
  if (typeof window === 'undefined' || !('documentPictureInPicture' in window)) return null;
  return (window as unknown as { documentPictureInPicture: DocumentPictureInPictureApi }).documentPictureInPicture;
}

/** Phones and tablets cannot float a window above other apps. */
function isMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return true;
  // iPadOS presents itself as a Mac; a real Mac has no touch points.
  return /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
}

/** True if a mini view can be opened here (Tauri desktop, or a browser with Document Picture-in-Picture). */
export function miniSupported(): boolean {
  if (IS_TAURI) return !isMobile();
  return pipApi() !== null;
}

/** Copy the opener's style sheets into `target`, replacing an earlier copy. */
function copyStyles(source: Document, target: Document): void {
  const fresh: HTMLElement[] = [];
  for (const sheet of Array.from(source.styleSheets)) {
    let css: string | null = null;
    try {
      css = Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n');
    } catch {
      css = null; // rules not readable: fall back to linking the same file
    }
    if (css !== null) {
      const style = target.createElement('style');
      style.textContent = css;
      if (sheet.media.mediaText) style.media = sheet.media.mediaText;
      fresh.push(style);
    } else if (sheet.href) {
      const link = target.createElement('link');
      link.rel = 'stylesheet';
      link.href = sheet.href;
      fresh.push(link);
    }
  }
  target.head.querySelectorAll(`[${STYLE_MARK}]`).forEach((node) => node.remove());
  for (const node of fresh) {
    node.setAttribute(STYLE_MARK, '');
    target.head.appendChild(node);
  }
}

/** Mirror `lang` and every `data-*` attribute (theme, phase, motion) of the opener's <html>. */
function copyRootAttributes(source: Document, target: Document): void {
  const from = source.documentElement;
  const to = target.documentElement;
  for (const name of to.getAttributeNames()) {
    if (name.startsWith('data-') && !from.hasAttribute(name)) to.removeAttribute(name);
  }
  for (const name of from.getAttributeNames()) {
    if (name.startsWith('data-') || name === 'lang') to.setAttribute(name, from.getAttribute(name) ?? '');
  }
}

async function openPip(api: DocumentPictureInPictureApi): Promise<void> {
  if (pip && !pip.win.closed) {
    pip.win.focus();
    return;
  }
  // Must be the first await: the request needs the user's click to still be "fresh".
  const win = await api.requestWindow({ width: 200, height: 200 });
  let app: VueApp | null = null;
  const observers: MutationObserver[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    observers.forEach((o) => o.disconnect());
    app?.unmount();
    win.document.getElementById(MOUNT_ID)?.remove();
    if (pip?.win === win) pip = null;
  };
  pip = { win, dispose };
  win.addEventListener('pagehide', dispose);

  try {
    // Same module instance as the opener's, so the mini view shares the reactive store.
    const { default: MiniPage } = await import('@/pages/MiniPage.vue');
    if (disposed) return;
    const target = win.document;
    target.title = t.mini.label;
    copyRootAttributes(document, target);
    copyStyles(document, target);

    const attrs = new MutationObserver(() => copyRootAttributes(document, target));
    attrs.observe(document.documentElement, { attributes: true });
    const styles = new MutationObserver(() => copyStyles(document, target));
    styles.observe(document.head, { childList: true, subtree: true, characterData: true });
    observers.push(attrs, styles);

    const host = target.createElement('div');
    host.id = MOUNT_ID;
    target.body.appendChild(host);
    app = createApp(MiniPage, { pip: true });
    app.mount(host);
  } catch (error) {
    dispose();
    win.close();
    throw error;
  }
}

/** Open the always-on-top mini view (and hide the main window on desktop). */
export async function openMini(): Promise<void> {
  if (!miniSupported()) throw new Error(t.mini.errorUnsupported);
  try {
    if (IS_TAURI) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('mini_show');
      return;
    }
    const api = pipApi();
    if (api) await openPip(api);
  } catch {
    throw new Error(t.mini.errorOpen);
  }
}

/** Close the mini view and bring the main window back. */
export async function closeMini(): Promise<void> {
  try {
    if (IS_TAURI) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('mini_hide');
      return;
    }
    if (pip) {
      const { win, dispose } = pip;
      win.close();
      dispose(); // 'pagehide' also does this; calling it here makes the cleanup immediate
    }
  } catch {
    throw new Error(t.mini.errorClose);
  }
}
