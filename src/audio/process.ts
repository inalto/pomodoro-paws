// The user's own meows: what happens to a file between the picker and the library
// (docs/custom-sounds-plan.md, §2). The file is untrusted: it is only ever decoded by the
// platform (decodeAudioData), and what is kept is PCM regenerated here: mono, 24 kHz, 16 bit,
// silences trimmed, 5 ms fades at the edges, as a plain WAV. The loudness is not baked in: a
// `gain` is measured so the sound plays as loud as the bundled meows, and stored beside it.
//
// Everything but `decodeFile` and `soundId` is a pure function over Float32Arrays, so it is
// tested without an AudioContext.
import { FORBIDDEN_TEXT_RE } from '@/characters/transfer';

/** The sample rate of every stored sound. */
export const SOUND_RATE = 24_000;
/** Larger files are refused before they are read. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** At most this many sounds of the user's own. */
export const MAX_SOUNDS = 20;
export const MIN_DURATION_MS = 150;
export const MAX_DURATION_MS = 5000;
/** The same bounds in samples, the unit both this file and the host (sounds.rs) check. */
export const MIN_SAMPLES = (SOUND_RATE * MIN_DURATION_MS) / 1000;
export const MAX_SAMPLES = (SOUND_RATE * MAX_DURATION_MS) / 1000;
/** A decoded file longer than this is refused before its samples are copied (a podcast is not a meow). */
export const MAX_DECODED_MS = 60_000;
/** Leading and trailing stretches quieter than this (RMS of each window) are silence. */
export const SILENCE_DBFS = -45;
/** Window over which a stretch counts as silent or not. */
export const SILENCE_WINDOW_MS = 10;
/** Kept on each side of the sound, so its soft start and tail are not clipped. */
export const TRIM_PAD_MS = 20;
export const FADE_MS = 5;
/** The loudest 100 ms (RMS) of every bundled meow sits here: scripts/split-meows.mjs. */
export const TARGET_RMS_DBFS = -11.2;
export const LOUDNESS_WINDOW_MS = 100;
/** The gain never takes the peak above this. */
export const CEILING_DBFS = -1;
export const MIN_GAIN = 0.1;
export const MAX_GAIN = 4;
export const MAX_NAME_LENGTH = 40;
/** What the file picker offers. The real check is decoding, not the extension. */
export const ACCEPT = '.mp3,.wav,.ogg,.oga,.m4a,.aac';
export const WAV_HEADER_BYTES = 44;
/** The largest WAV this format allows: 5 s of 16-bit mono at 24 kHz. */
export const MAX_WAV_BYTES = WAV_HEADER_BYTES + MAX_SAMPLES * 2;

const dbToGain = (db: number): number => 10 ** (db / 20);

export type ProcessError =
  | { kind: 'tooLarge' }
  | { kind: 'undecodable' }
  | { kind: 'tooShort' }
  | { kind: 'tooLong'; durationMs: number }
  /** Over MAX_DECODED_MS before any trimming: not even looked at. */
  | { kind: 'tooLongFile' };

export interface CleanSound {
  /** The trimmed mono samples, at SOUND_RATE. */
  samples: Float32Array;
  durationMs: number;
  gain: number;
}

/** Average of the channels. A single channel is returned as it is (never written to). */
export function downmix(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const n = Math.min(...channels.map((c) => c.length));
  const out = new Float32Array(n);
  for (const channel of channels) for (let i = 0; i < n; i++) out[i] += channel[i];
  for (let i = 0; i < n; i++) out[i] /= channels.length;
  return out;
}

/** Linear interpolation. Used only where the platform did not decode at SOUND_RATE already. */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to || samples.length === 0) return samples;
  const n = Math.max(1, Math.round((samples.length * to) / from));
  const out = new Float32Array(n);
  const step = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * step;
    const a = Math.floor(x);
    const b = Math.min(samples.length - 1, a + 1);
    const t = x - a;
    out[i] = samples[Math.min(a, samples.length - 1)] * (1 - t) + samples[b] * t;
  }
  return out;
}

/** The samples without their mean: a DC offset is neither sound nor loudness. A new array. */
export function removeDc(samples: Float32Array): Float32Array {
  let sum = 0;
  for (const s of samples) sum += s;
  const mean = samples.length ? sum / samples.length : 0;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] - mean;
  return out;
}

/** [start, end) of what is louder than SILENCE_DBFS, padded; null when it is all silence. A window
 *  is judged by its RMS, not its loudest sample: the peaks of a room's hiss sit well above its RMS. */
export function soundBounds(samples: Float32Array, rate: number): { start: number; end: number } | null {
  const win = Math.max(1, Math.round((rate * SILENCE_WINDOW_MS) / 1000));
  const threshold = dbToGain(SILENCE_DBFS);
  const loud = (from: number): boolean => {
    const to = Math.min(samples.length, from + win);
    let sum = 0;
    for (let i = from; i < to; i++) sum += samples[i] * samples[i];
    return to > from && Math.sqrt(sum / (to - from)) > threshold;
  };
  let first = -1;
  for (let at = 0; at < samples.length; at += win) if (loud(at)) { first = at; break; }
  if (first < 0) return null;
  let last = first;
  for (let at = Math.floor((samples.length - 1) / win) * win; at >= first; at -= win) {
    if (loud(at)) { last = Math.min(samples.length, at + win); break; }
  }
  const pad = Math.round((rate * TRIM_PAD_MS) / 1000);
  return { start: Math.max(0, first - pad), end: Math.min(samples.length, last + pad) };
}

/** Linear fades over FADE_MS at both ends (in place). */
export function applyFades(samples: Float32Array, rate: number): Float32Array {
  const n = Math.min(Math.floor(samples.length / 2), Math.round((rate * FADE_MS) / 1000));
  for (let i = 0; i < n; i++) {
    const g = i / n;
    samples[i] *= g;
    samples[samples.length - 1 - i] *= g;
  }
  return samples;
}

/** Peak and loudest window RMS (windows overlapping by half): the same measure as split-meows.mjs. */
export function loudness(samples: Float32Array, rate: number, windowMs = LOUDNESS_WINDOW_MS): { peak: number; rms: number } {
  const win = Math.max(1, Math.min(samples.length, Math.round((rate * windowMs) / 1000)));
  const hop = Math.max(1, Math.floor(win / 2));
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  let rms = 0;
  for (let at = 0; at + win <= samples.length; at += hop) {
    let sum = 0;
    for (let i = at; i < at + win; i++) sum += samples[i] * samples[i];
    rms = Math.max(rms, Math.sqrt(sum / win));
  }
  return { peak, rms };
}

/** The gain that brings the loudest 100 ms to the bundled meows' level, without the peak going
 *  above CEILING_DBFS, within [MIN_GAIN, MAX_GAIN]. Rounded to 3 decimals (it is stored). */
export function matchGain(samples: Float32Array, rate: number): number {
  const { peak, rms } = loudness(samples, rate);
  if (rms <= 0 || peak <= 0) return 1;
  const gain = Math.min(dbToGain(TARGET_RMS_DBFS) / rms, dbToGain(CEILING_DBFS) / peak);
  return Math.round(Math.min(MAX_GAIN, Math.max(MIN_GAIN, gain)) * 1000) / 1000;
}

/** The decoded channels as mono at SOUND_RATE, without the mean and without the silences around
 *  the sound (no fades yet); null when it is all silence. */
export function trimmedMono(channels: readonly Float32Array[], rate: number): Float32Array | null {
  const mono = removeDc(resample(downmix(channels), rate, SOUND_RATE));
  const bounds = soundBounds(mono, SOUND_RATE);
  return bounds ? mono.slice(bounds.start, bounds.end) : null;
}

/** Decoded channels → the sound to keep, or why it is refused. */
export function cleanSound(channels: readonly Float32Array[], rate: number): CleanSound | ProcessError {
  const mono = removeDc(resample(downmix(channels), rate, SOUND_RATE));
  const bounds = soundBounds(mono, SOUND_RATE);
  if (!bounds) return { kind: 'tooShort' };
  // Samples, not rounded milliseconds: what is accepted here must fit the WAV format and the host.
  const length = bounds.end - bounds.start;
  if (length < MIN_SAMPLES) return { kind: 'tooShort' };
  if (length > MAX_SAMPLES) return { kind: 'tooLong', durationMs: Math.ceil((length * 1000) / SOUND_RATE) };
  const durationMs = Math.round((length * 1000) / SOUND_RATE);
  const samples = applyFades(mono.slice(bounds.start, bounds.end), SOUND_RATE);
  return { samples, durationMs, gain: matchGain(samples, SOUND_RATE) };
}

export const isProcessError = <T extends object>(value: T | ProcessError): value is ProcessError => 'kind' in value;

/** 16-bit PCM mono WAV at SOUND_RATE: the only format the library stores. */
export function encodeWav(samples: Float32Array): ArrayBuffer {
  const bytes = samples.length * 2;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + bytes);
  const view = new DataView(buffer);
  const ascii = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SOUND_RATE, true);
  view.setUint32(28, SOUND_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, bytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(WAV_HEADER_BYTES + i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
  }
  return buffer;
}

/** The samples of a WAV written by `encodeWav`; null for anything else. */
export function parseWav(buffer: ArrayBuffer): Float32Array | null {
  if (buffer.byteLength < WAV_HEADER_BYTES || buffer.byteLength > MAX_WAV_BYTES) return null;
  const view = new DataView(buffer);
  const ascii = (at: number, n: number): string =>
    String.fromCharCode(...new Uint8Array(buffer, at, n));
  const bytes = view.getUint32(40, true);
  const ok = ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE' && ascii(12, 4) === 'fmt '
    && view.getUint32(16, true) === 16 && view.getUint16(20, true) === 1 && view.getUint16(22, true) === 1
    && view.getUint32(24, true) === SOUND_RATE && view.getUint16(34, true) === 16
    && ascii(36, 4) === 'data' && bytes === buffer.byteLength - WAV_HEADER_BYTES && bytes % 2 === 0
    && view.getUint32(4, true) === 36 + bytes;
  if (!ok) return null;
  const out = new Float32Array(bytes / 2);
  for (let i = 0; i < out.length; i++) {
    const s = view.getInt16(WAV_HEADER_BYTES + i * 2, true);
    out[i] = s < 0 ? s / 0x8000 : s / 0x7fff;
  }
  return out;
}

/** First 16 hex characters of the SHA-256 of the stored WAV: the sound's id and file name. */
export async function soundId(wav: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', wav));
  return Array.from(digest.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

const FORBIDDEN_GLOBAL = new RegExp(FORBIDDEN_TEXT_RE.source, 'gu');

/** The name shown for a file: without its extension, without control characters, at most 40 characters. */
export function soundName(fileName: string, fallback: string): string {
  const base = fileName.replace(/\.[^./\\]{1,8}$/, '');
  return cleanName(base.replace(/_/g, ' ')) || fallback;
}

/** A name as the library keeps it: control and direction characters become spaces, runs of
 *  white space one space, no space at the ends, at most 40 characters. '' when nothing is left.
 *  The host cleans a new name the same way (sounds.rs, `clean_name`). */
export function cleanName(text: string): string {
  const clean = text.replace(FORBIDDEN_GLOBAL, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(clean).slice(0, MAX_NAME_LENGTH).join('').trim();
}

/** Decode with the platform, at SOUND_RATE where it can resample (all current engines). */
export async function decodeFile(data: ArrayBuffer): Promise<{ channels: Float32Array[]; rate: number }> {
  const Offline = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext
    ?? (globalThis as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Offline) throw new Error('no Web Audio');
  const ctx = new Offline(1, 1, SOUND_RATE);
  const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
    const promise = ctx.decodeAudioData(data, resolve, (error) => reject(error ?? new Error('decode failed')));
    if (promise && typeof promise.then === 'function') promise.then(resolve, reject);
  });
  // The platform has decoded it all by now; at least nothing more is allocated for a long file.
  if (buffer.duration * 1000 > MAX_DECODED_MS) throw new DecodedTooLong();
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return { channels, rate: buffer.sampleRate };
}

/** Thrown by a file's `arrayBuffer()` when the host refused to read it past MAX_FILE_BYTES (a
 *  file picked on a phone, whose size is not known before: sound-files.ts). */
export class FileTooLarge extends Error {
  constructor() {
    super('file too large');
    this.name = 'FileTooLarge';
  }
}

/** Thrown by `decodeFile` for a file over MAX_DECODED_MS. */
export class DecodedTooLong extends Error {
  constructor() {
    super('decoded file too long');
    this.name = 'DecodedTooLong';
  }
}

/** A file whose sound lasts more than 5 s even without its silences (Phase 2): the user picks
 *  which 5 s to keep in the trim dialog (trim.ts) instead of the file being refused. */
export interface TrimCandidate {
  needsTrim: true;
  /** The sound without its silences: mono, SOUND_RATE, no fades. */
  samples: Float32Array;
  durationMs: number;
  name: string;
}

export const isTrimCandidate = (value: object): value is TrimCandidate => 'needsTrim' in value;

export interface PreparedSound {
  wav: ArrayBuffer;
  id: string;
  name: string;
  durationMs: number;
  gain: number;
}

/** A picked file → what goes into the library, why not, or the 5 s to choose first (a sound
 *  longer than that). `decode` is injectable for tests. */
export async function prepareFile(
  file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> },
  fallbackName: string,
  decode: typeof decodeFile = decodeFile,
): Promise<PreparedSound | ProcessError | TrimCandidate> {
  if (file.size > MAX_FILE_BYTES) return { kind: 'tooLarge' };
  let decoded: { channels: Float32Array[]; rate: number };
  try {
    decoded = await decode(await file.arrayBuffer());
  } catch (error) {
    if (error instanceof FileTooLarge) return { kind: 'tooLarge' };
    return error instanceof DecodedTooLong ? { kind: 'tooLongFile' } : { kind: 'undecodable' };
  }
  if (decoded.channels.length === 0 || !(decoded.rate > 0)) return { kind: 'undecodable' };
  const clean = cleanSound(decoded.channels, decoded.rate);
  const name = soundName(file.name, fallbackName);
  if (isProcessError(clean)) {
    if (clean.kind !== 'tooLong') return clean;
    const samples = trimmedMono(decoded.channels, decoded.rate);
    return samples ? { needsTrim: true, samples, durationMs: clean.durationMs, name } : clean;
  }
  return prepareClean(clean, name);
}

/** A cleaned sound → its WAV and id. */
export async function prepareClean(clean: CleanSound, name: string): Promise<PreparedSound> {
  const wav = encodeWav(clean.samples);
  return { wav, id: await soundId(wav), name, durationMs: clean.durationMs, gain: clean.gain };
}
