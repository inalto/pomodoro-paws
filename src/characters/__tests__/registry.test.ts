import { describe, expect, it } from 'vitest';
import { DEFAULT_CHARACTER } from '@/prefs';
import { FALLBACK_CHARACTER_ID, defaultConfig, getCharacter, listCharacters, resolveConfig } from '../registry';

describe('listCharacters', () => {
  const all = listCharacters();

  it('lists the cat first, animals before plants', () => {
    expect(all[0].id).toBe('cat');
    const kinds = all.map((m) => m.kind);
    const firstPlant = kinds.indexOf('plant');
    if (firstPlant !== -1) expect(kinds.slice(firstPlant).every((k) => k === 'plant')).toBe(true);
  });

  it('has unique ids and skips folders that start with an underscore', () => {
    const ids = all.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('template');
    expect(ids.some((id) => id.startsWith('_'))).toBe(false);
  });

  it('keeps the documented order for the characters that are bundled', () => {
    const order = ['cat', 'dog', 'bunny', 'fox', 'bear', 'penguin', 'cactus', 'sprout', 'sunflower', 'tomato'];
    const known = all.map((m) => m.id).filter((id) => order.includes(id));
    expect(known).toEqual(order.filter((id) => known.includes(id)));
  });
});

describe('getCharacter', () => {
  it('returns the asset for an id', () => {
    const cat = getCharacter('cat');
    expect(cat.manifest.id).toBe('cat');
    expect(cat.svg).toContain('<svg');
    expect(cat.svg).toContain('data-pk="1"');
  });

  it('falls back to the cat for unknown ids', () => {
    expect(FALLBACK_CHARACTER_ID).toBe('cat');
    expect(getCharacter('dragon').manifest.id).toBe('cat');
    expect(getCharacter('').manifest.id).toBe('cat');
    expect(getCharacter('_template').manifest.id).toBe('cat');
    expect(getCharacter(undefined as unknown as string).manifest.id).toBe('cat');
  });
});

describe('defaultConfig', () => {
  it('sets every slot and group to the manifest default', () => {
    for (const manifest of listCharacters()) {
      const config = defaultConfig(manifest.id);
      expect(config.id).toBe(manifest.id);
      expect(Object.keys(config.colors)).toEqual(manifest.colors.map((c) => c.slot));
      expect(Object.keys(config.variants)).toEqual(manifest.variants.map((v) => v.group));
      for (const slot of manifest.colors) expect(config.colors[slot.slot]).toBe(slot.default);
      for (const group of manifest.variants) expect(config.variants[group.group]).toBe(group.default);
    }
  });

  it('returns a fresh object each time', () => {
    const a = defaultConfig('cat');
    a.colors.fur = '#000000';
    expect(defaultConfig('cat').colors.fur).not.toBe('#000000');
  });

  it('gives the cat defaults for an unknown id', () => {
    expect(defaultConfig('dragon')).toEqual(defaultConfig('cat'));
  });
});

describe('resolveConfig', () => {
  const defaults = defaultConfig('cat');

  it('fills an empty config with the defaults', () => {
    expect(resolveConfig({ id: 'cat', colors: {}, variants: {} })).toEqual(defaults);
    expect(resolveConfig(DEFAULT_CHARACTER)).toEqual(defaults);
  });

  it('keeps valid customizations', () => {
    const resolved = resolveConfig({ id: 'cat', colors: { fur: '#112233' }, variants: { ears: 'round', tail: 'short' } });
    expect(resolved.colors).toEqual({ ...defaults.colors, fur: '#112233' });
    expect(resolved.variants).toEqual({ ...defaults.variants, ears: 'round', tail: 'short' });
  });

  it('drops unknown slots and groups', () => {
    const resolved = resolveConfig({ id: 'cat', colors: { wings: '#ff0000' }, variants: { hat: 'top' } });
    expect(resolved).toEqual(defaults);
    expect('wings' in resolved.colors).toBe(false);
    expect('hat' in resolved.variants).toBe(false);
  });

  it('replaces invalid values with the defaults and normalizes hex colors', () => {
    const resolved = resolveConfig({
      id: 'cat',
      colors: { fur: 'not-a-color', belly: '#ABCDEF', ear: '#fa0', eyes: 'rgb(1,2,3)' },
      variants: { ears: 'wings', tail: '' },
    });
    expect(resolved.colors.fur).toBe(defaults.colors.fur);
    expect(resolved.colors.belly).toBe('#abcdef');
    expect(resolved.colors.ear).toBe('#ffaa00');
    expect(resolved.colors.eyes).toBe(defaults.colors.eyes);
    expect(resolved.variants.ears).toBe(defaults.variants.ears);
    expect(resolved.variants.tail).toBe(defaults.variants.tail);
  });

  it('turns an unknown character into the default cat', () => {
    expect(resolveConfig({ id: 'dragon', colors: { fur: '#112233', scales: '#00ff00' }, variants: {} })).toEqual({
      ...defaults,
      colors: { ...defaults.colors, fur: '#112233' },
    });
  });

  it('survives a config with missing maps', () => {
    const broken = { id: 'cat' } as unknown as Parameters<typeof resolveConfig>[0];
    expect(resolveConfig(broken)).toEqual(defaults);
  });

  it('does not mutate its input and is idempotent', () => {
    const input = { id: 'cat', colors: { fur: '#112233', wings: '#ff0000' }, variants: { ears: 'round' } };
    const copy = structuredClone(input);
    const once = resolveConfig(input);
    expect(input).toEqual(copy);
    expect(resolveConfig(once)).toEqual(once);
  });
});
