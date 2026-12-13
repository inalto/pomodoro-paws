// The sound library: the browser one (its logic over an in-memory record store; the real
// IndexedDB is exercised by e2e/custom-sounds.spec.ts), the app one (over a fake invoke), and the
// announcements other tabs listen to.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkNewSound, getSoundLibrary, isValidName, onSoundsChanged, ownMeowSources, setSoundLibraryForTests,
  SoundLibraryError, type SoundLibrary,
} from '../library';
import { createRecordLibrary, memoryRecordStore, storageError } from '../library-idb';
import { createTauriLibrary, META_HEADER, type Invoke } from '../library-tauri';
import { encodeWav, MAX_SAMPLES, MAX_SOUNDS, MIN_SAMPLES, SOUND_RATE, soundId } from '../process';

function wav(seconds = 0.5, seed = 1): ArrayBuffer {
  const n = Math.round(seconds * SOUND_RATE);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = 0.3 * Math.sin(i * (0.05 + seed * 0.001));
  return encodeWav(s);
}

describe('checks before storing', () => {
  it('accepts only the cleaned WAV, a clean name and a gain in range', () => {
    expect(checkNewSound(wav(1.2), { name: 'Fufi', gain: 1 })).toBe(1200);
    const fails = (data: ArrayBuffer, name: string, gain: number) => {
      try {
        checkNewSound(data, { name, gain });
        return null;
      } catch (error) {
        return (error as SoundLibraryError).code;
      }
    };
    expect(fails(new ArrayBuffer(100), 'a', 1)).toBe('invalid');
    expect(fails(wav(0.1), 'a', 1)).toBe('invalid');
    // The same sample bounds as the host (sounds.rs): 3600 to 120000, not rounded milliseconds.
    const samples = (n: number) => encodeWav(new Float32Array(n).fill(0.1));
    expect(fails(samples(MIN_SAMPLES), 'a', 1)).toBeNull();
    expect(fails(samples(MIN_SAMPLES - 10), 'a', 1)).toBe('invalid');
    expect(fails(samples(MAX_SAMPLES), 'a', 1)).toBeNull();
    expect(fails(wav(), '', 1)).toBe('invalid');
    expect(fails(wav(), ' a', 1)).toBe('invalid');
    expect(fails(wav(), 'a'.repeat(41), 1)).toBe('invalid');
    expect(fails(wav(), 'a\u0000', 1)).toBe('invalid');
    expect(fails(wav(), 'a', 5)).toBe('invalid');
    expect(fails(wav(), 'a', Number.NaN)).toBe('invalid');
    expect(isValidName('é'.repeat(40))).toBe(true);
  });
});

describe('browser library (record store)', () => {
  function make() {
    const store = memoryRecordStore();
    const persist = vi.fn(async () => true);
    let clock = 1000;
    const library = createRecordLibrary(store, { now: () => clock++, persist });
    return { store, persist, library };
  }

  it('adds, lists oldest first, reads back, removes', async () => {
    const { library, persist } = make();
    const a = wav(0.5, 1);
    const b = wav(0.7, 2);
    const first = await library.add(a, { name: 'Uno', gain: 1.5 });
    await library.add(b, { name: 'Due', gain: 1 });
    expect(first).toEqual({
      sound: { id: await soundId(a), name: 'Uno', durationMs: 500, gain: 1.5, addedAt: 1000, enabled: true },
      duplicate: false,
    });
    expect((await library.list()).map((s) => s.name)).toEqual(['Uno', 'Due']);
    expect(new Uint8Array((await library.read(first.sound.id))!)).toEqual(new Uint8Array(a));
    await library.remove(first.sound.id);
    expect((await library.list()).map((s) => s.name)).toEqual(['Due']);
    expect(await library.read(first.sound.id)).toBeNull();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('says when the sound is already there, and keeps the first name', async () => {
    const { library } = make();
    await library.add(wav(), { name: 'Uno', gain: 1 });
    const again = await library.add(wav(), { name: 'Altro', gain: 2 });
    expect(again.duplicate).toBe(true);
    expect(again.sound.name).toBe('Uno');
    expect(await library.list()).toHaveLength(1);
  });

  it('stops at 20', async () => {
    const { library } = make();
    for (let i = 0; i < MAX_SOUNDS; i++) await library.add(wav(0.2 + i * 0.01), { name: `s${i}`, gain: 1 });
    await expect(library.add(wav(1), { name: 'x', gain: 1 })).rejects.toMatchObject({ code: 'limit' });
  });

  it('refuses what is not its format, and ignores ids that are not ids', async () => {
    const { library, store } = make();
    await expect(library.add(new ArrayBuffer(64), { name: 'x', gain: 1 })).rejects.toMatchObject({ code: 'invalid' });
    expect(store.records.size).toBe(0);
    expect(await library.read('../../x')).toBeNull();
    await library.remove('../../x');
  });

  it('reports a full disk as "space"', async () => {
    const { library, store } = make();
    store.failNext = storageError(Object.assign(new Error('full'), { name: 'QuotaExceededError' }));
    await expect(library.add(wav(), { name: 'x', gain: 1 })).rejects.toMatchObject({ code: 'space' });
    expect(storageError(new Error('other')).code).toBe('io');
  });
});

describe('app library (Tauri)', () => {
  function fakeHost() {
    const calls: { command: string; args: unknown; options?: { headers: Record<string, string> } }[] = [];
    let answer: (command: string) => unknown = () => null;
    const call: Invoke = async (command, args, options) => {
      calls.push({ command, args, options });
      const value = answer(command);
      if (value instanceof Error || typeof value === 'string') throw value;
      return value;
    };
    return { calls, call, answer: (f: (command: string) => unknown) => { answer = f; } };
  }

  it('sends the WAV as raw bytes with the name and gain in a header', async () => {
    const host = fakeHost();
    const sound = { id: 'aaaaaaaaaaaaaaaa', name: 'Città', durationMs: 500, gain: 1.2, addedAt: 1, enabled: true };
    host.answer(() => ({ sound, duplicate: false }));
    const library = createTauriLibrary(host.call);
    const data = wav();
    expect(await library.add(data, { name: 'Città', gain: 1.2 })).toEqual({ sound, duplicate: false });
    const { command, args, options } = host.calls[0];
    expect(command).toBe('sound_add');
    expect(args).toBeInstanceOf(Uint8Array);
    expect((args as Uint8Array).byteLength).toBe(data.byteLength);
    const header = options!.headers[META_HEADER];
    expect(header).toMatch(/^[\x20-\x7e]+$/);
    expect(JSON.parse(decodeURIComponent(header))).toEqual({ name: 'Città', gain: 1.2 });
  });

  it('maps the host errors and reads raw bytes back', async () => {
    const host = fakeHost();
    const library = createTauriLibrary(host.call);
    host.answer((command) => (command === 'sound_add' ? 'sound:limit' : command === 'sound_list' ? 'sound:unavailable' : 'sound:missing'));
    await expect(library.add(wav(), { name: 'x', gain: 1 })).rejects.toMatchObject({ code: 'limit' });
    await expect(library.list()).rejects.toMatchObject({ code: 'unavailable' });
    expect(await library.read('aaaaaaaaaaaaaaaa')).toBeNull();
    host.answer(() => 'sound:space');
    await expect(library.add(wav(), { name: 'x', gain: 1 })).rejects.toMatchObject({ code: 'space' });
    host.answer(() => new Uint8Array([1, 2, 3]).buffer);
    expect(new Uint8Array((await library.read('aaaaaaaaaaaaaaaa'))!)).toEqual(new Uint8Array([1, 2, 3]));
    // Never sent: not an id, not the format.
    const before = host.calls.length;
    expect(await library.read('../x')).toBeNull();
    await library.remove('C:\\x');
    await expect(library.add(new ArrayBuffer(10), { name: 'x', gain: 1 })).rejects.toMatchObject({ code: 'invalid' });
    expect(host.calls.length).toBe(before);
    // An answer that is not one of the host's codes is an I/O failure, not "unavailable".
    host.answer(() => new Error('IPC custom protocol failed'));
    await expect(library.list()).rejects.toMatchObject({ code: 'io' });
  });
});

describe('the library of this window', () => {
  afterEach(() => setSoundLibraryForTests(null));

  it('announces adds and removals, not duplicates', async () => {
    setSoundLibraryForTests(createRecordLibrary(memoryRecordStore(), { persist: async () => true }));
    const heard = vi.fn();
    const stop = onSoundsChanged(heard);
    const library: SoundLibrary = await getSoundLibrary();
    const { sound } = await library.add(wav(), { name: 'Uno', gain: 1 });
    await library.add(wav(), { name: 'Uno', gain: 1 });
    expect(heard).toHaveBeenCalledTimes(1);
    await library.remove(sound.id);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
  });

  it('gives the engine the playable sounds, or none when there is no library', async () => {
    setSoundLibraryForTests(createRecordLibrary(memoryRecordStore(), { persist: async () => true }));
    const library = await getSoundLibrary();
    const { sound } = await library.add(wav(), { name: 'Uno', gain: 2 });
    const sources = await ownMeowSources();
    expect(sources.map((s) => [s.key, s.gain])).toEqual([[sound.id, 2]]);
    expect(await sources[0].load()).toBeInstanceOf(ArrayBuffer);

    setSoundLibraryForTests({
      list: async () => { throw new SoundLibraryError('unavailable'); },
      read: async () => null, add: async () => { throw new Error(); }, update: async () => { throw new Error(); }, remove: async () => {},
    });
    expect(await ownMeowSources()).toEqual([]);
  });

  it('in this test environment (no IndexedDB) the browser library is "unavailable"', async () => {
    const library = await getSoundLibrary();
    await expect(library.list()).rejects.toMatchObject({ code: 'unavailable' });
  });
});
