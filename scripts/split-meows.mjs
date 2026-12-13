#!/usr/bin/env node
// Cuts the recorded meows out of audio/miaows.wav (several meows one after another) and writes
// each one as its own small mono MP3 in src/assets/sounds/meows/, where the app picks one at
// random when a session ends (src/audio/meows.ts).
//
//   npm run sounds:meows            (same as: node scripts/split-meows.mjs)
//   node scripts/split-meows.mjs --in other.wav --out some/dir
//
// Pure Node, no native tools: the WAV is parsed here, the MP3 is encoded by lamejs (a JavaScript
// port of LAME, devDependency). Running it again on the same WAV gives the same files.
//
// How a meow is found: the file is cut in 20 ms windows; a window is "sound" when its peak is
// above 2% of the file's peak. Runs of sound windows are the meows; gaps shorter than MIN_GAP_MS
// are bridged (a meow can dip for an instant), and runs shorter than MIN_MEOW_MS are clicks and
// are dropped. A click just before or after a meow (a bridged run of at most MAX_CLICK_MS at
// either end) is trimmed off too, so a cut does not start with a tick and a stretch of silence.
// The 20 ms grid is too coarse for a click joined to the meow by low noise, or one that comes
// after a stretch of hiss: so the first CLICK_SCAN_MS of each meow are also scanned at
// CLICK_RES_MS. A click there is a window that jumps out of the noise floor (more than CLICK_RISE
// times the loudest of the CLICK_PRE_MS before it, which stayed under the threshold) and falls
// back within CLICK_DECAY_MS, under the threshold or to a CLICK_RISE-th of its peak. The meow then starts where the sound comes back
// after the last such click, and its cut never reaches back into the click (nor the hiss before).
// Each meow gets a little air around it (never past the middle of the gap to its neighbours), a
// short fade at both ends so it starts and stops without a click, and a peak normalization to
// TARGET_DBFS. Then the cuts are matched in loudness (matchLoudness): each one's loudest
// LOUDNESS_WINDOW_MS (RMS) is brought to the same level, the median of the cuts, or lower if a
// cut could only reach the median with its peak above CEILING_DBFS. Gain only: no compression,
// so each meow keeps the recording's dynamics.

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WINDOW_MS = 20;
export const THRESHOLD = 0.02;
export const MIN_GAP_MS = 100;
export const MIN_MEOW_MS = 150;
export const MAX_CLICK_MS = 40;
export const CLICK_SCAN_MS = 400;
export const CLICK_RES_MS = 2;
export const CLICK_RISE = 5;
export const CLICK_PRE_MS = 30;
export const CLICK_DECAY_MS = 30;
export const PAD_BEFORE_MS = 15;
export const PAD_AFTER_MS = 60;
export const FADE_IN_MS = 5;
export const FADE_OUT_MS = 30;
export const TARGET_DBFS = -3;
export const LOUDNESS_WINDOW_MS = 100;
export const CEILING_DBFS = -1;
export const MP3_KBPS = 80;

/** Reads a PCM WAV (8/16/24/32-bit integer or 32-bit float). Several channels are mixed to mono. */
export function parseWav(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a RIFF/WAVE file');
  let fmt = null;
  let data = null;
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ') {
      let format = view.getUint16(body, true);
      // WAVE_FORMAT_EXTENSIBLE: the real format is the first two bytes of the sub-format GUID.
      if (format === 0xfffe && size >= 26) format = view.getUint16(body + 24, true);
      fmt = {
        format,
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (id === 'data') {
      data = { at: body, size: Math.min(size, bytes.byteLength - body) };
    }
    at = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV without fmt or data chunk');
  const { format, channels, sampleRate, bits } = fmt;
  const bytesPer = bits / 8;
  if (!(format === 1 && [8, 16, 24, 32].includes(bits)) && !(format === 3 && bits === 32)) {
    throw new Error(`unsupported WAV format ${format}, ${bits} bit`);
  }
  const frames = Math.floor(data.size / (bytesPer * channels));
  const samples = new Float32Array(frames);
  const read = (at) => {
    if (format === 3) return view.getFloat32(at, true);
    if (bits === 8) return (view.getUint8(at) - 128) / 128;
    if (bits === 16) return view.getInt16(at, true) / 32768;
    if (bits === 24) {
      const v = view.getUint8(at) | (view.getUint8(at + 1) << 8) | (view.getInt8(at + 2) << 16);
      return v / 8388608;
    }
    return view.getInt32(at, true) / 2147483648;
  };
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += read(data.at + (i * channels + c) * bytesPer);
    samples[i] = sum / channels;
  }
  return { sampleRate, samples };
}

/**
 * The meows, as [start, end) sample ranges of the unpadded sound, with a third value when a click
 * was trimmed off the start: the first sample the cut may include (where that click has ended).
 * Options override the constants above (the tests use them); clicks shorter than `minMeowMs` are
 * left out.
 */
export function findSegments(samples, sampleRate, options = {}) {
  const {
    windowMs = WINDOW_MS, threshold = THRESHOLD, minGapMs = MIN_GAP_MS, minMeowMs = MIN_MEOW_MS,
    maxClickMs = MAX_CLICK_MS, clickScanMs = CLICK_SCAN_MS, clickResMs = CLICK_RES_MS,
    clickRise = CLICK_RISE, clickPreMs = CLICK_PRE_MS, clickDecayMs = CLICK_DECAY_MS,
  } = options;
  const win = Math.max(1, Math.round((sampleRate * windowMs) / 1000));
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  if (peak === 0) return [];
  const level = peak * threshold;
  const runs = [];
  let start = -1;
  for (let at = 0; at < samples.length; at += win) {
    const end = Math.min(samples.length, at + win);
    let loud = false;
    for (let i = at; i < end; i++) {
      if (Math.abs(samples[i]) > level) {
        loud = true;
        break;
      }
    }
    if (loud && start < 0) start = at;
    if (!loud && start >= 0) {
      runs.push([start, at]);
      start = -1;
    }
  }
  if (start >= 0) runs.push([start, samples.length]);
  const minGap = (sampleRate * minGapMs) / 1000;
  const clusters = [];
  for (const run of runs) {
    const last = clusters[clusters.length - 1];
    if (last && run[0] - last[last.length - 1][1] < minGap) last.push(run);
    else clusters.push([run]);
  }
  const maxClick = (sampleRate * maxClickMs) / 1000;
  const isClick = ([a, b]) => b - a <= maxClick;
  for (const cluster of clusters) {
    while (cluster.length > 1 && isClick(cluster[0])) cluster.shift();
    while (cluster.length > 1 && isClick(cluster[cluster.length - 1])) cluster.pop();
  }
  const minLen = (sampleRate * minMeowMs) / 1000;
  const ms = (n) => Math.max(1, Math.round((sampleRate * n) / 1000));
  const res = ms(clickResMs);
  const peakOf = (from, to) => {
    let p = 0;
    for (let i = Math.max(0, from); i < Math.min(samples.length, to); i++) p = Math.max(p, Math.abs(samples[i]));
    return p;
  };
  const firstWindow = (from, to, test) => {
    for (let k = from; k < to; k += res) if (test(peakOf(k, k + res))) return k;
    return -1;
  };
  /** [start, end] after the clicks at the beginning, plus where the last of them ended. */
  const skipClicks = (a, b) => {
    let start = a;
    let clickEnd = -1;
    const scanEnd = Math.min(b, a + ms(clickScanMs));
    for (let j = a; j < scanEnd; j += res) {
      const p = peakOf(j, j + res);
      const pre = peakOf(j - ms(clickPreMs), j);
      if (pre > level || p <= level || p <= clickRise * pre) continue;
      // Back down: under the threshold, or, where low noise goes on, CLICK_RISE times lower.
      const decayEnd = Math.min(b, j + res + ms(clickDecayMs));
      let back = firstWindow(j + res, decayEnd, (q) => q <= level);
      if (back < 0) back = firstWindow(j + res, decayEnd, (q) => q <= p / clickRise);
      if (back < 0) continue;
      const again = firstWindow(back, b, (q) => q > level);
      if (again < 0) break;
      clickEnd = back;
      start = again;
      j = back - res;
    }
    return clickEnd < 0 ? [a, b] : [start, b, clickEnd];
  };
  return clusters
    .map((cluster) => skipClicks(cluster[0][0], cluster[cluster.length - 1][1]))
    .filter(([a, b]) => b - a >= minLen);
}

/**
 * Cuts one meow with its padding (clamped to the file and to the middle of the gaps around it),
 * fades both ends and scales it so its peak is at `targetDbfs`.
 */
export function cutMeow(samples, sampleRate, segments, index, options = {}) {
  const {
    padBeforeMs = PAD_BEFORE_MS, padAfterMs = PAD_AFTER_MS,
    fadeInMs = FADE_IN_MS, fadeOutMs = FADE_OUT_MS, targetDbfs = TARGET_DBFS,
  } = options;
  const [a, b, clickEnd = 0] = segments[index];
  const prev = segments[index - 1];
  const next = segments[index + 1];
  const floor = Math.max(clickEnd, prev ? Math.ceil((prev[1] + a) / 2) : 0);
  const ceil = next ? Math.floor((b + next[0]) / 2) : samples.length;
  const from = Math.max(floor, a - Math.round((sampleRate * padBeforeMs) / 1000));
  const to = Math.min(ceil, b + Math.round((sampleRate * padAfterMs) / 1000));
  const out = samples.slice(from, to);
  const fadeIn = Math.min(out.length, Math.round((sampleRate * fadeInMs) / 1000));
  const fadeOut = Math.min(out.length, Math.round((sampleRate * fadeOutMs) / 1000));
  for (let i = 0; i < fadeIn; i++) out[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) out[out.length - 1 - i] *= i / fadeOut;
  let peak = 0;
  for (const s of out) peak = Math.max(peak, Math.abs(s));
  const gain = peak > 0 ? 10 ** (targetDbfs / 20) / peak : 1;
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return { samples: out, from, to, gain };
}

/** Peak and loudest `windowMs` RMS (windows overlapping by half) of a cut. */
export function loudness(samples, sampleRate, windowMs = LOUDNESS_WINDOW_MS) {
  const win = Math.max(1, Math.min(samples.length, Math.round((sampleRate * windowMs) / 1000)));
  const hop = Math.max(1, Math.floor(win / 2));
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  let rms = 0;
  for (let at = 0; at + win <= samples.length; at += hop) {
    let sum = 0;
    for (let i = at; i < at + win; i++) sum += samples[i] * samples[i];
    rms = Math.max(rms, Math.sqrt(sum / win));
  }
  return { peak, rms };
}

/**
 * Scales the cuts (in place) so their loudest `windowMs` RMS is the same: the median of the cuts,
 * or lower if one of them could only reach the median with its peak above `ceilingDbfs` (then all
 * are at the level that one can reach). Returns each cut's gain.
 */
export function matchLoudness(cuts, sampleRate, options = {}) {
  const { windowMs = LOUDNESS_WINDOW_MS, ceilingDbfs = CEILING_DBFS } = options;
  const ceiling = 10 ** (ceilingDbfs / 20);
  const levels = cuts.map((cut) => loudness(cut, sampleRate, windowMs));
  const audible = levels.filter((l) => l.rms > 0);
  if (audible.length === 0) return cuts.map(() => 1);
  const sorted = audible.map((l) => l.rms).sort((x, y) => x - y);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const reachable = Math.min(...audible.map((l) => (l.rms * ceiling) / l.peak));
  const target = Math.min(median, reachable);
  return cuts.map((cut, i) => {
    const gain = levels[i].rms > 0 ? target / levels[i].rms : 1;
    for (let j = 0; j < cut.length; j++) cut[j] *= gain;
    return gain;
  });
}

/** Mono MP3 of float samples in [-1, 1]. */
export async function encodeMp3(samples, sampleRate, kbps = MP3_KBPS) {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = Math.round(s < 0 ? s * 32768 : s * 32767);
  }
  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const parts = [];
  const block = 1152 * 8;
  for (let i = 0; i < pcm.length; i += block) {
    const chunk = encoder.encodeBuffer(pcm.subarray(i, i + block));
    if (chunk.length) parts.push(Uint8Array.from(chunk));
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(Uint8Array.from(tail));
  const size = parts.reduce((n, p) => n + p.length, 0);
  const mp3 = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    mp3.set(p, at);
    at += p.length;
  }
  return mp3;
}

async function main(argv) {
  const opt = (flag, fallback) => {
    const at = argv.indexOf(flag);
    return at === -1 || argv[at + 1] === undefined ? fallback : argv[at + 1];
  };
  const root = fileURLToPath(new URL('..', import.meta.url));
  const input = resolve(root, opt('--in', 'audio/miaows.wav'));
  const outDir = resolve(root, opt('--out', 'src/assets/sounds/meows'));
  const { samples, sampleRate } = parseWav(readFileSync(input));
  const segments = findSegments(samples, sampleRate);
  if (segments.length === 0) throw new Error(`no meow found in ${input}`);
  mkdirSync(outDir, { recursive: true });
  // Old files go first, so a WAV with fewer meows does not leave stale ones behind.
  for (const name of readdirSync(outDir)) if (/^meow-\d+\.mp3$/.test(name)) rmSync(join(outDir, name));
  let total = 0;
  const meows = segments.map((_, i) => cutMeow(samples, sampleRate, segments, i));
  const matched = matchLoudness(meows.map((meow) => meow.samples), sampleRate);
  const s = (n) => (n / sampleRate).toFixed(3);
  const db = (v) => (20 * Math.log10(v)).toFixed(1);
  for (let i = 0; i < segments.length; i++) {
    const meow = meows[i];
    const { peak, rms } = loudness(meow.samples, sampleRate);
    const mp3 = await encodeMp3(meow.samples, sampleRate);
    const name = `meow-${String(i + 1).padStart(2, '0')}.mp3`;
    writeFileSync(join(outDir, name), mp3);
    total += mp3.length;
    console.log(
      `${name}  sound ${s(segments[i][0])}-${s(segments[i][1])} s  cut ${s(meow.from)}-${s(meow.to)} s` +
      `  gain ${db(meow.gain * matched[i])} dB  peak ${db(peak)} dBFS` +
      `  loudest ${LOUDNESS_WINDOW_MS} ms ${db(rms)} dBFS  ${mp3.length} B`,
    );
  }
  console.log(`${segments.length} meows, ${total} bytes, ${sampleRate} Hz mono ${MP3_KBPS} kbps -> ${outDir}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message ?? error);
    process.exit(1);
  });
}
