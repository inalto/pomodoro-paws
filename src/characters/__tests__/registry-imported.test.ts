// The registry with characters the user added: bundled first, then the added ones, following the
// preferences as they change (another tab, the mini window and this one share the same store).
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { computed, nextTick } from 'vue';
import CharacterView from '@/components/CharacterView.vue';
import templateManifest from '../_template/manifest.json';
import templateSvg from '../_template/character.svg?raw';
import type { CharacterManifest, ImportedCharacter } from '@/types';

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  const { defaultPrefs } = await import('@/prefs');
  return { app: reactive({ prefs: defaultPrefs() }) };
});

import { app } from '@/stores/app';
import { normalizePrefs } from '@/prefs';
import {
  defaultConfig,
  getCharacter,
  isImportedCharacter,
  listBundledCharacters,
  listCharacters,
  listImportedCharacters,
  resolveConfig,
} from '../registry';
import { sanitizeCharacterSvg } from '../transfer';

const state = app as unknown as { prefs: ReturnType<typeof normalizePrefs> };

const manifest = (id: string, name = id): CharacterManifest => ({ ...(templateManifest as CharacterManifest), id, name });
const entry = (id: string, at: number, name = id): ImportedCharacter => ({
  manifest: manifest(id, name),
  svg: sanitizeCharacterSvg(templateSvg)!,
  addedAtMs: at,
});

function setAdded(record: Record<string, unknown>): void {
  // As the store does: whatever the core hands back goes through normalizePrefs.
  state.prefs = normalizePrefs({ ...state.prefs, importedCharacters: record });
}

describe('registry with added characters', () => {
  it('lists the bundled characters first, then the added ones, oldest first', () => {
    setAdded({ zeta: entry('zeta', 10), alfa: entry('alfa', 20) });
    const ids = listCharacters().map((m) => m.id);
    const bundled = listBundledCharacters().map((m) => m.id);
    expect(ids.slice(0, bundled.length)).toEqual(bundled);
    expect(ids.slice(bundled.length)).toEqual(['zeta', 'alfa']);
    expect(listImportedCharacters().map((m) => m.id)).toEqual(['zeta', 'alfa']);
    expect(isImportedCharacter('zeta')).toBe(true);
    expect(isImportedCharacter('cat')).toBe(false);
    expect(isImportedCharacter('constructor')).toBe(false);
  });

  it('serves an added character like a bundled one', () => {
    setAdded({ pallina: entry('pallina', 1, 'Pallina') });
    const asset = getCharacter('pallina');
    expect(asset.manifest.name).toBe('Pallina');
    expect(asset.svg).toContain('data-pk="1"');
    expect(defaultConfig('pallina')).toEqual({ id: 'pallina', colors: { body: '#9fd3c7' }, variants: {} });
    expect(resolveConfig({ id: 'pallina', colors: { body: '#000000', constructor: 'x' }, variants: {} }))
      .toEqual({ id: 'pallina', colors: { body: '#000000' }, variants: {} });
  });

  it('follows the preferences: a removed character falls back to the cat', async () => {
    setAdded({ pallina: entry('pallina', 1) });
    const names = computed(() => listCharacters().map((m) => m.id));
    expect(names.value).toContain('pallina');
    setAdded({});
    await nextTick();
    expect(names.value).not.toContain('pallina');
    expect(getCharacter('pallina').manifest.id).toBe('cat');
    expect(resolveConfig({ id: 'pallina', colors: {}, variants: {} }).id).toBe('cat');
  });

  it('keeps the same asset while the character does not change, and a new one when it does', () => {
    setAdded({ pallina: entry('pallina', 1, 'Pallina') });
    const first = getCharacter('pallina');
    state.prefs = { ...state.prefs, defaultGoal: 5 };
    expect(getCharacter('pallina')).toBe(first);
    setAdded({ pallina: entry('pallina', 1, 'Pallina nuova') });
    expect(getCharacter('pallina')).not.toBe(first);
    expect(getCharacter('pallina').manifest.name).toBe('Pallina nuova');
  });

  it('never lets an added character take the place of a bundled one', () => {
    // Even if something skipped normalizePrefs.
    state.prefs = { ...state.prefs, importedCharacters: { cat: { ...entry('cat', 1, 'Finto gatto') } } };
    expect(getCharacter('cat').manifest.name).not.toBe('Finto gatto');
    expect(listImportedCharacters()).toEqual([]);
  });
});

describe('CharacterView with added characters', () => {
  it('draws an added character, draws it again when it is replaced, and the cat once it is removed', async () => {
    setAdded({ pallina: entry('pallina', 1) });
    const wrapper = mount(CharacterView, { props: { config: { id: 'pallina', colors: {}, variants: {} } }, attachTo: document.body });
    await nextTick();
    expect(wrapper.attributes('data-character')).toBe('pallina');
    const first = wrapper.find('svg').element;

    // Another tab (or this one) puts a new file in its place: same id, new artwork.
    const recoloured = entry('pallina', 1);
    recoloured.svg = recoloured.svg.replace('<ellipse cx="54"', '<ellipse cx="55"');
    setAdded({ pallina: recoloured });
    await nextTick();
    expect(wrapper.find('svg').element).not.toBe(first);
    expect(wrapper.find('ellipse[cx="55"]').exists()).toBe(true);

    setAdded({});
    await nextTick();
    expect(wrapper.attributes('data-character')).toBe('cat');
    wrapper.unmount();
  });
});

