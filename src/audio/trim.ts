// The trim dialog's arithmetic (docs/custom-sounds-plan.md, Phase 2): a sound longer than 5 s
// even without its silences is not refused; the user moves a 5 s window over it and keeps what
// is inside. Positions are in milliseconds (what the slider and the screen reader show) and
// become samples only at the cut. Pure functions: tested without a dialog.
import {
  cleanSound, isProcessError, MAX_SAMPLES, prepareClean, SOUND_RATE,
  type PreparedSound, type ProcessError, type TrimCandidate,
} from './process';

/** The window is the longest a sound may be. */
export const TRIM_WINDOW_SAMPLES = MAX_SAMPLES;
/** One arrow key press moves the window this much; Page Up / Page Down ten times as much. */
export const TRIM_STEP_MS = 100;
export const TRIM_PAGE_MS = 1000;
/** Bars drawn for the waveform. */
export const WAVEFORM_BARS = 120;

const msOf = (samples: number): number => (samples * 1000) / SOUND_RATE;

/** Length of the window, in ms, over a sound of `total` samples (5 s, or less for a short one). */
export function windowMs(total: number): number {
  return msOf(Math.min(TRIM_WINDOW_SAMPLES, Math.max(0, total)));
}

/** The latest start of the window, in whole ms. */
export function maxStartMs(total: number): number {
  return Math.max(0, Math.floor(msOf(total - TRIM_WINDOW_SAMPLES)));
}

/** A start inside [0, maxStartMs], in whole ms; anything that is not a number is 0. */
export function clampStartMs(ms: number, total: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.min(maxStartMs(total), Math.max(0, Math.round(ms)));
}

/** The first sample of the window that starts at `ms`. */
export function startSample(ms: number, total: number): number {
  const start = Math.round((clampStartMs(ms, total) * SOUND_RATE) / 1000);
  return Math.min(start, Math.max(0, total - TRIM_WINDOW_SAMPLES));
}

/** Where the window ends, in ms. */
export function endMs(startMs: number, total: number): number {
  return Math.min(msOf(total), clampStartMs(startMs, total) + windowMs(total));
}

/** The start after a key press, or null for a key the slider does not use. Arrows move by a
 *  tenth of a second, Page Up / Page Down by a second, Home and End to the ends. */
export function startAfterKey(key: string, startMs: number, total: number): number | null {
  const moves: Record<string, number> = {
    ArrowLeft: -TRIM_STEP_MS, ArrowDown: -TRIM_STEP_MS, ArrowRight: TRIM_STEP_MS, ArrowUp: TRIM_STEP_MS,
    PageDown: -TRIM_PAGE_MS, PageUp: TRIM_PAGE_MS,
  };
  if (key === 'Home') return 0;
  if (key === 'End') return maxStartMs(total);
  if (!(key in moves)) return null;
  return clampStartMs(startMs + moves[key], total);
}

/** The start that centres the window on a point of the waveform (`fraction` 0..1 of its width). */
export function startAt(fraction: number, total: number): number {
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return clampStartMs(f * msOf(total) - windowMs(total) / 2, total);
}

/** The loudest sample (absolute) of each of `bars` equal stretches: the waveform's bar heights, 0..1. */
export function peaks(samples: Float32Array, bars = WAVEFORM_BARS): number[] {
  const out: number[] = [];
  if (samples.length === 0 || bars <= 0) return out;
  const size = samples.length / bars;
  for (let b = 0; b < bars; b++) {
    const from = Math.floor(b * size);
    const to = Math.max(from + 1, Math.min(samples.length, Math.floor((b + 1) * size)));
    let peak = 0;
    for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(samples[i]));
    out.push(Math.min(1, peak));
  }
  return out;
}

/** The samples inside the window (a view: nothing is copied). */
export function selection(samples: Float32Array, startMs: number): Float32Array {
  const from = startSample(startMs, samples.length);
  return samples.subarray(from, from + TRIM_WINDOW_SAMPLES);
}

/** The window → the sound to keep: the same cleaning as any file (silences inside the window
 *  trimmed again, fades, gain), so it is refused only if the window holds next to nothing. */
export async function prepareSelection(candidate: TrimCandidate, startMs: number): Promise<PreparedSound | ProcessError> {
  const clean = cleanSound([selection(candidate.samples, startMs)], SOUND_RATE);
  if (isProcessError(clean)) return clean;
  return prepareClean(clean, candidate.name);
}
