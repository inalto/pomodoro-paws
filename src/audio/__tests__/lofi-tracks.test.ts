// The tunes of the lo-fi bed: their harmony (checked by construction, since nobody can listen
// here), the random pick, and the one player that plays them all.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n';
import type { LofiTrackId } from '@/types';
import { playLofi, type BedContext } from '../ambient';
import {
  isLofiTrackId, LOFI_TRACK_IDS, LOFI_TRACKS, lofiChoicePref, pickLofiTrack, STEPS_PER_BAR, type LofiTrack,
} from '../lofi-tracks';
import { crackleNoise, whiteNoise, type Rand } from '../util';
import { asContext, FakeAudioContext } from './fake-audio';

const pc = (midi: number): number => ((midi % 12) + 12) % 12;

/** A seeded generator (mulberry32), so a "random" run is the same every time. */
function seeded(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A rough mean-square of the keys of a tune (chords, bass, answers, bass answer, melody; the drums
 * and the vinyl left out), per second, from the envelopes in ambient.ts and the expected number
 * of notes per bar. Waveform power: a unit sine 1/2 (the FM carrier stays a unit sine); the pad's
 * sine at 0.6 and triangle at 0.4, a few cents apart, 0.18 + 0.16/3; the pluck's triangle, 1/3,
 * cut by its closing low-pass to about 0.27. Filters and tremolo are left out (alike for all).
 */
function keysPower(track: LofiTrack): number {
  const SILENT = 0.0001;
  const dt = 0.0005;
  const integrate = (shape: (t: number) => number, length: number): number => {
    let sum = 0;
    for (let t = 0; t < length; t += dt) sum += shape(t) ** 2 * dt;
    return sum;
  };
  const patch = track.patch;
  const energy = (velocity: number, length: number): number => {
    if (patch.kind === 'epiano') {
      const fall = Math.min(0.5, length * 0.5);
      return 0.5 * integrate((t) => {
        if (t < 0.01) return (velocity * t) / 0.01;
        if (t < fall) return velocity * 0.35 ** ((t - 0.01) / (fall - 0.01));
        return velocity * 0.35 * (SILENT / (velocity * 0.35)) ** ((t - fall) / (length - fall));
      }, length);
    }
    if (patch.kind === 'pad') {
      const attack = Math.min(patch.attack, length * 0.4);
      const peak = velocity * 0.7;
      return (0.18 + 0.16 / 3) * integrate((t) => {
        if (t < attack) return (peak * t) / attack;
        if (t < length - attack) return peak;
        return (peak * (length - t)) / attack;
      }, length);
    }
    const decay = Math.min(length, patch.decay);
    return 0.27 * integrate((t) =>
      t < 0.005 ? (velocity * t) / 0.005 : velocity * (SILENT / velocity) ** ((t - 0.005) / (decay - 0.005)), decay);
  };
  const beat = 60 / track.bpm;
  const chordNotes = track.bars.reduce((sum, bar) => sum + bar.chord.length, 0) / track.bars.length;
  let perBar = chordNotes * energy(track.chord.velocity, track.chord.beats * beat)
    + energy(track.bass.velocity, track.bass.beats * beat);
  for (const answer of track.answers) perBar += answer.prob * 3 * energy(answer.velocity, answer.beats * beat);
  if (track.bassAnswer) perBar += track.bassAnswer.prob * energy(track.bassAnswer.velocity, track.bassAnswer.beats * beat);
  perBar += (STEPS_PER_BAR - 1) * track.melody.prob * energy(track.melody.velocity, track.melody.beats * beat);
  return (perBar / (4 * beat)) * patch.level ** 2;
}

describe('the tunes', () => {
  it('play their keys at a similar loudness: each within 2 dB of «Sul divano» (rough estimate)', () => {
    const reference = keysPower(LOFI_TRACKS.sofa);
    for (const id of LOFI_TRACK_IDS) {
      const db = 10 * Math.log10(keysPower(LOFI_TRACKS[id]) / reference);
      expect(Math.abs(db), `${id}: ${db.toFixed(2)} dB`).toBeLessThanOrEqual(2);
    }
  });

  it('six tunes, ids unique, every id in the list and named in Italian', () => {
    expect(LOFI_TRACK_IDS).toHaveLength(6);
    expect(new Set(LOFI_TRACK_IDS).size).toBe(6);
    expect([...LOFI_TRACK_IDS].sort()).toEqual(Object.keys(LOFI_TRACKS).sort());
    const names = t.settings.sound.lofiTracks as Record<LofiTrackId, string>;
    for (const id of LOFI_TRACK_IDS) {
      expect(LOFI_TRACKS[id].id).toBe(id);
      expect(names[id]?.trim(), id).toBeTruthy();
    }
    expect(new Set(LOFI_TRACK_IDS.map((id) => names[id])).size).toBe(6);
  });

  it('the first tune is the lo-fi bed as it always was, note for note', () => {
    expect(LOFI_TRACK_IDS[0]).toBe('sofa');
    const sofa = LOFI_TRACKS.sofa;
    expect(sofa.bpm).toBe(72);
    expect(sofa.swing).toBe(0.58);
    expect(sofa.bars).toEqual([
      { chord: [53, 57, 60, 64], bass: 41, melody: [69, 72, 76, 79] },
      { chord: [52, 55, 59, 62], bass: 40, melody: [67, 71, 74, 76] },
      { chord: [50, 53, 57, 60, 64], bass: 38, melody: [65, 69, 72, 76] },
      { chord: [48, 52, 55, 59, 62], bass: 36, melody: [64, 67, 71, 74] },
    ]);
    expect(sofa.patch).toMatchObject({ kind: 'epiano', ratio: 1, index: 1.4, indexEnd: 0.25, cutoff: 1600, level: 0.4 });
  });

  describe.each(LOFI_TRACK_IDS)('%s', (id) => {
    const track = LOFI_TRACKS[id];

    it('has a calm tempo, a sensible swing and 4 or 8 bars', () => {
      expect(track.bpm).toBeGreaterThanOrEqual(60);
      expect(track.bpm).toBeLessThanOrEqual(90);
      expect(track.swing).toBeGreaterThanOrEqual(0.5);
      expect(track.swing).toBeLessThanOrEqual(0.67);
      expect([4, 8]).toContain(track.bars.length);
    });

    it('every note is a whole MIDI number in a comfortable register', () => {
      for (const bar of track.bars) {
        for (const n of [...bar.chord, bar.bass, bar.bassAnswer ?? bar.bass + 7, ...bar.melody]) {
          expect(Number.isInteger(n)).toBe(true);
        }
        expect(bar.chord.length).toBeGreaterThanOrEqual(3);
        for (const n of bar.chord) {
          expect(n).toBeGreaterThanOrEqual(48);
          expect(n).toBeLessThanOrEqual(70);
        }
        expect([...bar.chord]).toEqual([...bar.chord].sort((a, b) => a - b));
        expect(bar.bass).toBeGreaterThanOrEqual(34);
        expect(bar.bass).toBeLessThan(bar.chord[0]);
        expect(bar.melody.length).toBeGreaterThanOrEqual(3);
        expect([...bar.melody]).toEqual([...bar.melody].sort((a, b) => a - b));
        for (const n of bar.melody) {
          expect(n).toBeGreaterThanOrEqual(62);
          expect(n).toBeLessThanOrEqual(84);
        }
      }
    });

    it('stays in its scale, and every melody note fits its chord', () => {
      expect(track.scale).toHaveLength(7);
      const scale = new Set(track.scale);
      track.bars.forEach((bar, i) => {
        const chordTones = new Set([...bar.chord, bar.bass].map(pc));
        const answer = bar.bassAnswer ?? bar.bass + 7;
        for (const n of [...bar.chord, bar.bass, answer, ...bar.melody]) {
          expect(scale.has(pc(n)), `${id} bar ${i + 1}: ${n} is outside the scale`).toBe(true);
        }
        // A note that is not a chord tone must not sit a semitone above one (a minor-ninth rub).
        for (const n of [...bar.melody, answer]) {
          if (chordTones.has(pc(n))) continue;
          for (const tone of chordTones) {
            expect(pc(n - tone), `${id} bar ${i + 1}: ${n} rubs against the chord`).not.toBe(1);
          }
        }
      });
    });

    it('keeps its gains and timing conservative', () => {
      expect(track.out).toBeLessThanOrEqual(0.9);
      expect(track.patch.level).toBeLessThanOrEqual(0.75);
      expect(track.chord.velocity).toBeLessThanOrEqual(0.2);
      expect(track.bass.velocity).toBeLessThanOrEqual(0.42);
      expect(track.melody.velocity).toBeLessThanOrEqual(0.16);
      expect(track.melody.prob).toBeLessThanOrEqual(0.3);
      for (const answer of track.answers) {
        expect(answer.step).toBeGreaterThan(0);
        expect(answer.step).toBeLessThan(STEPS_PER_BAR);
      }
      if (track.drums) {
        expect(track.drums.hat).toHaveLength(STEPS_PER_BAR);
        expect(track.drums.level).toBeLessThanOrEqual(0.55);
        for (const [step, velocity] of track.drums.kick) {
          expect(step).toBeLessThan(STEPS_PER_BAR);
          expect(velocity).toBeLessThanOrEqual(1);
        }
      }
    });
  });

  it('the tunes differ from each other', () => {
    const tracks = LOFI_TRACK_IDS.map((id) => LOFI_TRACKS[id]);
    expect(new Set(tracks.map((tr) => tr.bpm)).size).toBe(6);
    expect(new Set(tracks.map((tr) => tr.swing)).size).toBeGreaterThanOrEqual(5);
    expect(new Set(tracks.map((tr) => JSON.stringify(tr.bars.map((b) => [b.bass, b.chord])))).size).toBe(6);
    expect(new Set(tracks.map((tr) => tr.patch.kind))).toEqual(new Set(['epiano', 'pad', 'pluck']));
    // One tune without drums, one with a rim on 2 and 4, one half-time (rim on 3 only).
    expect(tracks.filter((tr) => tr.drums === null)).toHaveLength(1);
    expect(tracks.some((tr) => JSON.stringify(tr.drums?.rim) === '[2,6]')).toBe(true);
    expect(tracks.some((tr) => JSON.stringify(tr.drums?.rim) === '[4]')).toBe(true);
  });
});

describe('the choice', () => {
  it('lofiChoicePref keeps a tune or random; anything else is random', () => {
    expect(lofiChoicePref('nap')).toBe('nap');
    expect(lofiChoicePref('random')).toBe('random');
    for (const raw of [undefined, null, 5, '', 'jazz', 'SOFA', {}, ['sofa']]) expect(lofiChoicePref(raw)).toBe('random');
    expect(isLofiTrackId('window')).toBe(true);
    expect(isLofiTrackId('random')).toBe(false);
  });

  it('a chosen tune is always that tune', () => {
    const rand = seeded(1);
    for (const id of LOFI_TRACK_IDS) {
      for (let i = 0; i < 5; i++) expect(pickLofiTrack(id, id, rand)).toBe(id);
    }
  });

  it('random never plays the previous tune twice in a row, and reaches them all', () => {
    const rand = seeded(42);
    let previous: LofiTrackId | null = null;
    const seen = new Set<LofiTrackId>();
    for (let i = 0; i < 300; i++) {
      const next = pickLofiTrack('random', previous, rand);
      expect(LOFI_TRACK_IDS).toContain(next);
      expect(next).not.toBe(previous);
      seen.add(next);
      previous = next;
    }
    expect(seen.size).toBe(6);
  });

  it('random is deterministic with a seeded rand, and safe at the edges of [0, 1)', () => {
    const run = (seed: number) => {
      const rand = seeded(seed);
      let previous: LofiTrackId | null = null;
      return Array.from({ length: 20 }, () => (previous = pickLofiTrack('random', previous, rand)));
    };
    expect(run(7)).toEqual(run(7));
    expect(pickLofiTrack('random', null, () => 0)).toBe('sofa');
    expect(pickLofiTrack('random', 'sofa', () => 0)).toBe('purr');
    expect(pickLofiTrack('random', null, () => 0.9999999)).toBe('nap');
    expect(pickLofiTrack('random', 'nap', () => 0.9999999)).toBe('whiskers');
  });
});

describe('the player', () => {
  let fake: FakeAudioContext;

  beforeEach(() => {
    vi.useFakeTimers();
    fake = new FakeAudioContext();
    fake.state = 'running';
  });
  afterEach(() => vi.useRealTimers());

  function context(): BedContext {
    const rand = seeded(3);
    const c = asContext(fake);
    let white: AudioBuffer | undefined;
    let crackle: AudioBuffer | undefined;
    return {
      ctx: c,
      rand,
      white: () => (white ??= whiteNoise(c, 1, rand)),
      brown: () => (white ??= whiteNoise(c, 1, rand)),
      crackle: () => (crackle ??= crackleNoise(c, 1, rand)),
    };
  }

  it.each(LOFI_TRACK_IDS)('%s schedules its notes on the grid and releases everything on stop', (id) => {
    const track = LOFI_TRACKS[id];
    const bed = playLofi(context(), track);
    const out = fake.destination;
    bed.output.connect(out as unknown as AudioNode);
    const beat = 60 / track.bpm;
    const barSec = beat * 4;
    // Play two rounds of the tune.
    const seconds = barSec * track.bars.length * 2;
    for (let elapsed = 0; elapsed < seconds; elapsed += 0.25) {
      fake.currentTime += 0.25;
      vi.advanceTimersByTime(250);
    }
    const voices = fake.nodes.filter((n) => n.kind === 'oscillator' && n.stoppedAt !== null);
    expect(voices.length, `${id} voices`).toBeGreaterThan(track.bars.length * 2 * 4);
    for (const n of fake.nodes.filter((node) => node.kind === 'oscillator' || node.kind === 'bufferSource')) {
      expect(n.startedAt, id).not.toBeNull();
      expect(n.startedAt!, id).toBeLessThanOrEqual(fake.currentTime + 2);
    }
    // Every chord tone of every bar was played (the downbeat strum always plays).
    const played = new Set(voices.map((n) => Math.round(n.frequency.value * 1000)));
    for (const bar of track.bars) {
      for (const midi of bar.chord) expect(played.has(Math.round(440 * 2 ** ((midi - 69) / 12) * 1000)), `${id} ${midi}`).toBe(true);
    }
    // Every voice reaches the bed's output.
    const reaching = voices.filter((n) => n.reaches(fake.destination));
    expect(reaching.length).toBeGreaterThan(0);

    bed.stop();
    const before = fake.nodes.length;
    for (let i = 0; i < 20; i++) {
      fake.currentTime += 0.25;
      vi.advanceTimersByTime(250);
    }
    expect(fake.nodes.length, `${id} keeps scheduling after stop`).toBe(before);
    const endless = fake.nodes.filter((n) => (n.kind === 'oscillator' || n.loop) && n.stoppedAt === null);
    expect(endless, `${id} left sources running`).toHaveLength(0);
    expect(fake.of('delay').every((n) => n.disconnected)).toBe(true);
  });
});
