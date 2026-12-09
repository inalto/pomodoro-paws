// The characters that ship with the app: src/characters/<id>/{character.svg,manifest.json} (PKC v1,
// docs/character-format.md). Adding a folder is enough; folders starting with "_" are skipped.
// Kept apart from the registry (which also lists the characters the user added) so that the
// preferences can tell a bundled id from an added one without depending on the store.
//
// The manifests are small and always in the entry chunk. The artwork is not: the cat (the default
// mascot, and what an unknown id falls back to) is bundled with the entry code, every other SVG is its
// own chunk, fetched the first time that character is drawn (loadBundledAsset).
import { shallowReactive } from 'vue';
import type { CharacterManifest } from '@/types';
import catSvg from './cat/character.svg?raw';

export interface CharacterAsset {
  manifest: CharacterManifest;
  /** SVG text: as shipped for a bundled character, already sanitized for an added one. */
  svg: string;
}

/** Display order of the characters we know about; any other folder follows, by name. */
const PREFERRED_ORDER = ['cat', 'dog', 'bunny', 'fox', 'bear', 'penguin', 'cactus', 'sprout', 'sunflower', 'tomato'];

/** Id of the character whose artwork ships in the entry chunk. */
const EAGER_ID = 'cat';

const svgLoaders = import.meta.glob<string>(['./*/character.svg', '!./cat/character.svg'], { query: '?raw', import: 'default' });
const manifestFiles = import.meta.glob<CharacterManifest>('./*/manifest.json', { import: 'default', eager: true });

function folderOf(path: string): string {
  return path.split('/')[1] ?? '';
}

function rank(manifest: CharacterManifest): number {
  const index = PREFERRED_ORDER.indexOf(manifest.id);
  return index === -1 ? PREFERRED_ORDER.length : index;
}

function load(): { manifest: CharacterManifest; folder: string }[] {
  const found: { manifest: CharacterManifest; folder: string }[] = [];
  for (const [path, manifest] of Object.entries(manifestFiles)) {
    const folder = folderOf(path);
    if (!folder || folder.startsWith('_')) continue;
    if (!manifest || typeof manifest.id !== 'string') continue;
    if (folder !== EAGER_ID && !svgLoaders[`./${folder}/character.svg`]) continue;
    found.push({ manifest, folder });
  }
  return found.sort((a, b) => {
    if (a.manifest.kind !== b.manifest.kind) return a.manifest.kind === 'animal' ? -1 : 1;
    return rank(a.manifest) - rank(b.manifest) || a.manifest.id.localeCompare(b.manifest.id);
  });
}

const entries = load();

/** Manifest of every bundled character, animals first, in display order. */
export const BUNDLED_MANIFESTS: readonly CharacterManifest[] = entries.map((entry) => entry.manifest);

const folders = new Map(entries.map((entry) => [entry.manifest.id, entry.folder]));
const manifests = new Map(entries.map((entry) => [entry.manifest.id, entry.manifest]));

/** Artwork that is in memory. Reactive: a component that read a missing entry draws again when it arrives. */
const loaded = shallowReactive(new Map<string, CharacterAsset>());
const pending = new Map<string, Promise<CharacterAsset | undefined>>();

const catManifest = manifests.get(EAGER_ID);
if (catManifest) loaded.set(EAGER_ID, { manifest: catManifest, svg: catSvg });

/** The manifest of a bundled character. */
export function bundledManifest(id: string): CharacterManifest | undefined {
  return typeof id === 'string' ? manifests.get(id) : undefined;
}

/** The bundled character's artwork if it is already in memory (the cat always is), else undefined. */
export function bundledAsset(id: string): CharacterAsset | undefined {
  return typeof id === 'string' ? loaded.get(id) : undefined;
}

/** Fetch a bundled character's artwork (once; later calls share the answer). Undefined for an unknown id. */
export function loadBundledAsset(id: string): Promise<CharacterAsset | undefined> {
  const ready = bundledAsset(id);
  if (ready) return Promise.resolve(ready);
  const manifest = bundledManifest(id);
  const folder = folders.get(id);
  const loader = folder ? svgLoaders[`./${folder}/character.svg`] : undefined;
  if (!manifest || !loader) return Promise.resolve(undefined);
  let promise = pending.get(id);
  if (!promise) {
    promise = loader().then(
      (svg) => {
        const asset = { manifest, svg };
        loaded.set(id, asset);
        return asset;
      },
      () => {
        // A failed fetch (offline, a stale tab after an update) may be tried again later.
        pending.delete(id);
        return undefined;
      },
    );
    pending.set(id, promise);
  }
  return promise;
}

/** Fetch the artwork of every bundled character (tests, the validator). */
export async function loadAllBundled(): Promise<CharacterAsset[]> {
  const assets = await Promise.all(BUNDLED_MANIFESTS.map((m) => loadBundledAsset(m.id)));
  return assets.filter((asset): asset is CharacterAsset => asset !== undefined);
}

/** True when a character with this id ships with the app (an added one may not take its id). */
export function isBundledId(id: string): boolean {
  return typeof id === 'string' && manifests.has(id);
}
