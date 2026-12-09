// Loads every bundled character: src/characters/<id>/{character.svg,manifest.json} (PKC v1,
// docs/character-format.md). Adding a folder is enough; folders starting with "_" are skipped.
import type { CharacterConfig, CharacterManifest } from '@/types';
import { normalizeHex } from './palette';

export interface CharacterAsset {
  manifest: CharacterManifest;
  /** Raw SVG text. */
  svg: string;
}

/** The character used when an id is unknown, and the first one listed. */
export const FALLBACK_CHARACTER_ID = 'cat';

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

const assets = load();
const byId = new Map(assets.map((asset) => [asset.manifest.id, asset]));

/** All bundled characters, animals first, in display order. */
export function listCharacters(): CharacterManifest[] {
  return assets.map((asset) => asset.manifest);
}

/** Asset for an id; falls back to the cat for unknown ids. */
export function getCharacter(id: string): CharacterAsset {
  const asset = byId.get(id) ?? byId.get(FALLBACK_CHARACTER_ID) ?? assets[0];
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
  return {
    id: manifest.id,
    colors: Object.fromEntries(manifest.colors.map((c) => [c.slot, normalizeHex(colors[c.slot]) ?? c.default])),
    variants: Object.fromEntries(
      manifest.variants.map((v) => {
        const wanted = variants[v.group];
        return [v.group, v.options.some((o) => o.id === wanted) ? wanted : v.default];
      }),
    ),
  };
}
