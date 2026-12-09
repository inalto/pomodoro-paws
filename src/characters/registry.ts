// Every character the app can show: the bundled ones (./bundled.ts) first, then the ones the
// user added (prefs.importedCharacters, already validated and sanitized by normalizePrefs).
// Reactive: read inside a component or a computed, the lists follow the preferences, in this
// window, in the mini window (same store) and after a change made in another tab.
import { computed, toRaw } from 'vue';
import { app } from '@/stores/app';
import type { CharacterConfig, CharacterManifest, ImportedCharacter } from '@/types';
import { BUNDLED, bundledAsset, type CharacterAsset } from './bundled';
import { normalizeHex } from './palette';

export type { CharacterAsset } from './bundled';

/** The character used when an id is unknown, and the first one listed. */
export const FALLBACK_CHARACTER_ID = 'cat';

/**
 * Assets of added characters by id. An entry is reused while its manifest and artwork stay the
 * same, so a change to an unrelated preference (a volume, a colour) never makes a new object and
 * the characters on screen are not drawn again.
 */
const addedCache = new Map<string, { key: string; asset: CharacterAsset }>();

const added = computed<CharacterAsset[]>(() => {
  const record = toRaw(app.prefs?.importedCharacters) as Record<string, ImportedCharacter> | undefined;
  if (!record || typeof record !== 'object') return [];
  const entries: { asset: CharacterAsset; at: number }[] = [];
  const seen = new Set<string>();
  for (const id of Object.keys(record)) {
    const entry = record[id];
    // normalizePrefs already checked all of this; a bundled id never yields to an added one.
    if (!entry || typeof entry.svg !== 'string' || entry.manifest?.id !== id || bundledAsset(id)) continue;
    const key = `${JSON.stringify(entry.manifest)}\u0000${entry.svg}`;
    let cached = addedCache.get(id);
    if (!cached || cached.key !== key) {
      cached = { key, asset: { manifest: entry.manifest, svg: entry.svg } };
      addedCache.set(id, cached);
    }
    seen.add(id);
    entries.push({ asset: cached.asset, at: Number.isFinite(entry.addedAtMs) ? entry.addedAtMs : 0 });
  }
  for (const id of [...addedCache.keys()]) if (!seen.has(id)) addedCache.delete(id);
  return entries
    .sort((a, b) => a.at - b.at || a.asset.manifest.id.localeCompare(b.asset.manifest.id))
    .map((entry) => entry.asset);
});

function addedAsset(id: string): CharacterAsset | undefined {
  return added.value.find((asset) => asset.manifest.id === id);
}

/** All characters: the bundled ones (animals first, in display order), then the added ones. */
export function listCharacters(): CharacterManifest[] {
  return [...listBundledCharacters(), ...listImportedCharacters()];
}

/** The characters that ship with the app. */
export function listBundledCharacters(): CharacterManifest[] {
  return BUNDLED.map((asset) => asset.manifest);
}

/** The characters the user added, oldest first. */
export function listImportedCharacters(): CharacterManifest[] {
  return added.value.map((asset) => asset.manifest);
}

/** True when the id belongs to a character the user added (and can remove). */
export function isImportedCharacter(id: string): boolean {
  return typeof id === 'string' && !bundledAsset(id) && addedAsset(id) !== undefined;
}

/** Asset for an id; falls back to the cat for unknown ids. */
export function getCharacter(id: string): CharacterAsset {
  const asset = bundledAsset(id) ?? (typeof id === 'string' ? addedAsset(id) : undefined)
    ?? bundledAsset(FALLBACK_CHARACTER_ID) ?? BUNDLED[0];
  if (!asset) throw new Error('No characters are bundled');
  return asset;
}

/** A config with every slot and group set to the manifest default. */
export function defaultConfig(id: string): CharacterConfig {
  const { manifest } = getCharacter(id);
  return {
    id: manifest.id,
    colors: Object.fromEntries(manifest.colors.map((c) => [c.slot, c.default])),
    variants: Object.fromEntries(manifest.variants.map((v) => [v.group, v.default])),
  };
}

/** Fill missing slots/groups from the manifest and drop unknown ones. */
export function resolveConfig(config: CharacterConfig): CharacterConfig {
  const { manifest } = getCharacter(config?.id);
  const colors = config?.colors ?? {};
  const variants = config?.variants ?? {};
  const own = (map: Record<string, string>, key: string) => (Object.hasOwn(map, key) ? map[key] : undefined);
  return {
    id: manifest.id,
    colors: Object.fromEntries(manifest.colors.map((c) => [c.slot, normalizeHex(own(colors, c.slot)) ?? c.default])),
    variants: Object.fromEntries(
      manifest.variants.map((v) => {
        const wanted = own(variants, v.group);
        return [v.group, wanted !== undefined && v.options.some((o) => o.id === wanted) ? wanted : v.default];
      }),
    ),
  };
}
