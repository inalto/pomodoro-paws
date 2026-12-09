// CONTRACT (signatures). TODO(Task 7): Web Audio implementation, everything synthesized.
import type { AmbientId, SoundPrefs } from '@/types';

export type SoundId = 'bell' | 'meow' | 'tick';

export interface AudioApi {
  /** Create/resume the AudioContext. Call from a user gesture; no sound can play before. */
  unlock(): Promise<void>;
  /** Apply preferences (master volume, enabled, ambient levels). */
  applyPrefs(sound: SoundPrefs): void;
  /** Play a one-shot, if enabled in prefs. `force` plays it regardless (settings preview). */
  play(id: SoundId, force?: boolean): void;
  /** Ambient beds are audible only while active (a focus session is running) or previewing. */
  setAmbientActive(active: boolean): void;
  /** Preview one ambient bed for a few seconds from the settings page. */
  previewAmbient(id: AmbientId): void;
  stopAll(): void;
}

export const audio: AudioApi = {
  async unlock() {},
  applyPrefs() {},
  play() {},
  setAmbientActive() {},
  previewAmbient() {},
  stopAll() {},
};

/** Wire audio to the app store: prefs changes, timer start (bell), tick, phase completion (meow),
 *  ambient on/off. Call once from App.vue. Returns a cleanup function. */
export function connectAudio(): () => void { return () => {}; }
