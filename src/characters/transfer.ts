// Characters in and out of the app: the `.pkc.json` bundle (docs/character-format.md, "Il file
// .pkc.json"), the loose `character.svg` + `manifest.json` pair, the checks every added character
// passes (on the way in and again on every load of the preferences) and the export of a character,
// as it was drawn or with the user's colours and shapes as its defaults.
//
// Pure functions only (no store, no files): moving text in and out of the device is ./files.ts.
import { t } from '@/i18n';
import type { CharacterConfig, CharacterManifest, ImportedCharacter } from '@/types';
import { isBundledId, type CharacterAsset } from './bundled';
import { PKC_MAX_BYTES, PKC_VERSION, sanitizeSvg } from './engine';
import { baseSlot, normalizeHex, paletteVars, slotVar } from './palette';
import { ID_RE, validateCharacter } from './validate';

/** Version of the bundle format: `{ "pkc": 1, "manifest": …, "svg": "…" }`. */
export const PKC_BUNDLE_VERSION = 1;
/** A bundle, or the two loose files together, weigh at most this much. */
export const PKC_BUNDLE_MAX_BYTES = 80 * 1024;
export const PKC_BUNDLE_EXTENSION = '.pkc.json';
/** How many characters the user may add. Each one travels with every save of the preferences. */
export const MAX_IMPORTED_CHARACTERS = 24;
export const MAX_ID_LENGTH = 64;
/** Names, labels, author and licence: anything longer is not a name. */
export const MAX_TEXT_LENGTH = 200;
/**
 * Never in a name, label, author or licence: control characters (line breaks included) and the
 * bidirectional embeddings, overrides and isolates. An override in an author's name would flip
 * the text around it wherever the app shows it (credits, toasts, dialogs). The plain direction
 * marks (U+200E, U+200F) are harmless and allowed.
 */
export const FORBIDDEN_TEXT_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
/** Never an id, a slot, a group or an option: as an object key they reach `Object.prototype`. */
export const RESERVED_NAMES: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** The community collection of characters, and the guide to drawing one. Opened in the system browser. */
export const CHARACTERS_REPO_URL = 'https://github.com/inalto/pomodoro-paws-characters';
export const CHARACTER_GUIDE_URL = 'https://github.com/inalto/pomodoro-paws/blob/main/docs/guide/creare-personaggi.it.md';

const KB = PKC_BUNDLE_MAX_BYTES / 1024;
const errors = t.customize.transfer.errors;

/** A file the user picked: its name (for messages) and its text. */
export interface CharacterFile {
  name: string;
  text: string;
}

/** A character that passed every check: cleaned manifest, sanitized artwork. */
export interface CleanCharacter {
  manifest: CharacterManifest;
  svg: string;
}

export type CheckResult = { ok: true; character: CleanCharacter } | { ok: false; errors: string[] };

const fail = (...list: string[]): CheckResult => ({ ok: false, errors: list });

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** `JSON.parse` that leaves out every key able to reach a prototype. Throws on text that is not JSON. */
export function parseJsonSafely(text: string): unknown {
  return JSON.parse(text, (key, value: unknown) => (RESERVED_NAMES.has(key) ? undefined : value));
}

/**
 * The known fields of a manifest that already passed `validateCharacter`, in fresh objects:
 * whatever else the file carried is dropped.
 */
export function cleanManifest(raw: unknown): CharacterManifest {
  const m = raw as CharacterManifest;
  return {
    pkc: PKC_VERSION,
    id: m.id,
    name: m.name,
    kind: m.kind,
    author: m.author,
    license: m.license,
    colors: m.colors.map((c) => ({
      slot: c.slot,
      label: c.label,
      default: c.default,
      ...(Array.isArray(c.presets) ? { presets: [...c.presets] } : {}),
    })),
    variants: m.variants.map((v) => ({
      group: v.group,
      label: v.label,
      default: v.default,
      options: v.options.map((o) => ({ id: o.id, label: o.label })),
    })),
  };
}

/** The engine's sanitizer, as text: what is stored for an added character. `null` if it is not an SVG. */
export function sanitizeCharacterSvg(svgText: string): string | null {
  const root = sanitizeSvg(svgText);
  return root ? new XMLSerializer().serializeToString(root) : null;
}

/** Problems the validator leaves to the app: reserved names and over-long texts. */
function extraProblems(manifest: CharacterManifest): string[] {
  const problems: string[] = [];
  const names = [
    manifest.id,
    ...manifest.colors.map((c) => c.slot),
    ...manifest.variants.flatMap((v) => [v.group, ...v.options.map((o) => o.id)]),
  ];
  for (const name of new Set(names)) if (RESERVED_NAMES.has(name)) problems.push(errors.reserved(name));
  if (manifest.id.length > MAX_ID_LENGTH) problems.push(errors.tooLong('id', MAX_ID_LENGTH));
  const texts: [string, string][] = [
    ['name', manifest.name],
    ['author', manifest.author],
    ['license', manifest.license],
    ...manifest.colors.map((c, i): [string, string] => [`colors[${i}].label`, c.label]),
    ...manifest.variants.flatMap((v, i): [string, string][] => [
      [`variants[${i}].label`, v.label],
      ...v.options.map((o, j): [string, string] => [`variants[${i}].options[${j}].label`, o.label]),
    ]),
  ];
  for (const [field, text] of texts) {
    if (text.length > MAX_TEXT_LENGTH) problems.push(errors.tooLong(field, MAX_TEXT_LENGTH));
    if (FORBIDDEN_TEXT_RE.test(text)) problems.push(errors.controlChars(field));
  }
  return problems;
}

/**
 * Every check an added character passes: the PKC validator, the app's own rules, then the
 * engine's sanitizer; the sanitized artwork with the cleaned manifest must pass the validator again.
 * Nothing here is stored: the caller stores `character` only when `ok`.
 */
export function checkCharacter(svg: unknown, manifest: unknown): CheckResult {
  if (typeof svg !== 'string' || svg.trim() === '') return fail(errors.missingSvg);
  if (!isDict(manifest)) return fail(errors.missingManifest);
  if (typeof manifest.pkc === 'number' && manifest.pkc > PKC_VERSION) return fail(errors.newerVersion(String(manifest.pkc)));
  if (byteLength(svg) > PKC_MAX_BYTES * 2) return fail(errors.tooLarge(KB));
  // Entities could hide anything (and expand without end): a character never needs them.
  if (/<!\s*(DOCTYPE|ENTITY)/i.test(svg)) return fail(errors.doctype);

  const problems = validateCharacter(svg, manifest);
  if (problems.length > 0) return fail(errors.invalid, ...problems);
  const clean = cleanManifest(manifest);
  const extra = extraProblems(clean);
  if (extra.length > 0) return fail(...extra);

  const cleanSvg = sanitizeCharacterSvg(svg);
  if (cleanSvg === null) return fail(errors.invalid, 'svg: not a well-formed SVG document with an <svg> root');
  const again = validateCharacter(cleanSvg, clean);
  if (again.length > 0) return fail(errors.invalid, ...again);
  return { ok: true, character: { manifest: clean, svg: cleanSvg } };
}

function versionProblem(data: Dict, file: string): string | null {
  if (typeof data.pkc === 'number' && data.pkc > PKC_BUNDLE_VERSION) return errors.newerVersion(String(data.pkc));
  if (data.pkc !== PKC_BUNDLE_VERSION) return errors.notCharacter(file);
  return null;
}

/**
 * The files the user picked, read as one character: either a single `.pkc.json` bundle, or a
 * `character.svg` and its `manifest.json` chosen together. Files are told apart by their content.
 */
export function readCharacterFiles(files: readonly CharacterFile[]): CheckResult {
  if (files.length === 0 || files.length > 2) return fail(errors.selection);
  let total = 0;
  for (const file of files) {
    const size = byteLength(file.text);
    total += size;
    if (size > PKC_BUNDLE_MAX_BYTES || total > PKC_BUNDLE_MAX_BYTES) return fail(errors.tooLarge(KB));
  }

  let svg: string | null = null;
  const json: { name: string; data: unknown }[] = [];
  for (const file of files) {
    const text = stripBom(file.text);
    if (text.trimStart().startsWith('<')) {
      if (svg !== null) return fail(errors.selection);
      svg = text;
      continue;
    }
    try {
      json.push({ name: file.name, data: parseJsonSafely(text) });
    } catch {
      return fail(errors.notJson(file.name));
    }
  }

  if (files.length === 1) {
    if (svg !== null) return fail(errors.missingManifest);
    const { name, data } = json[0];
    if (!isDict(data)) return fail(errors.notCharacter(name));
    if ('manifest' in data || 'svg' in data) {
      const version = versionProblem(data, name);
      if (version) return fail(version);
      if (!isDict(data.manifest) || typeof data.svg !== 'string') return fail(errors.notCharacter(name));
      return checkCharacter(data.svg, data.manifest);
    }
    // A manifest on its own.
    if ('id' in data && 'pkc' in data) return fail(errors.missingSvg);
    return fail(errors.notCharacter(name));
  }

  if (svg === null) return fail(errors.missingSvg);
  if (json.length !== 1) return fail(errors.selection);
  const { name, data } = json[0];
  if (!isDict(data) || 'manifest' in data || 'svg' in data) return fail(errors.selection);
  const version = versionProblem(data, name);
  if (version) return fail(version);
  return checkCharacter(svg, data);
}

// ---------------------------------------------------------------------------
// The stored list
// ---------------------------------------------------------------------------

/** What adding a character with this id would do. */
export type Collision = 'new' | 'replace' | 'bundled' | 'full';

export function collisionOf(id: string, record: Readonly<Record<string, unknown>>): Collision {
  if (isBundledId(id)) return 'bundled';
  if (Object.hasOwn(record, id)) return 'replace';
  if (Object.keys(record).length >= MAX_IMPORTED_CHARACTERS) return 'full';
  return 'new';
}

/** The stored list with `character` added (or put in place of the one with the same id, keeping its place). */
export function withImported(
  record: Readonly<Record<string, ImportedCharacter>>,
  character: CleanCharacter,
  now: number = Date.now(),
): Record<string, ImportedCharacter> {
  const id = character.manifest.id;
  const next: Record<string, ImportedCharacter> = {};
  for (const key of Object.keys(record)) next[key] = record[key];
  const previous = Object.hasOwn(record, id) ? record[id] : undefined;
  next[id] = {
    manifest: cleanManifest(character.manifest),
    svg: character.svg,
    addedAtMs: previous && Number.isFinite(previous.addedAtMs) ? previous.addedAtMs : now,
  };
  return next;
}

/** The stored list without the character `id`. */
export function withoutImported(
  record: Readonly<Record<string, ImportedCharacter>>,
  id: string,
): Record<string, ImportedCharacter> {
  const next: Record<string, ImportedCharacter> = {};
  for (const key of Object.keys(record)) if (key !== id) next[key] = record[key];
  return next;
}

/** Checked entries by their content: parsing an SVG costs, and the preferences load often. */
const checkCache = new Map<string, CheckResult>();
const CHECK_CACHE_MAX = 64;

function cachedCheck(svg: string, manifest: unknown, manifestJson: string): CheckResult {
  const key = `${manifestJson}\u0000${svg}`;
  const known = checkCache.get(key);
  if (known) return known;
  const result = checkCharacter(svg, manifest);
  if (checkCache.size >= CHECK_CACHE_MAX) checkCache.clear();
  checkCache.set(key, result);
  return result;
}

/**
 * The added characters from whatever the preferences hold (an older version, a hand-edited or
 * hostile history import…). Every entry is checked and sanitized again; anything that does not
 * pass is dropped, never repaired. Total: it never throws.
 */
export function normalizeImportedCharacters(raw: unknown): Record<string, ImportedCharacter> {
  if (!isDict(raw)) return {};
  const kept: { id: string; entry: ImportedCharacter }[] = [];
  for (const id of Object.keys(raw)) {
    try {
      if (RESERVED_NAMES.has(id) || !ID_RE.test(id) || id.length > MAX_ID_LENGTH || isBundledId(id)) continue;
      const entry = raw[id];
      if (!isDict(entry) || typeof entry.svg !== 'string' || !isDict(entry.manifest)) continue;
      if (entry.svg.length > PKC_MAX_BYTES * 2) continue;
      const manifestJson = JSON.stringify(entry.manifest);
      if (manifestJson.length > PKC_BUNDLE_MAX_BYTES) continue;
      const checked = cachedCheck(entry.svg, entry.manifest, manifestJson);
      if (!checked.ok || checked.character.manifest.id !== id) continue;
      const at = typeof entry.addedAtMs === 'number' && Number.isFinite(entry.addedAtMs) && entry.addedAtMs >= 0
        ? entry.addedAtMs
        : 0;
      // Fresh objects: nothing returned is shared with the cache or with the input.
      kept.push({ id, entry: { manifest: cleanManifest(checked.character.manifest), svg: checked.character.svg, addedAtMs: at } });
    } catch {
      // One unreadable entry costs only itself.
    }
  }
  kept.sort((a, b) => a.entry.addedAtMs - b.entry.addedAtMs || a.id.localeCompare(b.id));
  const out: Record<string, ImportedCharacter> = {};
  for (const { id, entry } of kept.slice(0, MAX_IMPORTED_CHARACTERS)) out[id] = entry;
  return out;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function bundleFileName(id: string): string {
  return `${id}${PKC_BUNDLE_EXTENSION}`;
}

/** The text of a `.pkc.json` file. */
export function bundleText(character: CleanCharacter): string {
  return `${JSON.stringify({ pkc: PKC_BUNDLE_VERSION, manifest: character.manifest, svg: character.svg }, null, 2)}\n`;
}

/** Why an id typed for an exported copy cannot be used, or `null` when it can. */
export function idProblem(id: string): string | null {
  if (id === '') return errors.idRequired;
  if (id.length > MAX_ID_LENGTH) return errors.idTooLong(MAX_ID_LENGTH);
  if (!ID_RE.test(id)) return errors.idFormat;
  if (RESERVED_NAMES.has(id)) return errors.reserved(id);
  if (isBundledId(id)) return errors.idBundled;
  return null;
}

function styleWithout(style: string, property: string): string {
  return style
    .split(';')
    .filter((d) => d.trim() !== '' && d.slice(0, d.indexOf(':')).trim().toLowerCase() !== property)
    .join(';');
}

function setHidden(el: Element, hidden: boolean): void {
  const style = el.getAttribute('style');
  if (style !== null) {
    const rest = styleWithout(style, 'display');
    if (rest.trim() === '') el.removeAttribute('style');
    else el.setAttribute('style', rest);
  }
  if (hidden) el.setAttribute('display', 'none');
  else el.removeAttribute('display');
}

/** Change the colour an element shows when the file is opened alone (attribute and inline style alike). */
function setOwnPaint(el: Element, property: string, value: string): void {
  const style = el.getAttribute('style');
  const inStyle = style !== null && style.split(';').some((d) => d.slice(0, d.indexOf(':')).trim().toLowerCase() === property);
  if (inStyle) {
    el.setAttribute('style', `${styleWithout(style, property)};${property}:${value}`.replace(/^;/, ''));
  }
  if (!inStyle || el.hasAttribute(property)) el.setAttribute(property, value);
}

export interface CustomCopy {
  /** Id of the exported character. */
  id: string;
  /** Name of the exported character. */
  name: string;
}

/**
 * The character with the user's colours and shapes as its defaults, ready to be exported. The
 * artwork is rewritten to match, so the file still looks right opened on its own: the chosen
 * shapes are the visible ones, the changed colours are the standalone ones. Author and licence
 * stay those of the original; the original default colour stays among the presets.
 */
export function customizedCharacter(asset: CharacterAsset, config: CharacterConfig, copy: CustomCopy): CheckResult {
  const base = asset.manifest;
  const own = (map: Record<string, string> | undefined, key: string) => (map && Object.hasOwn(map, key) ? map[key] : undefined);
  const colors: Record<string, string> = {};
  const changed = new Set<string>();
  for (const slot of base.colors) {
    const chosen = normalizeHex(own(config.colors, slot.slot)) ?? slot.default;
    colors[slot.slot] = chosen;
    if (chosen !== normalizeHex(slot.default)) changed.add(slot.slot);
  }
  const variants: Record<string, string> = {};
  for (const group of base.variants) {
    const wanted = own(config.variants, group.group);
    variants[group.group] = group.options.some((o) => o.id === wanted) ? (wanted as string) : group.default;
  }

  const manifest: CharacterManifest = {
    ...cleanManifest(base),
    id: copy.id,
    name: copy.name,
    colors: base.colors.map((slot) => {
      const presets = changed.has(slot.slot)
        ? [...new Set([slot.default, ...(slot.presets ?? [])])]
        : slot.presets && [...slot.presets];
      return { slot: slot.slot, label: slot.label, default: colors[slot.slot], ...(presets ? { presets } : {}) };
    }),
    variants: base.variants.map((group) => ({
      group: group.group,
      label: group.label,
      default: variants[group.group],
      options: group.options.map((o) => ({ id: o.id, label: o.label })),
    })),
  };

  const root = sanitizeSvg(asset.svg);
  if (!root) return fail(errors.exportFailed);
  for (const el of Array.from(root.querySelectorAll('[data-pk-state], [data-pk-variant-group]'))) {
    const states = el.getAttribute('data-pk-state');
    const group = el.getAttribute('data-pk-variant-group');
    const otherVariant = group !== null && Object.hasOwn(variants, group) && el.getAttribute('data-pk-variant') !== variants[group];
    const otherState = states !== null && !states.split(/\s+/).includes('idle');
    setHidden(el, otherVariant || otherState);
  }
  const shades = paletteVars(colors);
  for (const el of Array.from(root.querySelectorAll('[data-pk-fill], [data-pk-stroke]'))) {
    for (const hook of ['fill', 'stroke'] as const) {
      const ref = el.getAttribute(`data-pk-${hook}`);
      if (!ref || !changed.has(baseSlot(ref))) continue;
      const value = shades[slotVar(ref)];
      if (!value) continue;
      if (el.localName === 'stop') {
        if (hook === 'fill') setOwnPaint(el, 'stop-color', value);
      } else {
        setOwnPaint(el, hook, value);
      }
    }
  }
  return checkCharacter(new XMLSerializer().serializeToString(root), manifest);
}
