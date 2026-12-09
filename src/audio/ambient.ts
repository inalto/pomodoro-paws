// Ambient beds, generated live: nothing here is a recording and nothing has a loop point you
// could hear. Continuous layers are looped noise shaped by filters and slow LFOs with unrelated
// periods; events (droplets, clinks, notes) are drawn at random by a lookahead scheduler.
// A bed costs nothing until it is created and frees everything in `stop()`.
import type { AmbientId } from '@/types';
import { lookahead, midiToHz, releaseWhenDone, type Rand } from './util';

export interface BedContext {
  ctx: BaseAudioContext;
  rand: Rand;
  /** Shared, lazily rendered noise buffers. */
  white(): AudioBuffer;
  brown(): AudioBuffer;
  crackle(): AudioBuffer;
}

export interface Bed {
  /** Connect this to the bed's mixer gain. */
  output: AudioNode;
  /** Stop every source and timer and disconnect every node. */
  stop(): void;
}

const SILENT = 0.0001;

/** Keeps track of the long-lived nodes of a bed so they can all be released at once. */
class Rack {
  private nodes: AudioNode[] = [];
  private sources: AudioScheduledSourceNode[] = [];
  private cleanups: (() => void)[] = [];

  constructor(readonly bc: BedContext) {}

  gain(value: number): GainNode {
    const node = this.bc.ctx.createGain();
    node.gain.value = value;
    this.nodes.push(node);
    return node;
  }

  filter(type: BiquadFilterType, hz: number, q = 0.707): BiquadFilterNode {
    const node = this.bc.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    this.nodes.push(node);
    return node;
  }

  /** A looping noise source, started at a random offset. */
  noise(buffer: AudioBuffer, rate = 1): AudioBufferSourceNode {
    const node = this.bc.ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    node.playbackRate.value = rate;
    node.start(0, this.bc.rand() * buffer.duration);
    this.nodes.push(node);
    this.sources.push(node);
    return node;
  }

  /** A sine LFO adding ±depth to `target`. */
  lfo(hz: number, depth: number, target: AudioParam): void {
    const osc = this.bc.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = hz;
    const amount = this.gain(depth);
    osc.connect(amount);
    amount.connect(target);
    osc.start();
    this.nodes.push(osc);
    this.sources.push(osc);
  }

  pan(value: number): AudioNode {
    const node = makePanner(this.bc.ctx, value);
    this.nodes.push(node);
    return node;
  }

  onStop(cleanup: () => void): void {
    this.cleanups.push(cleanup);
  }

  stop(): void {
    for (const cleanup of this.cleanups) cleanup();
    for (const source of this.sources) {
      try { source.stop(); } catch { /* already stopped */ }
    }
    for (const node of this.nodes) node.disconnect();
    this.cleanups = [];
    this.sources = [];
    this.nodes = [];
  }
}

function makePanner(ctx: BaseAudioContext, value: number): AudioNode {
  if (typeof ctx.createStereoPanner !== 'function') return ctx.createGain();
  const node = ctx.createStereoPanner();
  node.pan.value = value;
  return node;
}

function chain(...nodes: AudioNode[]): void {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
}

/** Exponentially distributed waiting time: events that arrive "at random". */
const randomGap = (rand: Rand, meanSec: number): number => -Math.log(1 - rand() * 0.999) * meanSec;

// --- Rain -------------------------------------------------------------------------------------
// Three noise layers (broad hiss, a low rumble as on a roof, a mid "patter" band whose level
// drifts like gusts) and individual droplets: 30–60 ms narrow-band noise ticks at random
// pitches, loudness and stereo position, about five a second.
const RAIN_DROP_MEAN_SEC = 0.2;

function createRain(bc: BedContext): Bed {
  const { ctx, rand } = bc;
  const rack = new Rack(bc);
  const out = rack.gain(0.8);

  chain(rack.noise(bc.white()), rack.filter('highpass', 400), rack.filter('lowpass', 7000, 0.5), rack.gain(0.16), out);
  chain(rack.noise(bc.brown()), rack.filter('lowpass', 500), rack.gain(0.5), out);

  const patter = rack.gain(0.09);
  rack.lfo(0.11, 0.035, patter.gain);
  rack.lfo(0.047, 0.02, patter.gain);
  chain(rack.noise(bc.white(), 1.37), rack.filter('bandpass', 2600, 0.7), patter, out);

  const drop = (at: number): void => {
    const white = bc.white();
    const source = ctx.createBufferSource();
    source.buffer = white;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1500 + rand() ** 2 * 4500;
    band.Q.value = 9;
    const env = ctx.createGain();
    const length = 0.03 + rand() * 0.03;
    env.gain.value = 0;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.25 + rand() * 0.65, at + 0.002);
    env.gain.exponentialRampToValueAtTime(SILENT, at + length);
    const pan = makePanner(ctx, rand() * 1.6 - 0.8);
    chain(source, band, env, pan, out);
    source.start(at, rand() * Math.max(0, white.duration - 0.2), length + 0.02);
    releaseWhenDone(source, source, band, env, pan);
  };

  let next = 0;
  rack.onStop(lookahead(ctx, (from, to) => {
    if (next < from) next = from + randomGap(rand, RAIN_DROP_MEAN_SEC);
    while (next < to) {
      drop(next);
      next += randomGap(rand, RAIN_DROP_MEAN_SEC);
    }
  }));

  return { output: out, stop: () => rack.stop() };
}

// --- Café -------------------------------------------------------------------------------------
// Room tone (brown noise, low-passed), a murmur of three "voices" — noise confined to the speech
// band, each with its own syllable-rate and phrase-rate amplitude wobble and a wandering centre
// frequency, so it sounds like talk you cannot make out — and now and then a soft cup or spoon.
const CAFE_VOICES = [
  { hz: 320, syllable: 3.1, phrase: 0.21, wander: 0.37, pan: -0.5 },
  { hz: 520, syllable: 4.3, phrase: 0.33, wander: 0.53, pan: 0.1 },
  { hz: 800, syllable: 5.2, phrase: 0.17, wander: 0.71, pan: 0.6 },
] as const;
const CLINK_RATIOS = [[1, 1], [2.41, 0.5], [3.87, 0.25]] as const;
const CLINK_GAP_SEC = [4, 14] as const;

function createCafe(bc: BedContext): Bed {
  const { ctx, rand } = bc;
  const rack = new Rack(bc);
  const out = rack.gain(0.85);

  chain(rack.noise(bc.brown()), rack.filter('lowpass', 260), rack.gain(0.42), out);
  chain(rack.noise(bc.white(), 0.9), rack.filter('bandpass', 1000, 0.6), rack.gain(0.018), out);

  const muffle = rack.filter('lowpass', 1500, 0.5);
  muffle.connect(out);
  CAFE_VOICES.forEach((voice, index) => {
    const band = rack.filter('bandpass', voice.hz, 2.5);
    rack.lfo(voice.wander, voice.hz * 0.22, band.frequency);
    const talk = rack.gain(0.55);
    rack.lfo(voice.syllable, 0.3, talk.gain);
    rack.lfo(voice.phrase, 0.25, talk.gain);
    chain(rack.noise(bc.white(), 0.8 + index * 0.17), band, talk, rack.gain(1.5), rack.pan(voice.pan), muffle);
  });

  const hit = (at: number, hz: number, peak: number, position: number): void => {
    const decay = 0.18 + rand() * 0.15;
    let last: OscillatorNode | null = null;
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + 0.002);
    env.gain.exponentialRampToValueAtTime(SILENT, at + decay);
    const pan = makePanner(ctx, position);
    chain(env, pan, out);
    for (const [ratio, gain] of CLINK_RATIOS) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz * ratio;
      const level = ctx.createGain();
      level.gain.value = gain;
      chain(osc, level, env);
      osc.start(at);
      osc.stop(at + decay + 0.03);
      last = osc;
    }
    if (last) releaseWhenDone(last, env, pan);
  };

  const clink = (at: number): void => {
    const position = rand() * 1.4 - 0.7;
    const hz = 2200 + rand() * 1600;
    const peak = 0.02 + rand() * 0.02;
    hit(at, hz, peak, position);
    if (rand() < 0.4) hit(at + 0.09 + rand() * 0.07, hz * 1.02, peak * 0.6, position);
  };

  const gap = (): number => CLINK_GAP_SEC[0] + rand() * (CLINK_GAP_SEC[1] - CLINK_GAP_SEC[0]);
  let next = ctx.currentTime + gap();
  rack.onStop(lookahead(ctx, (from, to) => {
    if (next < from) next = from + gap();
    while (next < to) {
      clink(next);
      next += gap();
    }
  }));

  return { output: out, stop: () => rack.stop() };
}

// --- Lo-fi ------------------------------------------------------------------------------------
// 72 bpm, swung eighths, four bars that go round: Fmaj7 – Em7 – Dm9 – Cmaj9. The chord is
// strummed on the downbeat and sometimes answered later in the bar; a sparse melody wanders over
// the chord tones; a soft sine kick and a noise hat keep time. Voicings repeat, the performance
// does not: answers, melody, ghost notes and velocities are drawn afresh every bar.
// The patch is a two-operator FM electric piano (sine carrier, sine modulator at the same pitch
// whose depth falls quickly after the attack), low-passed. Everything musical passes through a
// short delay whose time is slowly modulated — the pitch wobble of a tired tape — and a vinyl
// layer (hiss + random pops) sits on top.
export const LOFI_BPM = 72;
const BEAT_SEC = 60 / LOFI_BPM;
const SWING = 0.58; // where the off-beat eighth falls inside the beat (0.5 = straight)
const STEPS_PER_BAR = 8;
const LOFI_BARS = [
  { chord: [53, 57, 60, 64], bass: 41, melody: [69, 72, 76, 79] },
  { chord: [52, 55, 59, 62], bass: 40, melody: [67, 71, 74, 76] },
  { chord: [50, 53, 57, 60, 64], bass: 38, melody: [65, 69, 72, 76] },
  { chord: [48, 52, 55, 59, 62], bass: 36, melody: [64, 67, 71, 74] },
] as const;

function createLofi(bc: BedContext): Bed {
  const { ctx, rand } = bc;
  const rack = new Rack(bc);
  const out = rack.gain(0.9);

  // Tape: modulated delay (wow ≈ ±3 cents at 0.09 Hz, flutter ≈ ±7 cents at 0.55 Hz) → dull top.
  const tape = ctx.createDelay(0.1);
  tape.delayTime.value = 0.025;
  rack.onStop(() => tape.disconnect());
  rack.lfo(0.55, 0.0012, tape.delayTime);
  rack.lfo(0.09, 0.003, tape.delayTime);
  chain(tape, rack.filter('lowpass', 3200, 0.5), out);

  const keys = rack.gain(0.4);
  rack.lfo(4.2, 0.02, keys.gain); // a breath of tremolo
  const keysFilter = rack.filter('lowpass', 1600, 0.6);
  chain(keysFilter, keys, tape);
  const drums = rack.gain(0.55);
  drums.connect(tape);

  chain(rack.noise(bc.crackle()), rack.filter('highpass', 1200), rack.gain(0.05), out);
  chain(rack.noise(bc.white()), rack.filter('bandpass', 4000, 0.4), rack.gain(0.006), out);

  const note = (at: number, midi: number, velocity: number, length: number): void => {
    const hz = midiToHz(midi);
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = hz;
    const modulator = ctx.createOscillator();
    modulator.type = 'sine';
    modulator.frequency.value = hz;
    const depth = ctx.createGain();
    depth.gain.value = 0;
    depth.gain.setValueAtTime(hz * 1.4 * (0.6 + velocity), at);
    depth.gain.exponentialRampToValueAtTime(hz * 0.25, at + 0.35);
    chain(modulator, depth);
    depth.connect(carrier.frequency);
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(velocity, at + 0.01);
    env.gain.exponentialRampToValueAtTime(velocity * 0.35, at + Math.min(0.5, length * 0.5));
    env.gain.exponentialRampToValueAtTime(SILENT, at + length);
    chain(carrier, env, keysFilter);
    carrier.start(at);
    modulator.start(at);
    carrier.stop(at + length + 0.03);
    modulator.stop(at + length + 0.03);
    releaseWhenDone(carrier, depth, env);
  };

  const kick = (at: number, velocity: number): void => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, at);
    osc.frequency.exponentialRampToValueAtTime(42, at + 0.11);
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.9 * velocity, at + 0.004);
    env.gain.exponentialRampToValueAtTime(SILENT, at + 0.3);
    chain(osc, env, drums);
    osc.start(at);
    osc.stop(at + 0.33);
    releaseWhenDone(osc, env);
  };

  const hat = (at: number, velocity: number): void => {
    const white = bc.white();
    const source = ctx.createBufferSource();
    source.buffer = white;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 7000;
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.07 * velocity, at + 0.002);
    env.gain.exponentialRampToValueAtTime(SILENT, at + 0.045);
    chain(source, high, env, drums);
    source.start(at, rand() * Math.max(0, white.duration - 0.2), 0.07);
    releaseWhenDone(source, high, env);
  };

  let melodyIndex = 1;
  const playStep = (index: number, at: number): void => {
    const step = index % STEPS_PER_BAR;
    const bar = LOFI_BARS[Math.floor(index / STEPS_PER_BAR) % LOFI_BARS.length];
    const human = (): number => at + rand() * 0.008;
    const top = bar.chord.slice(-3);

    if (step === 0) {
      bar.chord.forEach((midi, i) => note(at + i * 0.018 + rand() * 0.004, midi, 0.2, BEAT_SEC * 3.2));
      note(at, bar.bass, 0.42, BEAT_SEC * 1.7);
      kick(at, 1);
    }
    if (step === 3 && rand() < 0.55) top.forEach((midi, i) => note(human() + i * 0.012, midi, 0.13, BEAT_SEC * 1.5));
    if (step === 4) {
      kick(at, 0.85);
      if (rand() < 0.5) note(human(), bar.bass + (rand() < 0.5 ? 7 : 0), 0.3, BEAT_SEC * 1.2);
    }
    if (step === 5 && rand() < 0.2) kick(at, 0.45);
    if (step === 6 && rand() < 0.35) top.forEach((midi, i) => note(human() + i * 0.012, midi, 0.12, BEAT_SEC * 1.2));

    const offbeat = step % 2 === 1;
    if (!offbeat || rand() > 0.1) {
      const accent = offbeat ? 0.4 : step % 4 === 2 ? 0.9 : 0.6;
      hat(human(), accent * (0.8 + rand() * 0.4));
    }

    if (step !== 0 && rand() < 0.28) {
      const move = rand() < 0.5 ? -1 : 1;
      melodyIndex = Math.min(bar.melody.length - 1, Math.max(0, melodyIndex + move));
      note(human(), bar.melody[melodyIndex], 0.15, BEAT_SEC * 1.1);
    }
  };

  // Step times come from the step number, not from adding intervals: no drift, and after a
  // stalled timer the missed steps are skipped while the bar position stays right.
  const origin = ctx.currentTime + 0.1;
  const stepTime = (index: number): number =>
    origin + (Math.floor(index / 2) + (index % 2 === 1 ? SWING : 0)) * BEAT_SEC;
  let nextStep = 0;
  rack.onStop(lookahead(ctx, (from, to) => {
    while (stepTime(nextStep) < to) {
      const at = stepTime(nextStep);
      if (at >= from) playStep(nextStep, at);
      nextStep++;
    }
  }));

  return { output: out, stop: () => rack.stop() };
}

export const AMBIENT_IDS: readonly AmbientId[] = ['rain', 'cafe', 'lofi'];

export const BEDS: Record<AmbientId, (bc: BedContext) => Bed> = {
  rain: createRain,
  cafe: createCafe,
  lofi: createLofi,
};
