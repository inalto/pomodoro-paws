// The update notice as a state machine:
//
//   idle → checking → available | unsupported → downloading → ready | deferred → installing
//   (and error, from anything the user asked for)
//
// It decides when to ask GitHub (at start, after a short delay, then at most once a day while
// the app runs), what to show and when an update may start: never in the middle of a session,
// never while only the mini window is on screen, never without the user asking. Everything it
// touches outside itself comes in through `UpdateEnv`, so the tests drive it with fakes.
import { reactive } from 'vue';
import type { UpdatePrefs } from '@/types';
import { isOffered } from './version';
import {
  failureKind, UpdateFailure, type DownloadProgress, type UpdateEnv, type UpdateInfo, type UpdateState,
} from './types';

/** The first check waits this long after the start: the app comes up first. */
export const STARTUP_DELAY_MS = 15_000;
/** At most one automatic check in this long. */
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
/** How often the clock is looked at between two checks (sleep and clock changes are noticed). */
export const WAKE_EVERY_MS = 60 * 60 * 1000;
/** While the preferences are not loaded yet, look again this soon. */
const NOT_READY_RETRY_MS = 5_000;

export function initialUpdateState(): UpdateState {
  return {
    phase: 'idle', info: null, progress: null, error: null, upToDate: false, dismissed: false, deferRequested: false,
  };
}

/** True when the Timer page shows the banner for this state and these preferences. */
export function isBannerVisible(state: UpdateState, prefs: UpdatePrefs | null): boolean {
  const info = state.info;
  if (!info || state.dismissed || prefs?.check !== true) return false;
  switch (state.phase) {
    case 'available':
    case 'unsupported':
      return prefs.skippedVersion !== info.version;
    case 'downloading':
    case 'ready':
    case 'deferred':
    case 'installing':
    case 'error':
      return true;
    default:
      return false;
  }
}

export type UpdateRequest = 'started' | 'confirm' | 'ignored';

export interface UpdateController {
  readonly state: UpdateState;
  /** Start the clock: first check after STARTUP_DELAY_MS, then once a day. */
  start(): void;
  /** Stop the clock (the state stays). */
  stop(): void;
  /** "Controlla ora". Errors are shown. Nothing happens while the check is turned off. */
  checkNow(): Promise<void>;
  /** "Aggiorna ora". `confirm` when a session runs: ask first, then call `updateLater`. */
  update(): Promise<UpdateRequest>;
  /** "Sì, alla fine della sessione": download now, install when the timer is idle. */
  updateLater(): Promise<void>;
  /** "Annulla" while downloading or waiting: nothing is installed. */
  cancel(): Promise<void>;
  /** "Più tardi": the banner goes away until a check finds another version. */
  later(): void;
  /** "Salta questa versione". */
  skip(): Promise<void>;
  /** Turn the check on or off ("Controlla aggiornamenti"). */
  setEnabled(enabled: boolean): Promise<void>;
  /** The timer, the windows or the preferences changed: a waiting update may go ahead now. */
  poke(): void;
  /** True when the Timer page should show the banner. */
  bannerVisible(): boolean;
}

export function createUpdateController(env: UpdateEnv, state: UpdateState = reactive(initialUpdateState())): UpdateController {
  const now = env.now ?? (() => Date.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let firstCheckDone = false;
  let checking: Promise<void> | null = null;
  /** Bumped by every cancel: a download that ends after it is ignored. */
  let downloadToken = 0;

  const enabled = (): boolean => env.prefs()?.check === true;

  function reset(): void {
    Object.assign(state, initialUpdateState());
  }

  function schedule(ms: number): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = running ? setTimeout(() => void wake(), ms) : undefined;
  }

  /** Time until the next automatic check is due (0: now). */
  function dueIn(prefs: UpdatePrefs): number {
    if (!firstCheckDone || prefs.lastCheckMs === null) return 0;
    const elapsed = now() - prefs.lastCheckMs;
    // A clock set back: the stored time is in the future. Check, rather than wait for it.
    if (elapsed < 0) return 0;
    return Math.max(0, CHECK_EVERY_MS - elapsed);
  }

  async function wake(): Promise<void> {
    timer = undefined;
    if (!running) return;
    const prefs = env.prefs();
    if (prefs === null) return schedule(NOT_READY_RETRY_MS);
    if (!prefs.check) return; // setEnabled / poke starts the clock again
    const wait = dueIn(prefs);
    if (wait === 0) {
      await runCheck(false);
      firstCheckDone = true;
      return schedule(WAKE_EVERY_MS);
    }
    schedule(Math.min(wait, WAKE_EVERY_MS));
  }

  const busyPhases = new Set(['downloading', 'ready', 'deferred', 'installing']);

  function runCheck(manual: boolean): Promise<void> {
    checking ??= doCheck(manual).finally(() => {
      checking = null;
    });
    return checking;
  }

  async function doCheck(manual: boolean): Promise<void> {
    if (!enabled() || busyPhases.has(state.phase)) return;
    const before = state.phase;
    state.phase = 'checking';
    state.error = null;
    state.upToDate = false;
    void env.savePrefs({ lastCheckMs: now() }).catch(() => undefined);
    let found: UpdateInfo | null;
    try {
      found = await env.adapter.check();
    } catch (error) {
      if (!enabled()) return reset();
      if (manual) {
        state.phase = 'error';
        state.error = failureKind(error);
      } else {
        // In the background a failure says nothing: offline, GitHub away, no release yet.
        state.phase = before === 'error' ? (state.info ? (state.info.canInstall ? 'available' : 'unsupported') : 'idle') : before;
      }
      return;
    }
    // Turned off while the answer was on its way: forget it.
    if (!enabled()) return reset();
    if (found === null || !isOffered(env.currentVersion, found.version)) {
      Object.assign(state, initialUpdateState(), { upToDate: manual });
      return;
    }
    if (state.info?.version !== found.version) state.dismissed = false;
    state.info = { ...found };
    state.phase = found.canInstall ? 'available' : 'unsupported';
    if (!manual) await notifyOnce(found.version);
  }

  /** One system notification per version, only when the user wants notifications. */
  async function notifyOnce(version: string): Promise<void> {
    const prefs = env.prefs();
    if (!prefs || prefs.skippedVersion === version || prefs.notifiedVersion === version) return;
    if (!env.notificationsEnabled()) return;
    try {
      await env.savePrefs({ notifiedVersion: version });
      await env.adapter.notify();
    } catch (error) {
      console.warn('[pk] could not notify the update', error);
    }
  }

  async function download(): Promise<void> {
    if (!enabled() || !state.info?.canInstall) return;
    const token = ++downloadToken;
    state.phase = 'downloading';
    state.progress = { downloaded: 0, total: null };
    state.error = null;
    try {
      await env.adapter.download((progress: DownloadProgress) => {
        if (token === downloadToken && state.phase === 'downloading') state.progress = { ...progress };
      });
    } catch (error) {
      if (token !== downloadToken) return; // cancelled
      state.phase = 'error';
      state.error = failureKind(error);
      state.progress = null;
      state.deferRequested = false;
      return;
    }
    if (token !== downloadToken) return;
    state.phase = 'ready';
    await installWhenFree();
  }

  /** Installs now if nothing runs and the main window is on screen; otherwise waits. */
  async function installWhenFree(): Promise<void> {
    if (state.phase !== 'ready' && state.phase !== 'deferred') return;
    if (env.sessionActive() || !env.mainVisible()) {
      state.phase = 'deferred';
      return;
    }
    state.phase = 'installing';
    try {
      await env.adapter.install();
    } catch (error) {
      const kind = failureKind(error);
      if (kind === 'not_now') {
        state.phase = 'deferred'; // the host saw the main window hidden: wait for it
        return;
      }
      state.phase = 'error';
      state.error = kind;
      state.progress = null;
      state.deferRequested = false;
    }
  }

  async function cancelDownload(): Promise<void> {
    downloadToken += 1;
    try {
      await env.adapter.cancel();
    } catch (error) {
      console.warn('[pk] could not cancel the update', error);
    }
  }

  return {
    state,

    start() {
      if (running) return;
      running = true;
      schedule(STARTUP_DELAY_MS);
    },

    stop() {
      running = false;
      schedule(0);
    },

    async checkNow() {
      if (!enabled()) return;
      await runCheck(true);
    },

    async update() {
      if (!enabled() || !state.info?.canInstall) return 'ignored';
      if (state.phase !== 'available' && state.phase !== 'error') return 'ignored';
      if (env.sessionActive()) return 'confirm';
      state.deferRequested = false;
      void download();
      return 'started';
    },

    async updateLater() {
      if (!enabled() || !state.info?.canInstall) return;
      if (state.phase !== 'available' && state.phase !== 'error') return;
      state.deferRequested = true;
      await download();
    },

    async cancel() {
      if (state.phase !== 'downloading' && state.phase !== 'ready' && state.phase !== 'deferred') return;
      await cancelDownload();
      state.phase = state.info?.canInstall ? 'available' : 'idle';
      state.progress = null;
      state.deferRequested = false;
    },

    later() {
      state.dismissed = true;
    },

    async skip() {
      const version = state.info?.version;
      if (!version || state.phase === 'installing') return;
      if (busyPhases.has(state.phase)) await cancelDownload();
      state.phase = state.info?.canInstall ? 'available' : 'unsupported';
      state.progress = null;
      state.deferRequested = false;
      await env.savePrefs({ skippedVersion: version });
    },

    async setEnabled(on: boolean) {
      if (!on) {
        if (busyPhases.has(state.phase) && state.phase !== 'installing') await cancelDownload();
        reset();
        await env.savePrefs({ check: false });
        return;
      }
      await env.savePrefs({ check: true });
      this.poke();
    },

    poke() {
      if (!enabled()) {
        // Turned off (here, in another window or by an import): forget everything, ask nothing.
        if (state.phase !== 'idle' && state.phase !== 'installing') {
          if (busyPhases.has(state.phase)) void cancelDownload();
          reset();
        }
        return;
      }
      if (running && timer === undefined && !checking) schedule(firstCheckDone ? 0 : STARTUP_DELAY_MS);
      if (state.phase === 'deferred') void installWhenFree();
    },

    bannerVisible() {
      return isBannerVisible(state, env.prefs());
    },
  };
}

export { UpdateFailure };
