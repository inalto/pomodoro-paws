// Ambient beds, generated live: nothing here is a recording and nothing has a loop point you
// could hear. Continuous layers are looped noise shaped by filters and slow LFOs with unrelated
// periods; events (droplets, clinks, notes) are drawn at random by a lookahead scheduler.
// A bed costs nothing until it is created and frees everything in `stop()`.
import type { AmbientId, LofiTrackId } from '@/types';
import {
  LOFI_TRACK_IDS, LOFI_TRACKS, STEPS_PER_BAR, type EpianoPatch, type LofiTrack, type PadPatch, type PluckPatch,
} from './lofi-tracks';
import { lookahead, midiToHz, releaseWhenDone, type Rand } from './util';

export interface BedContext {
  ctx: BaseAudioContext;
  rand: Rand;
  /** Shared, lazily rendered noise buffers. */
  white(): AudioBuffer;
  brown(): AudioBuffer;
  crackle(): AudioBuffer;
  /** The tune the lo-fi bed plays (the other beds ignore it). */
  lofiTrack?: LofiTrackId;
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
// One player for every tune of lofi-tracks.ts. A tune is a few bars of voiced chords that go
// round; the chord is strummed on the downbeat and sometimes answered later in the bar, the bass
// may answer too, a sparse melody steps through the notes allowed over the chord, and the drums (if
// the tune has any) keep time. Voicings repeat, the performance does not: answers, melody, ghost
// notes and velocities are drawn afresh every bar.
// The keys are one of three patches: a two-operator FM electric piano (whose modulation depth falls
// quickly after the attack), a slow detuned pad or a muted pluck. Everything musical passes through
// a short delay whose time is slowly modulated — the pitch wobble of a tired tape — and a vinyl
// layer (hiss + random pops) sits on top. Which tune: `BedContext.lofiTrack` (the first one when
// it is not given).

function createLofi(bc: BedContext): Bed {
  return playLofi(bc, LOFI_TRACKS[bc.lofiTrack ?? LOFI_TRACK_IDS[0]]);
}

export function playLofi(bc: BedContext, track: LofiTrack): Bed {
  const { ctx, rand } = bc;
  const rack = new Rack(bc);
  const out = rack.gain(track.out);
  const beat = 60 / track.bpm;
  const { patch } = track;

  // Tape: modulated delay (wow at 0.09 Hz, flutter at 0.55 Hz) → dull top.
  const tape = ctx.createDelay(0.1);
  tape.delayTime.value = 0.025;
  rack.onStop(() => tape.disconnect());
  rack.lfo(0.55, track.tape.flutter, tape.delayTime);
  rack.lfo(0.09, track.tape.wow, tape.delayTime);
  chain(tape, rack.filter('lowpass', track.tape.tone, 0.5), out);

  const keys = rack.gain(patch.level);
  if (patch.tremoloDepth > 0) rack.lfo(patch.tremoloHz, patch.tremoloDepth, keys.gain);
  const keysFilter = rack.filter('lowpass', patch.cutoff, 0.6);
  chain(keysFilter, keys, tape);
  const drums = rack.gain(track.drums?.level ?? 0);
  drums.connect(tape);

  chain(rack.noise(bc.crackle()), rack.filter('highpass', 1200), rack.gain(track.vinyl.crackle), out);
  chain(rack.noise(bc.white()), rack.filter('bandpass', 4000, 0.4), rack.gain(track.vinyl.hiss), out);

  /** A voice's envelope, silent until `at`; the caller shapes the rest. */
  const envelope = (at: number): GainNode => {
    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0, at);
    return env;
  };

  const epiano = (p: EpianoPatch, at: number, hz: number, velocity: number, length: number): void => {
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = hz;
    const modulator = ctx.createOscillator();
    modulator.type = 'sine';
    modulator.frequency.value = hz * p.ratio;
    const depth = ctx.createGain();
    depth.gain.value = 0;
    depth.gain.setValueAtTime(hz * p.index * (0.6 + velocity), at);
    depth.gain.exponentialRampToValueAtTime(hz * p.indexEnd, at + 0.35);
    chain(modulator, depth);
    depth.connect(carrier.frequency);
    const env = envelope(at);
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

  const pad = (p: PadPatch, at: number, hz: number, velocity: number, length: number): void => {
    // The release is as long as the attack and linear, like the attack: a note held into the next
    // bar by the attack's length (see «Coperta di lana») crossfades with the chord that follows it
    // instead of dying away before it arrives.
    const attack = Math.min(p.attack, length * 0.4);
    const release = attack;
    const env = envelope(at);
    env.gain.linearRampToValueAtTime(velocity * 0.7, at + attack);
    env.gain.setValueAtTime(velocity * 0.7, at + length - release);
    env.gain.linearRampToValueAtTime(0, at + length);
    env.connect(keysFilter);
    const oscillators = (['sine', 'triangle'] as const).map((type, i) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      osc.detune.value = i === 0 ? -p.detuneCents / 2 : p.detuneCents / 2;
      const level = ctx.createGain();
      level.gain.value = i === 0 ? 0.6 : 0.4;
      chain(osc, level, env);
      osc.start(at);
      osc.stop(at + length + 0.03);
      return [osc, level] as const;
    });
    const [[first, firstLevel], [second, secondLevel]] = oscillators;
    releaseWhenDone(first, firstLevel);
    releaseWhenDone(second, secondLevel, env);
  };

  const pluck = (p: PluckPatch, at: number, hz: number, velocity: number, length: number): void => {
    const decay = Math.min(length, p.decay);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = hz;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.8;
    tone.frequency.value = p.brightness;
    tone.frequency.setValueAtTime(p.brightness * (0.7 + velocity), at);
    tone.frequency.exponentialRampToValueAtTime(Math.max(200, hz * 1.5), at + decay * 0.6);
    const env = envelope(at);
    env.gain.linearRampToValueAtTime(velocity, at + 0.005);
    env.gain.exponentialRampToValueAtTime(SILENT, at + decay);
    chain(osc, tone, env, keysFilter);
    osc.start(at);
    osc.stop(at + decay + 0.03);
    releaseWhenDone(osc, tone, env);
  };

  const note = (at: number, midi: number, velocity: number, length: number): void => {
    const hz = midiToHz(midi);
    if (patch.kind === 'epiano') epiano(patch, at, hz, velocity, length);
    else if (patch.kind === 'pad') pad(patch, at, hz, velocity, length);
    else pluck(patch, at, hz, velocity, length);
  };

  const kick = (at: number, velocity: number): void => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, at);
    osc.frequency.exponentialRampToValueAtTime(42, at + 0.11);
    const env = envelope(at);
    env.gain.linearRampToValueAtTime(0.9 * velocity, at + 0.004);
    env.gain.exponentialRampToValueAtTime(SILENT, at + 0.3);
    chain(osc, env, drums);
    osc.start(at);
    osc.stop(at + 0.33);
    releaseWhenDone(osc, env);
  };

  /** A noise slice through a filter: the hat (high-passed) and the rim (a band around 1.7 kHz). */
  const tick = (at: number, filter: BiquadFilterType, hz: number, q: number, peak: number, length: number): void => {
    const white = bc.white();
    const source = ctx.createBufferSource();
    source.buffer = white;
    const band = ctx.createBiquadFilter();
    band.type = filter;
    band.frequency.value = hz;
    band.Q.value = q;
    const env = envelope(at);
    env.gain.linearRampToValueAtTime(peak, at + 0.002);
    env.gain.exponentialRampToValueAtTime(SILENT, at + length);
    chain(source, band, env, drums);
    source.start(at, rand() * Math.max(0, white.duration - 0.2), length + 0.025);
    releaseWhenDone(source, band, env);
  };
  const hat = (at: number, velocity: number): void => tick(at, 'highpass', 7000, 1, 0.07 * velocity, 0.045);
  const rim = (at: number, velocity: number): void => tick(at, 'bandpass', 1700, 2.5, 0.1 * velocity, 0.06);

  let melodyIndex = 1;
  const playStep = (index: number, at: number): void => {
    const step = index % STEPS_PER_BAR;
    const bar = track.bars[Math.floor(index / STEPS_PER_BAR) % track.bars.length];
    const human = (): number => at + rand() * 0.008;
    const top = bar.chord.slice(-3);

    if (step === 0) {
      bar.chord.forEach((midi, i) =>
        note(at + i * track.chord.strum + rand() * 0.004, midi, track.chord.velocity, beat * track.chord.beats));
      note(at, bar.bass, track.bass.velocity, beat * track.bass.beats);
    }
    for (const answer of track.answers) {
      if (answer.step === step && rand() < answer.prob) {
        top.forEach((midi, i) => note(human() + i * 0.012, midi, answer.velocity, beat * answer.beats));
      }
    }
    const kit = track.drums;
    for (const [kickStep, velocity] of kit?.kick ?? []) if (kickStep === step) kick(at, velocity);
    const answer = track.bassAnswer;
    if (answer && answer.step === step && rand() < answer.prob) {
      note(human(), rand() < answer.altProb ? bar.bassAnswer ?? bar.bass + 7 : bar.bass, answer.velocity, beat * answer.beats);
    }
    if (kit) {
      for (const [ghostStep, chance, velocity] of kit.ghostKick) if (ghostStep === step && rand() < chance) kick(at, velocity);
      if (kit.rim.includes(step)) rim(human(), 0.85 + rand() * 0.3);
      const offbeat = step % 2 === 1;
      const accent = kit.hat[step] ?? 0;
      if (accent > 0 && (!offbeat || rand() > kit.hatSkip)) hat(human(), accent * (0.8 + rand() * 0.4));
    }

    if (step !== 0 && rand() < track.melody.prob) {
      const move = rand() < 0.5 ? -1 : 1;
      melodyIndex = Math.min(bar.melody.length - 1, Math.max(0, melodyIndex + move));
      note(human(), bar.melody[melodyIndex], track.melody.velocity, beat * track.melody.beats);
    }
  };

  // Step times come from the step number, not from adding intervals: no drift, and after a
  // stalled timer the missed steps are skipped while the bar position stays right.
  const origin = ctx.currentTime + 0.1;
  const stepTime = (index: number): number =>
    origin + (Math.floor(index / 2) + (index % 2 === 1 ? track.swing : 0)) * beat;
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
