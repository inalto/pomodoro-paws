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
// Event sounds (docs/custom-sounds-plan.md, §12). Four ids, each with the switch that gates it:
//   'bell'     the start of a focus: plays `sound.eventSounds.start`; gated by `sound.bell`.
//   'meow'     the end of a focus: always a random meow and the chime; gated by `sound.meow`.
//              Right after setEndingPhase(<a break>), the next non-forced 'meow' is the end of that
//              break instead (index.ts keeps calling play('meow')).
//   'breakEnd' the end of a break: plays `sound.eventSounds.breakEnd`; gated by `sound.meow`.
//   'tick'     as before.
// The master switch gates all of them; `force` (Prova) skips the switches but plays the chosen
// sound. A chosen recording (bundled or the user's own) is followed by the chime, as the meow is,
// and plays even if it is switched off in the random pick (that switch is about the random pick).
// One that is not decoded yet when its event comes is waited for EVENT_LOAD_WAIT_MS; if it does not
// come, or is gone, the event's default plays (EVENT_DEFAULT). Recordings chosen for an event are
// fetched by the tab that will play it, under the rule above (a countdown, the event's switch on).
//
// The user's own meows (library.ts) join the same pick, under the same rule: their list is asked
// for when the meows are first needed, and again whenever the library changes; each file is read
// and decoded with the others, played at its own gain. One that cannot be loaded is skipped.
// Which of them may be picked follows `sound.meowSet` (applyPrefs) and each own sound's switch
// (the library): a change counts from the next meow, without reloading anything.
//
// The lo-fi bed plays one tune of lofi-tracks.ts: the one in `sound.lofiTrack`, or for 'random' one
// drawn (with deps.rand) each time the bed starts, never the one it played the time before. It does
// not change while it plays, unless the choice changes: then the old tune fades out as the new one
// fades in. "Ascolta" on 'random' while only a preview is sounding draws another tune. The tune
// drawn for a focus session (setFocusSession) stays with that focus: a bed rebuilt after a pause,
// the master switch or the slider at zero plays it again; the next focus draws anew.
import type { AmbientId, EventSound, LofiTrackId, Phase, SoundPrefs } from '@/types';
import { defaultMeowSet, defaultPrefs } from '@/prefs';
import { AMBIENT_IDS, BEDS, type Bed, type BedContext } from './ambient';
import { lofiChoicePref, pickLofiTrack } from './lofi-tracks';
import { defaultEventSounds, EVENT_DEFAULT, parseEventSound, type ParsedEventSound, type SoundEvent } from './event-sounds';
import { ownMeowSources, onSoundsChanged } from './library';
import { createMeowBank, fetchSound, MEOW_URLS, type LoadSound, type MeowBank, type MeowSource, type PickedMeow } from './meows';
import { playBell, playMeow, playRecordedMeow, playRecording, playTick, renderTick, startRecording, TICK_LEVEL } from './sounds';
import { approach, brownNoise, crackleNoise, volumeCurve, whiteNoise, type Rand } from './util';

/** 'bell': the start of a focus (plays the chosen start sound). 'meow': the end of a focus (a random
 *  meow). 'breakEnd': the end of a break (plays the chosen sound). See the header comment. */
export type SoundId = 'bell' | 'meow' | 'breakEnd' | 'tick';

/** The switch of `sound` that gates each id. */
const GATE: Record<SoundId, 'bell' | 'meow' | 'tick'> = { bell: 'bell', meow: 'meow', breakEnd: 'meow', tick: 'tick' };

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
  /** Which phase the next automatic play('meow') closes (index.ts calls this right before it): a
   *  focus meows as always; a break plays `sound.eventSounds.breakEnd`. Used once, then forgotten. */
  setEndingPhase(phase: Phase): void;
  /** Resume a suspended/interrupted context if there is one (e.g. the page is visible again). */
  resume(): void;
  /** The focus session in progress (its id), or null outside a focus. With 'random', the lo-fi tune
   *  drawn for a focus is kept for that focus: a bed rebuilt after a pause plays it again. */
  setFocusSession(id: string | null): void;
  /** True while the context exists and is producing sound. */
  readonly running: boolean;
  /** The tune of the lo-fi bed while it is built (sounding or fading out), else null. */
  readonly lofiTrack: LofiTrackId | null;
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
 *  bell of an auto-started session would otherwise land on the chime). Previews never wait. A sound
 *  that itself started late (see `meowLate`) allows that much more. */
export const BELL_WAIT_MAX_SEC = 1.5;
/** A chosen recording that is not decoded yet when its event comes is waited for this long; then the
 *  event's default plays. */
export const EVENT_LOAD_WAIT_MS = 1500;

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
  /** The lo-fi bed only: the tune it plays and the choice (`sound.lofiTrack`) it was made for. */
  track?: LofiTrackId;
  choice?: SoundPrefs['lofiTrack'];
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
  /** Lo-fi beds replaced by another tune, fading out until they are dismantled. */
  let retired: BedSlot[] = [];
  /** The tune the lo-fi bed played last, in this run: 'random' never plays it twice in a row. */
  let lastLofiTrack: LofiTrackId | null = null;
  /** The focus session in progress, as index.ts reports it (setFocusSession). */
  let focusSession: string | null = null;
  /** The tune 'random' drew for a focus session: a bed rebuilt in the same focus (after a pause,
   *  the master switch or the slider at zero for a while) plays it again instead of a new draw. */
  let sessionLofi: { session: string; track: LofiTrackId } | null = null;
  /** "Ascolta" on Lofi with 'random' while only a preview was sounding: draw another tune. */
  let redrawLofi = false;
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
  /** How long after its event the sound that set `meowDoneAt` started: a recording waited for (see
   *  EVENT_LOAD_WAIT_MS) or a fallback. The start that follows (a fixed time after the event) is
   *  allowed to wait that much longer for it, so the wait it would have had is the same. */
  let meowLate = 0;
  /** The next play('meow') closes a break (setEndingPhase). */
  let endingBreak = false;
  /** Counts stopAll: a recording still loading for an event is dropped when it has changed. */
  let eventGeneration = 0;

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

  function bedContext(c: AudioContext, lofiTrack?: LofiTrackId): BedContext {
    return {
      ctx: c,
      lofiTrack,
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
    return sessionLevel(id);
  }

  /** Heard in the session (not only as a preview). */
  function sessionLevel(id: AmbientId): number {
    return prefs.enabled && ambientActive ? volumeCurve(prefs.ambient[id]) : 0;
  }

  function releaseSlot(slot: BedSlot): void {
    if (slot.release) clearTimeout(slot.release);
    slot.release = null;
    slot.bed.stop();
    slot.gain.disconnect();
  }

  function dropBed(id: AmbientId): void {
    const slot = beds[id];
    if (!slot) return;
    releaseSlot(slot);
    delete beds[id];
  }

  /** Fade a lo-fi bed out (the same fade as a bed that stops) while another tune fades in. */
  function retire(c: AudioContext, slot: BedSlot): void {
    if (slot.release) clearTimeout(slot.release);
    approach(slot.gain.gain, 0, c.currentTime, AMBIENT_FADE_TAU);
    slot.level = 0;
    retired.push(slot);
    slot.release = setTimeout(() => {
      retired = retired.filter((other) => other !== slot);
      releaseSlot(slot);
    }, AMBIENT_RELEASE_MS);
  }

  /** A new lo-fi bed: the chosen tune, or for 'random' one drawn that is not the last one played.
   *  A bed started for a focus session that already drew one plays that one again. */
  function lofiTrackToStart(redraw: boolean): LofiTrackId {
    const forFocus = ambientActive && focusSession !== null && sessionLevel('lofi') > 0;
    if (prefs.lofiTrack === 'random' && forFocus && !redraw && sessionLofi?.session === focusSession) {
      lastLofiTrack = sessionLofi.track;
      return sessionLofi.track;
    }
    const track = pickLofiTrack(prefs.lofiTrack, lastLofiTrack, deps.rand);
    lastLofiTrack = track;
    if (prefs.lofiTrack === 'random' && forFocus) sessionLofi = { session: focusSession as string, track };
    return track;
  }

  function syncAmbient(): void {
    const c = ctx;
    if (!c || !master || c.state === 'closed') return;
    const redraw = redrawLofi;
    redrawLofi = false;
    for (const id of AMBIENT_IDS) {
      const target = bedTarget(id);
      let slot = beds[id];
      if (target > 0) {
        // The lo-fi tune follows its choice: changed while it plays, the old tune fades out as
        // the new one fades in. 'random' draws only when the bed starts (or on a new preview).
        if (slot && id === 'lofi' && (slot.choice !== prefs.lofiTrack || redraw)) {
          retire(c, slot);
          delete beds[id];
          slot = undefined;
        }
        if (!slot) {
          const gain = c.createGain();
          gain.gain.value = 0;
          gain.connect(master);
          const track = id === 'lofi' ? lofiTrackToStart(redraw) : undefined;
          const bed = BEDS[id](bedContext(c, track));
          bed.output.connect(gain);
          slot = beds[id] = { bed, gain, level: 0, release: null };
          if (track) {
            slot.track = track;
            slot.choice = prefs.lofiTrack;
          }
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
    if (!force) prepareEventSounds();
    // The pool is wanted by the end of a focus and of a break (the meow switch), and by a start that
    // is "a random meow" (the bell switch).
    const wanted = tickTarget !== null && prefs.enabled && (prefs.meow || (prefs.bell && prefs.eventSounds.start === 'meow'));
    if (!force && !wanted) return;
    bank().prepare(c);
  }

  /** Load the recordings chosen for the events whose switch is on, one slot each, under the same
   *  rule as the pool: a context, a countdown (this tab will play) and the master switch. */
  function prepareEventSounds(): void {
    const c = ctx;
    if (!c || c.state === 'closed' || tickTarget === null || !prefs.enabled) return;
    for (const [event, gate] of [['start', 'bell'], ['breakEnd', 'meow']] as const) {
      if (!prefs[gate]) continue;
      const parsed = parseEventSound(prefs.eventSounds[event], event);
      if (parsed?.kind === 'bundled' || parsed?.kind === 'own') bank().prepareOne(c, parsed.id, parsed.kind === 'own');
    }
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

  /** One chosen recording, loaded now if need be (a preview, or an event that came before the
   *  preload). Never rejects; null when it cannot be had. */
  async function loadChoice(c: AudioContext, choice: Extract<ParsedEventSound, { kind: 'bundled' | 'own' }>): Promise<PickedMeow | null> {
    try {
      if (choice.kind === 'bundled') return await bank().getBundled(c, choice.id);
      bank();
      await ownList;
      let picked = await bank().get(c, choice.id);
      if (!picked) {
        // Added a moment ago, or brought back: read the list once more.
        await refreshOwnMeows();
        picked = await bank().get(c, choice.id);
      }
      return picked;
    } catch {
      return null;
    }
  }

  /** Play what is chosen for `event`. A recording comes with the chime; one that is not ready is
   *  waited for (EVENT_LOAD_WAIT_MS), then the event's default plays instead. */
  function playChoice(
    c: AudioContext, dest: AudioNode, event: SoundEvent, force: boolean, choice: EventSound = prefs.eventSounds[event],
    late = 0,
  ): void {
    const parsed: ParsedEventSound = parseEventSound(choice, event) ?? { kind: EVENT_DEFAULT[event] };
    // A start waits for a meow and its chime that are still sounding (BELL_WAIT_MAX_SEC); previews never wait.
    const when = (t: number): number =>
      event === 'start' && !force && meowDoneAt > t && meowDoneAt - c.currentTime <= BELL_WAIT_MAX_SEC + meowLate ? meowDoneAt : t;
    const at = c.currentTime + 0.02;
    if (parsed.kind === 'none') return;
    if (parsed.kind === 'bell') {
      playBell(c, dest, when(at));
      return;
    }
    if (parsed.kind === 'meow') {
      playAnyMeow(c, dest, when(at), late);
      // A preview with the meow switched off: load them now, for the next one.
      prepareMeows(force);
      return;
    }
    const ready = meows?.peek(parsed.id, parsed.kind === 'own') ?? null;
    if (ready) {
      meowDoneAt = playRecordedMeow(c, dest, ready.buffer, when(at), ready.gain);
      meowLate = late;
      return;
    }
    const waitedFrom = c.currentTime;
    const generation = eventGeneration;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (picked: PickedMeow | null): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        // stopAll came in the meantime, or the context stopped: nothing to play any more.
        if (generation !== eventGeneration || !sfx || !canSchedule(c)) return;
        const waited = late + c.currentTime - waitedFrom;
        if (picked) {
          meowDoneAt = playRecordedMeow(c, sfx, picked.buffer, when(c.currentTime + 0.02), picked.gain);
          meowLate = waited;
        } else {
          playChoice(c, sfx, event, force, EVENT_DEFAULT[event], waited);
        }
      } catch {
        // As in play(): a sound that cannot be built is skipped.
      }
    };
    timer = setTimeout(() => finish(null), EVENT_LOAD_WAIT_MS);
    void loadChoice(c, parsed).then(finish);
  }

  function playAnyMeow(c: AudioContext, dest: AudioNode, at: number, late = 0): void {
    const picked = meows?.nextMeow() ?? null;
    meowDoneAt = picked
      ? playRecordedMeow(c, dest, picked.buffer, at, picked.gain)
      : playMeow(c, dest, at, deps.rand);
    meowLate = late;
  }

  // --- public -----------------------------------------------------------------------------

  return {
    get running() {
      return ctx?.state === 'running';
    },

    get lofiTrack() {
      return beds.lofi?.track ?? null;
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
      prefs = {
        ...sound,
        ambient: { ...sound.ambient },
        lofiTrack: lofiChoicePref(sound.lofiTrack),
        meowSet: { ...meowSet, bundledOff: [...meowSet.bundledOff] },
        eventSounds: { ...(sound.eventSounds ?? defaultEventSounds()) },
      };
      meows?.setChoice(prefs.meowSet);
      if (!ctx || !master) return;
      approach(master.gain, volumeCurve(prefs.master), ctx.currentTime, MASTER_TAU);
      sync();
      prepareMeows();
    },

    setEndingPhase(phase) {
      endingBreak = phase !== 'focus';
    },

    play(id, force = false) {
      // Before anything can return: the mark of a break's end serves one call only.
      if (id === 'meow') {
        if (endingBreak && !force) id = 'breakEnd';
        endingBreak = false;
      }
      const c = ctx;
      if (!c || !sfx || !tickBus || !canSchedule(c)) return;
      if (!force && !(prefs.enabled && prefs[GATE[id]])) return;
      const at = c.currentTime + 0.02;
      try {
        if (id === 'bell' || id === 'breakEnd') {
          playChoice(c, sfx, id === 'bell' ? 'start' : 'breakEnd', force);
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

    setFocusSession(id) {
      focusSession = id ?? null;
      if (sessionLofi?.session !== id) sessionLofi = null;
    },

    setAmbientActive(active) {
      ambientActive = active;
      syncAmbient();
    },

    previewAmbient(id) {
      if (!ctx) return;
      // "Ascolta" again on 'random' while the tune heard is only a preview's: another tune.
      if (id === 'lofi' && prefs.lofiTrack === 'random' && beds.lofi && beds.lofi.level > 0 && sessionLevel('lofi') === 0) {
        redrawLofi = true;
      }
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
      return playPreview(c, await loadChoice(c, { kind: 'own', id }));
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
      meowLate = 0;
      endingBreak = false;
      eventGeneration++;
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
      for (const slot of retired) {
        approach(slot.gain.gain, 0, now, 0.03);
        if (slot.release) clearTimeout(slot.release);
        slot.release = setTimeout(() => {
          retired = retired.filter((other) => other !== slot);
          releaseSlot(slot);
        }, 250);
      }
    },
  };
}
