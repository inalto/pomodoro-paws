// normalizePrefs must turn anything a store or an import file can contain into valid Prefs.
import { describe, expect, it } from 'vitest';
import { BACKGROUNDS, tones } from '@/backgrounds';
import { LOFI_TRACK_IDS } from '@/audio/lofi-tracks';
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
  expect(['all', 'mine']).toContain(p.sound.meowSet.source);
  expect(['random', ...LOFI_TRACK_IDS]).toContain(p.sound.lofiTrack);
  expect(Array.isArray(p.sound.meowSet.bundledOff)).toBe(true);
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
  for (const key of ['appOpacity', 'miniOpacity'] as const) {
    expect(Number.isInteger(p.appearance[key])).toBe(true);
    expect(p.appearance[key]).toBeLessThanOrEqual(100);
  }
  expect(p.appearance.appOpacity).toBeGreaterThanOrEqual(30);
  expect(p.appearance.miniOpacity).toBeGreaterThanOrEqual(0);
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
    for (const raw of [null, undefined]) {
      expect(normalizePrefs(raw)).toEqual(defaultPrefs());
    }
  });

  it('returns the defaults, with the update check off, for a stored blob that is not prefs', () => {
    const closed = { ...defaultPrefs(), updates: { ...defaultPrefs().updates, check: false } };
    for (const raw of ['x', 5, true, [], [1, 2]]) {
      expect(normalizePrefs(raw)).toEqual(closed);
    }
  });

  it('keeps valid stored values', () => {
    const stored: Prefs = {
      ...defaultPrefs(),
      theme: 'dark',
      motion: 'reduced',
      sound: { enabled: false, master: 0.2, bell: false, meow: true, tick: true, ambient: { rain: 0.5, cafe: 0, lofi: 1 }, lofiTrack: 'nap', meowSet: { source: 'mine', bundledOff: ['meow-02'] }, eventSounds: { start: 'bell', breakEnd: 'meow' } },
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

  it('the lo-fi tune: random by default and for prefs saved before the choice; a tune survives a round trip', () => {
    expect(defaultPrefs().sound.lofiTrack).toBe('random');
    const old = { sound: { enabled: true, master: 0.5, ambient: { rain: 0, cafe: 0, lofi: 0.4 } } };
    expect(normalizePrefs(old).sound.lofiTrack).toBe('random');
    expect(normalizePrefs(old).sound.ambient.lofi).toBe(0.4);
    for (const id of LOFI_TRACK_IDS) {
      const stored = { ...defaultPrefs(), sound: { ...defaultPrefs().sound, lofiTrack: id } };
      expect(normalizePrefs(JSON.parse(JSON.stringify(stored))).sound.lofiTrack).toBe(id);
    }
    expect(normalizePrefs({ sound: { lofiTrack: 'random' } }).sound.lofiTrack).toBe('random');
  });

  it.each([['an unknown tune', 'jazz'], ['another case', 'Nap'], ['a number', 3], ['null', null], ['an object', { id: 'nap' }], ['an array', ['nap']]])(
    'the lo-fi tune: %s is random, the rest of sound is kept',
    (_name, lofiTrack) => {
      const p = normalizePrefs({ sound: { master: 0.3, lofiTrack } });
      expect(p.sound.lofiTrack).toBe('random');
      expect(p.sound.master).toBe(0.3);
    },
  );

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

  it('is total: a getter that throws still gives the defaults (update check off)', () => {
    const hostile = { get sound(): never { throw new Error('boom'); } };
    expect(normalizePrefs(hostile)).toEqual({ ...defaultPrefs(), updates: { ...defaultPrefs().updates, check: false } });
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

describe('normalizePrefs: update preferences', () => {
  it('defaults to checking, with nothing remembered', () => {
    expect(normalizePrefs(null).updates).toEqual({ check: true, lastCheckMs: null, skippedVersion: null, notifiedVersion: null });
    expect(defaultPrefs().updates.check).toBe(true);
  });

  it('keeps valid stored values', () => {
    const updates = { check: false, lastCheckMs: 1_765_000_000_000, skippedVersion: '0.2.0', notifiedVersion: '0.3.0' };
    expect(normalizePrefs({ updates }).updates).toEqual(updates);
  });

  it('checks by default when nothing about updates was ever stored', () => {
    // Prefs saved by a version without the update notice: the first run of the feature.
    expect(normalizePrefs({ theme: 'dark' }).updates.check).toBe(true);
    expect(normalizePrefs({ updates: undefined }).updates.check).toBe(true);
  });

  it('fails closed: a stored but unreadable check is off, never back on', () => {
    for (const raw of [null, 'x', [], 5, { check: 'false' }, { check: 'no' }, { check: 0 }, { lastCheckMs: -1 }, {}]) {
      const p = normalizePrefs({ updates: raw });
      expectValid(p);
      expect(p.updates.check).toBe(false);
      expect(p.updates.lastCheckMs).toBeNull();
    }
    // A stored blob that is not an object at all is damage too (a first run stores nothing: null).
    for (const blob of ['{"updates":{"check":false}}', 42, [{ updates: { check: false } }], true]) {
      expect(normalizePrefs(blob).updates.check).toBe(false);
    }
    // A blob that throws while being read falls back to the defaults, with the check off.
    const hostile = new Proxy({}, { ownKeys: () => { throw new Error('unreadable'); } });
    const p = normalizePrefs(hostile);
    expectValid(p);
    expect(p.updates.check).toBe(false);
    expect(normalizePrefs(undefined).updates.check).toBe(true);
  });

  it('replaces each other unreadable field with its default, and never throws', () => {
    for (const raw of [{ check: true, lastCheckMs: -1 }, { check: true, lastCheckMs: Number.NaN }]) {
      const p = normalizePrefs({ updates: raw });
      expectValid(p);
      expect(p.updates.check).toBe(true);
      expect(p.updates.lastCheckMs).toBeNull();
    }
    const p = normalizePrefs({
      updates: { check: false, lastCheckMs: '1765000000000', skippedVersion: '<img src=x>', notifiedVersion: 42 },
    });
    expect(p.updates).toEqual({ check: false, lastCheckMs: null, skippedVersion: null, notifiedVersion: null });
    expect(normalizePrefs({ updates: { skippedVersion: 'x'.repeat(10_000) } }).updates.skippedVersion).toBeNull();
    expect(normalizePrefs({ updates: { lastCheckMs: 12.7 } }).updates.lastCheckMs).toBe(12);
  });
});

describe('normalizePrefs: see-through windows', () => {
  it('defaults to both windows as they always looked (opaque)', () => {
    expect(defaultPrefs().appearance).toEqual({ appOpacity: 100, miniOpacity: 100, accent: null, accentShort: null, accentLong: null });
    // Prefs saved by a version without the option.
    expect(normalizePrefs({ theme: 'dark' }).appearance).toEqual({ appOpacity: 100, miniOpacity: 100, accent: null, accentShort: null, accentLong: null });
  });

  it('keeps whole percentages inside their ranges', () => {
    expect(normalizePrefs({ appearance: { appOpacity: 30, miniOpacity: 0, accent: null, accentShort: null, accentLong: null } }).appearance).toEqual({ appOpacity: 30, miniOpacity: 0, accent: null, accentShort: null, accentLong: null });
    expect(normalizePrefs({ appearance: { appOpacity: 72.6, miniOpacity: 44.4, accent: null, accentShort: null, accentLong: null } }).appearance).toEqual({ appOpacity: 73, miniOpacity: 44, accent: null, accentShort: null, accentLong: null });
    // The app never goes below 30 %; neither goes past 100 % or below 0 %.
    expect(normalizePrefs({ appearance: { appOpacity: 0, miniOpacity: -5 } }).appearance).toEqual({ appOpacity: 30, miniOpacity: 0, accent: null, accentShort: null, accentLong: null });
    expect(normalizePrefs({ appearance: { appOpacity: 250, miniOpacity: 1e9, accent: null, accentShort: null, accentLong: null } }).appearance).toEqual({ appOpacity: 100, miniOpacity: 100, accent: null, accentShort: null, accentLong: null });
  });

  it.each([
    ['null', null],
    ['an array', [40, 0]],
    ['a string', '40'],
    ['values of the wrong type', { appOpacity: '40', miniOpacity: null, accent: null, accentShort: null, accentLong: null }],
    ['values that are not numbers', { appOpacity: Number.NaN, miniOpacity: Infinity, accent: null, accentShort: null, accentLong: null }],
    ['nested objects', { appOpacity: { value: 40 }, miniOpacity: [0] }],
  ])('a damaged value (%s) means opaque, never see-through', (_name, raw) => {
    const p = normalizePrefs({ appearance: raw });
    expectValid(p);
    expect(p.appearance).toEqual({ appOpacity: 100, miniOpacity: 100, accent: null, accentShort: null, accentLong: null });
  });

  it('keeps one valid field when the other is damaged', () => {
    expect(normalizePrefs({ appearance: { appOpacity: 50, miniOpacity: 'x' } }).appearance).toEqual({ appOpacity: 50, miniOpacity: 100, accent: null, accentShort: null, accentLong: null });
  });
});

describe('mini window options', () => {
  const ON = { alwaysOnTop: true, allDesktops: true };

  it('are both on by default', () => {
    expect(defaultPrefs().mini).toEqual(ON);
    expect(normalizePrefs({ theme: 'dark' }).mini).toEqual(ON);
  });

  it('keep stored booleans, field by field', () => {
    expect(normalizePrefs({ mini: { alwaysOnTop: false, allDesktops: false } }).mini)
      .toEqual({ alwaysOnTop: false, allDesktops: false });
    expect(normalizePrefs({ mini: { alwaysOnTop: false } }).mini).toEqual({ alwaysOnTop: false, allDesktops: true });
  });

  it('read damaged values as on', () => {
    for (const raw of [null, [], 'x', { alwaysOnTop: 'no', allDesktops: 0 }]) {
      expect(normalizePrefs({ mini: raw }).mini).toEqual(ON);
    }
  });
});

describe('normalizePrefs: which meows play (meowSet)', () => {
  const ALL = { source: 'all', bundledOff: [] };

  it('is every meow, bundled and own, when nothing was stored (prefs from before the choice)', () => {
    expect(defaultPrefs().sound.meowSet).toEqual(ALL);
    expect(normalizePrefs(null).sound.meowSet).toEqual(ALL);
    expect(normalizePrefs({ sound: { enabled: true, master: 0.4 } }).sound.meowSet).toEqual(ALL);
    // The rest of the sound prefs are untouched by the new key.
    expect(normalizePrefs({ sound: { master: 0.4 } }).sound.master).toBe(0.4);
  });

  it('keeps a valid choice', () => {
    const meowSet = { source: 'mine', bundledOff: ['meow-03', 'meow-15'] };
    expect(normalizePrefs({ sound: { meowSet } }).sound.meowSet).toEqual(meowSet);
  });

  it('drops unknown ids and repeats, keeping file order', () => {
    const bundledOff = ['meow-15', 'meow-99', 'meow-15', 'own:aaaaaaaaaaaaaaaa', 7, null, '__proto__', 'meow-02'];
    expect(normalizePrefs({ sound: { meowSet: { source: 'all', bundledOff } } }).sound.meowSet.bundledOff)
      .toEqual(['meow-02', 'meow-15']);
  });

  it('reads wrong types as the defaults, field by field', () => {
    for (const raw of [null, 'mine', 3, [], { source: 'yours', bundledOff: 'meow-01' }, { source: 1, bundledOff: { 0: 'meow-01' } }]) {
      expect(normalizePrefs({ sound: { meowSet: raw } }).sound.meowSet).toEqual(ALL);
    }
    expect(normalizePrefs({ sound: { meowSet: { source: 'mine', bundledOff: 'x' } } }).sound.meowSet)
      .toEqual({ source: 'mine', bundledOff: [] });
  });

  it('repairs a choice that switches every bundled meow off: something must be able to play', () => {
    const every = Array.from({ length: 15 }, (_, i) => `meow-${String(i + 1).padStart(2, '0')}`);
    expect(normalizePrefs({ sound: { meowSet: { source: 'all', bundledOff: every } } }).sound.meowSet).toEqual(ALL);
    expect(normalizePrefs({ sound: { meowSet: { source: 'mine', bundledOff: [...every, 'meow-01'] } } }).sound.meowSet)
      .toEqual({ source: 'mine', bundledOff: [] });
    expect(normalizePrefs({ sound: { meowSet: { bundledOff: every.slice(1) } } }).sound.meowSet.bundledOff).toHaveLength(14);
  });
});

describe('normalizePrefs: what plays at the start of a focus and the end of a break (eventSounds)', () => {
  const ID = '0123456789abcdef';
  const TODAY = { start: 'bell', breakEnd: 'meow' };

  it('is what the app did before the choice existed, for prefs saved by 0.1.3 (no key)', () => {
    expect(defaultPrefs().sound.eventSounds).toEqual(TODAY);
    expect(normalizePrefs(null).sound.eventSounds).toEqual(TODAY);
    expect(normalizePrefs({ sound: { enabled: true, master: 0.4, meowSet: { source: 'mine', bundledOff: [] } } }).sound.eventSounds)
      .toEqual(TODAY);
  });

  it('keeps a valid choice, and survives a round trip', () => {
    const eventSounds = { start: 'bundled:meow-03', breakEnd: `own:${ID}` };
    const p = normalizePrefs({ sound: { eventSounds } });
    expect(p.sound.eventSounds).toEqual(eventSounds);
    expect(normalizePrefs(JSON.parse(JSON.stringify(p))).sound.eventSounds).toEqual(eventSounds);
    expect(normalizePrefs({ sound: { eventSounds: { start: 'meow', breakEnd: 'none' } } }).sound.eventSounds)
      .toEqual({ start: 'meow', breakEnd: 'none' });
  });

  it('repairs garbage field by field: a string over a string default does not get through the merge', () => {
    expect(normalizePrefs({ sound: { eventSounds: { start: '<img src=x onerror=alert(1)>', breakEnd: 'none' } } }).sound.eventSounds)
      .toEqual({ start: 'bell', breakEnd: 'none' });
    expect(normalizePrefs({ sound: { eventSounds: { start: 'none', breakEnd: `own:${ID}x` } } }).sound.eventSounds).toEqual(TODAY);
    for (const raw of [null, 'meow', 3, [], { start: 5, breakEnd: null }]) {
      expect(normalizePrefs({ sound: { eventSounds: raw } }).sound.eventSounds).toEqual(TODAY);
    }
  });

  it('drops keys it does not know', () => {
    const p = normalizePrefs({ sound: { eventSounds: { start: 'meow', pause: 'bell' } } });
    expect(p.sound.eventSounds).toEqual({ start: 'meow', breakEnd: 'meow' });
  });
});
