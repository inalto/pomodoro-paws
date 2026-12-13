// The recorded meows: small MP3s in src/assets/sounds/meows, cut from the author's recording by
// scripts/split-meows.mjs (npm run sounds:meows). The bundle only carries their URLs: the files
// are fetched and decoded the first time a meow may be needed, and until then (or if that fails:
// a format the platform cannot decode, a network that went away) the synthesized meow in
// sounds.ts plays instead. The same timer never ends in silence because of a file.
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

export interface MeowBank {
  /** Start fetching and decoding what is not loaded yet. Returns at once; never throws. */
  prepare(ctx: BaseAudioContext): void;
  /** A decoded meow at random, never the previous one again; null while none is ready. */
  next(): AudioBuffer | null;
  /** How many meows are decoded and ready. */
  readonly ready: number;
}

type Slot = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; buffer: AudioBuffer } | { state: 'failed'; at: number };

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
  const slots: Slot[] = urls.map(() => ({ state: 'idle' }));
  let last = -1;

  return {
    get ready() {
      return slots.filter((slot) => slot.state === 'ready').length;
    },

    prepare(ctx) {
      if (typeof ctx.decodeAudioData !== 'function') return;
      slots.forEach((slot, index) => {
        if (slot.state === 'loading' || slot.state === 'ready') return;
        if (slot.state === 'failed' && now() - slot.at < MEOW_RETRY_MS) return;
        slots[index] = { state: 'loading' };
        Promise.resolve()
          .then(() => load(urls[index]))
          .then((data) => decode(ctx, data))
          .then(
            (buffer) => { slots[index] = { state: 'ready', buffer }; },
            () => { slots[index] = { state: 'failed', at: now() }; },
          );
      });
    },

    next() {
      const ready: number[] = [];
      slots.forEach((slot, index) => { if (slot.state === 'ready') ready.push(index); });
      const at = pickIndex(ready.length, ready.indexOf(last), rand);
      if (at < 0) return null;
      last = ready[at];
      return (slots[last] as { buffer: AudioBuffer }).buffer;
    },
  };
}
