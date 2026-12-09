// Small Web Audio helpers shared by the engine, the one-shots and the ambient beds.

export type Rand = () => number;

export const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** Slider position (0..1) → gain. Squared, so the lower half of a slider is still usable. */
export const volumeCurve = (v: number): number => clamp01(v) ** 2;

export const midiToHz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

/**
 * Glide a parameter towards `value` from wherever it is now. An exponential approach never
 * needs the current value, so it cannot click, whatever automation was running before.
 * After 3×tau it is within 5% of the target.
 */
export function approach(param: AudioParam, value: number, at: number, tau: number): void {
  param.cancelScheduledValues(at);
  param.setTargetAtTime(value, at, tau);
}

/** Disconnect a short-lived voice once its (last) source has finished. */
export function releaseWhenDone(source: AudioScheduledSourceNode, ...nodes: AudioNode[]): void {
  source.onended = () => {
    for (const node of nodes) node.disconnect();
  };
}

/**
 * Lookahead scheduler. `fill(from, to)` must schedule every event in [from, to) on the context
 * clock. Windows never overlap; if the timer was starved (throttled or frozen tab) the missed
 * span is dropped instead of being played late in a burst.
 */
export function lookahead(
  ctx: BaseAudioContext,
  fill: (from: number, to: number) => void,
  horizonSec = 1.5,
  everyMs = 250,
): () => void {
  let cursor = ctx.currentTime + 0.05;
  const run = (): void => {
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (cursor < now + 0.01) cursor = now + 0.02;
    const to = now + horizonSec;
    if (to > cursor) {
      fill(cursor, to);
      cursor = to;
    }
  };
  run();
  const id = setInterval(run, everyMs);
  return () => clearInterval(id);
}

/** Uniform white noise. Loops without a seam because its samples are uncorrelated. */
export function whiteNoise(ctx: BaseAudioContext, seconds: number, rand: Rand): AudioBuffer {
  const n = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = rand() * 2 - 1;
  return buffer;
}

/**
 * Brown-ish noise (leaky integrator). A random walk does not join up at the loop point, so the
 * tail is generated a little longer and cross-faded into the head (equal power): the last sample
 * flows into the first one exactly as the walk did.
 */
export function brownNoise(ctx: BaseAudioContext, seconds: number, rand: Rand): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.max(2, Math.floor(sr * seconds));
  const overlap = Math.min(n >> 1, Math.floor(sr * 0.25));
  const raw = new Float32Array(n + overlap);
  let value = 0;
  let peak = 0;
  for (let i = 0; i < raw.length; i++) {
    value = (value + 0.02 * (rand() * 2 - 1)) / 1.02;
    raw[i] = value;
    peak = Math.max(peak, Math.abs(value));
  }
  const norm = peak > 0 ? 0.9 / peak : 1;
  const buffer = ctx.createBuffer(1, n, sr);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) {
    let s = raw[i];
    if (i < overlap) {
      const a = i / overlap;
      s = s * Math.sqrt(a) + raw[n + i] * Math.sqrt(1 - a);
    }
    data[i] = s * norm;
  }
  return buffer;
}

/** Sparse, tiny decaying pops on silence (vinyl crackle). Starts and ends on silence. */
export function crackleNoise(ctx: BaseAudioContext, seconds: number, rand: Rand): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.max(1, Math.floor(sr * seconds));
  const buffer = ctx.createBuffer(1, n, sr);
  const data = buffer.getChannelData(0);
  const pops = Math.floor(seconds * 7);
  for (let p = 0; p < pops; p++) {
    const length = 8 + Math.floor(rand() * 32);
    const start = Math.floor(rand() * Math.max(1, n - length - 1));
    const amp = (0.15 + 0.85 * rand() ** 3) * (rand() < 0.5 ? -1 : 1);
    for (let j = 0; j < length && start + j < n; j++) {
      const grain = j === 0 ? 1 : rand() * 2 - 1;
      data[start + j] += amp * grain * Math.exp((-5 * j) / length);
    }
  }
  return buffer;
}
