// The characters that ship with the app: src/characters/<id>/{character.svg,manifest.json} (PKC v1,
// docs/character-format.md). Adding a folder is enough; folders starting with "_" are skipped.
// Kept apart from the registry (which also lists the characters the user added) so that the
// preferences can tell a bundled id from an added one without depending on the store.
import type { CharacterManifest } from '@/types';

export interface CharacterAsset {
  manifest: CharacterManifest;
  /** SVG text: as shipped for a bundled character, already sanitized for an added one. */
  svg: string;
}

/** Display order of the characters we know about; any other folder follows, by name. */
const PREFERRED_ORDER = ['cat', 'dog', 'bunny', 'fox', 'bear', 'penguin', 'cactus', 'sprout', 'sunflower', 'tomato'];

const svgFiles = import.meta.glob<string>('./*/character.svg', { query: '?raw', import: 'default', eager: true });
const manifestFiles = import.meta.glob<CharacterManifest>('./*/manifest.json', { import: 'default', eager: true });

function folderOf(path: string): string {
  return path.split('/')[1] ?? '';
}

function rank(manifest: CharacterManifest): number {
  const index = PREFERRED_ORDER.indexOf(manifest.id);
  return index === -1 ? PREFERRED_ORDER.length : index;
}

function load(): CharacterAsset[] {
  const assets: CharacterAsset[] = [];
  for (const [path, manifest] of Object.entries(manifestFiles)) {
    const folder = folderOf(path);
    if (!folder || folder.startsWith('_')) continue;
    const svg = svgFiles[`./${folder}/character.svg`];
    if (typeof svg !== 'string' || !manifest || typeof manifest.id !== 'string') continue;
    assets.push({ manifest, svg });
  }
  return assets.sort((a, b) => {
    if (a.manifest.kind !== b.manifest.kind) return a.manifest.kind === 'animal' ? -1 : 1;
    return rank(a.manifest) - rank(b.manifest) || a.manifest.id.localeCompare(b.manifest.id);
  });
}

/** Every bundled character, animals first, in display order. */
export const BUNDLED: readonly CharacterAsset[] = load();

const bundledById = new Map(BUNDLED.map((asset) => [asset.manifest.id, asset]));

/** The bundled character with this id, if any. */
export function bundledAsset(id: string): CharacterAsset | undefined {
  return typeof id === 'string' ? bundledById.get(id) : undefined;
}

/** True when a character with this id ships with the app (an added one may not take its id). */
export function isBundledId(id: string): boolean {
  return typeof id === 'string' && bundledById.has(id);
}
