// Phase 2 of the user's sounds, below the UI: rename / switch / gain in both libraries, the
// names cleaned as the host cleans them, the trim candidate and the window arithmetic, and the
// sound pack (encode, validate as hostile input, import with its report).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUNDLED_MEOW_IDS } from '../meow-ids';
import { MEOW_URLS } from '../meows';
import {
  checkPatch, getSoundLibrary, onSoundsChanged, setSoundLibraryForTests, SoundLibraryError, type SoundLibrary,
} from '../library';
import { createRecordLibrary, memoryRecordStore } from '../library-idb';
import { createTauriLibrary, type Invoke } from '../library-tauri';
import {
  cleanName, encodeWav, FileTooLarge, isProcessError, isTrimCandidate, MAX_SAMPLES, MAX_SOUNDS, parseWav, prepareFile,
  SOUND_RATE, soundId, WAV_HEADER_BYTES,
} from '../process';
import {
  clampStartMs, endMs, maxStartMs, peaks, prepareSelection, selection, startAfterKey, startAt, startSample,
  TRIM_WINDOW_SAMPLES, windowMs,
} from '../trim';
import {
  encodePack, exportPack, fromBase64, importPack, isPackError, MAX_PACK_BYTES, MAX_WAV_BASE64, packFileName,
  parsePack, toBase64, type ParsedPack,
} from '../pack';

function wav(seconds = 0.5, seed = 1): ArrayBuffer {
  const n = Math.round(seconds * SOUND_RATE);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = 0.3 * Math.sin(i * (0.05 + seed * 0.001));
  return encodeWav(s);
}

function recordLibrary() {
  const store = memoryRecordStore();
  let clock = 1000;
  return { store, library: createRecordLibrary(store, { now: () => clock++, persist: async () => true }) };
}

describe('the bundled meows have stable ids', () => {
  it('"meow-01"… in file order, one per file', () => {
    const files = Object.keys(import.meta.glob('../../assets/sounds/meows/*.mp3')).sort();
    expect(files.map((f) => f.split('/').pop()!.replace('.mp3', ''))).toEqual([...BUNDLED_MEOW_IDS]);
    expect(MEOW_URLS).toHaveLength(BUNDLED_MEOW_IDS.length);
  });
});

describe('names', () => {
  it('are cleaned like the host does (sounds.rs, clean_name)', () => {
    expect(cleanName('  Micio   felice  ')).toBe('Micio felice');
    expect(cleanName('a‮b\tc\u0000d')).toBe('a b c d');
    expect(cleanName('﻿x﻿')).toBe('x');
    expect(cleanName('\u0085 ')).toBe('');
    expect(Array.from(cleanName('è'.repeat(45)))).toHaveLength(40);
    expect(cleanName(`${'a'.repeat(39)} b`)).toBe('a'.repeat(39));
  });

  it('a patch is checked before it goes anywhere', () => {
    expect(checkPatch({ name: '  Nuovo  ', enabled: false, gain: 2 })).toEqual({ name: 'Nuovo', enabled: false, gain: 2 });
    for (const bad of [{ name: '  ' }, { name: 5 as unknown as string }, { gain: 9 }, { gain: Number.NaN }, { enabled: 'no' as unknown as boolean }]) {
      expect(() => checkPatch(bad)).toThrow(SoundLibraryError);
    }
  });
});

describe('update', () => {
  it('renames (cleaned), switches and changes the gain in the browser library', async () => {
    const { library } = recordLibrary();
    const { sound } = await library.add(wav(), { name: 'Uno', gain: 1 });
    expect(await library.update(sound.id, { name: ' Fufi‮  bis ' })).toMatchObject({ name: 'Fufi bis', enabled: true });
    expect(await library.update(sound.id, { enabled: false, gain: 2.5 })).toMatchObject({ name: 'Fufi bis', enabled: false, gain: 2.5 });
    expect((await library.list())[0]).toMatchObject({ name: 'Fufi bis', enabled: false, gain: 2.5 });
    // The WAV is untouched.
    expect(await soundId((await library.read(sound.id))!)).toBe(sound.id);
    await expect(library.update(sound.id, { name: '' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(library.update('ffffffffffffffff', { name: 'x' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(library.update('../x', { name: 'x' })).rejects.toMatchObject({ code: 'invalid' });
  });

  it('asks the host with the cleaned patch, and never for a bad one', async () => {
    const calls: { command: string; args: unknown }[] = [];
    let answer: unknown = { id: 'aaaaaaaaaaaaaaaa', name: 'Nuovo', durationMs: 500, gain: 1, addedAt: 1, enabled: false };
    const call: Invoke = async (command, args) => {
      calls.push({ command, args });
      if (typeof answer === 'string') throw answer;
      return answer;
    };
    const library = createTauriLibrary(call);
    expect(await library.update('aaaaaaaaaaaaaaaa', { name: '  Nuovo ', enabled: false })).toMatchObject({ name: 'Nuovo' });
    expect(calls).toEqual([{ command: 'sound_update', args: { id: 'aaaaaaaaaaaaaaaa', patch: { name: 'Nuovo', enabled: false } } }]);
    answer = 'sound:io';
    await expect(library.update('aaaaaaaaaaaaaaaa', { gain: 2 })).rejects.toMatchObject({ code: 'io' });
    const before = calls.length;
    await expect(library.update('aaaaaaaaaaaaaaaa', { name: '\u0000' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(library.update('nope', { gain: 1 })).rejects.toMatchObject({ code: 'invalid' });
    expect(calls).toHaveLength(before);
  });

  it('is announced, so the list and the engine follow', async () => {
    const { library } = recordLibrary();
    setSoundLibraryForTests(library);
    const heard = vi.fn();
    const stop = onSoundsChanged(heard);
    const wrapped: SoundLibrary = await getSoundLibrary();
    const { sound } = await wrapped.add(wav(), { name: 'Uno', gain: 1 });
    await wrapped.update(sound.id, { enabled: false });
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    setSoundLibraryForTests(null);
  });
});

describe('a file longer than 5 s', () => {
  const file = (name: string) => ({ name, size: 100, arrayBuffer: async () => new ArrayBuffer(8) });
  const tone = (seconds: number, rate = SOUND_RATE) => {
    const out = new Float32Array(Math.round(seconds * rate));
    for (let i = 0; i < out.length; i++) out[i] = 0.3 * Math.sin(i * 0.07);
    return out;
  };

  it('is a trim candidate: the sound without its silences, to cut by the user', async () => {
    const samples = tone(7);
    const result = await prepareFile(file('Lungo_miao.wav'), 'Suono', async () => ({ channels: [samples], rate: SOUND_RATE }));
    if (isProcessError(result) || !isTrimCandidate(result)) throw new Error('expected a trim candidate');
    expect(result.name).toBe('Lungo miao');
    expect(result.samples.length).toBeGreaterThan(MAX_SAMPLES);
    expect(Math.abs(result.durationMs - 7000)).toBeLessThanOrEqual(50);
  });

  it('a file the host would not read past 10 MB is "too large"', async () => {
    const big = { name: 'x.wav', size: 0, arrayBuffer: async () => { throw new FileTooLarge(); } };
    expect(await prepareFile(big, 'Suono')).toEqual({ kind: 'tooLarge' });
  });
});

describe('the trim window', () => {
  const total = 7 * SOUND_RATE; // 7 s

  it('is 5 s long and moves between 0 and the end', () => {
    expect(windowMs(total)).toBe(5000);
    expect(maxStartMs(total)).toBe(2000);
    expect(clampStartMs(-50, total)).toBe(0);
    expect(clampStartMs(2500, total)).toBe(2000);
    expect(clampStartMs(Number.NaN, total)).toBe(0);
    expect(clampStartMs(1234.6, total)).toBe(1235);
    expect(endMs(1500, total)).toBe(6500);
    expect(endMs(9999, total)).toBe(7000);
    expect(startSample(1000, total)).toBe(SOUND_RATE);
    expect(startSample(99_999, total)).toBe(total - TRIM_WINDOW_SAMPLES);
  });

  it('moves by keys: tenths, seconds, the ends; other keys are not its own', () => {
    expect(startAfterKey('ArrowRight', 0, total)).toBe(100);
    expect(startAfterKey('ArrowUp', 0, total)).toBe(100);
    expect(startAfterKey('ArrowLeft', 0, total)).toBe(0);
    expect(startAfterKey('ArrowDown', 500, total)).toBe(400);
    expect(startAfterKey('PageUp', 1500, total)).toBe(2000);
    expect(startAfterKey('PageDown', 1500, total)).toBe(500);
    expect(startAfterKey('End', 0, total)).toBe(2000);
    expect(startAfterKey('Home', 1800, total)).toBe(0);
    expect(startAfterKey('Tab', 0, total)).toBeNull();
    expect(startAfterKey('Enter', 0, total)).toBeNull();
  });

  it('centres on the pointer, kept inside the sound', () => {
    expect(startAt(0.5, total)).toBe(1000);
    expect(startAt(0, total)).toBe(0);
    expect(startAt(1, total)).toBe(2000);
    expect(startAt(Number.NaN, total)).toBe(0);
  });

  it('draws peaks per bar', () => {
    const s = new Float32Array(1000);
    s[10] = -0.8;
    s[990] = 0.4;
    const bars = peaks(s, 10);
    expect(bars).toHaveLength(10);
    expect(bars[0]).toBeCloseTo(0.8);
    expect(bars[9]).toBeCloseTo(0.4);
    expect(bars[5]).toBe(0);
    expect(peaks(new Float32Array(0))).toEqual([]);
    // Fewer samples than bars: every bar still reads one sample.
    expect(peaks(new Float32Array([0.5, 0.25]), 4)).toEqual([0.5, 0.5, 0.25, 0.25]);
  });

  it('keeps exactly what is inside the window, cleaned like any file', async () => {
    const samples = new Float32Array(total);
    // Loud only between 3 s and 4 s.
    for (let i = 3 * SOUND_RATE; i < 4 * SOUND_RATE; i++) samples[i] = 0.3 * Math.sin(i * 0.07);
    expect(selection(samples, 1000).length).toBe(TRIM_WINDOW_SAMPLES);
    const candidate = { needsTrim: true as const, samples, durationMs: 7000, name: 'Fufi' };
    const kept = await prepareSelection(candidate, 1000);
    if (isProcessError(kept)) throw new Error(kept.kind);
    expect(kept.name).toBe('Fufi');
    // The silence inside the window is trimmed again: about 1 s plus the pads.
    expect(kept.durationMs).toBeGreaterThan(1000);
    expect(kept.durationMs).toBeLessThan(1100);
    expect(parseWav(kept.wav)).not.toBeNull();
    // A window over nothing but silence holds no sound.
    const silent = { ...candidate, samples: new Float32Array(total) };
    expect(await prepareSelection(silent, 0)).toEqual({ kind: 'tooShort' });
    // The candidate's samples are not touched.
    expect(samples[0]).toBe(0);
  });
});

describe('sound pack', () => {
  const entry = (data: ArrayBuffer, name: unknown = 'Fufi', gain: unknown = 1.5) => ({ name, gain, wav: toBase64(data) });
  const pack = (sounds: unknown[], extra: Record<string, unknown> = {}) => JSON.stringify({ pks: 1, sounds, ...extra });

  it('is named after the day', () => {
    expect(packFileName(new Date(2026, 0, 5))).toBe('pomodoro-paws-suoni-2026-01-05.pks.json');
  });

  it('round-trips: export, parse, the same bytes and ids', async () => {
    const { library } = recordLibrary();
    const a = await library.add(wav(0.5, 1), { name: 'Uno', gain: 1.5 });
    const b = await library.add(wav(0.7, 2), { name: 'Due', gain: 0.5 });
    const { text, count } = await exportPack(library);
    expect(count).toBe(2);
    const json = JSON.parse(text);
    expect(json.pks).toBe(1);
    expect(Object.keys(json.sounds[0]).sort()).toEqual(['gain', 'name', 'wav']);
    const parsed = await parsePack(text, 'Suono');
    if (isPackError(parsed)) throw new Error(parsed.kind);
    expect(parsed.sounds.map((s) => [s.id, s.name, s.gain])).toEqual([[a.sound.id, 'Uno', 1.5], [b.sound.id, 'Due', 0.5]]);
    expect(parsed.discarded).toBe(0);
  });

  it('base64 is strict', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 255]).buffer;
    expect(new Uint8Array(fromBase64(toBase64(bytes))!)).toEqual(new Uint8Array(bytes));
    for (const bad of ['', 'A', 'AAA', 'AA=A', 'AA AA', '!!!!', 'AAAA\n', 5, null, {}]) expect(fromBase64(bad)).toBeNull();
    expect(fromBase64('A'.repeat(MAX_WAV_BASE64 + 4))).toBeNull();
  });

  it('refuses a whole file that is not a pack of this app, before reading its sounds', async () => {
    expect(await parsePack('x'.repeat(MAX_PACK_BYTES + 1), 'Suono')).toEqual({ kind: 'tooLarge' });
    expect(await parsePack('{ not json', 'Suono')).toEqual({ kind: 'notPack' });
    expect(await parsePack('[]', 'Suono')).toEqual({ kind: 'notPack' });
    expect(await parsePack('null', 'Suono')).toEqual({ kind: 'notPack' });
    expect(await parsePack(JSON.stringify({ pks: 2, sounds: [] }), 'Suono')).toEqual({ kind: 'newer' });
    expect(await parsePack(JSON.stringify({ pks: '1', sounds: [] }), 'Suono')).toEqual({ kind: 'notPack' });
    expect(await parsePack(JSON.stringify({ pks: 0, sounds: [] }), 'Suono')).toEqual({ kind: 'notPack' });
    expect(await parsePack(JSON.stringify({ pks: 1.5, sounds: [] }), 'Suono')).toEqual({ kind: 'notPack' });
    expect(await parsePack(JSON.stringify({ pks: 1, sounds: {} }), 'Suono')).toEqual({ kind: 'notPack' });
    expect(await parsePack(pack([]), 'Suono')).toEqual({ kind: 'empty' });
    const many = Array.from({ length: MAX_SOUNDS + 1 }, (_, i) => entry(wav(0.2, i)));
    expect(await parsePack(pack(many), 'Suono')).toEqual({ kind: 'tooMany' });
  });

  it('discards each bad sound and keeps the good ones', async () => {
    const good = wav(0.5, 1);
    const lying = good.slice(0);
    new DataView(lying).setUint32(40, 999_999, true); // the header lies about the data length
    const truncated = good.slice(0, good.byteLength - 2);
    const notWav = new TextEncoder().encode('ID3 an mp3, not our WAV').buffer as ArrayBuffer;
    const tooShort = encodeWav(new Float32Array(100).fill(0.1));
    const stereo = good.slice(0);
    new DataView(stereo).setUint16(22, 2, true);
    const text = pack([
      entry(good, '  Buono‮ ', 99),
      entry(lying),
      entry(truncated),
      entry(notWav),
      entry(tooShort),
      entry(stereo),
      { name: 'x', gain: 1, wav: 'non è base64!' },
      { name: 'x', gain: 1 },
      'una stringa',
      null,
      [1, 2],
    ]);
    const parsed = await parsePack(text, 'Suono');
    if (isPackError(parsed)) throw new Error(parsed.kind);
    expect(parsed.discarded).toBe(10);
    expect(parsed.sounds).toHaveLength(1);
    // Name cleaned, gain clamped, bytes regenerated (and identical: the same hash as the original).
    expect(parsed.sounds[0]).toMatchObject({ name: 'Buono', gain: 4, id: await soundId(good) });
    expect(new Uint8Array(parsed.sounds[0].wav)).toEqual(new Uint8Array(good));
  });

  it('gives a nameless sound the fallback name and a gain that is not a number 1', async () => {
    const parsed = await parsePack(pack([entry(wav(), '   ', 'forte'), entry(wav(0.6), 7, -3)]), 'Suono');
    if (isPackError(parsed)) throw new Error(parsed.kind);
    expect(parsed.sounds.map((s) => [s.name, s.gain])).toEqual([['Suono', 1], ['Suono', 0.1]]);
  });

  it('counts the same sound twice in a pack once, the repeat as already there', async () => {
    const parsed = await parsePack(pack([entry(wav(), 'A'), entry(wav(), 'B'), entry(wav(0.6), 'C')]), 'Suono');
    if (isPackError(parsed)) throw new Error(parsed.kind);
    expect(parsed.sounds.map((s) => s.name)).toEqual(['A', 'C']);
    expect(parsed.repeated).toBe(1);
  });

  it('a WAV over 5 s cannot hide in a pack (its base64 alone is refused)', async () => {
    const long = new ArrayBuffer(WAV_HEADER_BYTES + (MAX_SAMPLES + 2) * 2);
    const parsed = await parsePack(pack([{ name: 'x', gain: 1, wav: toBase64(long) }, entry(wav())]), 'Suono');
    if (isPackError(parsed)) throw new Error(parsed.kind);
    expect(parsed.discarded).toBe(1);
  });

  it('imports by merging: added, already there, discarded, and what the limit left out', async () => {
    const { library } = recordLibrary();
    await library.add(wav(0.5, 1), { name: 'Già mio', gain: 1 });
    for (let i = 0; i < MAX_SOUNDS - 3; i++) await library.add(wav(0.3, 100 + i), { name: `S${i}`, gain: 1 });
    // 18 now: room for 2.
    const text = pack([
      entry(wav(0.5, 1), 'Copia'), // already there
      entry(wav(0.4, 50), 'Nuovo 1'),
      entry(wav(0.4, 51), 'Nuovo 2'),
      entry(wav(0.4, 52), 'Nuovo 3'), // no room
      entry(wav(0.4, 53), 'Nuovo 4'), // no room
      { name: 'rotto', gain: 1, wav: 'AAAA' },
    ]);
    const parsed = (await parsePack(text, 'Suono')) as ParsedPack;
    const report = await importPack(library, parsed);
    expect(report).toEqual({ added: 2, present: 1, discarded: 1, leftOut: 2, failed: null });
    expect(await library.list()).toHaveLength(MAX_SOUNDS);
    expect((await library.list()).find((s) => s.name === 'Copia')).toBeUndefined();
  });

  it('stops and says so when storage fails part way', async () => {
    const { library, store } = recordLibrary();
    const parsed = (await parsePack(pack([entry(wav(0.4, 1), 'A'), entry(wav(0.4, 2), 'B')]), 'Suono')) as ParsedPack;
    store.failNext = new SoundLibraryError('space');
    expect(await importPack(library, parsed)).toEqual({ added: 0, present: 0, discarded: 0, leftOut: 2, failed: 'space' });
  });

  it('encodes what it is given', () => {
    const text = encodePack([{ name: 'a', gain: 1, wav: new Uint8Array([1, 2, 3]).buffer }]);
    expect(JSON.parse(text)).toEqual({ pks: 1, sounds: [{ name: 'a', gain: 1, wav: 'AQID' }] });
  });
});

afterEach(() => setSoundLibraryForTests(null));
