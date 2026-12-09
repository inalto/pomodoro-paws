// The update notice of the desktop app, wired to the rest of it.
//
// Only the desktop app checks: the browser build and the phone apps (updated by the stores)
// never do, and show nothing. Only the main window runs the controller (App.vue installs it
// with the rest of the shell; the mini window never does), and only the Timer page and
// Impostazioni show it.
import { reactive, watch } from 'vue';
import { APP_VERSION, IS_TAURI } from '@/config';
import { isMobileDevice } from '@/platform';
import { defaultUpdatePrefs } from '@/prefs';
import { app, savePrefs } from '@/stores/app';
import type { UpdatePrefs } from '@/types';
import { createUpdateController, initialUpdateState, isBannerVisible, type UpdateController } from './machine';
import type { UpdateAdapter, UpdateState } from './types';

export { isOffered, parseVersion } from './version';
export type { UpdateErrorKind, UpdateInfo, UpdatePhase, UpdateState } from './types';

/** True in the desktop app: the only place where updates are checked. */
export function updatesSupported(): boolean {
  return IS_TAURI && !isMobileDevice();
}

/** The state every view reads. It stays `idle` where updates are not supported. */
export const updateState: UpdateState = reactive(initialUpdateState());

let controller: UpdateController | null = null;

/** The stored preferences, or null until the store has loaded them. */
function storedPrefs(): UpdatePrefs | null {
  return app.ready ? app.prefs.updates : null;
}

/** Saves a change to the update preferences (merged with the current ones). */
async function saveUpdatePrefs(patch: Partial<UpdatePrefs>): Promise<void> {
  const current = app.prefs.updates ?? defaultUpdatePrefs();
  await savePrefs({ updates: { ...current, ...patch } });
}

function mainVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

/**
 * Starts the update notice in this window. Returns the function that stops it. Does nothing
 * (and returns a no-op) where updates are not supported, unless an adapter is given (tests).
 */
export function installUpdates(adapter?: UpdateAdapter): () => void {
  if (controller || (!adapter && !updatesSupported())) return () => {};
  const startWith = async (): Promise<UpdateAdapter> =>
    adapter ?? (await import('./tauri')).createTauriUpdateAdapter();

  // The adapter module is loaded on first use, so the browser build never contains its calls.
  let loaded: UpdateAdapter | null = adapter ?? null;
  const lazy: UpdateAdapter = {
    check: async () => (loaded ??= await startWith()).check(),
    download: async (onProgress) => (loaded ??= await startWith()).download(onProgress),
    cancel: async () => (loaded ??= await startWith()).cancel(),
    install: async () => (loaded ??= await startWith()).install(),
    notify: async () => (loaded ??= await startWith()).notify(),
  };

  const current = createUpdateController({
    adapter: lazy,
    currentVersion: APP_VERSION,
    prefs: storedPrefs,
    savePrefs: saveUpdatePrefs,
    sessionActive: () => app.timer.status !== 'idle',
    mainVisible,
    notificationsEnabled: () => app.settings.notifications,
  }, updateState);
  controller = current;

  // A waiting update goes ahead when the timer stops and the main window is back; a check
  // turned off anywhere (here, another window, an import) stops everything at once.
  const stopWatch = watch(
    () => [app.ready, app.timer.status, app.prefs.updates?.check] as const,
    () => current.poke(),
  );
  const onVisibility = () => current.poke();
  document.addEventListener('visibilitychange', onVisibility);
  current.start();

  return () => {
    current.stop();
    stopWatch();
    document.removeEventListener('visibilitychange', onVisibility);
    if (controller === current) controller = null;
  };
}

/** The actions of the views. Each one does nothing where the notice is not running. */
export const updates = {
  checkNow: () => controller?.checkNow() ?? Promise.resolve(),
  update: () => controller?.update() ?? Promise.resolve('ignored' as const),
  updateLater: () => controller?.updateLater() ?? Promise.resolve(),
  cancel: () => controller?.cancel() ?? Promise.resolve(),
  later: () => controller?.later(),
  skip: () => controller?.skip() ?? Promise.resolve(),
  setEnabled: (on: boolean) => controller?.setEnabled(on) ?? saveUpdatePrefs({ check: on }),
  /** Reactive: reads the state and the preferences only. */
  bannerVisible: () => isBannerVisible(updateState, storedPrefs()),
};

/** Tests only. */
export function __resetUpdatesForTests(): void {
  controller?.stop();
  controller = null;
  Object.assign(updateState, initialUpdateState());
}
