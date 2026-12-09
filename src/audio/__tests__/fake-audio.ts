// A fake AudioContext that records which nodes were created, how they were wired and what was
// automated. Automation settles at once: a param's `value` is the last value it was sent to.

export interface ParamEvent {
  type: 'set' | 'linear' | 'exponential' | 'target' | 'cancel';
  value: number;
  time: number;
}

export class FakeParam {
  events: ParamEvent[] = [];
  constructor(public value = 0) {}
  private push(type: ParamEvent['type'], value: number, time: number): this {
    this.events.push({ type, value, time });
    if (type !== 'cancel') this.value = value;
    return this;
  }
  setValueAtTime(v: number, t: number): this { return this.push('set', v, t); }
  linearRampToValueAtTime(v: number, t: number): this { return this.push('linear', v, t); }
  exponentialRampToValueAtTime(v: number, t: number): this {
    if (v <= 0) throw new RangeError('exponential ramp to a non-positive value');
    return this.push('exponential', v, t);
  }
  setTargetAtTime(v: number, t: number, tau: number): this {
    if (tau <= 0) throw new RangeError('time constant must be positive');
    return this.push('target', v, t);
  }
  cancelScheduledValues(t: number): this { return this.push('cancel', this.value, t); }
}

export type NodeKind =
  | 'destination' | 'gain' | 'oscillator' | 'biquad' | 'bufferSource' | 'compressor' | 'panner' | 'delay';

export class FakeNode {
  outputs: (FakeNode | FakeParam)[] = [];
  disconnected = false;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;
  type = '';
  loop = false;
  buffer: FakeBuffer | null = null;

  gain = new FakeParam(1);
  frequency = new FakeParam(440);
  detune = new FakeParam(0);
  Q = new FakeParam(1);
  pan = new FakeParam(0);
  playbackRate = new FakeParam(1);
  delayTime = new FakeParam(0);
  threshold = new FakeParam(-24);
  knee = new FakeParam(30);
  ratio = new FakeParam(12);
  attack = new FakeParam(0.003);
  release = new FakeParam(0.25);

  constructor(readonly kind: NodeKind, private ctx: FakeAudioContext) {}

  connect<T extends FakeNode | FakeParam>(dest: T): T {
    this.outputs.push(dest);
    this.disconnected = false;
    return dest;
  }
  disconnect(): void {
    this.outputs = [];
    this.disconnected = true;
  }
  start(when = 0): void {
    if (this.startedAt !== null) throw new Error('InvalidStateError: started twice');
    this.startedAt = Math.max(when, this.ctx.currentTime);
  }
  stop(when = 0): void {
    if (this.startedAt === null) throw new Error('InvalidStateError: stop before start');
    this.stoppedAt = Math.max(when, this.ctx.currentTime);
  }
  /** True if this node's signal can reach `target` through connected nodes. */
  reaches(target: FakeNode, seen = new Set<FakeNode>()): boolean {
    if (this === target) return true;
    if (seen.has(this)) return false;
    seen.add(this);
    return this.outputs.some((out) => out instanceof FakeNode && out.reaches(target, seen));
  }
}

export class FakeBuffer {
  private data: Float32Array;
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.data = new Float32Array(length);
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(): Float32Array { return this.data; }
}

export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  currentTime = 0;
  state: 'suspended' | 'running' | 'closed' | 'interrupted' = 'suspended';
  /** Low on purpose: noise buffers are rendered for real, keep them small. */
  sampleRate = 8000;
  nodes: FakeNode[] = [];
  resumeCalls = 0;
  /** Set to make resume() reject, like a browser that wants a real gesture. */
  blockResume = false;
  onstatechange: (() => void) | null = null;
  destination = new FakeNode('destination', this);

  constructor() { FakeAudioContext.instances.push(this); }

  private make(kind: NodeKind): FakeNode {
    const node = new FakeNode(kind, this);
    this.nodes.push(node);
    return node;
  }
  createGain(): FakeNode { return this.make('gain'); }
  createOscillator(): FakeNode { return this.make('oscillator'); }
  createBiquadFilter(): FakeNode { return this.make('biquad'); }
  createBufferSource(): FakeNode { return this.make('bufferSource'); }
  createDynamicsCompressor(): FakeNode { return this.make('compressor'); }
  createStereoPanner(): FakeNode { return this.make('panner'); }
  createDelay(): FakeNode { return this.make('delay'); }
  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(channels, length, sampleRate);
  }
  async resume(): Promise<void> {
    this.resumeCalls++;
    if (this.blockResume) throw new Error('NotAllowedError');
    this.setState('running');
  }
  setState(state: FakeAudioContext['state']): void {
    this.state = state;
    this.onstatechange?.();
  }
  of(kind: NodeKind): FakeNode[] { return this.nodes.filter((n) => n.kind === kind); }
  /** Nodes created after `mark` (a previous `nodes.length`). */
  since(mark: number, kind?: NodeKind): FakeNode[] {
    return this.nodes.slice(mark).filter((n) => !kind || n.kind === kind);
  }
}

export const asContext = (fake: FakeAudioContext): AudioContext => fake as unknown as AudioContext;
