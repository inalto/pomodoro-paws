// MeowBank.peek and MeowBank.prepareOne: what the event sounds need from the bank.
import { describe, expect, it } from 'vitest';
import { createMeowBank, MEOW_RETRY_MS, type MeowSource } from '../meows';
import { asContext, FakeAudioContext, FakeBuffer } from './fake-audio';

class DecodingContext extends FakeAudioContext {
  decoded: string[] = [];
  fail = new Set<string>();
  async decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    const tag = new TextDecoder().decode(data);
    if (this.fail.has(tag)) throw new Error('EncodingError');
    this.decoded.push(tag);
    return Object.assign(new FakeBuffer(1, 4000, this.sampleRate), { tag });
  }
}

const file = (tag: string): ArrayBuffer => new TextEncoder().encode(tag).buffer as ArrayBuffer;
const URLS = ['b/0.mp3', 'b/1.mp3', 'b/2.mp3'];
const own = (key: string, gain = 1, enabled = true): MeowSource => ({ key, gain, enabled, load: async () => file(key) });
const flush = async (): Promise<void> => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const rand = (): number => 0.5;

describe('MeowBank.peek', () => {
  it('is null until the slot is decoded, then the buffer and its gain, without loading anything', async () => {
    const ctx = new DecodingContext();
    const loaded: string[] = [];
    const bank = createMeowBank(URLS, async (url) => { loaded.push(url); return file(url); }, rand, () => 0);
    bank.setExtra([own('aaaaaaaaaaaaaaaa', 1.5)]);
    expect(bank.peek('meow-02', false)).toBeNull();
    expect(bank.peek('aaaaaaaaaaaaaaaa', true)).toBeNull();
    expect(loaded).toEqual([]);
    bank.prepareOne(asContext(ctx), 'meow-02', false);
    bank.prepareOne(asContext(ctx), 'aaaaaaaaaaaaaaaa', true);
    expect(bank.peek('meow-02', false)).toBeNull(); // still loading
    await flush();
    expect(bank.peek('meow-02', false)?.gain).toBe(1);
    expect(bank.peek('aaaaaaaaaaaaaaaa', true)?.gain).toBe(1.5);
  });

  it('keeps bundled and own ids apart', async () => {
    const ctx = new DecodingContext();
    const bank = createMeowBank(URLS, async (url) => file(url), rand, () => 0);
    bank.setExtra([own('aaaaaaaaaaaaaaaa')]);
    bank.prepareOne(asContext(ctx), 'meow-01', false);
    await flush();
    expect(bank.peek('meow-01', true)).toBeNull();
    expect(bank.peek('meow-01', false)).not.toBeNull();
    expect(bank.peek('aaaaaaaaaaaaaaaa', false)).toBeNull();
  });
});

describe('MeowBank.prepareOne', () => {
  it('loads one slot only, switched off or not', async () => {
    const ctx = new DecodingContext();
    const bank = createMeowBank(URLS, async (url) => file(url), rand, () => 0);
    bank.setChoice({ source: 'all', bundledOff: ['meow-03'] });
    bank.setExtra([own('aaaaaaaaaaaaaaaa'), own('bbbbbbbbbbbbbbbb', 1, false)]);
    bank.prepareOne(asContext(ctx), 'meow-03', false);
    bank.prepareOne(asContext(ctx), 'bbbbbbbbbbbbbbbb', true);
    await flush();
    expect(ctx.decoded.sort()).toEqual(['b/2.mp3', 'bbbbbbbbbbbbbbbb']);
    // Not picked: they are off.
    expect(bank.next()).toBeNull();
  });

  it('does not load twice, and does nothing for an unknown id', async () => {
    const ctx = new DecodingContext();
    let calls = 0;
    const bank = createMeowBank(URLS, async (url) => { calls++; return file(url); }, rand, () => 0);
    bank.prepareOne(asContext(ctx), 'meow-01', false);
    bank.prepareOne(asContext(ctx), 'meow-01', false);
    await flush();
    bank.prepareOne(asContext(ctx), 'meow-01', false);
    bank.prepareOne(asContext(ctx), 'meow-99', false);
    bank.prepareOne(asContext(ctx), 'meow-01', true);
    bank.prepareOne(asContext(ctx), 'aaaaaaaaaaaaaaaa', true);
    await flush();
    expect(calls).toBe(1);
  });

  it('obeys the retry delay after a failure', async () => {
    const ctx = new DecodingContext();
    ctx.fail.add('b/0.mp3');
    let clock = 1000;
    let calls = 0;
    const bank = createMeowBank(URLS, async (url) => { calls++; return file(url); }, rand, () => clock);
    bank.prepareOne(asContext(ctx), 'meow-01', false);
    await flush();
    expect(calls).toBe(1);
    clock += MEOW_RETRY_MS - 1;
    bank.prepareOne(asContext(ctx), 'meow-01', false);
    await flush();
    expect(calls).toBe(1);
    clock += 1;
    ctx.fail.clear();
    bank.prepareOne(asContext(ctx), 'meow-01', false);
    await flush();
    expect(calls).toBe(2);
    expect(bank.peek('meow-01', false)).not.toBeNull();
  });

  it('does nothing where the context cannot decode', () => {
    const bank = createMeowBank(URLS, async (url) => file(url), rand, () => 0);
    expect(() => bank.prepareOne({} as BaseAudioContext, 'meow-01', false)).not.toThrow();
  });
});
