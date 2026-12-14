// The library of the user's own meows (docs/custom-sounds-plan.md, §3): cleaned WAVs plus their
// metadata, kept apart from the preferences. One implementation per platform, the same interface:
//   - the app (Tauri): files in <app data>/sounds, through the host's sound_* commands
//     (library-tauri.ts, src-tauri/src/sounds.rs);
//   - the browser: IndexedDB (library-idb.ts).
// The UI and the audio engine only see `SoundLibrary`, from `getSoundLibrary()`.
import { IS_TAURI } from '@/config';
import { FORBIDDEN_TEXT_RE } from '@/characters/transfer';
import { OWN_SOUND_ID_RE } from './event-sounds';
import { cleanName, MAX_GAIN, MAX_NAME_LENGTH, MAX_SAMPLES, MIN_GAIN, MIN_SAMPLES, parseWav, SOUND_RATE } from './process';

export interface CustomSound {
  /** First 16 hex characters of the SHA-256 of the stored WAV. */
  id: string;
  name: string;
  durationMs: number;
  /** Plays at this gain so it is as loud as the bundled meows (0.1-4). */
  gain: number;
  addedAt: number;
  /** Joins the random pick (its switch in Settings). */
  enabled: boolean;
  /** The app only: the index names a file that is no longer there. */
  missing?: boolean;
}

export interface NewSound {
  name: string;
  gain: number;
}

/** What `update` may change. A name is cleaned (`cleanName`) before it is stored. */
export interface SoundPatch {
  name?: string;
  enabled?: boolean;
  gain?: number;
}

export interface AddResult {
  sound: CustomSound;
  /** The same sound (same id) was already there: nothing was written. */
  duplicate: boolean;
}

export type SoundLibraryErrorCode = 'limit' | 'space' | 'invalid' | 'unavailable' | 'io';

export class SoundLibraryError extends Error {
  constructor(readonly code: SoundLibraryErrorCode, message: string = code) {
    super(message);
    this.name = 'SoundLibraryError';
  }
}

export interface SoundLibrary {
  /** Oldest first. */
  list(): Promise<CustomSound[]>;
  /** The stored WAV; null when it is gone. */
  read(id: string): Promise<ArrayBuffer | null>;
  /** Adds a WAV made by `encodeWav` (process.ts). Deduplicated by id. */
  add(wav: ArrayBuffer, meta: NewSound): Promise<AddResult>;
  /** Rename, switch on or off, change the gain. Returns the sound as stored. Throws `invalid`
   *  for a name that cleans to nothing, a gain out of range or an id the library does not know. */
  update(id: string, patch: SoundPatch): Promise<CustomSound>;
  remove(id: string): Promise<void>;
}

export const SOUND_ID_RE = OWN_SOUND_ID_RE;

/** True for a name the library accepts: 1-40 characters, no control or direction characters. */
export function isValidName(name: string): boolean {
  const length = Array.from(name).length;
  return length >= 1 && length <= MAX_NAME_LENGTH && name.trim() === name && !FORBIDDEN_TEXT_RE.test(name);
}

/** A patch as it will be stored: the name cleaned, everything checked. Throws `invalid`. */
export function checkPatch(patch: SoundPatch): SoundPatch {
  const out: SoundPatch = {};
  if (patch.name !== undefined) {
    const name = typeof patch.name === 'string' ? cleanName(patch.name) : '';
    if (!name) throw new SoundLibraryError('invalid', 'empty name');
    out.name = name;
  }
  if (patch.enabled !== undefined) {
    if (typeof patch.enabled !== 'boolean') throw new SoundLibraryError('invalid', 'bad switch');
    out.enabled = patch.enabled;
  }
  if (patch.gain !== undefined) {
    if (typeof patch.gain !== 'number' || !Number.isFinite(patch.gain) || patch.gain < MIN_GAIN || patch.gain > MAX_GAIN) {
      throw new SoundLibraryError('invalid', 'bad gain');
    }
    out.gain = patch.gain;
  }
  return out;
}

/** Checks what is about to be stored; returns its duration. Throws `invalid`. */
export function checkNewSound(wav: ArrayBuffer, meta: NewSound): number {
  const samples = parseWav(wav);
  if (!samples) throw new SoundLibraryError('invalid', 'not a cleaned WAV');
  // In samples, as the host checks them (sounds.rs, MIN_SAMPLES..=MAX_SAMPLES).
  if (samples.length < MIN_SAMPLES) throw new SoundLibraryError('invalid', 'too short');
  if (samples.length > MAX_SAMPLES) throw new SoundLibraryError('invalid', 'too long');
  const durationMs = Math.round((samples.length * 1000) / SOUND_RATE);
  if (!isValidName(meta.name)) throw new SoundLibraryError('invalid', 'bad name');
  if (!Number.isFinite(meta.gain) || meta.gain < MIN_GAIN || meta.gain > MAX_GAIN) {
    throw new SoundLibraryError('invalid', 'bad gain');
  }
  return durationMs;
}

// --- the one library of this window ------------------------------------------------------

let cached: Promise<SoundLibrary> | null = null;
let injected: SoundLibrary | null = null;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null | undefined;

/** Other tabs and windows hear about adds and removals here, and reload their list. */
export const SOUNDS_CHANNEL = 'pk-sounds';

function emitLocal(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (error) {
      console.error('[pk] sound library listener failed', error);
    }
  }
}

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(SOUNDS_CHANNEL);
      channel.onmessage = () => emitLocal();
    } catch {
      channel = null;
    }
  }
  return channel;
}

function changed(): void {
  emitLocal();
  try {
    getChannel()?.postMessage('changed');
  } catch {
    // Another tab simply reloads later.
  }
}

/** Called after every add or remove, here or in another tab. Returns an unsubscribe function. */
export function onSoundsChanged(listener: () => void): () => void {
  listeners.add(listener);
  getChannel();
  return () => {
    listeners.delete(listener);
  };
}

/** Wraps a library so that every change is announced. */
function announcing(library: SoundLibrary): SoundLibrary {
  return {
    list: () => library.list(),
    read: (id) => library.read(id),
    async add(wav, meta) {
      const result = await library.add(wav, meta);
      if (!result.duplicate) changed();
      return result;
    },
    async update(id, patch) {
      try {
        return await library.update(id, patch);
      } finally {
        changed();
      }
    },
    async remove(id) {
      try {
        await library.remove(id);
      } finally {
        changed();
      }
    },
  };
}

async function create(): Promise<SoundLibrary> {
  if (IS_TAURI) {
    const { createTauriLibrary } = await import('./library-tauri');
    return announcing(createTauriLibrary());
  }
  const { createIdbLibrary } = await import('./library-idb');
  return announcing(createIdbLibrary());
}

export function getSoundLibrary(): Promise<SoundLibrary> {
  if (injected) return Promise.resolve(injected);
  cached ??= create().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}

/** Tests may inject a library (wrapped so changes are announced). Pass `null` to clear. */
export function setSoundLibraryForTests(library: SoundLibrary | null): void {
  injected = library ? announcing(library) : null;
  cached = null;
}

/** The user's meows as sources of the audio engine's pick, switched off ones too (they can be
 *  previewed; the bank does not pick them). */
export async function ownMeowSources(): Promise<{ key: string; gain: number; enabled: boolean; load: () => Promise<ArrayBuffer | null> }[]> {
  const sounds = await playableSounds();
  return sounds.map(({ sound, read }) => ({ key: sound.id, gain: sound.gain, enabled: sound.enabled, load: read }));
}

/** The sounds whose file is there, on or off; [] when the library cannot be reached. */
export async function playableSounds(): Promise<{ sound: CustomSound; read: () => Promise<ArrayBuffer | null> }[]> {
  try {
    const library = await getSoundLibrary();
    const sounds = await library.list();
    return sounds
      .filter((sound) => !sound.missing)
      .map((sound) => ({ sound, read: () => library.read(sound.id) }));
  } catch {
    return [];
  }
}
