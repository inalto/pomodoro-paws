// Defaults and normalization for UI preferences (stored by the core as an opaque blob).
import { defaultEventSounds, eventSoundsPrefs } from '@/audio/event-sounds';
import { DEFAULT_LOFI_CHOICE, lofiChoicePref } from '@/audio/lofi-tracks';
import { BUNDLED_MEOW_IDS } from '@/audio/meow-ids';
import { normalizeImportedCharacters } from '@/characters/transfer';
import type { AppearancePrefs, CharacterConfig, MeowSet, MiniPrefs, Prefs, UpdatePrefs } from '@/types';
import { parseVersion } from '@/updates/version';

export const DEFAULT_CHARACTER: CharacterConfig = { id: 'cat', colors: {}, variants: {} };

export function defaultPrefs(): Prefs {
  return {
    theme: 'system',
    motion: 'system',
    sound: {
      enabled: true,
      master: 0.7,
      bell: true,
      meow: true,
      tick: false,
      ambient: { rain: 0, cafe: 0, lofi: 0 },
      lofiTrack: DEFAULT_LOFI_CHOICE,
      meowSet: defaultMeowSet(),
      eventSounds: defaultEventSounds(),
    },
    character: { ...DEFAULT_CHARACTER },
    characterMemory: {},
    background: { id: DEFAULT_BACKGROUND, color: null },
    askDailyGoal: true,
    defaultGoal: 8,
    shortcuts: true,
    importedCharacters: {},
    updates: defaultUpdatePrefs(),
    appearance: defaultAppearancePrefs(),
    mini: defaultMiniPrefs(),
  };
}

/** Every recorded meow, bundled and the user's own: what the app did before the choice existed. */
export function defaultMeowSet(): MeowSet {
  return { source: 'all', bundledOff: [] };
}

/** The stored choice of meows. `source` outside its two values is 'all'; `bundledOff` keeps only
 *  the ids of bundled meows, once each; one that switches them all off is ignored (a meow must be
 *  able to play). Anything that is not an object is the default. */
export function meowSetPrefs(raw: unknown): MeowSet {
  const stored = isObject(raw) ? raw : {};
  const off = Array.isArray(stored.bundledOff)
    ? BUNDLED_MEOW_IDS.filter((id) => (stored.bundledOff as unknown[]).includes(id))
    : [];
  return {
    source: stored.source === 'mine' ? 'mine' : 'all',
    bundledOff: off.length >= BUNDLED_MEOW_IDS.length ? [] : off,
  };
}

/** Both windows look exactly as they always did: nothing shows through. */
export function defaultAppearancePrefs(): AppearancePrefs {
  return { appOpacity: APP_OPACITY.default, miniOpacity: MINI_OPACITY.default, accent: null, accentShort: null, accentLong: null };
}

/** The mini window stays on top and follows the user everywhere. */
export function defaultMiniPrefs(): MiniPrefs {
  return { alwaysOnTop: true, allDesktops: true };
}

/** Each option is the stored value only when it is a boolean; anything else is on. */
function miniPrefs(raw: unknown): MiniPrefs {
  const stored = isObject(raw) ? raw : {};
  const defaults = defaultMiniPrefs();
  return {
    alwaysOnTop: typeof stored.alwaysOnTop === 'boolean' ? stored.alwaysOnTop : defaults.alwaysOnTop,
    allDesktops: typeof stored.allDesktops === 'boolean' ? stored.allDesktops : defaults.allDesktops,
  };
}

/** The range of each opacity, in whole percent. */
export const APP_OPACITY = { min: 30, max: 100, default: 100 } as const;
export const MINI_OPACITY = { min: 0, max: 100, default: 100 } as const;

/** A stored percentage: a finite number, rounded and clamped to the range; anything else is the default. */
function percent(raw: unknown, range: { min: number; max: number; default: number }): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return range.default;
  return Math.min(range.max, Math.max(range.min, Math.round(raw)));
}

/** The built-in accent of each phase (the light theme's tokens): what "no choice" looks like. */
export const DEFAULT_ACCENTS = { focus: '#c42b28', short_break: '#36578f', long_break: '#0b6870' } as const;
export const DEFAULT_ACCENT = DEFAULT_ACCENTS.focus;

/** A stored accent: `#rrggbb` in lower case, or null (the built-in colours) for anything else,
 *  the built-in colour of that phase included. */
export function accentPref(raw: unknown, builtIn: string = DEFAULT_ACCENT): string | null {
  if (typeof raw !== 'string' || !/^#[0-9a-f]{6}$/i.test(raw.trim())) return null;
  const hex = raw.trim().toLowerCase();
  return hex === builtIn ? null : hex;
}

function appearancePrefs(raw: unknown): AppearancePrefs {
  const stored = isObject(raw) ? raw : {};
  return {
    appOpacity: percent(stored.appOpacity, APP_OPACITY),
    miniOpacity: percent(stored.miniOpacity, MINI_OPACITY),
    accent: accentPref(stored.accent),
    accentShort: accentPref(stored.accentShort, DEFAULT_ACCENTS.short_break),
    accentLong: accentPref(stored.accentLong, DEFAULT_ACCENTS.long_break),
  };
}

export function defaultUpdatePrefs(): UpdatePrefs {
  return { check: true, lastCheckMs: null, skippedVersion: null, notifiedVersion: null };
}

const DEFAULT_BACKGROUND = 'paper';
const HEX_COLOR = /^#?[0-9a-f]{3}([0-9a-f]{3})?$/i;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Lay the stored values over the defaults, key by key. A stored value replaces a default only when
 * it has the same shape: an object over an object (merged in turn), a string over a string and so
 * on. `null`, arrays and values of another type never replace a default, so what comes out always
 * has the structure of the defaults. Keys the defaults do not know are kept (a newer version may
 * have written them).
 */
function merge<T>(base: T, raw: unknown): T {
  if (!isObject(base) || !isObject(raw)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(raw)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const current = out[key];
    if (isObject(current)) {
      if (isObject(value)) out[key] = merge(current, value);
    } else if (current === undefined) {
      out[key] = value;
    } else if (current !== null && value !== null && typeof value !== 'object' && typeof current === typeof value) {
      out[key] = value;
    }
  }
  return out as T;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** The string entries of a stored map (colour slot → colour, variant group → variant). */
function stringMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObject(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (key !== '__proto__' && typeof value === 'string') out[key] = value;
  }
  return out;
}

/** A stored version string, or null when it is not a version. */
function version(raw: unknown): string | null {
  return typeof raw === 'string' && raw.length <= 64 && parseVersion(raw) !== null ? raw.trim() : null;
}

/**
 * The stored update preferences, field by field: anything unreadable falls back to its default,
 * except `check`. The check is on by default only when nothing was ever stored (`raw` is
 * `undefined`: first run, or prefs saved by a version without updates). When something was
 * stored but `check` cannot be read (a damaged blob, a hand edit), it counts as off: a user who
 * turned the check off must never find it silently back on.
 */
function updatePrefs(raw: unknown): UpdatePrefs {
  const stored = isObject(raw) ? raw : {};
  const last = stored.lastCheckMs;
  return {
    check: raw === undefined ? true : stored.check === true,
    lastCheckMs: typeof last === 'number' && Number.isFinite(last) && last >= 0 ? Math.floor(last) : null,
    skippedVersion: version(stored.skippedVersion),
    notifiedVersion: version(stored.notifiedVersion),
  };
}

/** A stored character customization, or null when it is not one. */
function characterConfig(raw: unknown): CharacterConfig | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || raw.id === '') return null;
  return { id: raw.id, colors: stringMap(raw.colors), variants: stringMap(raw.variants) };
}

function normalize(raw: unknown): Prefs {
  const stored = isObject(raw) ? raw : {};
  const p = merge(defaultPrefs(), stored);
  if (!['system', 'light', 'dark'].includes(p.theme)) p.theme = 'system';
  if (!['system', 'reduced', 'full'].includes(p.motion)) p.motion = 'system';
  p.sound.master = clamp01(p.sound.master);
  for (const id of ['rain', 'cafe', 'lofi'] as const) p.sound.ambient[id] = clamp01(p.sound.ambient[id]);
  // An array inside: the generic merge cannot check it.
  p.sound.meowSet = meowSetPrefs(isObject(stored.sound) ? stored.sound.meowSet : undefined);
  // Strings, which the generic merge would take whatever they say.
  p.sound.eventSounds = eventSoundsPrefs(isObject(stored.sound) ? stored.sound.eventSounds : undefined);
  // A tune that does not exist (a newer version's, a hand edit) is 'random'.
  p.sound.lofiTrack = lofiChoicePref(isObject(stored.sound) ? stored.sound.lofiTrack : undefined);

  // Free-form leaves (ids, colours, maps keyed by the user's choices) are read from the stored
  // value one by one: the generic merge cannot know what a valid one looks like.
  p.character = characterConfig(stored.character) ?? { ...DEFAULT_CHARACTER, colors: {}, variants: {} };
  p.characterMemory = {};
  if (isObject(stored.characterMemory)) {
    for (const [id, value] of Object.entries(stored.characterMemory)) {
      const config = characterConfig(value);
      if (id !== '__proto__' && config) p.characterMemory[id] = config;
    }
  }
  const background = isObject(stored.background) ? stored.background : {};
  p.background = {
    id: typeof background.id === 'string' && background.id !== '' ? background.id : DEFAULT_BACKGROUND,
    color: typeof background.color === 'string' && HEX_COLOR.test(background.color.trim())
      ? background.color.trim()
      : null,
  };
  p.defaultGoal = Math.min(48, Math.max(1, Math.round(p.defaultGoal) || 8));
  // Added characters are untrusted text that ends up in the page: checked and sanitized again on
  // every load, whatever wrote them (this app, another version, a history import). Bad entries go.
  p.importedCharacters = normalizeImportedCharacters(stored.importedCharacters);
  // A stored value that is not an object at all is damage, not a first run (which is `null`).
  p.updates = updatePrefs(raw === null || raw === undefined || isObject(raw) ? stored.updates : null);
  // Whole percentages inside their ranges; a damaged value means "as it always looked" (opaque).
  p.appearance = appearancePrefs(stored.appearance);
  p.mini = miniPrefs(stored.mini);
  return p;
}

/** Defaults for a stored value that could not be read: everything, but the update check off. */
function fallbackPrefs(raw: unknown): Prefs {
  const p = defaultPrefs();
  if (raw !== null && raw !== undefined) p.updates.check = false;
  return p;
}

/**
 * Turn whatever is stored (possibly from an older version, a hand-edited import, or null) into
 * valid Prefs. Total: it never throws and always returns the full structure, so a bad blob in
 * storage can never stop the app from starting. Whatever is unreadable falls back to its default,
 * but the update check fails closed: a stored blob it cannot read turns it off, never on.
 */
export function normalizePrefs(raw: unknown): Prefs {
  try {
    return normalize(raw);
  } catch {
    return fallbackPrefs(raw);
  }
}
