// CONTRACT (signatures). TODO(Task 5): load every src/characters/<id>/{character.svg,manifest.json}.
import type { CharacterConfig, CharacterManifest } from '@/types';

export interface CharacterAsset {
  manifest: CharacterManifest;
  /** Raw SVG text. */
  svg: string;
}

/** All bundled characters, animals first, in display order. */
export function listCharacters(): CharacterManifest[] { throw new Error('not implemented'); }
/** Asset for an id; falls back to the cat for unknown ids. */
export function getCharacter(_id: string): CharacterAsset { throw new Error('not implemented'); }
/** A config with every slot and group set to the manifest default. */
export function defaultConfig(_id: string): CharacterConfig { throw new Error('not implemented'); }
/** Fill missing slots/groups from the manifest and drop unknown ones. */
export function resolveConfig(_config: CharacterConfig): CharacterConfig { throw new Error('not implemented'); }
