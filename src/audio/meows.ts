// The recorded meows: small MP3s in src/assets/sounds/meows, cut from the author's recording by
// scripts/split-meows.mjs (npm run sounds:meows). The bundle only carries their URLs: the files
// are fetched and decoded the first time a meow may be needed, and until then (or if that fails:
// a format the platform cannot decode, a network that went away) the synthesized meow in
// sounds.ts plays instead. The same timer never ends in silence because of a file.
//
// The user's own meows (library.ts) join the same bank as extra sources (`setExtra`): one pool,
// one pick, each played at its own gain.
import type { Rand } from './util';

/** URLs of the bundled meows, in file order. Vite emits each file as an asset (never inlined). */
export const MEOW_URLS: readonly string[] = Object.entries(
  import.meta.glob<string>('../assets/sounds/meows/*.mp3', { eager: true, query: '?url', import: 'default' }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);

/** A meow whose file could not be loaded is tried again on a later need, after this long. */
export const MEOW_RETRY_MS = 60_000;

export type LoadSound = (url: string) => Promise<ArrayBuffer>;

export const fetchSound: LoadSound = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.arrayBuffer();
};

/**
 * Index of the next pick among `count` items: uniform over all of them except `last` (the one
 * played just before), so the same one never plays twice in a row when there is a choice.
 * -1 when there is nothing to pick.
 */
export function pickIndex(count: number, last: number, rand: Rand): number {
  if (count <= 0) return -1;
  if (count === 1) return 0;
  const avoid = last >= 0 && last < count;
  const span = avoid ? count - 1 : count;
  const r = Math.min(span - 1, Math.floor(rand() * span));
  return avoid && r >= last ? r + 1 : r;
}

/** A sound that can join the pick: the user's own meows (library.ts). */
export interface MeowSource {
  /** Unique among the sources (the sound's id). */
  key: string;
  /** Played at this gain (the bundled meows: 1). */
  gain: number;
  /** The file; null when it is gone. */
  load: () => Promise<ArrayBuffer | null>;
}

export interface PickedMeow {
  buffer: AudioBuffer;
  gain: number;
}

export interface MeowBank {
  /** Start fetching and decoding what is not loaded yet. Returns at once; never throws. */
  prepare(ctx: BaseAudioContext): void;
  /** A decoded meow at random, never the previous one again; null while none is ready. */
  next(): AudioBuffer | null;
  /** The same pick, with the gain it plays at. */
  nextMeow(): PickedMeow | null;
  /** Replace the extra sources (the user's own): new ones wait for `prepare`, gone ones leave
   *  the pick at once, the others keep what they loaded. */
  setExtra(sources: readonly MeowSource[]): void;
  /** Load one source now (a preview) and give it back; null if it cannot be loaded. */
  get(ctx: BaseAudioContext, key: string): Promise<PickedMeow | null>;
  /** How many meows are decoded and ready. */
  readonly ready: number;
}

type State = { state: 'idle' } | { state: 'loading'; done: Promise<void> } | { state: 'ready'; buffer: AudioBuffer } | { state: 'failed'; at: number };
type Slot = { key: string; gain: number; load: () => Promise<ArrayBuffer | null>; s: State };

function decode(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  // The callback form too: older WebKit returns nothing from decodeAudioData.
  return new Promise((resolve, reject) => {
    const promise = ctx.decodeAudioData(data, resolve, (error) => reject(error ?? new Error('decode failed')));
    if (promise && typeof promise.then === 'function') promise.then(resolve, reject);
  });
}

export function createMeowBank(
  urls: readonly string[], load: LoadSound, rand: Rand, now: () => number,
): MeowBank {
  const bundled: Slot[] = urls.map((url) => ({ key: `bundled:${url}`, gain: 1, load: () => load(url), s: { state: 'idle' } }));
  let extra: Slot[] = [];
  let last: string | null = null;
  const all = (): Slot[] => [...bundled, ...extra];

  function start(ctx: BaseAudioContext, slot: Slot): Promise<void> {
    const done = Promise.resolve()
      .then(() => slot.load())
      .then((data) => {
        if (!data) throw new Error('missing');
        return decode(ctx, data);
      })
      .then(
        (buffer) => { slot.s = { state: 'ready', buffer }; },
        () => { slot.s = { state: 'failed', at: now() }; },
      );
    slot.s = { state: 'loading', done };
    return done;
  }

  function pick(): PickedMeow | null {
    const ready = all().filter((slot) => slot.s.state === 'ready');
    const at = pickIndex(ready.length, ready.findIndex((slot) => slot.key === last), rand);
    if (at < 0) return null;
    const slot = ready[at];
    last = slot.key;
    return { buffer: (slot.s as { buffer: AudioBuffer }).buffer, gain: slot.gain };
  }

  return {
    get ready() {
      return all().filter((slot) => slot.s.state === 'ready').length;
    },

    prepare(ctx) {
      if (typeof ctx.decodeAudioData !== 'function') return;
      for (const slot of all()) {
        if (slot.s.state === 'loading' || slot.s.state === 'ready') continue;
        if (slot.s.state === 'failed' && now() - slot.s.at < MEOW_RETRY_MS) continue;
        void start(ctx, slot);
      }
    },

    next() {
      return pick()?.buffer ?? null;
    },

    nextMeow: pick,

    setExtra(sources) {
      const old = new Map(extra.map((slot) => [slot.key, slot]));
      extra = sources.map((source) => {
        const key = `own:${source.key}`;
        const kept = old.get(key);
        if (kept) {
          kept.gain = source.gain;
          return kept;
        }
        return { key, gain: source.gain, load: source.load, s: { state: 'idle' } };
      });
    },

    async get(ctx, key) {
      const slot = extra.find((s) => s.key === `own:${key}`);
      if (!slot || typeof ctx.decodeAudioData !== 'function') return null;
      if (slot.s.state === 'loading') await slot.s.done;
      else if (slot.s.state !== 'ready') await start(ctx, slot);
      return slot.s.state === 'ready' ? { buffer: slot.s.buffer, gain: slot.gain } : null;
    },
  };
}
