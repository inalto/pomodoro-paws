// The audio engine: one AudioContext, created on the first user gesture and never before.
//
//   one-shots ─► sfx ─┐
//   ticks ─► tick ────┤
//   bed ─► bed gain ──┼─► master (volume) ─► limiter ─► speakers
//   (one per ambient) ┘
//
// `sound.enabled` gates what is started (one-shots, ticks) and what is audible (beds); the master
// gain is only the volume. Every level change is a short glide, so nothing clicks.
//
// The meow is one of the recorded takes (meows.ts), picked at random, once they are loaded. They
// are fetched only by the tab that will play the meow: when it is given a countdown to tick to
// (the owner of the sound, with a session running), if the meow is wanted; or on the first preview
// from Settings. Until then, or if they cannot be loaded, it is the synthesized one. A bell asked
// for while a meow's chime is still ringing waits for it (see BELL_WAIT_MAX_SEC).
//
// The user's own meows (library.ts) join the same pick, under the same rule: their list is asked
// for when the meows are first needed, and again whenever the library changes; each file is read
// and decoded with the others, played at its own gain. One that cannot be loaded is skipped.
// Which of them may be picked follows `sound.meowSet` (applyPrefs) and each own sound's switch
// (the library): a change counts from the next meow, without reloading anything.
import type { AmbientId, SoundPrefs } from '@/types';
import { defaultMeowSet, defaultPrefs } from '@/prefs';
import { AMBIENT_IDS, BEDS, type Bed, type BedContext } from './ambient';
import { ownMeowSources, onSoundsChanged } from './library';
import { createMeowBank, fetchSound, MEOW_URLS, type LoadSound, type MeowBank, type MeowSource, type PickedMeow } from './meows';
import { playBell, playMeow, playRecordedMeow, playRecording, playTick, renderTick, startRecording, TICK_LEVEL } from './sounds';
import { approach, brownNoise, crackleNoise, volumeCurve, whiteNoise, type Rand } from './util';

export type SoundId = 'bell' | 'meow' | 'tick';

export interface AudioApi {
  /** Create/resume the AudioContext. Call from a user gesture; no sound can play before. */
  unlock(): Promise<void>;
  /** Apply preferences (master volume, enabled, ambient levels). */
  applyPrefs(sound: SoundPrefs): void;
  /** Play a one-shot, if enabled in prefs. `force` plays it regardless (settings preview). */
  play(id: SoundId, force?: boolean): void;
  /** Ambient beds are audible only while active (a focus session is running) or previewing. */
  setAmbientActive(active: boolean): void;
  /** Preview one ambient bed for a few seconds from the settings page. */
  previewAmbient(id: AmbientId): void;
  /** Ascolta on one of the user's own meows: loads it if needed and plays it once, through the
   *  volume like everything else. False when it could not be played (no context, file gone). */
  previewOwnMeow(id: string): Promise<boolean>;
  /** Ascolta on one of the bundled meows ("meow-01"…), switched on or not. */
  previewBundledMeow(id: string): Promise<boolean>;
  /** Ascolta in the trim dialog: mono samples at `rate`, played once at `gain`. Stops the
   *  previous one if it is still playing. */
  previewSamples(samples: Float32Array, rate: number, gain: number): Promise<boolean>;
  /** Stops the trim dialog's preview, if one is playing (the dialog closes). */
  stopPreview(): void;
  stopAll(): void;
}

export interface AudioEngine extends AudioApi {
  /** Tick once per second, on the seconds of a countdown ending at `endsAtMs`; null stops. */
  setTickTarget(endsAtMs: number | null): void;
  /** Resume a suspended/interrupted context if there is one (e.g. the page is visible again). */
  resume(): void;
  /** True while the context exists and is producing sound. */
  readonly running: boolean;
}

export interface EngineDeps {
  /** Returns null where Web Audio does not exist. */
  createContext: () => AudioContext | null;
  rand: Rand;
  /** Wall clock, ms. */
  now: () => number;
  /** The recorded meows; an empty list keeps the synthesized one. */
  meowUrls: readonly string[];
  /** Fetches one of them. */
  loadSound: LoadSound;
  /** The user's own meows that may join the pick ([] when there are none or no library). */
  ownMeows: () => Promise<MeowSource[]>;
  /** Called when the user's meows change (here or in another tab); returns an unsubscribe. */
  onOwnMeowsChanged: (listener: () => void) => () => void;
}

/** Time constant of ambient fades: ~96% of the way after 1.5 s. */
export const AMBIENT_FADE_TAU = 0.45;
/** A faded-out bed is dismantled after this long (it is then below −45 dB). */
export const AMBIENT_RELEASE_MS = 2500;
export const AMBIENT_PREVIEW_MS = 6000;
/** "Ascolta" on a bed whose slider is at zero plays it at this level, so the button always answers. */
export const AMBIENT_PREVIEW_LEVEL = 0.5;
const LEVEL_TAU = 0.05;
const MASTER_TAU = 0.03;
const TICK_HORIZON_MS = 1500;
const TICK_EVERY_MS = 250;
/** One-shots asked for while the context is still waking up are kept for this long. */
const RESUME_GRACE_MS = 1000;
/** A bell asked for while a meow and its chime are still sounding is moved to just after them, if
 *  that is at most this far away (the recorded takes are longer than the synthesized meow, so the
 *  bell of an auto-started session would otherwise land on the chime). Previews never wait. */
export const BELL_WAIT_MAX_SEC = 1.5;

function defaultContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor({ latencyHint: 'interactive' }) : null;
}

interface BedSlot {
  bed: Bed;
  gain: GainNode;
  /** The gain the slot is heading to. */
  level: number;
  release: ReturnType<typeof setTimeout> | null;
}

export function createAudioEngine(overrides: Partial<EngineDeps> = {}): AudioEngine {
  const deps: EngineDeps = {
    createContext: defaultContext, rand: Math.random, now: Date.now, meowUrls: MEOW_URLS, loadSound: fetchSound,
    ownMeows: ownMeowSources, onOwnMeowsChanged: onSoundsChanged,
    ...overrides,
  };

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let sfx: GainNode | null = null;
  let tickBus: GainNode | null = null;
  let prefs: SoundPrefs = defaultPrefs().sound;
  let resumeGraceUntil = 0;

  let ambientActive = false;
  let preview: { id: AmbientId; timer: ReturnType<typeof setTimeout> } | null = null;
  const beds: Partial<Record<AmbientId, BedSlot>> = {};
  const noise: { white?: AudioBuffer; brown?: AudioBuffer; crackle?: AudioBuffer } = {};

  let tickTarget: number | null = null;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let nextTickWall: number | null = null;
  let pendingTicks: { source: AudioBufferSourceNode; at: number }[] = [];
  let tickBuffers: [AudioBuffer, AudioBuffer] | null = null;
  let previewTickKind: 0 | 1 = 0;
  let meows: MeowBank | null = null;
  /** The last request for the list of the user's meows (they are applied in order). */
  let ownList: Promise<void> = Promise.resolve();
  /** Context time when the last meow and its chime have died down. */
  let meowDoneAt = 0;

  function build(c: AudioContext): void {
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    limiter.connect(c.destination);
    master = c.createGain();
    master.gain.value = volumeCurve(prefs.master);
    master.connect(limiter);
    sfx = c.createGain();
    sfx.gain.value = 1;
    sfx.connect(master);
    tickBus = c.createGain();
    tickBus.gain.value = TICK_LEVEL;
    tickBus.connect(sfx);
  }

  /** Sounds may be scheduled when the clock runs, or is about to (resume in flight). */
  function canSchedule(c: AudioContext): boolean {
    return c.state === 'running' || (c.state !== 'closed' && deps.now() < resumeGraceUntil);
  }

  // --- ambient ----------------------------------------------------------------------------

  function bedContext(c: AudioContext): BedContext {
    return {
      ctx: c,
      rand: deps.rand,
      white: () => (noise.white ??= whiteNoise(c, 4, deps.rand)),
      brown: () => (noise.brown ??= brownNoise(c, 6, deps.rand)),
      crackle: () => (noise.crackle ??= crackleNoise(c, 7, deps.rand)),
    };
  }

  function bedTarget(id: AmbientId): number {
    const level = prefs.ambient[id];
    // A preview is always heard: at the slider's level, or at a fixed one when the slider is at zero.
    if (preview?.id === id) return volumeCurve(level > 0 ? level : AMBIENT_PREVIEW_LEVEL);
    return prefs.enabled && ambientActive ? volumeCurve(level) : 0;
  }

  function dropBed(id: AmbientId): void {
    const slot = beds[id];
    if (!slot) return;
    if (slot.release) clearTimeout(slot.release);
    slot.bed.stop();
    slot.gain.disconnect();
    delete beds[id];
  }

  function syncAmbient(): void {
    const c = ctx;
    if (!c || !master || c.state === 'closed') return;
    for (const id of AMBIENT_IDS) {
      const target = bedTarget(id);
      let slot = beds[id];
      if (target > 0) {
        if (!slot) {
          const gain = c.createGain();
          gain.gain.value = 0;
          gain.connect(master);
          const bed = BEDS[id](bedContext(c));
          bed.output.connect(gain);
          slot = beds[id] = { bed, gain, level: 0, release: null };
        }
        if (slot.release) {
          clearTimeout(slot.release);
          slot.release = null;
        }
        if (slot.level !== target) {
          // From silence: the slow fade-in. Already audible: follow the slider promptly.
          approach(slot.gain.gain, target, c.currentTime, slot.level === 0 ? AMBIENT_FADE_TAU : LEVEL_TAU);
          slot.level = target;
        }
      } else if (slot && slot.level !== 0) {
        approach(slot.gain.gain, 0, c.currentTime, AMBIENT_FADE_TAU);
        slot.level = 0;
        slot.release = setTimeout(() => dropBed(id), AMBIENT_RELEASE_MS);
      }
    }
  }

  function clearPreview(): void {
    if (preview) clearTimeout(preview.timer);
    preview = null;
  }

  /** The trim dialog's preview while it may still be playing. */
  let samplePreview: AudioBufferSourceNode | null = null;

  function stopSamplePreview(): void {
    const source = samplePreview;
    samplePreview = null;
    try {
      source?.stop();
    } catch {
      // Already ended.
    }
  }

  // --- tick -------------------------------------------------------------------------------

  function cancelTicks(): void {
    for (const { source } of pendingTicks) {
      try { source.stop(); } catch { /* already over */ }
      source.disconnect();
    }
    pendingTicks = [];
    nextTickWall = null;
  }

  function scheduleTicks(): void {
    const c = ctx;
    const end = tickTarget;
    if (!c || !tickBus || end === null) return;
    // A stopped clock would pile every tick onto the same instant: wait until it runs. Ticks already
    // queued were placed on a clock that has since stood still: they would all sound late, out of
    // step with the countdown, when it starts again. Drop them; the grid is rebuilt on resume.
    if (c.state !== 'running') {
      if (pendingTicks.length) cancelTicks();
      return;
    }
    tickBuffers ??= [renderTick(c, 0, deps.rand), renderTick(c, 1, deps.rand)];
    const now = deps.now();
    const earliest = now + 30;
    // Late (throttled tab, first run)? Jump to the next whole second of the countdown.
    if (nextTickWall === null || nextTickWall < earliest) {
      nextTickWall = end - Math.floor((end - earliest) / 1000) * 1000;
    }
    pendingTicks = pendingTicks.filter((tick) => tick.at > c.currentTime);
    // No tick on the final second: that instant belongs to the completion sound.
    while (nextTickWall <= now + TICK_HORIZON_MS && nextTickWall <= end - 500) {
      const at = c.currentTime + (nextTickWall - now) / 1000;
      const secondsLeft = Math.round((end - nextTickWall) / 1000);
      pendingTicks.push({ source: playTick(c, tickBus, tickBuffers[secondsLeft % 2 === 0 ? 0 : 1], at), at });
      nextTickWall += 1000;
    }
  }

  function syncTick(): void {
    const wanted = !!ctx && tickTarget !== null && prefs.enabled && prefs.tick;
    if (!wanted) {
      if (tickTimer) clearInterval(tickTimer);
      tickTimer = null;
      cancelTicks();
      return;
    }
    tickTimer ??= setInterval(scheduleTicks, TICK_EVERY_MS);
    scheduleTicks();
  }

  function sync(): void {
    syncAmbient();
    syncTick();
  }

  // --- meow -------------------------------------------------------------------------------

  /** Load the recorded meows, if there is a context and this tab will play a meow that can be
   *  heard (it has a countdown: it owns the sound and a session runs), or `force` (a preview). */
  function prepareMeows(force = false): void {
    const c = ctx;
    if (!c || c.state === 'closed') return;
    if (!force && !(tickTarget !== null && prefs.enabled && prefs.meow)) return;
    bank().prepare(c);
  }

  /** The bank; made the first time the meows may be needed, with the user's list asked for then. */
  function bank(): MeowBank {
    if (!meows) {
      meows = createMeowBank(deps.meowUrls, deps.loadSound, deps.rand, deps.now);
      meows.setChoice(prefs.meowSet);
      try {
        deps.onOwnMeowsChanged(() => { void refreshOwnMeows(); });
      } catch {
        // Without notifications the list is still read once.
      }
      void refreshOwnMeows();
    }
    return meows;
  }

  /** Ask for the user's meows again; the new ones load under the usual rule. */
  function refreshOwnMeows(): Promise<void> {
    ownList = ownList
      .then(() => deps.ownMeows())
      .catch((): MeowSource[] => [])
      .then((sources) => {
        meows?.setExtra(sources);
        prepareMeows();
      });
    return ownList;
  }

  /** One recording, alone (no chime), through the volume. */
  function playPreview(c: AudioContext, picked: PickedMeow | null): boolean {
    if (!picked || !sfx || !canSchedule(c)) return false;
    try {
      playRecording(c, sfx, picked.buffer, c.currentTime + 0.02, picked.gain);
      return true;
    } catch {
      return false;
    }
  }

  function playAnyMeow(c: AudioContext, dest: AudioNode, at: number): void {
    const picked = meows?.nextMeow() ?? null;
    meowDoneAt = picked
      ? playRecordedMeow(c, dest, picked.buffer, at, picked.gain)
      : playMeow(c, dest, at, deps.rand);
  }

  // --- public -----------------------------------------------------------------------------

  return {
    get running() {
      return ctx?.state === 'running';
    },

    async unlock() {
      try {
        if (!ctx) {
          const created = deps.createContext();
          if (!created) return;
          ctx = created;
          build(created);
          prepareMeows();
          created.onstatechange = () => {
            if (created.state === 'running') sync();
            else cancelTicks();
          };
        }
        const c = ctx;
        if (c.state === 'closed') return;
        if (c.state === 'running') {
          sync();
          return;
        }
        resumeGraceUntil = deps.now() + RESUME_GRACE_MS;
        sync();
        await c.resume();
        sync();
      } catch {
        // Not allowed yet (no real user gesture) or no audio device: the next gesture retries.
      }
    },

    resume() {
      if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
      ctx.resume().then(sync, () => { /* still blocked: the next gesture retries */ });
    },

    applyPrefs(sound) {
      const meowSet = sound.meowSet ?? defaultMeowSet();
      prefs = { ...sound, ambient: { ...sound.ambient }, meowSet: { ...meowSet, bundledOff: [...meowSet.bundledOff] } };
      meows?.setChoice(prefs.meowSet);
      if (!ctx || !master) return;
      approach(master.gain, volumeCurve(prefs.master), ctx.currentTime, MASTER_TAU);
      sync();
      prepareMeows();
    },

    play(id, force = false) {
      const c = ctx;
      if (!c || !sfx || !tickBus || !canSchedule(c)) return;
      if (!force && !(prefs.enabled && prefs[id])) return;
      const at = c.currentTime + 0.02;
      try {
        if (id === 'bell') {
          const wait = !force && meowDoneAt > at && meowDoneAt - c.currentTime <= BELL_WAIT_MAX_SEC;
          playBell(c, sfx, wait ? meowDoneAt : at);
        }
        else if (id === 'meow') {
          playAnyMeow(c, sfx, at);
          // A preview from Settings with the meow switched off: load them now, for the next one.
          prepareMeows(force);
        }
        else {
          tickBuffers ??= [renderTick(c, 0, deps.rand), renderTick(c, 1, deps.rand)];
          playTick(c, tickBus, tickBuffers[previewTickKind], at);
          previewTickKind = previewTickKind === 0 ? 1 : 0;
        }
      } catch {
        // A sound that cannot be built is skipped; the timer must never break because of audio.
      }
    },

    setAmbientActive(active) {
      ambientActive = active;
      syncAmbient();
    },

    previewAmbient(id) {
      if (!ctx) return;
      clearPreview();
      preview = {
        id,
        timer: setTimeout(() => {
          preview = null;
          syncAmbient();
        }, AMBIENT_PREVIEW_MS),
      };
      syncAmbient();
    },

    async previewOwnMeow(id) {
      const c = ctx;
      if (!c || c.state === 'closed') return false;
      bank();
      await ownList;
      let picked = await bank().get(c, id);
      if (!picked) {
        // Added a moment ago, or brought back: read the list once more.
        await refreshOwnMeows();
        picked = await bank().get(c, id);
      }
      return playPreview(c, picked);
    },

    async previewBundledMeow(id) {
      const c = ctx;
      if (!c || c.state === 'closed') return false;
      return playPreview(c, await bank().getBundled(c, id));
    },

    async previewSamples(samples, rate, gain) {
      stopSamplePreview();
      const c = ctx;
      if (!c || c.state === 'closed' || samples.length === 0 || !sfx || !canSchedule(c)) return false;
      try {
        const buffer = c.createBuffer(1, samples.length, rate);
        buffer.getChannelData(0).set(samples);
        const source = startRecording(c, sfx, buffer, c.currentTime + 0.02, gain);
        samplePreview = source;
        source.addEventListener?.('ended', () => {
          if (samplePreview === source) samplePreview = null;
        });
        return true;
      } catch {
        return false;
      }
    },

    stopPreview() {
      stopSamplePreview();
    },

    setTickTarget(endsAtMs) {
      if (endsAtMs !== tickTarget) cancelTicks();
      tickTarget = endsAtMs;
      syncTick();
      prepareMeows();
    },

    stopAll() {
      ambientActive = false;
      meowDoneAt = 0;
      tickTarget = null;
      clearPreview();
      stopSamplePreview();
      syncTick();
      const c = ctx;
      if (!c || !sfx) return;
      const now = c.currentTime;
      // Duck the one-shot bus to cut ringing tails, then reopen it for the next sound.
      approach(sfx.gain, 0, now, 0.02);
      sfx.gain.setTargetAtTime(1, now + 0.25, 0.02);
      for (const id of AMBIENT_IDS) {
        const slot = beds[id];
        if (!slot) continue;
        approach(slot.gain.gain, 0, now, 0.03);
        slot.level = 0;
        if (slot.release) clearTimeout(slot.release);
        slot.release = setTimeout(() => dropBed(id), 250);
      }
    },
  };
}
