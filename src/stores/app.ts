// CONTRACT FILE (signatures). Keep every export name and type.
//
// One reactive singleton shared by every component. It mirrors the core: it is filled by
// `initApp()` and kept current by core events (which also arrive from other windows).
import { computed, reactive, readonly } from 'vue';
import type {
  PkEvent, Phase, Prefs, Request, Response, Settings, TimerCommand, TimerState, TodaySummary,
} from '@/types';
import { defaultPrefs, normalizePrefs } from '@/prefs';
import { IS_TAURI } from '@/config';
import { getBackend, onBackendWarning } from '@/backend';
import type { BackendWarning } from '@/backend';
import { notifications as warningText } from '@/i18n/it/notifications';
import { toast } from '@/toast';

export type { BackendWarning } from '@/backend';

export interface AppState {
  /** False until the first snapshot has loaded. */
  ready: boolean;
  /** Set when the backend could not start. */
  fatalError: string | null;
  timer: TimerState;
  settings: Settings;
  prefs: Prefs;
  today: TodaySummary;
  /** Milliseconds left in the current phase, refreshed ~4×/s from `ends_at_ms - Date.now()`. */
  remainingMs: number;
  /** Bumped on every `data_changed` event; pages watch it to reload history/stats. */
  dataVersion: number;
  /**
   * Set (once) when the browser cannot keep the data (`storage_unavailable`: the timer keeps working in
   * memory) or the saved data was damaged (`state_recovered`: the readable part is back;
   * `state_corrupt`: nothing could be read). The store also shows a toast, once.
   */
  warning: BackendWarning | null;
}

function initialState(): AppState {
  return {
    ready: false,
    fatalError: null,
    timer: {
      phase: 'focus', status: 'idle', ends_at_ms: null, remaining_ms: 25 * 60_000, duration_ms: 25 * 60_000,
      cycle_index: 0, task: '', session_id: null, started_at_ms: null,
    },
    settings: {
      focus_min: 25, short_break_min: 5, long_break_min: 15, cycles_before_long: 4,
      auto_start_breaks: false, auto_start_focus: false, notifications: false,
    },
    prefs: defaultPrefs(),
    today: { date: '', goal: null, pomodoros: 0, focus_ms: 0 },
    remainingMs: 25 * 60_000,
    dataVersion: 0,
    warning: null,
  };
}

const state = reactive<AppState>(initialState());

/** Read-only reactive view for components. */
export const app = readonly(state) as AppState;

/**
 * 0..1 progress of the current phase, in the whole seconds the clock shows: it changes once a
 * second, together with the digits. The rings animate every change (a 240 ms transition); moved at
 * every refresh, four times a second, they would never stop animating and the page would be
 * repainted at frame rate for the whole phase, for a movement of less than a pixel a second.
 */
export const progress = computed(() => {
  const duration = state.timer.duration_ms;
  if (duration <= 0) return 0;
  const shown = Math.min(duration, Math.ceil(state.remainingMs / 1000) * 1000);
  return 1 - shown / duration;
});

// ---------------------------------------------------------------------------
// Countdown: the display is always `ends_at_ms - now`, never an accumulated count.
// ---------------------------------------------------------------------------

/** How often the remaining time is recomputed. */
const REFRESH_MS = 250;
/** Heartbeat from a worker, which browsers do not throttle the way they throttle hidden pages. */
const HEARTBEAT_MS = 1000;
/** A tick that did not complete the phase is sent again after this long (growing up to the cap). */
const TICK_RETRY_MS = 1000;
const TICK_RETRY_CAP_MS = 10_000;
/** How far past the phase length the end must be before the clock is taken to have been set back. */
const CLOCK_SLACK_MS = 2000;
/** Minimum time between two attempts to reload after the local date changed. */
const DAY_RETRY_MS = 30_000;

const HEARTBEAT_SOURCE =
  'let t;onmessage=function(e){clearInterval(t);if(e.data>0)t=setInterval(function(){postMessage(0)},e.data)}';

let interval: ReturnType<typeof setInterval> | undefined;
let heartbeat: Worker | null = null;
let heartbeatUrl: string | null = null;
let heartbeatOn = false;

/** `ends_at_ms` the last tick was sent for, so each deadline is ticked once (plus retries). */
let tickFor: number | null = null;
let tickAttempts = 0;
let tickLastAt = 0;
let tickInFlight = false;
let dayRefreshAt: number | null = null;

function computeRemaining(now: number): number {
  const t = state.timer;
  if (t.status === 'running' && t.ends_at_ms !== null) {
    // Never more than the phase is long: a wall clock set backwards (manual change, bad sync)
    // must not show a three-hour pomodoro or a progress ring below zero.
    return Math.min(Math.max(0, t.ends_at_ms - now), Math.max(0, t.duration_ms));
  }
  return Math.max(0, t.remaining_ms);
}

function sendTick(endsAt: number, now: number): void {
  if (tickInFlight) return;
  if (tickFor !== endsAt) {
    tickFor = endsAt;
    tickAttempts = 0;
  } else if (Math.abs(now - tickLastAt) < Math.min(TICK_RETRY_CAP_MS, TICK_RETRY_MS * tickAttempts)) {
    return;
  }
  tickAttempts += 1;
  tickLastAt = now;
  tickInFlight = true;
  timerCommand({ type: 'tick' })
    .catch((error: unknown) => console.error('[pk] tick failed', error))
    .finally(() => {
      tickInFlight = false;
    });
}

function checkDay(now: number): void {
  if (!state.ready || state.today.date === '' || document.visibilityState === 'hidden') return;
  if (localDate(new Date(now)) === state.today.date) return;
  if (dayRefreshAt !== null && Math.abs(now - dayRefreshAt) < DAY_RETRY_MS) return;
  dayRefreshAt = now;
  refresh().catch((error: unknown) => console.error('[pk] refresh after day change failed', error));
}

/** Recompute the remaining time; complete the phase when it is over; notice a new day. */
function update(): void {
  const now = Date.now();
  const remaining = computeRemaining(now);
  if (remaining !== state.remainingMs) state.remainingMs = remaining;
  const t = state.timer;
  if (t.status === 'running' && t.ends_at_ms !== null) {
    // Over: the engine completes the phase. Further away than the whole phase: the clock was set
    // back, and the engine gives the countdown a new end instead of waiting for it to catch up.
    const over = now >= t.ends_at_ms;
    const clockSetBack = t.ends_at_ms - now > t.duration_ms + CLOCK_SLACK_MS;
    if (over || clockSetBack) sendTick(t.ends_at_ms, now);
  }
  checkDay(now);
}

/** Run the worker heartbeat only while a countdown is running. */
function syncHeartbeat(): void {
  const wanted = interval !== undefined && state.timer.status === 'running';
  if (!heartbeat || wanted === heartbeatOn) return;
  heartbeatOn = wanted;
  heartbeat.postMessage(wanted ? HEARTBEAT_MS : 0);
}

function startTicker(): void {
  if (interval !== undefined) return;
  interval = setInterval(update, REFRESH_MS);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('focus', update);
  window.addEventListener('pageshow', update);
  // Pages hidden for minutes get their timers slowed down to as little as one per minute, which would
  // freeze the countdown in the tab title and delay the end of the phase. A worker keeps the pace.
  // Not needed in the Tauri shell, where the host completes the phase.
  if (!IS_TAURI && typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      heartbeatUrl = URL.createObjectURL(new Blob([HEARTBEAT_SOURCE], { type: 'text/javascript' }));
      heartbeat = new Worker(heartbeatUrl);
      heartbeat.onmessage = update;
    } catch {
      heartbeat = null; // blocked by a content security policy: the interval alone still works
    }
  }
  syncHeartbeat();
  update();
}

function stopTicker(): void {
  if (interval !== undefined) clearInterval(interval);
  interval = undefined;
  document.removeEventListener('visibilitychange', update);
  window.removeEventListener('focus', update);
  window.removeEventListener('pageshow', update);
  heartbeat?.terminate();
  heartbeat = null;
  heartbeatOn = false;
  if (heartbeatUrl !== null) URL.revokeObjectURL(heartbeatUrl);
  heartbeatUrl = null;
}

// ---------------------------------------------------------------------------
// Applying what the core says
// ---------------------------------------------------------------------------

function applyTimer(timer: TimerState): void {
  state.timer = timer;
  state.remainingMs = computeRemaining(Date.now());
  syncHeartbeat();
}

/**
 * Optimistic saving of one value. While saves are in flight the screen keeps what the user chose;
 * when the last one settles it shows what the core last confirmed (so a failure rolls back).
 */
interface Sync<T> {
  confirmed: T;
  confirmedSeq: number;
  seq: number;
  inFlight: number;
  apply(value: T): void;
}

const settingsSync: Sync<Settings> = {
  confirmed: state.settings, confirmedSeq: 0, seq: 0, inFlight: 0,
  apply: (value) => {
    state.settings = value;
  },
};

const prefsSync: Sync<Prefs> = {
  confirmed: state.prefs, confirmedSeq: 0, seq: 0, inFlight: 0,
  apply: (value) => {
    state.prefs = value;
  },
};

/** The core (snapshot or event) says this is the current value. */
function confirm<T>(sync: Sync<T>, value: T): void {
  sync.confirmed = value;
  sync.confirmedSeq = sync.seq;
  if (sync.inFlight === 0) sync.apply(value);
}

async function save<T>(sync: Sync<T>, next: T, send: () => Promise<T>): Promise<void> {
  const seq = ++sync.seq;
  sync.inFlight += 1;
  sync.apply(next);
  try {
    const answer = await send();
    if (seq >= sync.confirmedSeq) {
      sync.confirmed = answer;
      sync.confirmedSeq = seq;
    }
  } finally {
    sync.inFlight -= 1;
    if (sync.inFlight === 0) sync.apply(sync.confirmed);
  }
}

let todaySeq = 0;

/** Reload only today's summary (goal, pomodoros, focus time). */
async function refreshToday(): Promise<void> {
  const seq = ++todaySeq;
  const { snapshot } = await call({ type: 'get_snapshot' }, 'snapshot');
  if (seq === todaySeq) state.today = snapshot.today;
}

const listeners = new Set<(event: PkEvent) => void>();

function handleEvent(event: PkEvent): void {
  switch (event.type) {
    case 'timer_changed':
      applyTimer(event.timer);
      break;
    case 'settings_changed':
      confirm(settingsSync, event.settings);
      break;
    case 'prefs_changed':
      confirm(prefsSync, normalizePrefs(event.prefs));
      break;
    case 'data_changed':
      state.dataVersion += 1;
      refreshToday().catch((error: unknown) => console.error('[pk] could not refresh today', error));
      break;
    case 'phase_completed':
      break; // nothing to store: sounds and notifications listen through onEvent
  }
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch (error) {
      console.error('[pk] event listener failed', error);
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

let initPromise: Promise<void> | null = null;
let offEvents: (() => void) | null = null;
let offWarnings: (() => void) | null = null;

async function doInit(): Promise<void> {
  state.fatalError = null;
  try {
    // The backend raises each kind of warning at most once.
    offWarnings ??= onBackendWarning((warning) => {
      state.warning ??= warning;
      toast(warningText.warning(warning), 'error');
    });
    const backend = await getBackend();
    offEvents?.();
    offEvents = backend.onEvent(handleEvent);
    await refresh();
    startTicker();
    state.ready = true;
  } catch (error) {
    offEvents?.();
    offEvents = null;
    state.fatalError = error instanceof Error ? error.message : String(error);
    initPromise = null; // a later call may try again
  }
}

/** Load the first snapshot, subscribe to events, start the countdown refresh. Safe to call twice. */
export async function initApp(): Promise<void> {
  initPromise ??= doInit();
  return initPromise;
}

/** Low-level escape hatch: send any request. Throws an Error with the core message on `{type:'error'}`. */
export async function call<T extends Response['type']>(
  request: Request, expect: T,
): Promise<Extract<Response, { type: T }>> {
  const backend = await getBackend();
  const response = await backend.call(request);
  if (response.type === 'error' && expect !== 'error') throw new Error(response.message);
  if (response.type !== expect) {
    throw new Error(`Unexpected response "${response.type}" to "${request.type}" (expected "${expect}")`);
  }
  return response as Extract<Response, { type: T }>;
}

/** Subscribe to core events (e.g. `phase_completed` for sounds). Returns unsubscribe. */
export function onEvent(listener: (event: PkEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function timerCommand(command: TimerCommand): Promise<void> {
  const { timer } = await call({ type: 'timer', command }, 'timer');
  applyTimer(timer);
}

export async function start(): Promise<void> { await timerCommand({ type: 'start' }); }
export async function pause(): Promise<void> { await timerCommand({ type: 'pause' }); }
export async function resume(): Promise<void> { await timerCommand({ type: 'resume' }); }
/** Resets without asking: the confirmation dialog is the caller's job. */
export async function reset(): Promise<void> { await timerCommand({ type: 'reset' }); }
export async function skip(): Promise<void> { await timerCommand({ type: 'skip' }); }

/** A focus that has run for less than this is skipped without a question: there is nothing to lose yet. */
export const SKIP_CONFIRM_AFTER_MS = 60_000;

/**
 * True when skipping now would throw away real work: a focus session, running or paused, that has
 * been counting down for a minute or more. Only then does the UI ask before skipping; a break, an
 * idle phase or a focus that has only just started is skipped at once.
 */
export function skipDiscardsWork(now: number = Date.now()): boolean {
  const t = state.timer;
  if (t.phase !== 'focus' || t.status === 'idle') return false;
  return t.duration_ms - computeRemaining(now) >= SKIP_CONFIRM_AFTER_MS;
}
export async function setTask(task: string): Promise<void> { await timerCommand({ type: 'set_task', task }); }
export async function selectPhase(phase: Phase): Promise<void> { await timerCommand({ type: 'select_phase', phase }); }

/** Merge and persist at once (optimistic update, then the core's clamped answer). */
export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const next: Settings = { ...state.settings, ...patch };
  await save(settingsSync, next, async () =>
    (await call({ type: 'set_settings', settings: next }, 'settings')).settings);
}

/** Shallow-merge at the top level and persist at once. Pass whole sub-objects (`sound`, `character`…). */
export async function savePrefs(patch: Partial<Prefs>): Promise<void> {
  // A plain deep copy: nothing reactive, and nothing shared with the caller's objects, leaves the store.
  const next = JSON.parse(JSON.stringify({ ...state.prefs, ...patch })) as Prefs;
  await save(prefsSync, next, async () =>
    normalizePrefs((await call({ type: 'set_prefs', prefs: next }, 'prefs')).prefs));
}

/** Set (or clear with null) today's goal. */
export async function setTodayGoal(target: number | null): Promise<void> {
  const date = localDate();
  const { goal } = await call({ type: 'set_goal', date, target }, 'goal');
  if (state.today.date === goal.date) state.today = { ...state.today, goal: goal.target };
}

/** Re-read the snapshot (e.g. after import or when the day changes). */
export async function refresh(): Promise<void> {
  const seq = ++todaySeq;
  const { snapshot } = await call({ type: 'get_snapshot' }, 'snapshot');
  applyTimer(snapshot.timer);
  confirm(settingsSync, snapshot.settings);
  confirm(prefsSync, normalizePrefs(snapshot.prefs));
  if (seq === todaySeq) state.today = snapshot.today;
}

// The daily-goal question is asked once per local day. The mark lives here, outside the page that
// asks, so it survives leaving and coming back to the Timer page even where the browser gives the
// page no storage (the page also writes it to localStorage, for the next visit).
let goalAskedDate: string | null = null;

/** True when the goal question was already answered or dismissed for this local date, in this visit. */
export function goalAskedOn(date: string): boolean { return goalAskedDate === date; }
/** Remember, for this visit, that the goal question was answered or dismissed for this local date. */
export function markGoalAsked(date: string): void { goalAskedDate = date; }

/** Local `YYYY-MM-DD` for a Date (default: now). */
export function localDate(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** `-new Date().getTimezoneOffset()`. */
export function tzOffsetMin(): number { return -new Date().getTimezoneOffset(); }

/** Tests only: stop everything and go back to the initial state. */
export function __resetForTests(): void {
  stopTicker();
  offEvents?.();
  offEvents = null;
  offWarnings?.();
  offWarnings = null;
  initPromise = null;
  goalAskedDate = null;
  listeners.clear();
  tickFor = null;
  tickAttempts = 0;
  tickLastAt = 0;
  tickInFlight = false;
  dayRefreshAt = null;
  todaySeq = 0;
  Object.assign(state, initialState());
  resetSync(settingsSync, state.settings);
  resetSync(prefsSync, state.prefs);
}

function resetSync<T>(sync: Sync<T>, value: T): void {
  sync.confirmed = value;
  sync.confirmedSeq = 0;
  sync.seq = 0;
  sync.inFlight = 0;
}
