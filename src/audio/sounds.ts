// One-shot sounds, synthesized (the meow also has recorded takes: playRecordedMeow, meows.ts).
// Each function schedules a self-contained voice on the context clock and lets it clean itself
// up; nothing is kept alive after the sound has decayed.
import { releaseWhenDone, type Rand } from './util';

const SILENT = 0.0001;

// --- Bell -------------------------------------------------------------------------------------
// A small struck bowl: sine partials at the inharmonic ratios of a free bar, each with its own
// exponential decay (high partials die first), plus a twin of the fundamental 1.6 Hz above it
// for the slow shimmer a real bowl has.
const BELL_FUNDAMENTAL_HZ = 396;
const BELL_PARTIALS = [
  { ratio: 1, gain: 1, decay: 1.9 },
  { ratio: 1.004, gain: 0.5, decay: 1.9 },
  { ratio: 2.756, gain: 0.42, decay: 1.25 },
  { ratio: 5.404, gain: 0.16, decay: 0.7 },
  { ratio: 8.933, gain: 0.05, decay: 0.35 },
] as const;
const BELL_ATTACK_SEC = 0.012;
const BELL_LEVEL = 0.16;

export function playBell(ctx: BaseAudioContext, dest: AudioNode, at: number): void {
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 3600;
  tone.Q.value = 0.5;
  const out = ctx.createGain();
  out.gain.value = BELL_LEVEL;
  tone.connect(out);
  out.connect(dest);

  let last: OscillatorNode | null = null;
  for (const partial of BELL_PARTIALS) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = BELL_FUNDAMENTAL_HZ * partial.ratio;
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(partial.gain, at + BELL_ATTACK_SEC);
    env.gain.exponentialRampToValueAtTime(SILENT, at + partial.decay);
    osc.connect(env);
    env.connect(tone);
    osc.start(at);
    osc.stop(at + partial.decay + 0.05);
    if (partial.ratio === 1) last = osc;
  }
  if (last) releaseWhenDone(last, tone, out);
}

// --- Meow -------------------------------------------------------------------------------------
// Source/filter voice. Source: a sawtooth whose pitch rises then falls, with a little vibrato
// that fades in. Filter: three parallel band-passes (formants) that slide from a closed "mi"
// shape (low F1, high F2) through an open "a" to a rounder "o". The envelope starts half-closed
// for the "m" and never has a hard edge.
const MEOW_SEC = 0.46;
const MEOW_PEAK_AT = 0.15;
const MEOW_PITCH_HZ = [550, 800, 450] as const;
const MEOW_FORMANTS = [
  { hz: [400, 950, 600], q: 4, gain: 1 },
  { hz: [2400, 1600, 1000], q: 6, gain: 0.6 },
  { hz: [3300, 2900, 2700], q: 8, gain: 0.25 },
] as const;
const MEOW_OPEN_AT = 0.2;
const MEOW_LEVEL = 0.42;
const CHIME_GAP_SEC = 0.15;
const CHIME_NOTES_HZ = [783.99, 1046.5] as const; // G5 → C6, a rising fourth
const CHIME_SPACING_SEC = 0.14;
const CHIME_DECAY_SEC = 0.7;
/** After its last note starts, the chime is quiet enough for another sound (the bell) after this. */
const CHIME_SETTLE_SEC = 0.5;
const CHIME_LEVEL = 0.11;

/** Returns the context time when the meow and its chime have died down (see playChime). */
export function playMeow(ctx: BaseAudioContext, dest: AudioNode, at: number, rand: Rand): number {
  const end = at + MEOW_SEC;
  // Every meow is a few cents different, so it does not sound like a recording on repeat.
  const tune = 2 ** ((rand() - 0.5) * 0.05);

  const voice = ctx.createOscillator();
  voice.type = 'sawtooth';
  voice.frequency.setValueAtTime(MEOW_PITCH_HZ[0] * tune, at);
  voice.frequency.exponentialRampToValueAtTime(MEOW_PITCH_HZ[1] * tune, at + MEOW_PEAK_AT);
  voice.frequency.exponentialRampToValueAtTime(MEOW_PITCH_HZ[2] * tune, end);

  const vibrato = ctx.createOscillator();
  vibrato.type = 'sine';
  vibrato.frequency.value = 7;
  const vibratoDepth = ctx.createGain();
  vibratoDepth.gain.value = 0;
  vibratoDepth.gain.setValueAtTime(0, at);
  vibratoDepth.gain.linearRampToValueAtTime(10, at + 0.22);
  vibrato.connect(vibratoDepth);
  vibratoDepth.connect(voice.frequency);

  const soften = ctx.createBiquadFilter();
  soften.type = 'lowpass';
  soften.frequency.value = 4500;
  soften.Q.value = 0.5;

  const formantNodes: AudioNode[] = [];
  for (const formant of MEOW_FORMANTS) {
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = formant.q;
    band.frequency.setValueAtTime(formant.hz[0], at);
    band.frequency.exponentialRampToValueAtTime(formant.hz[1], at + MEOW_OPEN_AT);
    band.frequency.exponentialRampToValueAtTime(formant.hz[2], end);
    const level = ctx.createGain();
    level.gain.value = formant.gain;
    voice.connect(band);
    band.connect(level);
    level.connect(soften);
    formantNodes.push(band, level);
  }

  const env = ctx.createGain();
  env.gain.value = 0;
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(0.25, at + 0.05);
  env.gain.linearRampToValueAtTime(1, at + 0.16);
  env.gain.linearRampToValueAtTime(0.6, at + 0.32);
  env.gain.exponentialRampToValueAtTime(SILENT, end);
  const out = ctx.createGain();
  out.gain.value = MEOW_LEVEL;
  soften.connect(env);
  env.connect(out);
  out.connect(dest);

  voice.start(at);
  vibrato.start(at);
  voice.stop(end + 0.03);
  vibrato.stop(end + 0.03);
  releaseWhenDone(voice, vibratoDepth, ...formantNodes, soften, env, out);

  return playChime(ctx, dest, end + CHIME_GAP_SEC);
}

// --- Recorded meow ------------------------------------------------------------------------------
// One of the author's recordings (meows.ts picks which). When they were cut they were all brought
// to the same loudness (loudest 100 ms at about −11 dBFS RMS, peaks at −1 dBFS or below). This
// gain brings them in line with the bell and the synthesized meow, then the same chime.
export const MEOW_RECORDING_LEVEL = 0.5;

/** One recording alone, no chime (Ascolta on one of the user's meows). `gain` is the sound's own
 *  (the user's meows are matched to the bundled ones by it). Returns when it ends. */
export function playRecording(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, at: number, gain = 1): number {
  startRecording(ctx, dest, buffer, at, gain);
  return at + buffer.duration;
}

/** As playRecording, but returns the source, so the caller can stop it early (the trim preview). */
export function startRecording(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, at: number, gain = 1): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const out = ctx.createGain();
  out.gain.value = MEOW_RECORDING_LEVEL * gain;
  source.connect(out);
  out.connect(dest);
  source.start(at);
  releaseWhenDone(source, source, out);
  return source;
}

/** Returns the context time when the meow and its chime have died down (see playChime). */
export function playRecordedMeow(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, at: number, gain = 1): number {
  return playChime(ctx, dest, playRecording(ctx, dest, buffer, at, gain) + CHIME_GAP_SEC);
}

/** Two small glassy notes, so a completion is noticed even when the meow is barely audible.
 *  Returns the time from which another sound no longer lands on them. */
function playChime(ctx: BaseAudioContext, dest: AudioNode, at: number): number {
  const out = ctx.createGain();
  out.gain.value = CHIME_LEVEL;
  out.connect(dest);
  let last: OscillatorNode | null = null;
  CHIME_NOTES_HZ.forEach((hz, index) => {
    const start = at + index * CHIME_SPACING_SEC;
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(1, start + 0.006);
    env.gain.exponentialRampToValueAtTime(SILENT, start + CHIME_DECAY_SEC);
    env.connect(out);
    for (const [ratio, gain] of [[1, 1], [2, 0.18], [3.01, 0.06]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz * ratio;
      const level = ctx.createGain();
      level.gain.value = gain;
      osc.connect(level);
      level.connect(env);
      osc.start(start);
      osc.stop(start + CHIME_DECAY_SEC + 0.05);
      last = osc;
    }
  });
  if (last) releaseWhenDone(last, out);
  return at + (CHIME_NOTES_HZ.length - 1) * CHIME_SPACING_SEC + CHIME_SETTLE_SEC;
}

// --- Tick -------------------------------------------------------------------------------------
// Rendered once into two 60 ms buffers (tick and tock), then replayed: one buffer source per
// second is all a ticking clock costs. Each is a short damped sine "knock" plus a softer,
// low-passed noise click; the tock is tuned lower.
const TICK_SEC = 0.06;
const TICK_BODY_HZ = [1900, 1500] as const;
// Loud enough to be heard on laptop speakers at the default volume (the bell peaks around 0.3).
export const TICK_LEVEL = 0.15;

export function renderTick(ctx: BaseAudioContext, kind: 0 | 1, rand: Rand): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.max(8, Math.floor(sr * TICK_SEC));
  const buffer = ctx.createBuffer(1, n, sr);
  const data = buffer.getChannelData(0);
  const hz = TICK_BODY_HZ[kind];
  const fadeFrom = n - Math.max(1, Math.floor(sr * 0.002));
  let smooth = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const body = Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / 0.007);
    smooth += 0.35 * (rand() * 2 - 1 - smooth);
    const click = smooth * Math.exp(-t / 0.0025);
    const attack = Math.min(1, t / 0.0008);
    const tail = i >= fadeFrom ? (n - 1 - i) / (n - 1 - fadeFrom || 1) : 1;
    data[i] = attack * tail * (0.55 * body + 0.45 * click);
  }
  return buffer;
}

export function playTick(
  ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, at: number,
): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(dest);
  source.start(at);
  releaseWhenDone(source, source);
  return source;
}
