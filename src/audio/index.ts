// Public audio API. Everything is synthesized with Web Audio (see engine.ts, sounds.ts,
// ambient.ts): there are no audio files and nothing is fetched.
import { watch } from 'vue';
import { app, onEvent } from '@/stores/app';
import { createAudioEngine, type AudioApi, type AudioEngine } from './engine';

export type { AudioApi, SoundId } from './engine';

const engine: AudioEngine = createAudioEngine();

export const audio: AudioApi = engine;

/** Events that may unlock audio. Touch only counts as a user activation when the finger lifts. */
const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const;

/** The same timer open in two tabs must sound once: the tab holding this Web Lock is the one that plays. */
export const AUDIO_LOCK = 'pk-audio';
/** A focus session that starts by itself rings after the meow of the phase that just ended. */
export const BELL_AFTER_MEOW_MS = 1600;

/** Wire audio to the app store: prefs changes, timer start (bell), tick, phase completion (meow),
 *  ambient on/off. Call once from App.vue. Returns a cleanup function. */
export function connectAudio(): () => void {
  // --- one tab at a time -------------------------------------------------------------------
  // Every tab sees the same timer (shared storage), so every tab would ring. Only the owner of
  // the lock plays the automatic sounds; previews from Settings are a direct answer to a click
  // and are never gated. The lock is asked for only once this tab can actually make sound, and
  // it is released by the browser when the tab closes: the next tab in line takes over. Where
  // Web Locks do not exist there is nothing to coordinate with: the tab owns its sounds.
  const locks: LockManager | undefined = typeof navigator === 'undefined' ? undefined : navigator.locks;
  let owner = !locks;
  let lockRequested = false;
  let disposed = false;
  let release: (() => void) | null = null;
  const lockAbort = typeof AbortController === 'undefined' ? null : new AbortController();

  /** What should be sounding right now, for a tab that has just become the owner. No bell. */
  function resync(): void {
    const running = app.timer.status === 'running';
    engine.setAmbientActive(owner && running && app.timer.phase === 'focus');
    engine.setTickTarget(owner && running ? app.timer.ends_at_ms : null);
  }

  function claim(): void {
    if (lockRequested || disposed) return;
    lockRequested = true;
    if (!locks) return;
    const held = (): Promise<void> => {
      if (disposed) return Promise.resolve();
      owner = true;
      resync();
      return new Promise<void>((resolve) => { release = resolve; });
    };
    locks.request(AUDIO_LOCK, lockAbort ? { signal: lockAbort.signal } : {}, held).catch(() => {
      // Aborted on cleanup, or locks are not usable here (opaque origin): without a way to
      // coordinate, a tab plays its own sounds, as it would with no lock support at all.
      if (disposed) return;
      owner = true;
      resync();
    });
  }

  // The context can only start inside a user gesture. The listeners stay registered because a
  // phone may interrupt the context later (a call, the lock screen); while it runs they do nothing.
  const onGesture = (): void => {
    if (engine.running) {
      claim();
      return;
    }
    void engine.unlock().then(() => {
      if (engine.running) claim();
    });
  };
  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') engine.resume();
  };
  for (const type of GESTURES) window.addEventListener(type, onGesture, { capture: true, passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  const stopPrefs = watch(() => app.prefs.sound, (sound) => engine.applyPrefs(sound), { deep: true, immediate: true });

  const stopTimer = watch(
    () => ({ ready: app.ready, status: app.timer.status, phase: app.timer.phase, endsAt: app.timer.ends_at_ms }),
    (now, before) => {
      const running = now.status === 'running';
      // A fresh start only: not a resume from pause, and not a session that was already running
      // when the app loaded.
      if (owner && before?.ready && before.status === 'idle' && running && now.phase === 'focus') engine.play('bell');
      engine.setFocusSession(now.phase === 'focus' ? app.timer.session_id : null);
      engine.setAmbientActive(owner && running && now.phase === 'focus');
      engine.setTickTarget(owner && running ? now.endsAt : null);
    },
    { immediate: true },
  );

  // With auto-start the timer goes from running to running: the watcher above never sees "idle",
  // so the bell of a focus session that started by itself is driven by the completion event.
  let bellTimer: ReturnType<typeof setTimeout> | null = null;
  const stopEvents = onEvent((event) => {
    if (event.type !== 'phase_completed' || !owner) return;
    engine.setEndingPhase(event.phase);
    engine.play('meow');
    if (bellTimer) clearTimeout(bellTimer);
    bellTimer = null;
    if (event.auto_started && event.next_phase === 'focus') {
      bellTimer = setTimeout(() => {
        bellTimer = null;
        if (owner && app.timer.status === 'running' && app.timer.phase === 'focus') engine.play('bell');
      }, BELL_AFTER_MEOW_MS);
    }
  });

  return () => {
    disposed = true;
    owner = false;
    if (bellTimer) clearTimeout(bellTimer);
    bellTimer = null;
    lockAbort?.abort();
    release?.();
    release = null;
    for (const type of GESTURES) window.removeEventListener(type, onGesture, { capture: true });
    document.removeEventListener('visibilitychange', onVisibility);
    stopPrefs();
    stopTimer();
    stopEvents();
    engine.stopAll();
  };
}
