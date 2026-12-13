// scripts/split-meows.mjs: cutting the meows out of one recording (npm run sounds:meows).
import { describe, expect, it } from 'vitest';
import {
  CEILING_DBFS, cutMeow, encodeMp3, findSegments, loudness, matchLoudness, parseWav, PAD_AFTER_MS, PAD_BEFORE_MS,
  TARGET_DBFS,
} from '../../../scripts/split-meows.mjs';

const SR = 16_000;

/** Where the second burst gets a click before it:
 *  - `gap`: a 10 ms click 60 ms before it, with silence between (closer than a gap);
 *  - `noise`: a 10 ms click 90 ms before it, joined to it by low noise just above the threshold;
 *  - `hiss`: 100 ms of hiss, 30 ms of silence, a 6 ms click, 64 ms of silence, then the burst
 *    (every gap shorter than MIN_GAP_MS, so all of it is one cluster). */
type Lead = 'none' | 'gap' | 'noise' | 'hiss';

/** A 16-bit mono WAV: 3 tone bursts of different loudness, one 30 ms click, silence between. */
function syntheticWav(lead: Lead = 'none'): { bytes: Uint8Array; bursts: [number, number][] } {
  const seconds = 3;
  const samples = new Float32Array(SR * seconds);
  // A low noise floor, like a real room.
  for (let i = 0; i < samples.length; i++) samples[i] = 0.002 * Math.sin(i * 1.7);
  const bursts: [number, number][] = [[0.2, 0.6], [1.0, 1.5], [2.0, 2.3]];
  const levels = [0.5, 0.25, 0.8];
  bursts.forEach(([a, b], k) => {
    for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) samples[i] = levels[k] * Math.sin((2 * Math.PI * 600 * i) / SR);
  });
  // The click, between the second and third burst.
  for (let i = Math.round(1.75 * SR); i < Math.round(1.78 * SR); i++) samples[i] = 0.3 * (i % 2 ? 1 : -1);
  const fill = (from: number, to: number, at: (i: number) => number): void => {
    for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) samples[i] = at(i);
  };
  const click = (i: number): number => 0.4 * (i % 2 ? 1 : -1);
  // The threshold is 2% of the loudest burst (0.8): 0.016.
  const noise = (level: number) => (i: number): number => level * Math.sin(i * 2.3) * (0.8 + 0.2 * Math.sin(i * 0.37));
  if (lead === 'gap') fill(0.93, 0.94, click);
  if (lead === 'noise') {
    fill(0.91, 0.92, click);
    fill(0.92, 1.0, noise(0.025));
  }
  if (lead === 'hiss') {
    fill(0.8, 0.9, noise(0.03));
    fill(0.93, 0.936, click);
  }

  const data = samples.length * 2;
  const bytes = new Uint8Array(44 + data);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + data, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SR, true);
  view.setUint32(28, SR * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, data, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.round(s * 32767), true));
  return { bytes, bursts };
}

describe('split-meows', () => {
  it('finds the 3 bursts and drops the click', () => {
    const { bytes, bursts } = syntheticWav();
    const { samples, sampleRate } = parseWav(bytes);
    expect(sampleRate).toBe(SR);
    const segments = findSegments(samples, sampleRate);
    expect(segments).toHaveLength(3);
    segments.forEach(([a, b], k) => {
      // Within one 20 ms analysis window of the real edges.
      expect(Math.abs(a / SR - bursts[k][0])).toBeLessThanOrEqual(0.02);
      expect(Math.abs(b / SR - bursts[k][1])).toBeLessThanOrEqual(0.02);
    });
  });

  it('trims a click that sits just before a burst instead of starting the cut with it', () => {
    const { bytes, bursts } = syntheticWav('gap');
    const { samples, sampleRate } = parseWav(bytes);
    const segments = findSegments(samples, sampleRate);
    expect(segments).toHaveLength(3);
    expect(Math.abs(segments[1][0] / SR - bursts[1][0])).toBeLessThanOrEqual(0.02);
    // Without the trims the click would be bridged into the burst.
    expect(findSegments(samples, sampleRate, { maxClickMs: 0, clickRise: Infinity })[1][0] / SR).toBeLessThan(0.95);
  });

  /** The largest sample of a cut in its first `ms` milliseconds. */
  const headPeak = (cut: Float32Array, ms: number): number =>
    cut.subarray(0, Math.round((SR * ms) / 1000)).reduce((p, x) => Math.max(p, Math.abs(x)), 0);

  it('trims a click joined to the burst by low noise (no quiet window between them)', () => {
    const { bytes } = syntheticWav('noise');
    const { samples, sampleRate } = parseWav(bytes);
    // On the 20 ms grid the click, the noise and the burst are one run: the cut would start with the click.
    const coarse = findSegments(samples, sampleRate, { clickRise: Infinity });
    expect(coarse[1][0] / SR).toBeLessThanOrEqual(0.91);
    const segments = findSegments(samples, sampleRate);
    expect(segments).toHaveLength(3);
    const cut = cutMeow(samples, sampleRate, segments, 1);
    expect(cut.from / SR).toBeGreaterThanOrEqual(0.92);
    expect(cut.from / SR).toBeLessThan(0.95);
    // What comes before the burst is only the low noise, never the click (scaled by the cut's gain).
    expect(headPeak(cut.samples, 50)).toBeLessThan(0.03 * cut.gain);
  });

  it('trims hiss, then a click, before a burst, so the cut starts with the burst', () => {
    const { bytes, bursts } = syntheticWav('hiss');
    const { samples, sampleRate } = parseWav(bytes);
    // Without the fine scan the first run (the hiss, too long to be a click) starts the cut.
    expect(findSegments(samples, sampleRate, { clickRise: Infinity })[1][0] / SR).toBeLessThan(0.81);
    const segments = findSegments(samples, sampleRate);
    expect(segments).toHaveLength(3);
    expect(Math.abs(segments[1][0] / SR - bursts[1][0])).toBeLessThanOrEqual(0.02);
    const cut = cutMeow(samples, sampleRate, segments, 1);
    expect(cut.from / SR).toBeGreaterThanOrEqual(0.936);
    // Up to the burst: only the room's floor (0.002), never the click or the hiss.
    const beforeBurst = ((bursts[1][0] * SR - cut.from) / SR) * 1000;
    expect(beforeBurst).toBeGreaterThan(5);
    expect(headPeak(cut.samples, beforeBurst)).toBeLessThan(0.01 * cut.gain);
  });

  it('does not take the loud start of a burst for a click', () => {
    const { bytes, bursts } = syntheticWav();
    const { samples, sampleRate } = parseWav(bytes);
    // A sharp onset that stays loud: 4 ms at 0.8, then the burst at 0.25.
    for (let i = Math.round(1.0 * SR); i < Math.round(1.004 * SR); i++) samples[i] = 0.8 * (i % 2 ? 1 : -1);
    const segments = findSegments(samples, sampleRate);
    expect(Math.abs(segments[1][0] / SR - bursts[1][0])).toBeLessThanOrEqual(0.02);
    expect(segments[1]).toHaveLength(2);
  });

  it('pads, fades and normalizes each cut to the same peak', () => {
    const { bytes } = syntheticWav();
    const { samples, sampleRate } = parseWav(bytes);
    const segments = findSegments(samples, sampleRate);
    const target = 10 ** (TARGET_DBFS / 20);
    segments.forEach((segment, k) => {
      const cut = cutMeow(samples, sampleRate, segments, k);
      expect(cut.from).toBe(segment[0] - Math.round((SR * PAD_BEFORE_MS) / 1000));
      expect(cut.to).toBe(segment[1] + Math.round((SR * PAD_AFTER_MS) / 1000));
      const peak = cut.samples.reduce((p, s) => Math.max(p, Math.abs(s)), 0);
      expect(peak).toBeCloseTo(target, 3);
      expect(Math.abs(cut.samples[0])).toBe(0);
      expect(Math.abs(cut.samples[cut.samples.length - 1])).toBeLessThan(1e-3);
    });
  });

  it('matches the cuts in loudness, keeping every peak under the ceiling', () => {
    const sr = 8000;
    const tone = (amp: number, n: number, spike = 0): Float32Array => {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * 440 * i) / sr);
      if (spike) out[n >> 1] = spike;
      return out;
    };
    // Same peak, very different loudness (the third one is a quiet tone with one loud sample).
    const cuts = [tone(0.7, 4000), tone(0.5, 4000), tone(0.1, 4000, 0.7), tone(0.3, 4000)];
    const gains = matchLoudness(cuts, sr);
    expect(gains).toHaveLength(4);
    const after = cuts.map((cut) => loudness(cut, sr));
    for (const { rms } of after) expect(rms).toBeCloseTo(after[0].rms, 6);
    const ceiling = 10 ** (CEILING_DBFS / 20);
    for (const { peak } of after) expect(peak).toBeLessThanOrEqual(ceiling + 1e-6);
    // The spiky one sets the level: it is the one at the ceiling.
    expect(after[2].peak).toBeCloseTo(ceiling, 6);
  });

  it('matches to the median when every cut can reach it', () => {
    const sr = 8000;
    const cuts = [0.2, 0.3, 0.4].map((amp) => {
      const out = new Float32Array(4000);
      for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * 440 * i) / sr);
      return out;
    });
    matchLoudness(cuts, sr);
    for (const cut of cuts) expect(loudness(cut, sr).peak).toBeCloseTo(0.3, 3);
  });

  it('encodes a cut as an MP3 stream', async () => {
    const { bytes } = syntheticWav();
    const { samples, sampleRate } = parseWav(bytes);
    const segments = findSegments(samples, sampleRate);
    const mp3 = await encodeMp3(cutMeow(samples, sampleRate, segments, 0).samples, sampleRate, 64);
    expect(mp3.length).toBeGreaterThan(500);
    // An MPEG audio frame sync: 11 set bits.
    expect(mp3[0]).toBe(0xff);
    expect(mp3[1] & 0xe0).toBe(0xe0);
  });
});
