// A pack may name its author and declare a licence (docs/custom-sounds-plan.md, §12). Both are
// optional and at pack level; `pks` stays 1, so a reader that does not know them still imports it.
import { describe, expect, it } from 'vitest';
import type { CustomSound, SoundLibrary } from '../library';
import { COMMUNITY_SOUNDS_URL, encodePack, exportPack, isPackError, PACK_LICENSE, parsePack } from '../pack';
import { encodeWav, SOUND_RATE } from '../process';

function wavOf(seed: number): ArrayBuffer {
  const samples = new Float32Array(Math.round(SOUND_RATE * 0.4));
  for (let i = 0; i < samples.length; i++) samples[i] = 0.4 * Math.sin((i * (300 + seed * 40)) / 50);
  return encodeWav(samples);
}

const wav = wavOf(1);
const json = (text: string): Record<string, unknown> => JSON.parse(text) as Record<string, unknown>;
const sounds = [{ name: 'Fufi', gain: 1.5, wav }];

describe('encodePack credits', () => {
  it('without credits is the pack of 0.1.3, byte for byte', () => {
    const text = encodePack(sounds);
    expect(Object.keys(json(text))).toEqual(['pks', 'sounds']);
    expect(encodePack(sounds, {})).toBe(text);
    expect(encodePack(sounds, { author: '', license: undefined })).toBe(text);
  });

  it('writes the author and the licence at pack level', () => {
    const value = json(encodePack(sounds, { author: 'Ada', license: PACK_LICENSE }));
    expect(value.pks).toBe(1);
    expect(value.author).toBe('Ada');
    expect(value.license).toBe('CC-BY-4.0');
    expect(Object.keys(value)).toEqual(['pks', 'author', 'license', 'sounds']);
  });

  it('cleans the author like a name: control and direction characters, 40 characters, empty is left out', () => {
    expect(json(encodePack(sounds, { author: '  Ada\n‮Lovelace\u0000  ' })).author).toBe('Ada Lovelace');
    expect((json(encodePack(sounds, { author: 'x'.repeat(80) })).author as string)).toHaveLength(40);
    expect(json(encodePack(sounds, { author: 'é'.repeat(41) })).author).toBe('é'.repeat(40));
    expect('author' in json(encodePack(sounds, { author: ' \n\u0007 ' }))).toBe(false);
  });

  it('writes the licence only when it is the one allowed', () => {
    expect('license' in json(encodePack(sounds, { author: 'Ada' }))).toBe(false);
    expect('license' in json(encodePack(sounds, { license: 'MIT' as never }))).toBe(false);
    expect(json(encodePack(sounds, { license: PACK_LICENSE })).license).toBe(PACK_LICENSE);
  });
});

describe('parsePack credits', () => {
  const pack = (extra: Record<string, unknown>): string =>
    JSON.stringify({ pks: 1, ...extra, sounds: [{ name: 'Fufi', gain: 1, wav: encodePack(sounds).match(/"wav":"([^"]+)"/)![1] }] });

  it('returns what the pack names, cleaned', async () => {
    const parsed = await parsePack(encodePack(sounds, { author: 'Ada', license: PACK_LICENSE }), 'Suono');
    if (isPackError(parsed)) throw new Error('refused');
    expect(parsed.author).toBe('Ada');
    expect(parsed.license).toBe('CC-BY-4.0');
    expect(parsed.sounds).toHaveLength(1);
  });

  it('is null when there is none, or it is not text', async () => {
    for (const extra of [{}, { author: 5, license: ['CC-BY-4.0'] }, { author: null, license: {} }, { author: '  ', license: '\u0000' }]) {
      const parsed = await parsePack(pack(extra), 'Suono');
      if (isPackError(parsed)) throw new Error('refused');
      expect(parsed.author).toBeNull();
      expect(parsed.license).toBeNull();
    }
  });

  it('never trusts the text: markup stays text, direction characters go, 40 characters at most', async () => {
    const parsed = await parsePack(pack({ author: '<b>Ada</b>‮' + 'z'.repeat(60), license: 'Tutti\ni diritti' }), 'Suono');
    if (isPackError(parsed)) throw new Error('refused');
    expect(parsed.author).toHaveLength(40);
    expect(parsed.author).toBe(('<b>Ada</b> ' + 'z'.repeat(60)).slice(0, 40));
    expect(parsed.license).toBe('Tutti i diritti');
  });

  it('still imports a pack that carries credits and keys it does not know (compatibility lock)', async () => {
    const parsed = await parsePack(pack({ author: 'Ada', license: 'CC-BY-4.0', homepage: 'x', extra: { a: 1 }, credits: [1] }), 'Suono');
    if (isPackError(parsed)) throw new Error('refused');
    expect(parsed.sounds).toHaveLength(1);
  });

  it('keeps refusing a later version, with or without credits', async () => {
    expect(await parsePack(JSON.stringify({ pks: 2, author: 'Ada', sounds: [] }), 'Suono')).toEqual({ kind: 'newer' });
  });
});

describe('exportPack with credits', () => {
  it('round-trips through a library', async () => {
    const stored: CustomSound = { id: 'aaaaaaaaaaaaaaaa', name: 'Fufi', durationMs: 400, gain: 1.5, addedAt: 1, enabled: true };
    const library = {
      list: async () => [stored, { ...stored, id: 'bbbbbbbbbbbbbbbb', name: 'Perso', missing: true }],
      read: async (id: string) => (id === stored.id ? wav : null),
    } as unknown as SoundLibrary;
    const { text, count } = await exportPack(library, { author: 'Ada', license: PACK_LICENSE });
    expect(count).toBe(1);
    const parsed = await parsePack(text, 'Suono');
    if (isPackError(parsed)) throw new Error('refused');
    expect(parsed.author).toBe('Ada');
    expect(parsed.license).toBe(PACK_LICENSE);
    expect(parsed.sounds.map((s) => [s.name, s.gain])).toEqual([['Fufi', 1.5]]);
    expect(json((await exportPack(library)).text)).not.toHaveProperty('author');
  });
});

describe('the community link', () => {
  it('is the sounds folder of the characters repository', () => {
    expect(COMMUNITY_SOUNDS_URL).toBe('https://github.com/inalto/pomodoro-paws-characters/tree/main/sounds');
  });
});
