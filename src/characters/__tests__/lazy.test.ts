// Only the cat's artwork ships in the entry chunk; the others are fetched the first time they are
// drawn. This file runs on its own (nothing else loads a character before these tests do).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { computed } from 'vue';
import CharacterView from '@/components/CharacterView.vue';
import { BUNDLED_MANIFESTS, bundledAsset, isBundledId, loadBundledAsset } from '../bundled';
import { defaultConfig, ensureCharacter, getCharacter, getManifest, peekCharacter } from '../registry';

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
});

describe('lazy artwork', () => {
  it('has the cat and every manifest at once, and nothing else drawn yet', () => {
    expect(BUNDLED_MANIFESTS.map((m) => m.id)).toContain('fox');
    expect(isBundledId('fox')).toBe(true);
    expect(bundledAsset('cat')?.svg).toContain('<svg');
    expect(bundledAsset('fox')).toBeUndefined();
    expect(peekCharacter('fox')).toBeUndefined();
    expect(getManifest('fox').id).toBe('fox');
    expect(defaultConfig('fox').id).toBe('fox');
  });

  it('getCharacter keeps its own manifest but no artwork for a character that is not loaded', () => {
    const asset = getCharacter('fox');
    expect(asset.manifest.id).toBe('fox');
    expect(asset.svg).toBe('');
  });

  it('an id nobody knows is the cat, with its artwork', () => {
    expect(peekCharacter('dragon')?.manifest.id).toBe('cat');
    expect(getManifest('dragon').id).toBe('cat');
  });

  it('draws nothing for a character until it arrives, then draws that one (never the cat in between)', async () => {
    const wrapper = mount(CharacterView, { props: { config: defaultConfig('bear') }, attachTo: document.body });
    wrappers.push(wrapper);
    expect(wrapper.find('svg').exists()).toBe(false);
    expect(wrapper.attributes('data-character')).toBe('');
    await vi.waitFor(() => expect(wrapper.find('svg').exists()).toBe(true));
    expect(wrapper.attributes('data-character')).toBe('bear');
    expect(peekCharacter('bear')?.svg).toContain('<svg');
  });

  it('ensureCharacter fetches once, shares the answer and makes readers of the registry react', async () => {
    const seen = computed(() => peekCharacter('penguin')?.manifest.id ?? null);
    expect(seen.value).toBeNull();
    const [a, b] = await Promise.all([ensureCharacter('penguin'), loadBundledAsset('penguin')]);
    expect(a).toBe(b);
    expect(a.svg).toContain('data-pk="1"');
    expect(seen.value).toBe('penguin');
    expect(await ensureCharacter('penguin')).toBe(a);
  });

  it('ensureCharacter falls back to the cat for an unknown id', async () => {
    expect((await ensureCharacter('dragon')).manifest.id).toBe('cat');
  });
});
