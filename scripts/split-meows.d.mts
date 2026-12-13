// Types of scripts/split-meows.mjs, for its tests (src/audio/__tests__/split-meows.test.ts).

export const WINDOW_MS: number;
export const THRESHOLD: number;
export const MIN_GAP_MS: number;
export const MIN_MEOW_MS: number;
export const MAX_CLICK_MS: number;
export const CLICK_SCAN_MS: number;
export const CLICK_RES_MS: number;
export const CLICK_RISE: number;
export const CLICK_PRE_MS: number;
export const CLICK_DECAY_MS: number;
export const PAD_BEFORE_MS: number;
export const PAD_AFTER_MS: number;
export const FADE_IN_MS: number;
export const FADE_OUT_MS: number;
export const TARGET_DBFS: number;
export const LOUDNESS_WINDOW_MS: number;
export const CEILING_DBFS: number;
export const MP3_KBPS: number;

/** [start, end) of the sound, and where a click trimmed off the start ended (if there was one). */
export type Segment = [number, number] | [number, number, number];

export function parseWav(bytes: Uint8Array): { sampleRate: number; samples: Float32Array };

export function findSegments(
  samples: Float32Array,
  sampleRate: number,
  options?: {
    windowMs?: number; threshold?: number; minGapMs?: number; minMeowMs?: number; maxClickMs?: number;
    clickScanMs?: number; clickResMs?: number; clickRise?: number; clickPreMs?: number; clickDecayMs?: number;
  },
): Segment[];

export function cutMeow(
  samples: Float32Array,
  sampleRate: number,
  segments: Segment[],
  index: number,
  options?: {
    padBeforeMs?: number; padAfterMs?: number; fadeInMs?: number; fadeOutMs?: number; targetDbfs?: number;
  },
): { samples: Float32Array; from: number; to: number; gain: number };

export function loudness(samples: Float32Array, sampleRate: number, windowMs?: number): { peak: number; rms: number };

export function matchLoudness(
  cuts: Float32Array[],
  sampleRate: number,
  options?: { windowMs?: number; ceilingDbfs?: number },
): number[];

export function encodeMp3(samples: Float32Array, sampleRate: number, kbps?: number): Promise<Uint8Array>;
