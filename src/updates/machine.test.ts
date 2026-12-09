// The update controller against a fake adapter and a fake clock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultUpdatePrefs } from '@/prefs';
import type { UpdatePrefs } from '@/types';
import {
  CHECK_EVERY_MS, createUpdateController, isBannerVisible, STARTUP_DELAY_MS, type UpdateController,
} from './machine';
import { UpdateFailure, type DownloadProgress, type UpdateErrorKind, type UpdateInfo } from './types';

const HOUR = 60 * 60 * 1000;

function info(version: string, extra: Partial<UpdateInfo> = {}): UpdateInfo {
  return { version, currentVersion: '0.1.0', notes: 'Correzioni.', date: null, canInstall: true, ...extra };
}

/** A download the test finishes, fails or lets run. */
interface PendingDownload {
  progress(p: DownloadProgress): void;
  finish(): void;
  fail(kind: UpdateErrorKind): void;
}

function setup(options: { prefs?: Partial<UpdatePrefs> | null; found?: UpdateInfo | null | UpdateFailure } = {}) {
  let prefs: UpdatePrefs | null = options.prefs === null ? null : { ...defaultUpdatePrefs(), ...options.prefs };
  let found: UpdateInfo | null | UpdateFailure = options.found === undefined ? info('0.1.1') : options.found;
  let download: PendingDownload | null = null;
  const env = {
    session: false,
    visible: true,
    notifications: true,
  };
  const adapter = {
    check: vi.fn(async () => {
      if (found instanceof UpdateFailure) throw found;
      return found;
    }),
    download: vi.fn((onProgress: (p: DownloadProgress) => void) => new Promise<void>((resolve, reject) => {
      download = {
        progress: onProgress,
        finish: resolve,
        fail: (kind) => reject(new UpdateFailure(kind)),
      };
    })),
    cancel: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
    notify: vi.fn(async () => {}),
  };
  const savePrefs = vi.fn(async (patch: Partial<UpdatePrefs>) => {
    prefs = { ...(prefs ?? defaultUpdatePrefs()), ...patch };
  });
  const controller: UpdateController = createUpdateController({
    adapter,
    currentVersion: '0.1.0',
    prefs: () => prefs,
    savePrefs,
    sessionActive: () => env.session,
    mainVisible: () => env.visible,
    notificationsEnabled: () => env.notifications,
  });
  return {
    controller,
    state: controller.state,
    adapter,
    savePrefs,
    env,
    prefs: () => prefs,
    setPrefs: (next: UpdatePrefs | null) => {
      prefs = next;
    },
    answer: (next: UpdateInfo | null | UpdateFailure) => {
      found = next;
    },
    download: () => {
      if (!download) throw new Error('no download under way');
      return download;
    },
  };
}

/** Let pending promises run (the fake timers leave microtasks alone). */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

let active: UpdateController | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date(2026, 11, 9, 10, 0, 0));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  active?.stop();
  active = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function started(options?: Parameters<typeof setup>[0]) {
  const s = setup(options);
  active = s.controller;
  s.controller.start();
  return s;
}

describe('the check turned off', () => {
  it('never asks anything: not at start, not a day later, not on "Controlla ora", not on "Aggiorna ora"', async () => {
    const s = started({ prefs: { check: false } });
    await vi.advanceTimersByTimeAsync(3 * CHECK_EVERY_MS);
    await s.controller.checkNow();
    expect(await s.controller.update()).toBe('ignored');
    await s.controller.updateLater();
    s.controller.poke();
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(s.adapter.check).not.toHaveBeenCalled();
    expect(s.adapter.download).not.toHaveBeenCalled();
    expect(s.adapter.notify).not.toHaveBeenCalled();
    expect(s.savePrefs).not.toHaveBeenCalled();
    expect(s.state.phase).toBe('idle');
  });

  it('asks nothing before the stored preferences are loaded', async () => {
    const s = started({ prefs: null });
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS + 60_000);
    expect(s.adapter.check).not.toHaveBeenCalled();
    // Loaded, and off: still nothing.
    s.setPrefs({ ...defaultUpdatePrefs(), check: false });
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(s.adapter.check).not.toHaveBeenCalled();
  });

  it('turned off while a check is on its way: the answer is dropped', async () => {
    const s = started();
    let release: (value: UpdateInfo) => void = () => {};
    s.adapter.check.mockImplementationOnce(() => new Promise<UpdateInfo>((resolve) => { release = resolve; }));
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    expect(s.state.phase).toBe('checking');
    await s.controller.setEnabled(false);
    release(info('0.1.1'));
    await settle();
    expect(s.state.phase).toBe('idle');
    expect(s.state.info).toBeNull();
    expect(s.adapter.notify).not.toHaveBeenCalled();
  });

  it('turned off during a download: the download is cancelled and nothing is installed', async () => {
    const s = started();
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    await s.controller.update();
    expect(s.state.phase).toBe('downloading');
    await s.controller.setEnabled(false);
    expect(s.adapter.cancel).toHaveBeenCalledTimes(1);
    s.download().finish();
    await settle();
    expect(s.adapter.install).not.toHaveBeenCalled();
    expect(s.state.phase).toBe('idle');
  });

  it('turned on again: one check after the start delay', async () => {
    const s = started({ prefs: { check: false } });
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    await s.controller.setEnabled(true);
    expect(s.prefs()?.check).toBe(true);
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    expect(s.adapter.check).toHaveBeenCalledTimes(1);
  });
});

describe('when to check', () => {
  it('checks once shortly after the start, then at most once every 24 hours', async () => {
    const s = started();
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS - 1);
    expect(s.adapter.check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(s.adapter.check).toHaveBeenCalledTimes(1);
    expect(s.prefs()?.lastCheckMs).toBe(Date.now());

    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - HOUR);
    expect(s.adapter.check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(s.adapter.check).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - 1);
    expect(s.adapter.check).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.adapter.check).toHaveBeenCalledTimes(3);
  });

  it('pokes (the timer moving, the window coming back) never add checks', async () => {
    const s = started();
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    for (let i = 0; i < 20; i += 1) {
      s.controller.poke();
      await vi.advanceTimersByTimeAsync(HOUR / 2);
    }
    expect(s.adapter.check).toHaveBeenCalledTimes(1);
  });

  it('a clock set back does not stop the checks for good', async () => {
    const s = started({ prefs: { lastCheckMs: Date.now() + 30 * CHECK_EVERY_MS } });
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    expect(s.adapter.check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(s.adapter.check).toHaveBeenCalledTimes(2);
  });

  it('"Controlla ora" while a check is on its way makes no second request', async () => {
    const s = setup();
    await Promise.all([s.controller.checkNow(), s.controller.checkNow()]);
    expect(s.adapter.check).toHaveBeenCalledTimes(1);
  });
});

describe('what a check finds', () => {
  it('a newer version: available, banner shown, one notification', async () => {
    const s = started();
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    expect(s.state.phase).toBe('available');
    expect(s.state.info?.version).toBe('0.1.1');
    expect(s.controller.bannerVisible()).toBe(true);
    expect(s.adapter.notify).toHaveBeenCalledTimes(1);
    expect(s.prefs()?.notifiedVersion).toBe('0.1.1');
    // The next day, same version: no second notification.
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(s.adapter.check).toHaveBeenCalledTimes(2);
    expect(s.adapter.notify).toHaveBeenCalledTimes(1);
  });

  it('no notification when the user turned notifications off, nor for a manual check', async () => {
    const s = started();
    s.env.notifications = false;
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    expect(s.adapter.notify).not.toHaveBeenCalled();
    s.env.notifications = true;
    s.answer(info('0.1.2'));
    await s.controller.checkNow();
    expect(s.state.info?.version).toBe('0.1.2');
    expect(s.adapter.notify).not.toHaveBeenCalled();
  });

  it('the same, an older or a pre-release version: nothing at all', async () => {
    for (const version of ['0.1.0', '0.0.9', '0.2.0-beta.1', 'not a version']) {
      const s = setup({ found: info(version) });
      await s.controller.checkNow();
      expect(s.state.phase, version).toBe('idle');
      expect(s.state.info, version).toBeNull();
      expect(s.state.upToDate, version).toBe(true);
      expect(s.controller.bannerVisible(), version).toBe(false);
    }
  });

  it('this is the newest version: nothing in the background, "already the newest" after a manual check', async () => {
    const s = started({ found: null });
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    expect(s.state.phase).toBe('idle');
    expect(s.state.upToDate).toBe(false);
    await s.controller.checkNow();
    expect(s.state.upToDate).toBe(true);
  });

  it('an install that cannot update itself: the notice with the download page', async () => {
    const s = setup({ found: info('0.1.1', { canInstall: false }) });
    await s.controller.checkNow();
    expect(s.state.phase).toBe('unsupported');
    expect(s.controller.bannerVisible()).toBe(true);
    expect(await s.controller.update()).toBe('ignored');
    expect(s.adapter.download).not.toHaveBeenCalled();
  });
});

describe('errors', () => {
  const kinds: UpdateErrorKind[] = ['offline', 'no_release', 'no_package', 'bad_signature', 'disk_full', 'unsupported', 'other'];

  it.each(kinds)('a background check that fails (%s) says nothing', async (kind) => {
    const s = started({ found: new UpdateFailure(kind) });
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    expect(s.adapter.check).toHaveBeenCalledTimes(1);
    expect(s.state.phase).toBe('idle');
    expect(s.state.error).toBeNull();
    expect(s.controller.bannerVisible()).toBe(false);
  });

  it('a failing background check keeps a version found earlier on screen', async () => {
    const s = started();
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    s.answer(new UpdateFailure('offline'));
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(s.state.phase).toBe('available');
    expect(s.state.error).toBeNull();
  });

  it.each(kinds)('a manual check that fails (%s) says why', async (kind) => {
    const s = setup({ found: new UpdateFailure(kind) });
    await s.controller.checkNow();
    expect(s.state.phase).toBe('error');
    expect(s.state.error).toBe(kind);
  });

  it('anything thrown that is not an UpdateFailure is "other"', async () => {
    const s = setup();
    s.adapter.check.mockRejectedValueOnce(new Error('boom'));
    await s.controller.checkNow();
    expect(s.state.error).toBe('other');
  });

  it.each(kinds)('a download that fails (%s) says why and can be tried again', async (kind) => {
    const s = setup();
    await s.controller.checkNow();
    await s.controller.update();
    s.download().fail(kind);
    await settle();
    expect(s.state.phase).toBe('error');
    expect(s.state.error).toBe(kind);
    expect(s.controller.bannerVisible()).toBe(true);
    expect(s.adapter.install).not.toHaveBeenCalled();
    expect(await s.controller.update()).toBe('started');
    expect(s.adapter.download).toHaveBeenCalledTimes(2);
  });

  it('an install that fails says why', async () => {
    const s = setup();
    s.adapter.install.mockRejectedValueOnce(new UpdateFailure('disk_full'));
    await s.controller.checkNow();
    await s.controller.update();
    s.download().finish();
    await settle();
    expect(s.state.phase).toBe('error');
    expect(s.state.error).toBe('disk_full');
  });
});

describe('downloading and installing', () => {
  it('shows the progress, then installs at once when nothing runs', async () => {
    const s = setup();
    await s.controller.checkNow();
    expect(await s.controller.update()).toBe('started');
    expect(s.state.phase).toBe('downloading');
    s.download().progress({ downloaded: 512, total: 2048 });
    expect(s.state.progress).toEqual({ downloaded: 512, total: 2048 });
    s.download().progress({ downloaded: 2048, total: 2048 });
    expect(s.state.progress).toEqual({ downloaded: 2048, total: 2048 });
    s.download().finish();
    await settle();
    expect(s.adapter.install).toHaveBeenCalledTimes(1);
    expect(s.state.phase).toBe('installing');
  });

  it('a download of unknown size reports what has arrived', async () => {
    const s = setup();
    await s.controller.checkNow();
    await s.controller.update();
    s.download().progress({ downloaded: 70_000, total: null });
    expect(s.state.progress).toEqual({ downloaded: 70_000, total: null });
  });

  it('can be cancelled while downloading: nothing is installed', async () => {
    const s = setup();
    await s.controller.checkNow();
    await s.controller.update();
    await s.controller.cancel();
    expect(s.adapter.cancel).toHaveBeenCalledTimes(1);
    expect(s.state.phase).toBe('available');
    s.download().finish();
    await settle();
    expect(s.adapter.install).not.toHaveBeenCalled();
    expect(s.state.phase).toBe('available');
  });

  it('cannot be cancelled once the install has started', async () => {
    const s = setup();
    s.adapter.install.mockImplementationOnce(() => new Promise(() => {}));
    await s.controller.checkNow();
    await s.controller.update();
    s.download().finish();
    await settle();
    expect(s.state.phase).toBe('installing');
    await s.controller.cancel();
    expect(s.adapter.cancel).not.toHaveBeenCalled();
    expect(s.state.phase).toBe('installing');
  });
});

describe('never in the middle of a session', () => {
  it('asks first while a focus or a break runs or is paused, and starts nothing by itself', async () => {
    const s = setup();
    await s.controller.checkNow();
    s.env.session = true;
    expect(await s.controller.update()).toBe('confirm');
    expect(s.adapter.download).not.toHaveBeenCalled();
  });

  it('"alla fine della sessione": downloads now, waits, installs when the timer is idle', async () => {
    const s = setup();
    await s.controller.checkNow();
    s.env.session = true;
    void s.controller.updateLater();
    expect(s.state.deferRequested).toBe(true);
    s.download().finish();
    await settle();
    expect(s.state.phase).toBe('deferred');
    // The timer keeps going: still waiting.
    s.controller.poke();
    await settle();
    expect(s.adapter.install).not.toHaveBeenCalled();
    // The session is over.
    s.env.session = false;
    s.controller.poke();
    await settle();
    expect(s.adapter.install).toHaveBeenCalledTimes(1);
    expect(s.state.phase).toBe('installing');
  });

  it('a session started during the download makes the install wait as well', async () => {
    const s = setup();
    await s.controller.checkNow();
    await s.controller.update();
    s.env.session = true;
    s.download().finish();
    await settle();
    expect(s.state.phase).toBe('deferred');
    expect(s.adapter.install).not.toHaveBeenCalled();
  });

  it('waits for the main window: never while only the mini window is on screen', async () => {
    const s = setup();
    await s.controller.checkNow();
    s.env.session = true;
    void s.controller.updateLater();
    s.download().finish();
    await settle();
    s.env.session = false;
    s.env.visible = false;
    s.controller.poke();
    await settle();
    expect(s.state.phase).toBe('deferred');
    expect(s.adapter.install).not.toHaveBeenCalled();
    s.env.visible = true;
    s.controller.poke();
    await settle();
    expect(s.adapter.install).toHaveBeenCalledTimes(1);
  });

  it('the host refusing ("not now") puts the update back to waiting', async () => {
    const s = setup();
    s.adapter.install.mockRejectedValueOnce(new UpdateFailure('not_now'));
    await s.controller.checkNow();
    await s.controller.update();
    s.download().finish();
    await settle();
    expect(s.state.phase).toBe('deferred');
    s.controller.poke();
    await settle();
    expect(s.adapter.install).toHaveBeenCalledTimes(2);
  });

  it('a waiting update can be cancelled', async () => {
    const s = setup();
    await s.controller.checkNow();
    s.env.session = true;
    void s.controller.updateLater();
    s.download().finish();
    await settle();
    await s.controller.cancel();
    expect(s.state.phase).toBe('available');
    s.env.session = false;
    s.controller.poke();
    await settle();
    expect(s.adapter.install).not.toHaveBeenCalled();
  });
});

describe('Più tardi and Salta questa versione', () => {
  it('"Più tardi" hides the banner until another version comes', async () => {
    const s = setup();
    await s.controller.checkNow();
    s.controller.later();
    expect(s.controller.bannerVisible()).toBe(false);
    await s.controller.checkNow();
    expect(s.controller.bannerVisible()).toBe(false);
    s.answer(info('0.1.2'));
    await s.controller.checkNow();
    expect(s.controller.bannerVisible()).toBe(true);
  });

  it('a skipped version is not proposed (nor notified) again; a newer one is', async () => {
    const s = started();
    await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
    s.adapter.notify.mockClear();
    await s.controller.skip();
    expect(s.prefs()?.skippedVersion).toBe('0.1.1');
    expect(s.controller.bannerVisible()).toBe(false);
    s.setPrefs({ ...s.prefs()!, notifiedVersion: null });
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(s.controller.bannerVisible()).toBe(false);
    expect(s.adapter.notify).not.toHaveBeenCalled();
    s.answer(info('0.1.2'));
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(s.controller.bannerVisible()).toBe(true);
    expect(s.adapter.notify).toHaveBeenCalledTimes(1);
  });
});

describe('isBannerVisible', () => {
  it('shows nothing without an update, with the check off, or while idle or checking', () => {
    const prefs = defaultUpdatePrefs();
    const base = { info: info('0.1.1'), progress: null, error: null, upToDate: false, dismissed: false, deferRequested: false };
    expect(isBannerVisible({ ...base, phase: 'available' }, prefs)).toBe(true);
    expect(isBannerVisible({ ...base, phase: 'available' }, { ...prefs, check: false })).toBe(false);
    expect(isBannerVisible({ ...base, phase: 'available' }, null)).toBe(false);
    expect(isBannerVisible({ ...base, phase: 'checking' }, prefs)).toBe(false);
    expect(isBannerVisible({ ...base, info: null, phase: 'error' }, prefs)).toBe(false);
    expect(isBannerVisible({ ...base, phase: 'downloading' }, { ...prefs, skippedVersion: '0.1.1' })).toBe(true);
  });
});
