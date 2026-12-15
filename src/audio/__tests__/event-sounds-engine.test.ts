// The sounds of the two events the user can choose for (docs/custom-sounds-plan.md, §12): the start
// of a focus ('bell') and the end of a break (setEndingPhase + 'meow', or 'breakEnd').
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventSounds, SoundPrefs } from '@/types';
import { BELL_WAIT_MAX_SEC, createAudioEngine, EVENT_LOAD_WAIT_MS, type AudioEngine } from '../engine';
import type { MeowSource } from '../meows';
import { MEOW_RECORDING_LEVEL } from '../sounds';
import { asContext, FakeAudioContext, FakeBuffer, type FakeNode } from './fake-audio';

const T0 = 1_700_000_000_000;
const OWN = 'aaaaaaaaaaaaaaaa';
const OWN_OFF = 'bbbbbbbbbbbbbbbb';
const GONE = 'cccccccccccccccc';

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Tagged = FakeBuffer & { tag: string };

/** Decodes a "file" whose bytes are the text of its tag; each take lasts 0.5 s. */
class DecodingContext extends FakeAudioContext {
  decoded: string[] = [];
  async decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    const tag = new TextDecoder().decode(data);
    this.decoded.push(tag);
    // meow-06 is a long take (2 s); the others 0.5 s.
    return Object.assign(new FakeBuffer(1, tag === 'b/5.mp3' ? 16000 : 4000, this.sampleRate), { tag });
  }
}

const file = (tag: string): ArrayBuffer => new TextEncoder().encode(tag).buffer as ArrayBuffer;
/** meow-01 is 'b/0.mp3', meow-02 'b/1.mp3'… */
const URLS = Array.from({ length: 15 }, (_, i) => `b/${i}.mp3`);

async function flush(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function prefs(eventSounds: Partial<EventSounds> = {}, patch: Partial<SoundPrefs> = {}): SoundPrefs {
  return {
    enabled: true, master: 0.7, bell: true, meow: true, tick: false,
    ambient: { rain: 0, cafe: 0, lofi: 0 }, lofiTrack: 'random', meowSet: { source: 'all', bundledOff: [] },
    eventSounds: { start: 'bell', breakEnd: 'meow', ...eventSounds },
    ...patch,
  };
}

let fake: DecodingContext;
let engine: AudioEngine;
let loadSound: ReturnType<typeof vi.fn<(url: string) => Promise<ArrayBuffer>>>;
let ownMeows: ReturnType<typeof vi.fn<() => Promise<MeowSource[]>>>;
/** Own sounds in the library (the second one is switched off in the random pick). */
let library: MeowSource[];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  fake = new DecodingContext();
  loadSound = vi.fn(async (url: string) => file(url));
  library = [
    { key: OWN, gain: 2, load: async () => file(OWN) },
    { key: OWN_OFF, gain: 0.5, enabled: false, load: async () => file(OWN_OFF) },
  ];
  ownMeows = vi.fn(async () => library);
  engine = createAudioEngine({
    createContext: () => asContext(fake),
    rand: seeded(7),
    now: () => Date.now(),
    meowUrls: URLS,
    loadSound,
    ownMeows,
    onOwnMeowsChanged: () => () => {},
  });
  await engine.unlock();
});

afterEach(() => {
  engine.stopAll();
  vi.useRealTimers();
});

const recordings = (mark: number): FakeNode[] => fake.since(mark, 'bufferSource').filter((n) => !n.loop);
const tagOf = (node: FakeNode): string => (node.buffer as unknown as Tagged).tag;
const hasSaw = (mark: number): boolean => fake.since(mark, 'oscillator').some((n) => n.type === 'sawtooth');
const sines = (mark: number): FakeNode[] => fake.since(mark, 'oscillator').filter((n) => n.type === 'sine');
/** Plays something and says what it was: the synthesized meow, a recording, or the bell alone. */
function heard(play: () => void): 'nothing' | 'bell' | 'synth meow' | 'recording' {
  const mark = fake.nodes.length;
  play();
  if (recordings(mark).length) return 'recording';
  if (hasSaw(mark)) return 'synth meow';
  return sines(mark).length ? 'bell' : 'nothing';
}

describe('today\'s behaviour is the default', () => {
  it('start: the bell; end of a break: the same as the end of a focus', () => {
    engine.applyPrefs(prefs());
    expect(heard(() => engine.play('bell'))).toBe('bell');
    expect(heard(() => engine.play('meow'))).toBe('synth meow');
    const mark = fake.nodes.length;
    engine.play('meow');
    const focusEnd = fake.since(mark).length;
    for (const phase of ['short_break', 'long_break'] as const) {
      const before = fake.nodes.length;
      engine.setEndingPhase(phase);
      engine.play('meow');
      expect(hasSaw(before), phase).toBe(true);
      expect(fake.since(before).length, phase).toBe(focusEnd);
    }
  });
});

describe('the start of a focus', () => {
  it('"a random meow" plays a meow and its chime, gated by the bell switch and not by the meow switch', () => {
    engine.applyPrefs(prefs({ start: 'meow' }, { meow: false }));
    expect(heard(() => engine.play('bell'))).toBe('synth meow');
    engine.applyPrefs(prefs({ start: 'meow' }, { bell: false, meow: true }));
    expect(heard(() => engine.play('bell'))).toBe('nothing');
  });

  it('is silent with the master switch off, and Prova plays the choice whatever the switches say', () => {
    engine.applyPrefs(prefs({ start: 'meow' }, { enabled: false, bell: false, meow: false }));
    expect(heard(() => engine.play('bell'))).toBe('nothing');
    expect(heard(() => engine.play('bell', true))).toBe('synth meow');
    engine.applyPrefs(prefs({ start: 'bell' }, { enabled: false, bell: false }));
    expect(heard(() => engine.play('bell', true))).toBe('bell');
  });
});

describe('the end of a break', () => {
  it('"the bell" and "no sound" are gated by the meow switch; a long break is the same', () => {
    for (const phase of ['short_break', 'long_break'] as const) {
      engine.applyPrefs(prefs({ breakEnd: 'bell' }));
      engine.setEndingPhase(phase);
      expect(heard(() => engine.play('meow')), phase).toBe('bell');
      engine.applyPrefs(prefs({ breakEnd: 'bell' }, { meow: false }));
      engine.setEndingPhase(phase);
      expect(heard(() => engine.play('meow')), phase).toBe('nothing');
      engine.applyPrefs(prefs({ breakEnd: 'none' }));
      engine.setEndingPhase(phase);
      expect(heard(() => engine.play('meow')), phase).toBe('nothing');
    }
  });

  it('does not change the end of a focus', () => {
    engine.applyPrefs(prefs({ breakEnd: 'none' }));
    expect(heard(() => engine.play('meow'))).toBe('synth meow');
    engine.setEndingPhase('focus');
    expect(heard(() => engine.play('meow'))).toBe('synth meow');
  });

  it('play(\'breakEnd\') is the same event', () => {
    engine.applyPrefs(prefs({ breakEnd: 'bell' }));
    expect(heard(() => engine.play('breakEnd'))).toBe('bell');
    engine.applyPrefs(prefs({ breakEnd: 'bell' }, { meow: false }));
    expect(heard(() => engine.play('breakEnd'))).toBe('nothing');
    expect(heard(() => engine.play('breakEnd', true))).toBe('bell');
  });

  it('marks one call only: the next end is a focus end again', () => {
    engine.applyPrefs(prefs({ breakEnd: 'none' }));
    engine.setEndingPhase('short_break');
    expect(heard(() => engine.play('meow'))).toBe('nothing');
    expect(heard(() => engine.play('meow'))).toBe('synth meow');
  });

  it('the mark is spent even when the call is gated off, or there is no context yet', async () => {
    engine.applyPrefs(prefs({ breakEnd: 'none' }, { meow: false }));
    engine.setEndingPhase('short_break');
    engine.play('meow');
    engine.applyPrefs(prefs({ breakEnd: 'none' }));
    expect(heard(() => engine.play('meow'))).toBe('synth meow');

    const early = createAudioEngine({ createContext: () => asContext(fake), meowUrls: [], ownMeows: async () => [] });
    early.applyPrefs(prefs({ breakEnd: 'none' }));
    early.setEndingPhase('long_break');
    early.play('meow');
    await early.unlock();
    expect(heard(() => early.play('meow'))).toBe('synth meow');
    early.stopAll();
  });

  it('a forced meow (Prova of the meow row) ignores the mark and spends it', () => {
    engine.applyPrefs(prefs({ breakEnd: 'none' }));
    engine.setEndingPhase('short_break');
    expect(heard(() => engine.play('meow', true))).toBe('synth meow');
    expect(heard(() => engine.play('meow'))).toBe('synth meow');
  });

  it('stopAll forgets the mark', () => {
    engine.applyPrefs(prefs({ breakEnd: 'none' }));
    engine.setEndingPhase('long_break');
    engine.stopAll();
    expect(heard(() => engine.play('meow'))).toBe('synth meow');
  });
});

describe('a chosen recording', () => {
  async function session(): Promise<void> {
    engine.setTickTarget(Date.now() + 25 * 60_000);
    await flush();
  }

  it('a bundled meow plays at the start, then the chime', async () => {
    engine.applyPrefs(prefs({ start: 'bundled:meow-02' }));
    await session();
    const mark = fake.nodes.length;
    engine.play('bell');
    const [source] = recordings(mark);
    expect(tagOf(source)).toBe('b/1.mp3');
    expect((source.outputs[0] as FakeNode).gain.value).toBeCloseTo(MEOW_RECORDING_LEVEL);
    // The chime follows the recording (0.5 s long).
    const chime = sines(mark).filter((n) => n.startedAt! > source.startedAt! + 0.5);
    expect(chime.length).toBeGreaterThanOrEqual(2);
  });

  it('one of the user\'s own plays at its own gain, even switched off in the random pick', async () => {
    engine.applyPrefs(prefs({ start: `own:${OWN}`, breakEnd: `own:${OWN_OFF}` }));
    await session();
    expect(fake.decoded).toContain(OWN_OFF);
    let mark = fake.nodes.length;
    engine.play('bell');
    expect(tagOf(recordings(mark)[0])).toBe(OWN);
    expect((recordings(mark)[0].outputs[0] as FakeNode).gain.value).toBeCloseTo(MEOW_RECORDING_LEVEL * 2);
    mark = fake.nodes.length;
    engine.setEndingPhase('short_break');
    engine.play('meow');
    expect(tagOf(recordings(mark)[0])).toBe(OWN_OFF);
    expect((recordings(mark)[0].outputs[0] as FakeNode).gain.value).toBeCloseTo(MEOW_RECORDING_LEVEL * 0.5);
  });

  it('a start recording waits for a chime that is still ringing, but a preview does not', async () => {
    engine.applyPrefs(prefs({ start: 'bundled:meow-01' }));
    await session();
    engine.play('bell', true); // a first recording and chime: rings until ~1.3 s
    const mark = fake.nodes.length;
    engine.play('bell');
    const [second] = recordings(mark);
    expect(second.startedAt!).toBeGreaterThan(1);
    expect(second.startedAt!).toBeLessThanOrEqual(BELL_WAIT_MAX_SEC + 0.1);
    const forced = fake.nodes.length;
    engine.play('bell', true);
    expect(recordings(forced)[0].startedAt!).toBeCloseTo(0.02, 5);
  });

  it('Prova plays the choice with every switch off', async () => {
    engine.applyPrefs(prefs({ start: 'bundled:meow-03', breakEnd: 'bundled:meow-04' }, { enabled: false, bell: false, meow: false }));
    for (const [id, tag] of [['bell', 'b/2.mp3'], ['breakEnd', 'b/3.mp3']] as const) {
      const mark = fake.nodes.length;
      engine.play(id, true);
      await flush();
      expect(recordings(mark).map(tagOf), id).toEqual([tag]);
    }
  });
});

describe('loading stays lazy', () => {
  it('fetches nothing before a session runs, whatever is chosen', async () => {
    engine.applyPrefs(prefs({ start: 'bundled:meow-03', breakEnd: `own:${OWN}` }));
    await flush();
    expect(loadSound).not.toHaveBeenCalled();
    expect(ownMeows).not.toHaveBeenCalled();
  });

  it('with the meow switch off, only the chosen start sound is fetched, not the pool', async () => {
    engine.applyPrefs(prefs({ start: 'bundled:meow-03' }, { meow: false }));
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    expect(loadSound.mock.calls.map(([url]) => url)).toEqual(['b/2.mp3']);
    expect(fake.decoded).toEqual(['b/2.mp3']);
  });

  it('loads the chosen sounds of both events, and only those of the switches that are on', async () => {
    engine.applyPrefs(prefs({ start: 'bundled:meow-03', breakEnd: `own:${OWN_OFF}` }, { bell: true, meow: true }));
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    expect(fake.decoded).toContain('b/2.mp3');
    expect(fake.decoded).toContain(OWN_OFF);

    const other = new DecodingContext();
    const load = vi.fn(async (url: string) => file(url));
    const e2 = createAudioEngine({ createContext: () => asContext(other), meowUrls: URLS, loadSound: load, ownMeows, onOwnMeowsChanged: () => () => {} });
    await e2.unlock();
    e2.applyPrefs(prefs({ start: 'bundled:meow-03', breakEnd: 'bundled:meow-04' }, { bell: false, meow: false }));
    e2.setTickTarget(Date.now() + 60_000);
    await flush();
    expect(load).not.toHaveBeenCalled();
    e2.stopAll();
  });

  it('loads nothing with the master switch off', async () => {
    engine.applyPrefs(prefs({ start: 'bundled:meow-03' }, { enabled: false }));
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    expect(loadSound).not.toHaveBeenCalled();
  });

  it('"a random meow" at the start brings the pool even with the meow switch off', async () => {
    engine.applyPrefs(prefs({ start: 'meow' }, { meow: false }));
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    expect(loadSound).toHaveBeenCalledTimes(URLS.length);
    // …and not when the bell switch is off too.
    loadSound.mockClear();
    engine.applyPrefs(prefs({ start: 'meow' }, { meow: false, bell: false }));
    await flush();
    expect(loadSound).not.toHaveBeenCalled();
  });

  it('asks again for the list only when the choice is a user sound', async () => {
    engine.applyPrefs(prefs({ start: 'bundled:meow-03' }, { meow: false }));
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    // The bank is made for the bundled one, and reads the list once, as it always did.
    expect(ownMeows.mock.calls.length).toBeLessThanOrEqual(1);
  });
});

describe('a recording that is not decoded when its event comes', () => {
  function slowDeferred(): { resolve: () => void } {
    let resolve!: () => void;
    const gate = new Promise<void>((r) => { resolve = r; });
    loadSound.mockImplementation(async (url) => { await gate; return file(url); });
    return { resolve };
  }

  it('plays when it arrives within the wait', async () => {
    const slow = slowDeferred();
    engine.applyPrefs(prefs({ start: 'bundled:meow-05' }));
    const mark = fake.nodes.length;
    engine.play('bell');
    expect(fake.since(mark)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(EVENT_LOAD_WAIT_MS - 100);
    slow.resolve();
    await flush();
    expect(recordings(mark).map(tagOf)).toEqual(['b/4.mp3']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(recordings(mark)).toHaveLength(1);
  });

  it('is replaced by the default at the deadline, and never plays late', async () => {
    const slow = slowDeferred();
    engine.applyPrefs(prefs({ start: 'bundled:meow-05' }));
    const mark = fake.nodes.length;
    engine.play('bell');
    await vi.advanceTimersByTimeAsync(EVENT_LOAD_WAIT_MS);
    expect(recordings(mark)).toHaveLength(0);
    expect(sines(mark).length).toBeGreaterThan(0); // the bell
    slow.resolve();
    await flush();
    expect(recordings(mark)).toHaveLength(0);
    // It stays decoded for the next time.
    const next = fake.nodes.length;
    engine.play('bell');
    expect(recordings(next).map(tagOf)).toEqual(['b/4.mp3']);
  });

  it('a break-end sound that comes late lets the start after it wait as long as it would have', async () => {
    const slow = slowDeferred();
    engine.applyPrefs(prefs({ breakEnd: 'bundled:meow-06' }));
    const mark = fake.nodes.length;
    engine.setEndingPhase('short_break');
    engine.play('meow');
    await vi.advanceTimersByTimeAsync(1400);
    fake.currentTime = 1.4;
    slow.resolve();
    await flush();
    const [late] = recordings(mark);
    expect(tagOf(late)).toBe('b/5.mp3');
    expect(late.startedAt!).toBeCloseTo(1.42, 5);
    // The focus that starts by itself rings 1.6 s after the break ended: 2 s + the chime are still
    // sounding, more than BELL_WAIT_MAX_SEC, but only because the sound itself came late.
    fake.currentTime = 1.6;
    const bellMark = fake.nodes.length;
    engine.play('bell');
    const bell = sines(bellMark);
    expect(bell.length).toBeGreaterThan(0);
    expect(Math.min(...bell.map((n) => n.startedAt!))).toBeGreaterThan(late.startedAt! + 2);
  });

  it('the default of a break is a meow', async () => {
    slowDeferred();
    engine.applyPrefs(prefs({ breakEnd: 'bundled:meow-05' }));
    const mark = fake.nodes.length;
    engine.setEndingPhase('short_break');
    engine.play('meow');
    await vi.advanceTimersByTimeAsync(EVENT_LOAD_WAIT_MS);
    expect(hasSaw(mark)).toBe(true);
  });

  it('a user sound that is not in the library plays the default, and the list is read twice at most', async () => {
    engine.applyPrefs(prefs({ start: `own:${GONE}`, breakEnd: `own:${GONE}` }));
    let mark = fake.nodes.length;
    engine.play('bell');
    await flush();
    expect(recordings(mark)).toHaveLength(0);
    expect(hasSaw(mark)).toBe(false);
    expect(sines(mark).length).toBeGreaterThan(0); // the bell
    expect(ownMeows.mock.calls.length).toBeLessThanOrEqual(2);
    mark = fake.nodes.length;
    engine.setEndingPhase('short_break');
    engine.play('meow');
    await flush();
    expect(hasSaw(mark)).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    // Each play that cannot find it reads the list again, never in a loop.
    expect(ownMeows.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('a file that cannot be decoded plays the default', async () => {
    fake.decodeAudioData = async () => { throw new Error('EncodingError'); };
    engine.applyPrefs(prefs({ start: 'bundled:meow-01' }));
    const mark = fake.nodes.length;
    engine.play('bell');
    await flush();
    expect(recordings(mark)).toHaveLength(0);
    expect(sines(mark).length).toBeGreaterThan(0);
  });

  it('stopAll while it loads: nothing plays afterwards', async () => {
    const slow = slowDeferred();
    engine.applyPrefs(prefs({ start: 'bundled:meow-05' }));
    const mark = fake.nodes.length;
    engine.play('bell');
    engine.stopAll();
    slow.resolve();
    await flush();
    await vi.advanceTimersByTimeAsync(EVENT_LOAD_WAIT_MS * 2);
    expect(fake.since(mark, 'oscillator')).toHaveLength(0);
    expect(recordings(mark)).toHaveLength(0);
  });

  it('a stopped context plays nothing', async () => {
    const slow = slowDeferred();
    engine.applyPrefs(prefs({ start: 'bundled:meow-05' }));
    const mark = fake.nodes.length;
    engine.play('bell');
    fake.state = 'closed';
    slow.resolve();
    await flush();
    await vi.advanceTimersByTimeAsync(EVENT_LOAD_WAIT_MS * 2);
    expect(fake.since(mark)).toHaveLength(0);
  });
});
