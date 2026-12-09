import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();

async function load(isTauri: boolean) {
  vi.resetModules();
  vi.doMock('@/config', () => ({ IS_TAURI: isTauri, APP_NAME: 'Test' }));
  vi.doMock('@tauri-apps/api/core', () => ({ invoke }));
  vi.doMock('@/pages/MiniPage.vue', () => ({ default: { render: () => null } }));
  return import('@/mini');
}

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
}

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const w = window as unknown as Record<string, unknown>;

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue(undefined);
  setUserAgent(DESKTOP_UA);
  delete w.documentPictureInPicture;
});

afterEach(() => {
  delete w.documentPictureInPicture;
  vi.doUnmock('@/config');
  vi.doUnmock('@tauri-apps/api/core');
  vi.doUnmock('@/pages/MiniPage.vue');
});

describe('miniSupported', () => {
  it('is false in a plain browser without the PiP API', async () => {
    const { miniSupported } = await load(false);
    expect(miniSupported()).toBe(false);
  });

  it('is true in a browser with Document Picture-in-Picture', async () => {
    w.documentPictureInPicture = { requestWindow: vi.fn() };
    const { miniSupported } = await load(false);
    expect(miniSupported()).toBe(true);
  });

  it('is true under Tauri on desktop', async () => {
    const { miniSupported } = await load(true);
    expect(miniSupported()).toBe(true);
  });

  it('is false under Tauri on a phone', async () => {
    setUserAgent('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Mobile');
    const { miniSupported } = await load(true);
    expect(miniSupported()).toBe(false);
  });
});

describe('openMini / closeMini under Tauri', () => {
  it('openMini calls mini_show', async () => {
    const { openMini } = await load(true);
    await openMini();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('mini_show');
  });

  it('closeMini calls mini_hide', async () => {
    const { closeMini } = await load(true);
    await closeMini();
    expect(invoke).toHaveBeenCalledWith('mini_hide');
  });

  it('a host failure becomes an Error with an Italian message', async () => {
    invoke.mockRejectedValue('window not found');
    const { openMini } = await load(true);
    await expect(openMini()).rejects.toThrow(/mini finestra/);
  });
});

describe('openMini / closeMini in the browser', () => {
  it('throws an Italian error when nothing is supported', async () => {
    const { openMini } = await load(false);
    await expect(openMini()).rejects.toThrow(/non è disponibile/);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('throws an Italian error when the PiP request is refused (no user gesture)', async () => {
    w.documentPictureInPicture = { requestWindow: vi.fn().mockRejectedValue(new DOMException('gesture', 'NotAllowedError')) };
    const { openMini } = await load(false);
    await expect(openMini()).rejects.toThrow(/mini finestra/);
  });

  it('mounts the mini view in the PiP document, mirrors styles and data-*, and cleans up', async () => {
    const pipDoc = document.implementation.createHTMLDocument('pip');
    const listeners: Record<string, () => void> = {};
    const pipWin = {
      document: pipDoc,
      closed: false,
      focus: vi.fn(),
      addEventListener: (type: string, fn: () => void) => { listeners[type] = fn; },
      close: vi.fn(() => { pipWin.closed = true; listeners.pagehide?.(); }),
    };
    const requestWindow = vi.fn().mockResolvedValue(pipWin);
    w.documentPictureInPicture = { requestWindow };

    const style = document.createElement('style');
    style.textContent = '.pk-probe { color: red; }';
    document.head.appendChild(style);
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.setAttribute('data-phase', 'focus');

    const { openMini, closeMini } = await load(false);
    await openMini();

    expect(requestWindow).toHaveBeenCalledWith({ width: 200, height: 200 });
    expect(pipDoc.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(pipDoc.documentElement.getAttribute('data-phase')).toBe('focus');
    expect(pipDoc.head.textContent).toContain('.pk-probe');
    expect(pipDoc.getElementById('pk-mini-app')).not.toBeNull();

    // Attribute changes on the opener are mirrored.
    document.documentElement.setAttribute('data-phase', 'short_break');
    document.documentElement.removeAttribute('data-theme');
    await new Promise((r) => setTimeout(r, 0));
    expect(pipDoc.documentElement.getAttribute('data-phase')).toBe('short_break');
    expect(pipDoc.documentElement.hasAttribute('data-theme')).toBe(false);

    // A second open only focuses the existing window.
    await openMini();
    expect(requestWindow).toHaveBeenCalledTimes(1);
    expect(pipWin.focus).toHaveBeenCalled();

    await closeMini();
    expect(pipWin.close).toHaveBeenCalledTimes(1);
    expect(pipDoc.getElementById('pk-mini-app')).toBeNull();

    style.remove();
    document.documentElement.removeAttribute('data-phase');
  });
});
