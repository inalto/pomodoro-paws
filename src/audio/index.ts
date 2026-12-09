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

/** Wire audio to the app store: prefs changes, timer start (bell), tick, phase completion (meow),
 *  ambient on/off. Call once from App.vue. Returns a cleanup function. */
export function connectAudio(): () => void {
  // The context can only start inside a user gesture. The listeners stay registered because a
  // phone may interrupt the context later (a call, the lock screen); while it runs they do nothing.
  const onGesture = (): void => {
    if (!engine.running) void engine.unlock();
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
      if (before?.ready && before.status === 'idle' && running && now.phase === 'focus') engine.play('bell');
      engine.setAmbientActive(running && now.phase === 'focus');
      engine.setTickTarget(running ? now.endsAt : null);
    },
    { immediate: true },
  );

  const stopEvents = onEvent((event) => {
    if (event.type === 'phase_completed') engine.play('meow');
  });

  return () => {
    for (const type of GESTURES) window.removeEventListener(type, onGesture, { capture: true });
    document.removeEventListener('visibilitychange', onVisibility);
    stopPrefs();
    stopTimer();
    stopEvents();
    engine.stopAll();
  };
}
