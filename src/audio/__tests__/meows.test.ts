// The recorded meows: the random pick, lazy loading, and the synthesized fallback inside the engine.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundPrefs } from '@/types';
import { BELL_WAIT_MAX_SEC, createAudioEngine, type AudioEngine } from '../engine';
import { createMeowBank, MEOW_RETRY_MS, MEOW_URLS, pickIndex } from '../meows';
import { MEOW_RECORDING_LEVEL } from '../sounds';
import { volumeCurve } from '../util';
import { asContext, FakeAudioContext, FakeBuffer, type FakeNode } from './fake-audio';

const T0 = 1_700_000_000_000;

/** Small seeded generator (mulberry32), so "random" tests are repeatable. */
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

type TaggedBuffer = FakeBuffer & { id: number };

/** A fake context that can decode: the "file" is one byte, the index of the meow. */
class DecodingContext extends FakeAudioContext {
  failDecode = false;
  decoded = 0;
  /** Length of every decoded take. */
  takeSec = 0.5;
  async decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    if (this.failDecode) throw new Error('EncodingError');
    this.decoded++;
    const id = new Uint8Array(data)[0];
    return Object.assign(new FakeBuffer(1, Math.round(this.takeSec * this.sampleRate), this.sampleRate), { id });
  }
}

const URLS = ['m/1.mp3', 'm/2.mp3', 'm/3.mp3', 'm/4.mp3'];
const fileOf = (url: string): ArrayBuffer => Uint8Array.of(URLS.indexOf(url)).buffer;

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function prefs(patch: Partial<SoundPrefs> = {}): SoundPrefs {
  return {
    enabled: true, master: 0.7, bell: true, meow: true, tick: false,
    ambient: { rain: 0, cafe: 0, lofi: 0 }, lofiTrack: 'random', meowSet: { source: 'all', bundledOff: [] },
    eventSounds: { start: 'bell', breakEnd: 'meow' },
    ...patch,
  };
}

describe('pickIndex', () => {
  it('never picks the same item twice in a row when there is a choice', () => {
    const rand = seeded(1);
    let last = -1;
    for (let i = 0; i < 2000; i++) {
      const next = pickIndex(15, last, rand);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(15);
      expect(next).not.toBe(last);
      last = next;
    }
  });

  it('is uniform over many draws', () => {
    const rand = seeded(42);
    const counts = new Array(15).fill(0);
    let last = -1;
    const draws = 30_000;
    for (let i = 0; i < draws; i++) {
      last = pickIndex(15, last, rand);
      counts[last]++;
    }
    const expected = draws / 15;
    for (const count of counts) expect(Math.abs(count - expected) / expected).toBeLessThan(0.08);
  });

  it('with one item picks it every time, with none picks nothing', () => {
    expect(pickIndex(1, 0, () => 0.99)).toBe(0);
    expect(pickIndex(1, -1, () => 0)).toBe(0);
    expect(pickIndex(0, -1, () => 0.5)).toBe(-1);
  });

  it('stays in range at the edges of the generator', () => {
    expect(pickIndex(3, -1, () => 0.9999999)).toBe(2);
    expect(pickIndex(3, 2, () => 0.9999999)).toBe(1);
    expect(pickIndex(3, 0, () => 0)).toBe(1);
  });
});

describe('bundled meows', () => {
  it('ships the 15 meows cut from the recording, as separate files', () => {
    expect(MEOW_URLS).toHaveLength(15);
    for (const url of MEOW_URLS) expect(url).toMatch(/meow-\d{2}[^/]*\.mp3$/);
  });
});

describe('meow bank', () => {
  it('loads every file once, lazily, and hands out decoded buffers', async () => {
    const ctx = new DecodingContext();
    const load = vi.fn(async (url: string) => fileOf(url));
    const bank = createMeowBank(URLS, load, seeded(3), () => T0);
    expect(load).not.toHaveBeenCalled();
    expect(bank.next()).toBeNull();
    bank.prepare(asContext(ctx));
    bank.prepare(asContext(ctx));
    await flush();
    expect(load).toHaveBeenCalledTimes(URLS.length);
    expect(bank.ready).toBe(URLS.length);
    expect((bank.next() as unknown as TaggedBuffer).id).toBeGreaterThanOrEqual(0);
  });

  it('keeps failed files out, and tries them again only after a while', async () => {
    const ctx = new DecodingContext();
    let now = T0;
    let offline = true;
    const load = vi.fn(async (url: string) => {
      if (offline) throw new TypeError('Failed to fetch');
      return fileOf(url);
    });
    const bank = createMeowBank(URLS, load, seeded(4), () => now);
    bank.prepare(asContext(ctx));
    await flush();
    expect(bank.ready).toBe(0);
    expect(bank.next()).toBeNull();
    offline = false;
    bank.prepare(asContext(ctx));
    await flush();
    expect(load).toHaveBeenCalledTimes(URLS.length);
    now += MEOW_RETRY_MS;
    bank.prepare(asContext(ctx));
    await flush();
    expect(bank.ready).toBe(URLS.length);
  });

  it('does nothing on a context that cannot decode', () => {
    const load = vi.fn(async (url: string) => fileOf(url));
    const bank = createMeowBank(URLS, load, seeded(5), () => T0);
    bank.prepare(asContext(new FakeAudioContext()));
    expect(load).not.toHaveBeenCalled();
  });
});

describe('engine: recorded meow', () => {
  let fake: DecodingContext;
  let engine: AudioEngine;
  let load: ReturnType<typeof vi.fn<(url: string) => Promise<ArrayBuffer>>>;

  function make(rand = seeded(7)): void {
    engine = createAudioEngine({
      createContext: () => asContext(fake),
      rand,
      now: () => Date.now(),
      meowUrls: URLS,
      loadSound: load,
    });
  }

  /** The buffer sources a meow started after `mark` (the recorded take), with their meow index. */
  function playedTakes(mark: number): { node: FakeNode; id: number }[] {
    return fake.since(mark, 'bufferSource').map((node) => ({ node, id: (node.buffer as TaggedBuffer).id }));
  }

  /** What the owner tab of the sound does while a session runs: give the engine a countdown. */
  function sessionRunning(): void {
    engine.setTickTarget(Date.now() + 25 * 60_000);
  }

  function masterGain(): FakeNode {
    const limiter = fake.of('compressor')[0];
    return fake.of('gain').find((n) => n.outputs.includes(limiter))!;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    fake = new DecodingContext();
    load = vi.fn(async (url: string) => fileOf(url));
  });

  afterEach(() => {
    engine.stopAll();
    vi.useRealTimers();
  });

  it('loads the takes once this tab has a session to end, and plays one through the master volume, then the chime', async () => {
    make();
    engine.applyPrefs(prefs({ master: 0.6 }));
    expect(load).not.toHaveBeenCalled();
    await engine.unlock();
    await flush();
    expect(load).not.toHaveBeenCalled();
    sessionRunning();
    await flush();
    expect(load).toHaveBeenCalledTimes(URLS.length);

    const mark = fake.nodes.length;
    engine.play('meow');
    const takes = playedTakes(mark);
    expect(takes).toHaveLength(1);
    const [{ node }] = takes;
    expect(node.reaches(masterGain())).toBe(true);
    expect(node.reaches(fake.destination)).toBe(true);
    expect(masterGain().gain.value).toBeCloseTo(volumeCurve(0.6));
    const level = fake.since(mark, 'gain').find((g) => node.outputs.includes(g))!;
    expect(level.gain.value).toBe(MEOW_RECORDING_LEVEL);
    // No synthesized voice when a take plays.
    expect(fake.since(mark, 'oscillator').some((n) => n.type === 'sawtooth')).toBe(false);
    const chime = fake.since(mark, 'oscillator');
    expect(chime.length).toBeGreaterThanOrEqual(2);
    for (const osc of chime) expect(osc.startedAt!).toBeGreaterThan(node.startedAt! + 0.5);
  });

  it('a tab that only got a gesture (no countdown: not the owner, or no session) fetches nothing', async () => {
    make();
    engine.applyPrefs(prefs());
    await engine.unlock();
    await engine.unlock();
    engine.setTickTarget(null);
    engine.applyPrefs(prefs({ master: 0.4 }));
    await flush();
    expect(load).not.toHaveBeenCalled();
    // A countdown set before the first gesture: the takes load as soon as there is a context.
    const early = new DecodingContext();
    const other = createAudioEngine({ createContext: () => asContext(early), meowUrls: URLS, loadSound: load });
    other.applyPrefs(prefs());
    other.setTickTarget(Date.now() + 60_000);
    await flush();
    expect(load).not.toHaveBeenCalled();
    await other.unlock();
    await flush();
    expect(load).toHaveBeenCalledTimes(URLS.length);
    other.stopAll();
  });

  it('never plays the same take twice in a row, and uses all of them', async () => {
    make(seeded(11));
    engine.applyPrefs(prefs());
    await engine.unlock();
    sessionRunning();
    await flush();
    const seen = new Set<number>();
    let last = -1;
    for (let i = 0; i < 200; i++) {
      const mark = fake.nodes.length;
      engine.play('meow');
      const [take] = playedTakes(mark);
      expect(take.id).not.toBe(last);
      last = take.id;
      seen.add(take.id);
    }
    expect(seen.size).toBe(URLS.length);
  });

  it('plays the synthesized meow while the takes are still loading', async () => {
    load.mockImplementation(() => new Promise<ArrayBuffer>(() => { /* never settles */ }));
    make();
    engine.applyPrefs(prefs());
    await engine.unlock();
    sessionRunning();
    await flush();
    const mark = fake.nodes.length;
    engine.play('meow');
    expect(fake.since(mark, 'oscillator').some((n) => n.type === 'sawtooth')).toBe(true);
    expect(playedTakes(mark)).toHaveLength(0);
  });

  it('falls back to the synthesized meow when the files cannot be fetched', async () => {
    load.mockRejectedValue(new TypeError('Failed to fetch'));
    make();
    engine.applyPrefs(prefs());
    await engine.unlock();
    sessionRunning();
    await flush();
    const mark = fake.nodes.length;
    engine.play('meow');
    expect(fake.since(mark, 'oscillator').some((n) => n.type === 'sawtooth')).toBe(true);
    expect(playedTakes(mark)).toHaveLength(0);
  });

  it('falls back to the synthesized meow when the platform cannot decode them', async () => {
    fake.failDecode = true;
    make();
    engine.applyPrefs(prefs());
    await engine.unlock();
    sessionRunning();
    await flush();
    const mark = fake.nodes.length;
    engine.play('meow');
    expect(fake.since(mark, 'oscillator').some((n) => n.type === 'sawtooth')).toBe(true);
  });

  it('respects sounds off and meow off: nothing plays and nothing is fetched', async () => {
    make();
    engine.applyPrefs(prefs({ enabled: false }));
    await engine.unlock();
    sessionRunning();
    await flush();
    expect(load).not.toHaveBeenCalled();
    let mark = fake.nodes.length;
    engine.play('meow');
    expect(fake.since(mark)).toHaveLength(0);

    engine.applyPrefs(prefs({ meow: false }));
    await flush();
    expect(load).not.toHaveBeenCalled();
    mark = fake.nodes.length;
    engine.play('meow');
    expect(fake.since(mark)).toHaveLength(0);

    // Switched back on: the takes are loaded then.
    engine.applyPrefs(prefs());
    await flush();
    expect(load).toHaveBeenCalledTimes(URLS.length);
  });

  it('the Settings preview (force) plays a take even with the meow off, and loads them if needed', async () => {
    make();
    engine.applyPrefs(prefs({ enabled: false, meow: false }));
    await engine.unlock();
    let mark = fake.nodes.length;
    engine.play('meow', true);
    // First press: nothing loaded yet, so the synthesized meow answers; the takes start loading.
    expect(fake.since(mark, 'oscillator').some((n) => n.type === 'sawtooth')).toBe(true);
    await flush();
    expect(load).toHaveBeenCalledTimes(URLS.length);
    mark = fake.nodes.length;
    engine.play('meow', true);
    expect(playedTakes(mark)).toHaveLength(1);
  });

  it('with an empty list keeps the synthesized meow and fetches nothing', async () => {
    engine = createAudioEngine({ createContext: () => asContext(fake), meowUrls: [], loadSound: load });
    engine.applyPrefs(prefs());
    await engine.unlock();
    sessionRunning();
    await flush();
    expect(load).not.toHaveBeenCalled();
    const mark = fake.nodes.length;
    engine.play('meow');
    expect(fake.since(mark, 'oscillator').some((n) => n.type === 'sawtooth')).toBe(true);
  });

  describe('the bell of a session that starts by itself, 1.6 s after the meow', () => {
    /** Plays a meow at t = 0, then a bell at t = 1.6 s; returns the chime and bell oscillators. */
    function meowThenBell(force = false): { chime: FakeNode[]; bell: FakeNode[] } {
      fake.currentTime = 0;
      const mark = fake.nodes.length;
      engine.play('meow');
      const chime = fake.since(mark, 'oscillator').filter((n) => n.type !== 'sawtooth');
      fake.currentTime = 1.6;
      const bellMark = fake.nodes.length;
      engine.play('bell', force);
      return { chime, bell: fake.since(bellMark, 'oscillator') };
    }

    it('waits for the chime of a long recorded take (1.3 s)', async () => {
      fake.takeSec = 1.3;
      make();
      engine.applyPrefs(prefs());
      await engine.unlock();
      sessionRunning();
      await flush();
      const { chime, bell } = meowThenBell();
      expect(chime.length).toBeGreaterThanOrEqual(2);
      expect(bell.length).toBeGreaterThan(0);
      const lastNote = Math.max(...chime.map((n) => n.startedAt!));
      // Without the wait the bell would start at 1.62 s, 10 ms after the second note (1.61 s).
      for (const osc of bell) {
        expect(osc.startedAt!).toBeGreaterThanOrEqual(lastNote + 0.4);
        expect(osc.startedAt! - 1.6).toBeLessThanOrEqual(BELL_WAIT_MAX_SEC);
      }
    });

    it('rings at once after the synthesized meow, whose chime is over by then', async () => {
      load.mockImplementation(() => new Promise<ArrayBuffer>(() => { /* never settles */ }));
      make();
      engine.applyPrefs(prefs());
      await engine.unlock();
      sessionRunning();
      await flush();
      const { bell } = meowThenBell();
      expect(bell.length).toBeGreaterThan(0);
      for (const osc of bell) expect(osc.startedAt!).toBeCloseTo(1.62, 5);
    });

    it('a preview of the bell from Settings never waits', async () => {
      fake.takeSec = 1.3;
      make();
      engine.applyPrefs(prefs());
      await engine.unlock();
      sessionRunning();
      await flush();
      const { bell } = meowThenBell(true);
      for (const osc of bell) expect(osc.startedAt!).toBeCloseTo(1.62, 5);
    });
  });
});
