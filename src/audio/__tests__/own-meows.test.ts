// The user's own meows in the random pick: one pool with the bundled ones, the same lazy rule,
// their own gain, skipped when they cannot be loaded, and "Ascolta" on one of them.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeowSet, SoundPrefs } from '@/types';
import { createAudioEngine, type AudioEngine } from '../engine';
import { createMeowBank, type MeowSource } from '../meows';
import { MEOW_RECORDING_LEVEL } from '../sounds';
import { asContext, FakeAudioContext, FakeBuffer, type FakeNode } from './fake-audio';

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

/** Decodes a "file" whose bytes are the text of its tag. */
class DecodingContext extends FakeAudioContext {
  decoded: string[] = [];
  async decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    const tag = new TextDecoder().decode(data);
    if (tag.startsWith('bad')) throw new Error('EncodingError');
    this.decoded.push(tag);
    return Object.assign(new FakeBuffer(1, 4000, this.sampleRate), { tag });
  }
}

const file = (tag: string): ArrayBuffer => new TextEncoder().encode(tag).buffer as ArrayBuffer;
const URLS = ['b/1.mp3', 'b/2.mp3'];
const loadBundled = async (url: string) => file(url);
const own = (key: string, gain = 1, tag = key): MeowSource => ({ key, gain, load: async () => file(tag) });

async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

function prefs(patch: Partial<SoundPrefs> = {}): SoundPrefs {
  return { enabled: true, master: 0.7, bell: true, meow: true, tick: false, ambient: { rain: 0, cafe: 0, lofi: 0 }, lofiTrack: 'random', meowSet: { source: 'all', bundledOff: [] }, eventSounds: { start: 'bell', breakEnd: 'meow' }, ...patch };
}

describe('bank with the user\'s meows', () => {
  it('mixes them into one pool, never the same twice in a row', async () => {
    const ctx = new DecodingContext();
    const bank = createMeowBank(URLS, loadBundled, seeded(2), () => 0);
    bank.setExtra([own('aaaaaaaaaaaaaaaa', 2), own('bbbbbbbbbbbbbbbb', 0.5)]);
    bank.prepare(asContext(ctx));
    await flush();
    expect(bank.ready).toBe(4);
    const seen = new Set<string>();
    let last = '';
    for (let i = 0; i < 400; i++) {
      const picked = bank.nextMeow()!;
      const tag = (picked.buffer as unknown as Tagged).tag;
      expect(tag).not.toBe(last);
      last = tag;
      seen.add(tag);
      expect(picked.gain).toBe(tag === 'aaaaaaaaaaaaaaaa' ? 2 : tag === 'bbbbbbbbbbbbbbbb' ? 0.5 : 1);
    }
    expect(seen.size).toBe(4);
  });

  it('skips one that cannot be loaded or is gone, and drops removed ones at once', async () => {
    const ctx = new DecodingContext();
    const bank = createMeowBank([], loadBundled, seeded(3), () => 0);
    bank.setExtra([
      own('aaaaaaaaaaaaaaaa'),
      own('bbbbbbbbbbbbbbbb', 1, 'bad'),
      { key: 'cccccccccccccccc', gain: 1, load: async () => null },
    ]);
    bank.prepare(asContext(ctx));
    await flush();
    expect(bank.ready).toBe(1);
    expect((bank.next() as unknown as Tagged).tag).toBe('aaaaaaaaaaaaaaaa');
    bank.setExtra([]);
    expect(bank.ready).toBe(0);
    expect(bank.next()).toBeNull();
  });

  it('keeps what it loaded when the list is given again', async () => {
    const ctx = new DecodingContext();
    const bank = createMeowBank([], loadBundled, seeded(4), () => 0);
    bank.setExtra([own('aaaaaaaaaaaaaaaa')]);
    bank.prepare(asContext(ctx));
    await flush();
    bank.setExtra([own('aaaaaaaaaaaaaaaa', 3), own('bbbbbbbbbbbbbbbb')]);
    bank.prepare(asContext(ctx));
    await flush();
    expect(ctx.decoded).toEqual(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb']);
  });

  it('loads a single one on request (a preview)', async () => {
    const ctx = new DecodingContext();
    const bank = createMeowBank(URLS, loadBundled, seeded(5), () => 0);
    bank.setExtra([own('aaaaaaaaaaaaaaaa', 1.5), own('bbbbbbbbbbbbbbbb')]);
    const picked = await bank.get(asContext(ctx), 'aaaaaaaaaaaaaaaa');
    expect(picked?.gain).toBe(1.5);
    expect(ctx.decoded).toEqual(['aaaaaaaaaaaaaaaa']);
    expect(await bank.get(asContext(ctx), 'ffffffffffffffff')).toBeNull();
  });
});

describe('engine with the user\'s meows', () => {
  let fake: DecodingContext;
  let engine: AudioEngine;
  let ownMeows: ReturnType<typeof vi.fn<() => Promise<MeowSource[]>>>;
  let changed: (() => void) | null;

  beforeEach(() => {
    fake = new DecodingContext();
    changed = null;
    ownMeows = vi.fn(async () => [own('aaaaaaaaaaaaaaaa', 2)]);
    engine = createAudioEngine({
      createContext: () => asContext(fake),
      rand: seeded(7),
      now: () => Date.now(),
      meowUrls: [],
      loadSound: loadBundled,
      ownMeows,
      onOwnMeowsChanged: (listener) => { changed = listener; return () => { changed = null; }; },
    });
  });

  const bufferSources = (mark: number): FakeNode[] => fake.since(mark, 'bufferSource');

  it('does not ask for the list or load anything until a meow may be needed', async () => {
    await engine.unlock();
    engine.applyPrefs(prefs());
    await flush();
    expect(ownMeows).not.toHaveBeenCalled();
    expect(fake.decoded).toEqual([]);
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    expect(ownMeows).toHaveBeenCalledTimes(1);
    expect(fake.decoded).toEqual(['aaaaaaaaaaaaaaaa']);
  });

  it('plays one of them at the end, at its own gain, then the chime', async () => {
    await engine.unlock();
    engine.applyPrefs(prefs());
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    const mark = fake.nodes.length;
    engine.play('meow');
    const [source] = bufferSources(mark);
    expect((source.buffer as unknown as Tagged).tag).toBe('aaaaaaaaaaaaaaaa');
    const out = source.outputs[0] as FakeNode;
    expect(out.gain.value).toBeCloseTo(MEOW_RECORDING_LEVEL * 2);
  });

  it('follows the library: a sound added later joins, a removed one leaves', async () => {
    await engine.unlock();
    engine.applyPrefs(prefs());
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    ownMeows.mockResolvedValue([own('aaaaaaaaaaaaaaaa', 2), own('bbbbbbbbbbbbbbbb')]);
    changed!();
    await flush();
    expect(fake.decoded).toContain('bbbbbbbbbbbbbbbb');
    ownMeows.mockResolvedValue([]);
    changed!();
    await flush();
    const mark = fake.nodes.length;
    engine.play('meow');
    // Nothing recorded left: the synthesized meow (oscillators, no buffer).
    expect(bufferSources(mark)).toHaveLength(0);
    expect(fake.since(mark, 'oscillator').length).toBeGreaterThan(0);
  });

  it('falls back to the synthesized meow when the list cannot be read', async () => {
    ownMeows.mockRejectedValue(new Error('no library'));
    await engine.unlock();
    engine.applyPrefs(prefs());
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    const mark = fake.nodes.length;
    engine.play('meow');
    expect(bufferSources(mark)).toHaveLength(0);
  });

  it('Ascolta plays that one sound only, without a session, without the chime', async () => {
    ownMeows.mockResolvedValue([own('aaaaaaaaaaaaaaaa', 2), own('bbbbbbbbbbbbbbbb', 0.5)]);
    await engine.unlock();
    const mark = fake.nodes.length;
    expect(await engine.previewOwnMeow('bbbbbbbbbbbbbbbb')).toBe(true);
    const sources = bufferSources(mark);
    expect(sources).toHaveLength(1);
    expect((sources[0].buffer as unknown as Tagged).tag).toBe('bbbbbbbbbbbbbbbb');
    expect((sources[0].outputs[0] as FakeNode).gain.value).toBeCloseTo(MEOW_RECORDING_LEVEL * 0.5);
    expect(fake.since(mark, 'oscillator')).toHaveLength(0);
    // Only that one was loaded: no session runs.
    expect(fake.decoded).toEqual(['bbbbbbbbbbbbbbbb']);
  });

  it('Ascolta answers false for a sound it cannot find, or before any context', async () => {
    expect(await engine.previewOwnMeow('aaaaaaaaaaaaaaaa')).toBe(false);
    await engine.unlock();
    expect(await engine.previewOwnMeow('ffffffffffffffff')).toBe(false);
  });
});

describe('which meows may be picked (meowSet and the switches)', () => {
  const B = ['b/1.mp3', 'b/2.mp3', 'b/3.mp3'];
  const tagOf = (picked: { buffer: AudioBuffer } | null) => (picked ? (picked.buffer as unknown as Tagged).tag : null);

  async function bankWith(extra: MeowSource[], choice: MeowSet = { source: 'all', bundledOff: [] }) {
    const ctx = new DecodingContext();
    const bank = createMeowBank(B, loadBundled, seeded(11), () => 0);
    bank.setChoice(choice);
    bank.setExtra(extra);
    bank.prepare(asContext(ctx));
    await flush();
    return { ctx, bank };
  }

  function picks(bank: ReturnType<typeof createMeowBank>, n = 300): string[] {
    return Array.from({ length: n }, () => tagOf(bank.nextMeow())!);
  }

  it('leaves out the bundled meows switched off, and does not even load them', async () => {
    const { ctx, bank } = await bankWith([], { source: 'all', bundledOff: ['meow-02'] });
    expect(ctx.decoded).toEqual(['b/1.mp3', 'b/3.mp3']);
    expect(new Set(picks(bank))).toEqual(new Set(['b/1.mp3', 'b/3.mp3']));
  });

  it('leaves out an own sound switched off, which still plays as a preview', async () => {
    const { ctx, bank } = await bankWith([own('aaaaaaaaaaaaaaaa'), { ...own('bbbbbbbbbbbbbbbb'), enabled: false }]);
    expect(ctx.decoded).not.toContain('bbbbbbbbbbbbbbbb');
    expect(picks(bank)).not.toContain('bbbbbbbbbbbbbbbb');
    expect(tagOf(await bank.get(asContext(ctx), 'bbbbbbbbbbbbbbbb'))).toBe('bbbbbbbbbbbbbbbb');
    // Loaded for the preview, still not picked.
    expect(picks(bank)).not.toContain('bbbbbbbbbbbbbbbb');
  });

  it('"Solo i miei" picks only the user\'s sounds that are on', async () => {
    const { bank } = await bankWith(
      [own('aaaaaaaaaaaaaaaa'), own('bbbbbbbbbbbbbbbb'), { ...own('cccccccccccccccc'), enabled: false }],
      { source: 'mine', bundledOff: [] },
    );
    expect(new Set(picks(bank))).toEqual(new Set(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb']));
  });

  it('"Solo i miei" with none of them on (or none loadable) is "Inclusi e miei"', async () => {
    const off = await bankWith([{ ...own('aaaaaaaaaaaaaaaa'), enabled: false }], { source: 'mine', bundledOff: ['meow-01'] });
    expect(new Set(picks(off.bank))).toEqual(new Set(['b/2.mp3', 'b/3.mp3']));
    const broken = await bankWith([own('aaaaaaaaaaaaaaaa', 1, 'bad')], { source: 'mine', bundledOff: [] });
    expect(new Set(picks(broken.bank))).toEqual(new Set(B));
  });

  it('never the same sound twice in a row, whatever the choice', async () => {
    const { bank } = await bankWith([own('aaaaaaaaaaaaaaaa')], { source: 'all', bundledOff: ['meow-01', 'meow-03'] });
    const seen = picks(bank, 200);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    expect(new Set(seen)).toEqual(new Set(['b/2.mp3', 'aaaaaaaaaaaaaaaa']));
  });

  it('a single sound left plays every time (there is no other to alternate with)', async () => {
    const { bank } = await bankWith([own('aaaaaaaaaaaaaaaa')], { source: 'mine', bundledOff: [] });
    expect(new Set(picks(bank, 10))).toEqual(new Set(['aaaaaaaaaaaaaaaa']));
  });

  it('a change counts from the next pick, with nothing reloaded', async () => {
    const { ctx, bank } = await bankWith([own('aaaaaaaaaaaaaaaa')]);
    const decoded = ctx.decoded.length;
    bank.setChoice({ source: 'mine', bundledOff: [] });
    expect(tagOf(bank.nextMeow())).toBe('aaaaaaaaaaaaaaaa');
    bank.setExtra([{ ...own('aaaaaaaaaaaaaaaa'), enabled: false }]);
    expect(picks(bank, 20)).not.toContain('aaaaaaaaaaaaaaaa');
    bank.setExtra([own('aaaaaaaaaaaaaaaa')]);
    expect(tagOf(bank.nextMeow())).toBe('aaaaaaaaaaaaaaaa');
    expect(ctx.decoded.length).toBe(decoded);
  });

  it('previews a bundled meow by id, switched off or not', async () => {
    const { ctx, bank } = await bankWith([], { source: 'all', bundledOff: ['meow-03'] });
    expect(tagOf(await bank.getBundled(asContext(ctx), 'meow-03'))).toBe('b/3.mp3');
    expect(await bank.getBundled(asContext(ctx), 'meow-99')).toBeNull();
  });

  it('nothing allowed is ready: the synthesized meow plays (null)', async () => {
    const { bank } = await bankWith([], { source: 'all', bundledOff: ['meow-01', 'meow-02', 'meow-03'] });
    expect(bank.nextMeow()).toBeNull();
  });
});

describe('engine: the choice from the preferences', () => {
  it('applyPrefs changes the pick at the next meow; previews of bundled meows and of samples', async () => {
    const fake = new DecodingContext();
    const engine = createAudioEngine({
      createContext: () => asContext(fake),
      rand: seeded(9),
      now: () => Date.now(),
      meowUrls: ['b/1.mp3', 'b/2.mp3'],
      loadSound: loadBundled,
      ownMeows: async () => [own('aaaaaaaaaaaaaaaa', 2)],
      onOwnMeowsChanged: () => () => {},
    });
    await engine.unlock();
    engine.applyPrefs(prefs());
    engine.setTickTarget(Date.now() + 60_000);
    await flush();
    const playedTags = (n: number) => {
      const tags: string[] = [];
      for (let i = 0; i < n; i++) {
        const mark = fake.nodes.length;
        engine.play('meow');
        tags.push((fake.since(mark, 'bufferSource')[0].buffer as unknown as Tagged).tag);
      }
      return tags;
    };
    expect(new Set(playedTags(60)).size).toBe(3);
    engine.applyPrefs(prefs({ meowSet: { source: 'mine', bundledOff: [] } }));
    expect(new Set(playedTags(5))).toEqual(new Set(['aaaaaaaaaaaaaaaa']));
    engine.applyPrefs(prefs({ meowSet: { source: 'all', bundledOff: ['meow-01'] } }));
    expect(playedTags(40)).not.toContain('b/1.mp3');
    // Prefs written before the choice existed (no meowSet): everything, as before.
    engine.applyPrefs({ ...prefs(), meowSet: undefined } as unknown as SoundPrefs);
    expect(new Set(playedTags(60)).size).toBe(3);

    let mark = fake.nodes.length;
    expect(await engine.previewBundledMeow('meow-02')).toBe(true);
    expect((fake.since(mark, 'bufferSource')[0].buffer as unknown as Tagged).tag).toBe('b/2.mp3');
    expect(fake.since(mark, 'oscillator')).toHaveLength(0);
    expect(await engine.previewBundledMeow('meow-42')).toBe(false);

    mark = fake.nodes.length;
    expect(await engine.previewSamples(new Float32Array(2400).fill(0.1), 24_000, 1.5)).toBe(true);
    const [source] = fake.since(mark, 'bufferSource');
    expect((source.buffer as unknown as FakeBuffer).length).toBe(2400);
    expect((source.outputs[0] as FakeNode).gain.value).toBeCloseTo(MEOW_RECORDING_LEVEL * 1.5);

    // A new press stops the one still playing; stopPreview() stops the last one; only those.
    expect(source.stoppedAt).toBeNull();
    mark = fake.nodes.length;
    expect(await engine.previewSamples(new Float32Array(2400).fill(0.1), 24_000, 1)).toBe(true);
    const [second] = fake.since(mark, 'bufferSource');
    expect(source.stoppedAt).not.toBeNull();
    expect(second.stoppedAt).toBeNull();
    engine.stopPreview();
    expect(second.stoppedAt).not.toBeNull();
    engine.stopPreview(); // nothing left: no error
    expect(await engine.previewSamples(new Float32Array(0), 24_000, 1)).toBe(false);
  });
});
