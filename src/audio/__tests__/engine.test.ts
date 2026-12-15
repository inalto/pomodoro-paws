import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LofiTrackId, SoundPrefs } from '@/types';
import {
  AMBIENT_PREVIEW_LEVEL, AMBIENT_PREVIEW_MS, AMBIENT_RELEASE_MS, createAudioEngine, type AudioEngine,
} from '../engine';
import { LOFI_TRACK_IDS } from '../lofi-tracks';
import { volumeCurve, type Rand } from '../util';
import { asContext, FakeAudioContext, type FakeNode } from './fake-audio';

const T0 = 1_700_000_000_000;

function prefs(patch: Partial<SoundPrefs> = {}): SoundPrefs {
  return {
    enabled: true, master: 0.7, bell: true, meow: true, tick: false,
    ambient: { rain: 0, cafe: 0, lofi: 0 }, lofiTrack: 'random', meowSet: { source: 'all', bundledOff: [] },
    eventSounds: { start: 'bell', breakEnd: 'meow' },
    ...patch,
  };
}

let fake: FakeAudioContext;
let created: number;
let engine: AudioEngine;

/** The graph is: … → master gain → limiter → destination. */
function masterGain(): FakeNode {
  const limiter = fake.of('compressor')[0];
  const master = fake.of('gain').find((n) => n.outputs.includes(limiter));
  if (!master) throw new Error('no master gain');
  return master;
}

/** Gains feeding the master directly, other than the one-shot bus: one per live ambient bed. */
function bedGains(): FakeNode[] {
  const master = masterGain();
  const feeding = fake.of('gain').filter((n) => n.outputs.includes(master));
  return feeding.slice(1);
}

/** Start times of the one-shot buffer sources (ticks) created after `mark`. */
function scheduledTicks(mark = 0): number[] {
  return fake.since(mark, 'bufferSource').filter((n) => !n.loop).map((n) => n.startedAt ?? -1);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  fake = new FakeAudioContext();
  created = 0;
  engine = createAudioEngine({
    createContext: () => {
      created++;
      return asContext(fake);
    },
  });
});

afterEach(() => {
  engine.stopAll();
  vi.useRealTimers();
});

describe('before unlock', () => {
  it('creates nothing and never throws', () => {
    expect(() => {
      engine.applyPrefs(prefs({ ambient: { rain: 1, cafe: 1, lofi: 1 }, tick: true }));
      engine.play('bell');
      engine.play('meow', true);
      engine.play('tick', true);
      engine.setAmbientActive(true);
      engine.previewAmbient('lofi');
      engine.setTickTarget(T0 + 60_000);
      engine.resume();
      engine.stopAll();
    }).not.toThrow();
    vi.advanceTimersByTime(10_000);
    expect(created).toBe(0);
    expect(fake.nodes).toHaveLength(0);
    expect(engine.running).toBe(false);
  });

  it('survives a platform without Web Audio', async () => {
    const none = createAudioEngine({ createContext: () => null });
    await expect(none.unlock()).resolves.toBeUndefined();
    expect(() => none.play('bell', true)).not.toThrow();
    const broken = createAudioEngine({ createContext: () => { throw new Error('no device'); } });
    await expect(broken.unlock()).resolves.toBeUndefined();
  });
});

describe('unlock', () => {
  it('creates one context, resumes it and builds master → limiter → destination', async () => {
    await engine.unlock();
    await engine.unlock();
    expect(created).toBe(1);
    expect(fake.resumeCalls).toBe(1);
    expect(engine.running).toBe(true);
    expect(fake.of('compressor')[0].outputs).toContain(fake.destination);
    expect(masterGain().gain.value).toBeCloseTo(volumeCurve(0.7));
  });

  it('does not throw when the browser refuses to resume, and retries on the next gesture', async () => {
    fake.blockResume = true;
    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.running).toBe(false);
    fake.blockResume = false;
    await engine.unlock();
    expect(engine.running).toBe(true);
  });

  it('resumes an interrupted context', async () => {
    await engine.unlock();
    fake.setState('interrupted');
    expect(engine.running).toBe(false);
    engine.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.running).toBe(true);
  });

  it('starts what was asked for before the first gesture', async () => {
    engine.applyPrefs(prefs({ master: 0.5, ambient: { rain: 0.8, cafe: 0, lofi: 0 } }));
    engine.setAmbientActive(true);
    await engine.unlock();
    expect(masterGain().gain.value).toBeCloseTo(0.25);
    expect(bedGains()).toHaveLength(1);
    expect(bedGains()[0].gain.value).toBeCloseTo(volumeCurve(0.8));
  });
});

describe('master volume', () => {
  it('follows prefs with a glide, never a jump', async () => {
    await engine.unlock();
    engine.applyPrefs(prefs({ master: 0.4 }));
    const gain = masterGain().gain;
    expect(gain.value).toBeCloseTo(0.16);
    expect(gain.events.at(-1)?.type).toBe('target');
    engine.applyPrefs(prefs({ master: 0 }));
    expect(gain.value).toBe(0);
  });
});

describe('one-shots', () => {
  beforeEach(async () => {
    await engine.unlock();
    engine.applyPrefs(prefs());
  });

  it('plays the bell as decaying sine partials that reach the output', () => {
    const mark = fake.nodes.length;
    engine.play('bell');
    const oscillators = fake.since(mark, 'oscillator');
    expect(oscillators.length).toBeGreaterThanOrEqual(4);
    for (const osc of oscillators) {
      expect(osc.type).toBe('sine');
      expect(osc.startedAt).not.toBeNull();
      expect(osc.stoppedAt).not.toBeNull();
      expect(osc.stoppedAt! - osc.startedAt!).toBeLessThanOrEqual(2.1);
      expect(osc.reaches(fake.destination)).toBe(true);
    }
  });

  it('plays the meow: a gliding sawtooth through sweeping band-passes, then a chime', () => {
    const mark = fake.nodes.length;
    engine.play('meow');
    const saw = fake.since(mark, 'oscillator').find((n) => n.type === 'sawtooth');
    expect(saw).toBeDefined();
    const pitch = saw!.frequency.events.map((e) => Math.round(e.value / 50) * 50);
    expect(pitch).toEqual([550, 800, 450]);
    const formants = fake.since(mark, 'biquad').filter((n) => n.type === 'bandpass');
    expect(formants.length).toBeGreaterThanOrEqual(2);
    for (const band of formants) expect(band.frequency.events).toHaveLength(3);
    const chime = fake.since(mark, 'oscillator').filter((n) => n.type === 'sine' && n.startedAt! > saw!.stoppedAt!);
    expect(chime.length).toBeGreaterThanOrEqual(2);
    expect(saw!.reaches(fake.destination)).toBe(true);
  });

  it('is silenced by sound.enabled = false', () => {
    engine.applyPrefs(prefs({ enabled: false, tick: true }));
    const mark = fake.nodes.length;
    engine.play('bell');
    engine.play('meow');
    engine.play('tick');
    expect(fake.since(mark)).toHaveLength(0);
  });

  it('respects the switch of each sound', () => {
    engine.applyPrefs(prefs({ bell: false, meow: false, tick: false }));
    const mark = fake.nodes.length;
    engine.play('bell');
    engine.play('meow');
    engine.play('tick');
    expect(fake.since(mark)).toHaveLength(0);
  });

  it('play(id, true) forces the sound', () => {
    engine.applyPrefs(prefs({ enabled: false, bell: false, meow: false, tick: false }));
    for (const id of ['bell', 'meow', 'tick'] as const) {
      const mark = fake.nodes.length;
      engine.play(id, true);
      expect(fake.since(mark).length, id).toBeGreaterThan(0);
    }
  });

  it('drops sounds while the context is suspended instead of queueing them', () => {
    vi.advanceTimersByTime(5000);
    fake.setState('suspended');
    const mark = fake.nodes.length;
    engine.play('meow');
    expect(fake.since(mark)).toHaveLength(0);
  });
});

describe('ambient', () => {
  beforeEach(async () => {
    await engine.unlock();
  });

  it('stays silent and builds nothing until a focus session is running', () => {
    const mark = fake.nodes.length;
    engine.applyPrefs(prefs({ ambient: { rain: 0.5, cafe: 0.5, lofi: 0.5 } }));
    expect(fake.since(mark)).toHaveLength(0);
    expect(bedGains()).toHaveLength(0);
  });

  it('follows the mixer while active', () => {
    engine.applyPrefs(prefs({ ambient: { rain: 0.5, cafe: 0, lofi: 1 } }));
    engine.setAmbientActive(true);
    expect(bedGains().map((g) => g.gain.value)).toEqual([0.25, 1]);

    engine.applyPrefs(prefs({ ambient: { rain: 0.2, cafe: 0, lofi: 1 } }));
    expect(bedGains()[0].gain.value).toBeCloseTo(0.04);
    expect(bedGains()[1].gain.value).toBe(1);
  });

  it('fades in from zero and out to zero, then frees the bed', () => {
    engine.applyPrefs(prefs({ ambient: { rain: 0.6, cafe: 0, lofi: 0 } }));
    engine.setAmbientActive(true);
    const [gain] = bedGains();
    expect(gain.gain.events.map((e) => e.type)).toEqual(['cancel', 'target']);
    expect(gain.gain.value).toBeCloseTo(0.36);
    const loops = fake.of('bufferSource').filter((n) => n.loop);
    expect(loops.length).toBeGreaterThan(0);

    engine.setAmbientActive(false);
    expect(gain.gain.value).toBe(0);
    expect(gain.disconnected).toBe(false); // still fading
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    expect(gain.disconnected).toBe(true);
    for (const loop of loops) expect(loop.stoppedAt).not.toBeNull();
    expect(bedGains()).toHaveLength(0);
  });

  it('keeps the bed when it is reactivated during the fade-out', () => {
    engine.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0.5, lofi: 0 } }));
    engine.setAmbientActive(true);
    const [gain] = bedGains();
    engine.setAmbientActive(false);
    vi.advanceTimersByTime(1000);
    engine.setAmbientActive(true);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS * 2);
    expect(gain.disconnected).toBe(false);
    expect(gain.gain.value).toBe(0.25);
    expect(bedGains()).toEqual([gain]);
  });

  it('is silenced by sound.enabled = false', () => {
    engine.applyPrefs(prefs({ ambient: { rain: 0.5, cafe: 0.5, lofi: 0.5 } }));
    engine.setAmbientActive(true);
    expect(bedGains()).toHaveLength(3);
    engine.applyPrefs(prefs({ enabled: false, ambient: { rain: 0.5, cafe: 0.5, lofi: 0.5 } }));
    expect(bedGains().map((g) => g.gain.value)).toEqual([0, 0, 0]);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    expect(bedGains()).toHaveLength(0);
  });

  it('setting a slider to zero fades that bed out', () => {
    engine.applyPrefs(prefs({ ambient: { rain: 0.5, cafe: 0, lofi: 0 } }));
    engine.setAmbientActive(true);
    engine.applyPrefs(prefs());
    expect(bedGains()[0].gain.value).toBe(0);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    expect(bedGains()).toHaveLength(0);
  });

  it('previews one bed for about six seconds, then fades it out', () => {
    engine.applyPrefs(prefs({ ambient: { rain: 0.5, cafe: 0.5, lofi: 0.5 } }));
    engine.previewAmbient('cafe');
    expect(bedGains().map((g) => g.gain.value)).toEqual([0.25]);
    vi.advanceTimersByTime(AMBIENT_PREVIEW_MS - 1);
    expect(bedGains()[0].gain.value).toBe(0.25);
    vi.advanceTimersByTime(1);
    expect(bedGains()[0].gain.value).toBe(0);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    expect(bedGains()).toHaveLength(0);
  });

  it('a preview is heard even with sounds switched off, and follows the slider', () => {
    engine.applyPrefs(prefs({ enabled: false, ambient: { rain: 0.5, cafe: 0, lofi: 0 } }));
    engine.previewAmbient('rain');
    expect(bedGains().map((g) => g.gain.value)).toEqual([0.25]);
    engine.applyPrefs(prefs({ enabled: false, ambient: { rain: 1, cafe: 0, lofi: 0 } }));
    expect(bedGains().map((g) => g.gain.value)).toEqual([1]);
  });

  it('a preview is heard even when its slider is at zero, at a fixed level, then goes away', () => {
    engine.applyPrefs(prefs());
    engine.previewAmbient('rain');
    expect(bedGains().map((g) => g.gain.value)).toEqual([volumeCurve(AMBIENT_PREVIEW_LEVEL)]);
    expect(volumeCurve(AMBIENT_PREVIEW_LEVEL)).toBe(0.25);
    vi.advanceTimersByTime(AMBIENT_PREVIEW_MS);
    expect(bedGains()[0].gain.value).toBe(0);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    expect(bedGains()).toHaveLength(0);
  });

  it('a slider at zero stays silent during a session: only the preview borrows a level', () => {
    engine.applyPrefs(prefs());
    engine.setAmbientActive(true);
    expect(bedGains()).toHaveLength(0);

    engine.previewAmbient('cafe');
    expect(bedGains().map((g) => g.gain.value)).toEqual([0.25]);
    vi.advanceTimersByTime(AMBIENT_PREVIEW_MS);
    expect(bedGains()[0].gain.value).toBe(0);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    expect(bedGains()).toHaveLength(0);
  });

  it('a preview ending does not silence a running session', () => {
    engine.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 } }));
    engine.setAmbientActive(true);
    engine.previewAmbient('lofi');
    vi.advanceTimersByTime(AMBIENT_PREVIEW_MS + AMBIENT_RELEASE_MS);
    expect(bedGains().map((g) => g.gain.value)).toEqual([0.25]);
  });

  it('every bed builds, schedules ahead on the context clock and tears down completely', () => {
    for (const id of ['rain', 'cafe', 'lofi'] as const) {
      const mark = fake.nodes.length;
      engine.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0, [id]: 1 } }));
      engine.setAmbientActive(true);
      // Let the lookahead schedulers run for 20 s (long enough for a café clink).
      for (let i = 0; i < 80; i++) {
        fake.currentTime += 0.25;
        vi.advanceTimersByTime(250);
      }
      const sources = fake.since(mark).filter((n) => n.kind === 'oscillator' || n.kind === 'bufferSource');
      // One-shot voices: oscillators with a stop time, or noise slices played for a set duration.
      const events = sources.filter((n) => !n.loop && (n.stoppedAt !== null || n.kind === 'bufferSource'));
      expect(events.length, `${id} events`).toBeGreaterThan(0);
      for (const n of sources) {
        expect(n.startedAt, id).not.toBeNull();
        // Nothing is scheduled further ahead than the lookahead horizon.
        expect(n.startedAt!, id).toBeLessThanOrEqual(fake.currentTime + 2);
        expect(n.reaches(fake.destination) || n.outputs.length > 0, id).toBe(true);
      }

      engine.setAmbientActive(false);
      vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
      const before = fake.nodes.length;
      for (let i = 0; i < 20; i++) {
        fake.currentTime += 0.25;
        vi.advanceTimersByTime(250);
      }
      expect(fake.nodes.length, `${id} keeps scheduling after stop`).toBe(before);
      const endless = fake.since(mark).filter((n) => (n.kind === 'oscillator' || n.loop) && n.stoppedAt === null);
      expect(endless, `${id} left sources running`).toHaveLength(0);
    }
  });

  it('lofi keeps its grid and does not burst after a stalled timer', () => {
    engine.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 1 } }));
    engine.setAmbientActive(true);
    fake.currentTime += 60; // the tab was frozen for a minute
    const mark = fake.nodes.length;
    vi.advanceTimersByTime(250);
    const late = fake.since(mark).filter((n) => n.startedAt !== null);
    expect(late.length).toBeGreaterThan(0);
    expect(late.length).toBeLessThan(80);
    for (const n of late) expect(n.startedAt!).toBeGreaterThanOrEqual(fake.currentTime);
  });

  it('stopAll silences everything quickly', () => {
    engine.applyPrefs(prefs({ tick: true, ambient: { rain: 0.5, cafe: 0.5, lofi: 0.5 } }));
    engine.setAmbientActive(true);
    engine.setTickTarget(T0 + 60_000);
    engine.stopAll();
    expect(bedGains().map((g) => g.gain.value)).toEqual([0, 0, 0]);
    vi.advanceTimersByTime(300);
    expect(bedGains()).toHaveLength(0);
    const mark = fake.nodes.length;
    fake.currentTime += 5;
    vi.advanceTimersByTime(5000);
    expect(fake.since(mark)).toHaveLength(0);
  });
});

describe('tick', () => {
  const END = T0 + 60_400; // the countdown crosses whole seconds at T0 + 400, + 1400, …

  /** Advance wall clock, context clock and timers together. */
  function run(ms: number): void {
    for (let done = 0; done < ms; done += 50) {
      fake.currentTime += 0.05;
      vi.advanceTimersByTime(50);
    }
  }

  beforeEach(async () => {
    await engine.unlock();
    engine.applyPrefs(prefs({ tick: true }));
  });

  it('schedules one tick per second, aligned to the end time, on the context clock', () => {
    engine.setTickTarget(END);
    run(10_000);
    const times = scheduledTicks();
    expect(times.length).toBeGreaterThanOrEqual(10);
    expect(times.length).toBeLessThanOrEqual(12);
    expect(times[0]).toBeCloseTo(0.4, 5);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeCloseTo(1, 5);
  });

  it('alternates tick and tock', () => {
    engine.setTickTarget(END);
    run(4000);
    const buffers = fake.of('bufferSource').filter((n) => !n.loop).map((n) => n.buffer);
    expect(new Set(buffers).size).toBe(2);
    for (let i = 1; i < buffers.length; i++) expect(buffers[i]).not.toBe(buffers[i - 1]);
  });

  it('does not play catch-up ticks after a 30 s gap', () => {
    engine.setTickTarget(END);
    run(3000);
    // The tab is frozen: no timers run, but both clocks move on.
    vi.setSystemTime(Date.now() + 30_000);
    fake.currentTime += 30;
    const mark = fake.nodes.length;
    const wokeAt = fake.currentTime;
    fake.currentTime += 0.25;
    vi.advanceTimersByTime(250);
    const times = scheduledTicks(mark);
    expect(times.length).toBeGreaterThanOrEqual(1);
    expect(times.length).toBeLessThanOrEqual(2);
    for (const t of times) expect(t).toBeGreaterThan(wokeAt);
    expect(new Set(times).size).toBe(times.length);
    // Still on the grid of the countdown: 0.4 s past a whole second.
    expect(times[0] % 1).toBeCloseTo(0.4, 5);
  });

  it('does not schedule while the context clock is stopped, nor burst when it restarts', () => {
    engine.setTickTarget(END);
    run(1000);
    fake.setState('suspended');
    const mark = fake.nodes.length;
    vi.advanceTimersByTime(20_000); // wall clock runs, context clock does not
    expect(scheduledTicks(mark)).toHaveLength(0);
    fake.setState('running');
    vi.advanceTimersByTime(250);
    expect(scheduledTicks(mark).length).toBeLessThanOrEqual(2);
  });

  it('drops the ticks already queued when the context clock stops, and starts a fresh grid after', () => {
    engine.setTickTarget(END);
    run(1000);
    const queued = fake.of('bufferSource').filter((n) => !n.loop && n.startedAt! > fake.currentTime);
    expect(queued.length).toBeGreaterThan(0);

    // The machine sleeps: the context is suspended, its clock stands still for a minute of wall time.
    fake.setState('suspended');
    for (const n of queued) expect(n.stoppedAt, 'queued tick cancelled').not.toBeNull();
    // 2.6 s: not a whole number of seconds, so a tick left on the old grid would be 600 ms off.
    vi.setSystemTime(Date.now() + 2600);
    const frozenAt = fake.currentTime;
    const wallAtResume = Date.now();
    const mark = fake.nodes.length;
    fake.setState('running');
    const fresh = scheduledTicks(mark);
    expect(fresh.length).toBeGreaterThanOrEqual(1);
    expect(fresh.length).toBeLessThanOrEqual(2);
    for (const t of fresh) {
      expect(t).toBeGreaterThan(frozenAt);
      // Every new tick sounds on a whole second of the countdown.
      const remaining = END - (wallAtResume + (t - frozenAt) * 1000);
      expect(Math.abs(remaining - Math.round(remaining / 1000) * 1000)).toBeLessThan(0.001);
    }
    // And nothing from before the suspension is left to sound.
    run(3000);
    const live = fake.of('bufferSource').filter((n) => !n.loop && n.stoppedAt === null && n.startedAt! > frozenAt);
    for (const n of live) {
      const remaining = END - (wallAtResume + (n.startedAt! - frozenAt) * 1000);
      expect(Math.abs(remaining - Math.round(remaining / 1000) * 1000)).toBeLessThan(0.001);
    }
  });

  it('an interrupted context cancels its queued ticks too', () => {
    engine.setTickTarget(END);
    run(1000);
    const queued = fake.of('bufferSource').filter((n) => !n.loop && n.startedAt! > fake.currentTime);
    fake.setState('interrupted');
    for (const n of queued) expect(n.stoppedAt).not.toBeNull();
  });

  it('stops at once on pause and cancels ticks already scheduled', () => {
    engine.setTickTarget(END);
    run(1000);
    const pending = fake.of('bufferSource').filter((n) => n.startedAt! > fake.currentTime);
    expect(pending.length).toBeGreaterThan(0);
    engine.setTickTarget(null);
    for (const n of pending) expect(n.stoppedAt).not.toBeNull();
    const mark = fake.nodes.length;
    run(5000);
    expect(scheduledTicks(mark)).toHaveLength(0);
  });

  it('realigns when the end time changes (resume after a pause)', () => {
    engine.setTickTarget(END);
    run(2000);
    engine.setTickTarget(null);
    run(700);
    const mark = fake.nodes.length;
    engine.setTickTarget(Date.now() + 58_250);
    run(3000);
    const times = scheduledTicks(mark);
    expect(times.length).toBeGreaterThanOrEqual(3);
    expect((times[0] - 2.7) % 1).toBeCloseTo(0.25, 5);
  });

  it('leaves the last second to the completion sound', () => {
    engine.setTickTarget(T0 + 3000);
    run(6000);
    expect(scheduledTicks().map((t) => Math.round(t))).toEqual([1, 2]);
  });

  it('needs both sound.enabled and sound.tick', () => {
    engine.setTickTarget(END);
    engine.applyPrefs(prefs({ tick: false }));
    const mark = fake.nodes.length;
    run(3000);
    expect(scheduledTicks(mark)).toHaveLength(0);
    engine.applyPrefs(prefs({ tick: true, enabled: false }));
    run(3000);
    expect(scheduledTicks(mark)).toHaveLength(0);
    engine.applyPrefs(prefs({ tick: true }));
    run(3000);
    expect(scheduledTicks(mark).length).toBeGreaterThanOrEqual(3);
  });
});

describe('lofi tunes', () => {
  /** A seeded generator (mulberry32). */
  function seeded(seed: number): Rand {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  async function seededEngine(seed: number): Promise<AudioEngine> {
    const e = createAudioEngine({ createContext: () => asContext(fake), rand: seeded(seed) });
    await e.unlock();
    return e;
  }

  /** Start and end `n` focus sessions with the lo-fi bed on; the tune of each. */
  function sessions(e: AudioEngine, n: number): (LofiTrackId | null)[] {
    const played: (LofiTrackId | null)[] = [];
    for (let i = 0; i < n; i++) {
      e.setAmbientActive(true);
      played.push(e.lofiTrack);
      e.setAmbientActive(false);
      vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
      expect(e.lofiTrack).toBeNull();
    }
    return played;
  }

  it('random draws a tune each time the bed starts, never the one before, the same with the same seed', async () => {
    const a = await seededEngine(11);
    a.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'random' }));
    const played = sessions(a, 30);
    for (const id of played) expect(LOFI_TRACK_IDS).toContain(id);
    for (let i = 1; i < played.length; i++) expect(played[i]).not.toBe(played[i - 1]);
    expect(new Set(played).size).toBeGreaterThan(3);
    a.stopAll();

    const b = await seededEngine(11);
    b.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'random' }));
    expect(sessions(b, 30)).toEqual(played);
    b.stopAll();
  });

  it('prefs saved before the choice existed play at random', async () => {
    const e = await seededEngine(5);
    const { lofiTrack: _dropped, ...old } = prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 } });
    e.applyPrefs(old as SoundPrefs);
    const played = sessions(e, 6);
    for (let i = 1; i < played.length; i++) expect(played[i]).not.toBe(played[i - 1]);
    e.stopAll();
  });

  it('a chosen tune is always that tune', async () => {
    const e = await seededEngine(2);
    for (const id of LOFI_TRACK_IDS) {
      e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: id }));
      expect(sessions(e, 3)).toEqual([id, id, id]);
    }
    e.stopAll();
  });

  it('does not change in the middle of a focus', async () => {
    const e = await seededEngine(3);
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'random' }));
    e.setAmbientActive(true);
    const tune = e.lofiTrack;
    const [gain] = bedGains();
    e.applyPrefs(prefs({ ambient: { rain: 0.3, cafe: 0, lofi: 0.8 }, lofiTrack: 'random' }));
    e.setAmbientActive(true);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS * 2);
    expect(e.lofiTrack).toBe(tune);
    expect(bedGains()).toContain(gain);
    e.stopAll();
  });

  it('random keeps the tune of a focus across a pause, the master switch and the slider at zero', async () => {
    const e = await seededEngine(8);
    const on = prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'random' });
    e.applyPrefs(on);
    e.setFocusSession('focus-a');
    e.setAmbientActive(true);
    const tune = e.lofiTrack;
    expect(tune).not.toBeNull();

    // Paused for a while (the bed is dismantled), then resumed: the same focus, the same tune.
    e.setAmbientActive(false);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS * 4);
    expect(e.lofiTrack).toBeNull();
    e.setAmbientActive(true);
    expect(e.lofiTrack).toBe(tune);

    e.applyPrefs({ ...on, enabled: false });
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS * 2);
    expect(e.lofiTrack).toBeNull();
    e.applyPrefs(on);
    expect(e.lofiTrack).toBe(tune);

    e.applyPrefs({ ...on, ambient: { rain: 0, cafe: 0, lofi: 0 } });
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS * 2);
    expect(e.lofiTrack).toBeNull();
    e.applyPrefs(on);
    expect(e.lofiTrack).toBe(tune);

    // The focus ends; the next one draws again, never the tune just heard.
    e.setAmbientActive(false);
    e.setFocusSession(null);
    vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    e.setFocusSession('focus-b');
    e.setAmbientActive(true);
    expect(e.lofiTrack).not.toBeNull();
    expect(e.lofiTrack).not.toBe(tune);
    e.stopAll();
  });

  it('each new focus session draws a new tune, never the one before', async () => {
    const e = await seededEngine(9);
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'random' }));
    const played: (LofiTrackId | null)[] = [];
    for (let i = 0; i < 12; i++) {
      e.setFocusSession(`focus-${i}`);
      e.setAmbientActive(true);
      played.push(e.lofiTrack);
      e.setFocusSession(null);
      e.setAmbientActive(false);
      vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    }
    for (let i = 1; i < played.length; i++) expect(played[i]).not.toBe(played[i - 1]);
    e.stopAll();
  });

  it('a new choice while it plays fades the old tune out as the new one fades in, then frees the old one', async () => {
    const e = await seededEngine(4);
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'nap' }));
    e.setAmbientActive(true);
    expect(e.lofiTrack).toBe('nap');
    const [oldGain] = bedGains();
    const loops = fake.of('bufferSource').filter((n) => n.loop);

    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'window' }));
    expect(e.lofiTrack).toBe('window');
    const gains = bedGains();
    expect(gains).toHaveLength(2);
    const newGain = gains.find((g) => g !== oldGain)!;
    // Both move with the bed fade (setTargetAtTime), none jumps.
    expect(oldGain.gain.events.at(-1)).toMatchObject({ type: 'target', value: 0 });
    expect(newGain.gain.events.map((ev) => ev.type)).toEqual(['cancel', 'target']);
    expect(newGain.gain.value).toBeCloseTo(0.25);

    vi.advanceTimersByTime(AMBIENT_RELEASE_MS);
    expect(oldGain.disconnected).toBe(true);
    for (const loop of loops) expect(loop.stoppedAt).not.toBeNull();
    expect(bedGains()).toEqual([newGain]);

    // To random: another tune than the one playing.
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'random' }));
    expect(e.lofiTrack).not.toBe('window');
    e.stopAll();
  });

  it('a new choice while the bed is silent changes nothing until it starts', async () => {
    const e = await seededEngine(6);
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'purr' }));
    const mark = fake.nodes.length;
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'blanket' }));
    expect(fake.since(mark)).toHaveLength(0);
    e.setAmbientActive(true);
    expect(e.lofiTrack).toBe('blanket');
    e.stopAll();
  });

  it('Ascolta plays the chosen tune; on random, a drawn one, and another on the next Ascolta', async () => {
    const e = await seededEngine(8);
    e.applyPrefs(prefs({ lofiTrack: 'whiskers' }));
    e.previewAmbient('lofi');
    expect(e.lofiTrack).toBe('whiskers');
    vi.advanceTimersByTime(AMBIENT_PREVIEW_MS + AMBIENT_RELEASE_MS);
    expect(e.lofiTrack).toBeNull();

    e.applyPrefs(prefs({ lofiTrack: 'random' }));
    e.previewAmbient('lofi');
    const first = e.lofiTrack;
    expect(first).not.toBe('whiskers');
    e.previewAmbient('lofi');
    expect(e.lofiTrack).not.toBe(first);
    vi.advanceTimersByTime(AMBIENT_PREVIEW_MS + AMBIENT_RELEASE_MS);
    expect(bedGains()).toHaveLength(0);
    e.stopAll();
  });

  it('Ascolta during a focus does not change the tune of the focus', async () => {
    const e = await seededEngine(9);
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'random' }));
    e.setAmbientActive(true);
    const tune = e.lofiTrack;
    e.previewAmbient('lofi');
    e.previewAmbient('lofi');
    expect(e.lofiTrack).toBe(tune);
    expect(bedGains()).toHaveLength(1);
    e.stopAll();
  });

  it('stopAll also silences and frees a tune that was fading out', async () => {
    const e = await seededEngine(10);
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'sofa' }));
    e.setAmbientActive(true);
    e.applyPrefs(prefs({ ambient: { rain: 0, cafe: 0, lofi: 0.5 }, lofiTrack: 'purr' }));
    expect(bedGains()).toHaveLength(2);
    e.stopAll();
    expect(bedGains().map((g) => g.gain.value)).toEqual([0, 0]);
    vi.advanceTimersByTime(300);
    expect(bedGains()).toHaveLength(0);
    const mark = fake.nodes.length;
    fake.currentTime += 5;
    vi.advanceTimersByTime(5000);
    expect(fake.since(mark)).toHaveLength(0);
    const endless = fake.nodes.filter((n) => (n.kind === 'oscillator' || n.loop) && n.stoppedAt === null);
    expect(endless).toHaveLength(0);
  });
});
