// Every character the app can show: the bundled ones (./bundled.ts) first, then the ones the
// user added (prefs.importedCharacters, already validated and sanitized by normalizePrefs).
// Reactive: read inside a component or a computed, the lists follow the preferences, in this
// window, in the mini window (same store) and after a change made in another tab.
import { computed, toRaw, watch } from 'vue';
import { app } from '@/stores/app';
import type { CharacterConfig, CharacterManifest, ImportedCharacter } from '@/types';
import {
  BUNDLED_MANIFESTS, bundledAsset, bundledManifest, isBundledId, loadBundledAsset, type CharacterAsset,
} from './bundled';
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
    if (!entry || typeof entry.svg !== 'string' || entry.manifest?.id !== id || isBundledId(id)) continue;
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
  return [...BUNDLED_MANIFESTS];
}

/** The characters the user added, oldest first. */
export function listImportedCharacters(): CharacterManifest[] {
  return added.value.map((asset) => asset.manifest);
}

/** True when the id belongs to a character the user added (and can remove). */
export function isImportedCharacter(id: string): boolean {
  return typeof id === 'string' && !isBundledId(id) && addedAsset(id) !== undefined;
}

/**
 * The artwork for an id if it can be drawn right now: a bundled character that is in memory (the cat
 * always is), or one the user added. An id that is neither bundled nor added is the cat. Undefined
 * only for a bundled character whose artwork has not arrived yet; read inside a component or a
 * computed, the caller is told again when it does (see ensureCharacter).
 */
export function peekCharacter(id: string): CharacterAsset | undefined {
  if (typeof id !== 'string') return bundledAsset(FALLBACK_CHARACTER_ID);
  if (isBundledId(id)) return bundledAsset(id);
  return addedAsset(id) ?? bundledAsset(FALLBACK_CHARACTER_ID);
}

/** Like peekCharacter, but fetches the artwork of a bundled character when it is not in memory yet. */
export async function ensureCharacter(id: string): Promise<CharacterAsset> {
  const ready = peekCharacter(id);
  if (ready) return ready;
  return (await loadBundledAsset(id)) ?? getCharacter(FALLBACK_CHARACTER_ID);
}

/** The manifest for an id (always at hand, even while the artwork is not); the cat's for unknown ids. */
export function getManifest(id: string): CharacterManifest {
  const manifest = (typeof id === 'string' ? bundledManifest(id) ?? addedAsset(id)?.manifest : undefined)
    ?? bundledManifest(FALLBACK_CHARACTER_ID) ?? BUNDLED_MANIFESTS[0];
  if (!manifest) throw new Error('No characters are bundled');
  return manifest;
}

/**
 * Asset for an id; falls back to the cat for unknown ids. A bundled character whose artwork is not
 * in memory yet comes back with its own manifest and an empty `svg`: good for names and options,
 * not for drawing (use peekCharacter or ensureCharacter for that).
 */
export function getCharacter(id: string): CharacterAsset {
  const asset = peekCharacter(id);
  if (asset) return asset;
  return { manifest: getManifest(id), svg: '' };
}

// The active character is fetched as soon as it is known, so that the first picture is the right
// one. Its id is also kept in localStorage: the next start fetches it while the core is still
// starting (the preferences only arrive after that), and no other character flashes in between.
const LAST_KEY = 'pk.lastCharacter';

function remembered(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

const first = remembered();
if (first && isBundledId(first)) void loadBundledAsset(first);

watch(
  () => app.prefs?.character?.id,
  (id) => {
    if (typeof id !== 'string' || !id) return;
    if (isBundledId(id)) void loadBundledAsset(id);
    if (id === remembered()) return;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_KEY, id);
    } catch {
      // No storage: the next start simply fetches it a little later.
    }
  },
  { flush: 'sync', immediate: true },
);

/** A config with every slot and group set to the manifest default. */
export function defaultConfig(id: string): CharacterConfig {
  const manifest = getManifest(id);
  return {
    id: manifest.id,
    colors: Object.fromEntries(manifest.colors.map((c) => [c.slot, c.default])),
    variants: Object.fromEntries(manifest.variants.map((v) => [v.group, v.default])),
  };
}

/** Fill missing slots/groups from the manifest and drop unknown ones. */
export function resolveConfig(config: CharacterConfig): CharacterConfig {
  const manifest = getManifest(config?.id);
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
