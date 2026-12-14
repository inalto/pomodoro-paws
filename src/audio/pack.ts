// The sound pack (docs/custom-sounds-plan.md, §5): the user's own meows in one file,
// `pomodoro-paws-suoni-AAAA-MM-GG.pks.json`, to move them to another device or keep a copy.
//
//   { "pks": 1, "author": "Ada", "license": "CC-BY-4.0",
//     "sounds": [{ "name": "Fufi", "gain": 1.8, "wav": "<base64>" }] }
//
// `author` and `license` are optional and belong to the whole pack (the community collection,
// docs/custom-sounds-plan.md §12). The version stays 1: the 0.1.3 reader looks only at `pks` and
// `sounds`, so a pack with credits still imports there (it just does not show them), and the
// reader here must stay as tolerant of other keys. The texts are the file's own: cleaned, never trusted.
//
// JSON and base64 like the character files: no zip, no dependency. An imported pack is hostile
// input: its size is checked before it is parsed, then its version and number of sounds; every
// sound must be the exact WAV the library stores (our own strict parser reads it, and the
// samples are written again by our encoder, so the hash is the same as on the device that made
// it); names are cleaned and gains clamped. Sounds already there (same hash) are skipped, the
// library's limit of 20 stops the rest, and the outcome is counted for the report.
import {
  checkNewSound, SoundLibraryError, type SoundLibrary,
} from './library';
import {
  cleanName, encodeWav, MAX_GAIN, MAX_SOUNDS, MAX_WAV_BYTES, MIN_GAIN, parseWav, soundId,
} from './process';

export const PACK_VERSION = 1;
/** 20 sounds of at most 240 044 bytes in base64 (320 060 characters each), names and all,
 *  fit in 6.5 MiB. The host checks the same cap when it writes one (files.rs). */
export const MAX_PACK_BYTES = 6_815_744;
/** The longest base64 text a stored WAV can take. */
export const MAX_WAV_BASE64 = 4 * Math.ceil(MAX_WAV_BYTES / 3);
export const PACK_SUFFIX = '.pks.json';
/** The one licence a pack may declare: the recordings are the author's own, shared under CC BY 4.0. */
export const PACK_LICENSE = 'CC-BY-4.0';
/** Where the community's packs live (the characters repository, folder sounds/). */
export const COMMUNITY_SOUNDS_URL = 'https://github.com/inalto/pomodoro-paws-characters/tree/main/sounds';
/** What the file picker offers. */
export const PACK_ACCEPT = '.json,application/json';

export type PackError =
  | { kind: 'tooLarge' }
  | { kind: 'notPack' }
  /** `pks` is a later version than this app reads. */
  | { kind: 'newer' }
  | { kind: 'tooMany' }
  | { kind: 'empty' };

export interface PackSound {
  id: string;
  name: string;
  gain: number;
  wav: ArrayBuffer;
}

/** What a pack may say about itself when it is exported. */
export interface PackCredits {
  author?: string;
  license?: typeof PACK_LICENSE;
}

export interface ParsedPack {
  sounds: PackSound[];
  /** The author the pack names, cleaned; null when it names none. Never trusted. */
  author: string | null;
  /** The licence the pack names, cleaned (any text); null when it names none. */
  license: string | null;
  /** Entries that were not a valid sound: not counted anywhere else. */
  discarded: number;
  /** The same sound twice in the pack: the repeats. */
  repeated: number;
}

export interface PackReport {
  added: number;
  /** Already in the library, or repeated in the pack. */
  present: number;
  discarded: number;
  /** Valid sounds left out because the library was full. */
  leftOut: number;
  /** Storage failed part way (no space, an I/O error): what follows was not tried. */
  failed: 'space' | 'io' | null;
}

export const isPackError = (value: object): value is PackError => 'kind' in value;

/** `pomodoro-paws-suoni-2026-12-13.pks.json`, in the local date. */
export function packFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `pomodoro-paws-suoni-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}${PACK_SUFFIX}`;
}

// --- base64 ----------------------------------------------------------------------------------

export function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return btoa(binary);
}

const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Strict base64 (no white space, padded) of at most `max` characters; null for anything else. */
export function fromBase64(text: unknown, max = MAX_WAV_BASE64): ArrayBuffer | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > max || !BASE64_RE.test(text)) return null;
  try {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out.buffer;
  } catch {
    return null;
  }
}

// --- export ----------------------------------------------------------------------------------

export function encodePack(
  sounds: readonly { name: string; gain: number; wav: ArrayBuffer }[], credits: PackCredits = {},
): string {
  const author = credits.author ? cleanName(credits.author) : '';
  return JSON.stringify({
    pks: PACK_VERSION,
    ...(author ? { author } : {}),
    ...(credits.license === PACK_LICENSE ? { license: PACK_LICENSE } : {}),
    sounds: sounds.map(({ name, gain, wav }) => ({ name, gain, wav: toBase64(wav) })),
  });
}

/** The user's sounds whose file is there, as a pack. `count` 0: there is nothing to export. */
export async function exportPack(library: SoundLibrary, credits: PackCredits = {}): Promise<{ text: string; count: number }> {
  const entries: { name: string; gain: number; wav: ArrayBuffer }[] = [];
  for (const sound of await library.list()) {
    if (sound.missing) continue;
    const wav = await library.read(sound.id);
    if (wav) entries.push({ name: sound.name, gain: sound.gain, wav });
  }
  return { text: encodePack(entries, credits), count: entries.length };
}

// --- import ----------------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One entry → a sound the library would accept, or null. */
async function readEntry(entry: unknown, fallbackName: string): Promise<PackSound | null> {
  if (!isObject(entry)) return null;
  const bytes = fromBase64(entry.wav);
  if (!bytes) return null;
  // Our parser, which accepts only the exact layout the library stores (a header that lies
  // about the length, another format, more than 5 s: null); then our encoder writes it again.
  const samples = parseWav(bytes);
  if (!samples) return null;
  const wav = encodeWav(samples);
  const name = (typeof entry.name === 'string' ? cleanName(entry.name) : '') || fallbackName;
  const raw = typeof entry.gain === 'number' && Number.isFinite(entry.gain) ? entry.gain : 1;
  const gain = Math.round(Math.min(MAX_GAIN, Math.max(MIN_GAIN, raw)) * 1000) / 1000;
  try {
    checkNewSound(wav, { name, gain });
  } catch {
    return null;
  }
  return { id: await soundId(wav), name, gain, wav };
}

/** The text of a `.pks.json` file → its valid sounds, or why the whole file is refused. */
export async function parsePack(text: string, fallbackName: string): Promise<ParsedPack | PackError> {
  if (text.length > MAX_PACK_BYTES) return { kind: 'tooLarge' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: 'notPack' };
  }
  if (!isObject(value)) return { kind: 'notPack' };
  const version = value.pks;
  if (typeof version === 'number' && Number.isInteger(version) && version > PACK_VERSION) return { kind: 'newer' };
  if (version !== PACK_VERSION || !Array.isArray(value.sounds)) return { kind: 'notPack' };
  const entries: unknown[] = value.sounds;
  if (entries.length > MAX_SOUNDS) return { kind: 'tooMany' };
  if (entries.length === 0) return { kind: 'empty' };

  const sounds: PackSound[] = [];
  const seen = new Set<string>();
  let discarded = 0;
  let repeated = 0;
  for (const entry of entries) {
    const sound = await readEntry(entry, fallbackName);
    if (!sound) discarded++;
    else if (seen.has(sound.id)) repeated++;
    else {
      seen.add(sound.id);
      sounds.push(sound);
    }
  }
  // Text from a stranger: cleaned like a name, shown only as text.
  const credit = (field: unknown): string | null => (typeof field === 'string' ? cleanName(field) || null : null);
  return { sounds, discarded, repeated, author: credit(value.author), license: credit(value.license) };
}

/** Adds the sounds of a parsed pack to the library, one at a time, and counts what happened. */
export async function importPack(library: SoundLibrary, pack: ParsedPack): Promise<PackReport> {
  const report: PackReport = { added: 0, present: pack.repeated, discarded: pack.discarded, leftOut: 0, failed: null };
  const have = new Set((await library.list()).map((sound) => sound.id));
  for (let i = 0; i < pack.sounds.length; i++) {
    const sound = pack.sounds[i];
    if (have.has(sound.id)) {
      report.present++;
      continue;
    }
    try {
      const result = await library.add(sound.wav, { name: sound.name, gain: sound.gain });
      if (result.duplicate) report.present++;
      else report.added++;
      have.add(sound.id);
    } catch (error) {
      const code = error instanceof SoundLibraryError ? error.code : 'io';
      if (code === 'invalid') {
        report.discarded++;
        continue;
      }
      // Full, or storage failing: what follows is not tried. The full library still says how
      // many of the rest were already there.
      const rest = pack.sounds.slice(i);
      if (code === 'limit') {
        const present = rest.filter((s) => have.has(s.id)).length;
        report.present += present;
        report.leftOut += rest.length - present;
      } else {
        report.failed = code === 'space' ? 'space' : 'io';
        report.leftOut += rest.length;
      }
      break;
    }
  }
  return report;
}
