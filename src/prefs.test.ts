// normalizePrefs must turn anything a store or an import file can contain into valid Prefs.
import { describe, expect, it } from 'vitest';
import { BACKGROUNDS, tones } from '@/backgrounds';
import { defaultPrefs, normalizePrefs } from '@/prefs';
import type { Prefs } from '@/types';
import templateManifest from '@/characters/_template/manifest.json';
import templateSvg from '@/characters/_template/character.svg?raw';
import { sanitizeCharacterSvg } from '@/characters/transfer';

/** Every field the UI dereferences without a guard. */
function expectValid(p: Prefs): void {
  expect(['system', 'light', 'dark']).toContain(p.theme);
  expect(['system', 'reduced', 'full']).toContain(p.motion);
  expect(typeof p.sound.enabled).toBe('boolean');
  expect(p.sound.master).toBeGreaterThanOrEqual(0);
  expect(p.sound.master).toBeLessThanOrEqual(1);
  for (const key of ['bell', 'meow', 'tick'] as const) expect(typeof p.sound[key]).toBe('boolean');
  for (const id of ['rain', 'cafe', 'lofi'] as const) {
    expect(Number.isFinite(p.sound.ambient[id])).toBe(true);
    expect(p.sound.ambient[id]).toBeGreaterThanOrEqual(0);
    expect(p.sound.ambient[id]).toBeLessThanOrEqual(1);
  }
  expect(typeof p.character.id).toBe('string');
  expect(p.character.id).not.toBe('');
  for (const map of [p.character.colors, p.character.variants]) {
    expect(Object.prototype.toString.call(map)).toBe('[object Object]');
    for (const value of Object.values(map)) expect(typeof value).toBe('string');
  }
  expect(Object.prototype.toString.call(p.characterMemory)).toBe('[object Object]');
  for (const config of Object.values(p.characterMemory)) expect(typeof config.id).toBe('string');
  expect(typeof p.background.id).toBe('string');
  expect(p.background.color === null || /^#?[0-9a-f]{3,6}$/i.test(p.background.color)).toBe(true);
  expect(typeof p.askDailyGoal).toBe('boolean');
  expect(typeof p.shortcuts).toBe('boolean');
  expect(Number.isInteger(p.defaultGoal)).toBe(true);
  expect(Object.prototype.toString.call(p.importedCharacters)).toBe('[object Object]');
  for (const [id, entry] of Object.entries(p.importedCharacters)) {
    expect(entry.manifest.id).toBe(id);
    expect(typeof entry.svg).toBe('string');
    expect(Number.isFinite(entry.addedAtMs)).toBe(true);
  }
}

describe('normalizePrefs', () => {
  it('returns the defaults for nothing at all', () => {
    for (const raw of [null, undefined, 'x', 5, true, [], [1, 2]]) {
      expect(normalizePrefs(raw)).toEqual(defaultPrefs());
    }
  });

  it('keeps valid stored values', () => {
    const stored: Prefs = {
      ...defaultPrefs(),
      theme: 'dark',
      motion: 'reduced',
      sound: { enabled: false, master: 0.2, bell: false, meow: true, tick: true, ambient: { rain: 0.5, cafe: 0, lofi: 1 } },
      character: { id: 'fox', colors: { fur: '#112233' }, variants: { tail: 'fluffy' } },
      characterMemory: { cat: { id: 'cat', colors: { fur: '#abcdef' }, variants: {} } },
      background: { id: 'night', color: '#8f86c9' },
      askDailyGoal: false,
      defaultGoal: 5,
      shortcuts: false,
    };
    expect(normalizePrefs(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
  });

  it.each([
    ['sound: null', { sound: null }],
    ['sound: array', { sound: [] }],
    ['sound: string', { sound: 'loud' }],
    ['sound.ambient: null', { sound: { ambient: null } }],
    ['sound.ambient: array', { sound: { ambient: [1, 2, 3] } }],
    ['sound.ambient values of the wrong type', { sound: { master: '1', ambient: { rain: 'x', cafe: null, lofi: {} } } }],
    ['background: null', { background: null }],
    ['background: number', { background: 7 }],
    ['background fields of the wrong type', { background: { id: 5, color: 5 } }],
    ['background colour that is not a colour', { background: { id: 'paper', color: 'red;background:url(x)' } }],
    ['character: null', { character: null }],
    ['character: array', { character: [] }],
    ['character maps of the wrong type', { character: { id: 'cat', colors: [], variants: null } }],
    ['character map values of the wrong type', { character: { id: 'cat', colors: { fur: 5 }, variants: { ears: {} } } }],
    ['characterMemory: array', { characterMemory: [] }],
    ['characterMemory entries that are not configs', { characterMemory: { cat: null, dog: 5, fox: { id: 7 }, bear: [] } }],
    ['booleans of the wrong type', { askDailyGoal: 'yes', shortcuts: null }],
    ['numbers of the wrong type', { defaultGoal: null }],
    ['enums of the wrong type', { theme: null, motion: 3 }],
  ])('survives %s with a structurally valid result', (_name, raw) => {
    const p = normalizePrefs(raw);
    expectValid(p);
    // What the pages do with the result must not throw either.
    const bg = BACKGROUNDS.find((b) => b.id === p.background.id) ?? BACKGROUNDS[0];
    expect(() => bg.css(p.background.color ?? bg.color, false)).not.toThrow();
  });

  it('drops only the bad parts and keeps the rest', () => {
    const p = normalizePrefs({ theme: 'dark', sound: null, background: { id: 'night', color: 5 }, defaultGoal: 3 });
    expect(p.theme).toBe('dark');
    expect(p.defaultGoal).toBe(3);
    expect(p.sound).toEqual(defaultPrefs().sound);
    expect(p.background).toEqual({ id: 'night', color: null });
  });

  it('keeps only real character configs in the memory', () => {
    const p = normalizePrefs({
      characterMemory: { cat: { id: 'cat', colors: { fur: '#000000', eyes: 4 }, variants: [] }, dog: 'x' },
    });
    expect(p.characterMemory).toEqual({ cat: { id: 'cat', colors: { fur: '#000000' }, variants: {} } });
  });

  it('never lets a stored blob touch Object.prototype', () => {
    normalizePrefs(JSON.parse('{"__proto__":{"polluted":true},"sound":{"__proto__":{"polluted":true}}}'));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('is total: a getter that throws still gives the defaults', () => {
    const hostile = { get sound(): never { throw new Error('boom'); } };
    expect(normalizePrefs(hostile)).toEqual(defaultPrefs());
  });
});

describe('normalizePrefs: added characters', () => {
  const pallina = () => ({
    manifest: { ...templateManifest, id: 'pallina', name: 'Pallina' },
    svg: sanitizeCharacterSvg(templateSvg)!,
    addedAtMs: 7,
  });

  it('keeps the valid ones', () => {
    const p = normalizePrefs({ importedCharacters: { pallina: pallina() } });
    expectValid(p);
    expect(p.importedCharacters).toEqual({ pallina: pallina() });
  });

  it('a hostile blob (say, from a history import with settings) breaks nothing and injects nothing', () => {
    const blob = JSON.parse(JSON.stringify({
      theme: 'dark',
      importedCharacters: {
        pallina: pallina(),
        evil: { ...pallina(), manifest: { ...pallina().manifest, id: 'evil' }, svg: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>' },
        cat: { ...pallina(), manifest: { ...pallina().manifest, id: 'cat' } },
        weird: 42,
      },
    }).replace('"importedCharacters":{', '"importedCharacters":{"__proto__":{"polluted":true},'));
    const p = normalizePrefs(blob);
    expectValid(p);
    expect(p.theme).toBe('dark');
    expect(Object.keys(p.importedCharacters)).toEqual(['pallina']);
    expect(JSON.stringify(p)).not.toMatch(/onload|<script/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    for (const raw of [null, 'x', [], 5]) expect(normalizePrefs({ importedCharacters: raw }).importedCharacters).toEqual({});
  });
});

describe('backgrounds: a tint that is not a string', () => {
  it('falls back to the default tint instead of throwing', () => {
    expect(() => tones(5 as unknown as string, false)).not.toThrow();
    expect(tones(null as unknown as string, true)).toEqual(tones('#f3e6d3', true));
  });
});
