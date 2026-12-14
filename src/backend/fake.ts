// TEST HELPER — an in-memory Backend for component and store tests. Not used by the app.
//
//   const backend = createFakeBackend({ settings: { focus_min: 1 } });
//   setBackendForTests(backend);            // from '@/backend'
//   await initApp();                        // from '@/stores/app'
//   backend.respondWith('get_stats', { type: 'stats', stats });   // canned answer
//   backend.emit({ type: 'data_changed' }); // as if another window had changed something
//   expect(backend.commands()).toEqual(['start']);
//
// It keeps a small but believable timer (start / pause / resume / reset / skip / tick / set_task /
// select_phase), settings, prefs, goals and recorded sessions, driven by `Date.now()` so Vitest fake
// timers work. A new local day starts a new cycle, as in the core, but only for a timer whose last
// activity is known (`lastActiveMs`). It is not the core: statistics are empty unless a test provides them.
import type { Backend } from './backend';
import type {
  DayDetail, ExportFile, Goal, ImportReport, Phase, PkEvent, Request, Response, Session, Settings, Snapshot,
  Stats, TimerCommand, TimerState, TodaySummary,
} from '@/types';

export type FakeResponder = Response | ((request: Request) => Response | Promise<Response>);

export interface FakeOverrides {
  kind?: Backend['kind'];
  timer?: Partial<TimerState>;
  /** When the timer was last used. Unset = unknown, so the day change never resets the cycle. */
  lastActiveMs?: number;
  settings?: Partial<Settings>;
  /** Raw stored prefs, as the core would return them (`null` = never saved). */
  prefs?: unknown;
  today?: Partial<TodaySummary>;
  sessions?: Session[];
  deviceId?: string;
}

export interface FakeBackend extends Backend {
  /** Every request received, oldest first. */
  readonly requests: Request[];
  /** The fake core's data. Tests may read and change it directly. */
  timer: TimerState;
  /** The core's `last_active_ms` of the timer: `null` = unknown. */
  lastActiveMs: number | null;
  settings: Settings;
  prefs: unknown;
  today: TodaySummary;
  sessions: Session[];
  goals: Goal[];
  /**
   * Answer every later request of this type with a canned response (or a function of the request).
   * A function that throws, or returns a rejected promise, simulates a transport failure.
   */
  respondWith(type: Request['type'], responder: FakeResponder): void;
  /** Go back to the built-in behaviour for this request type (all types when omitted). */
  clearResponse(type?: Request['type']): void;
  /** Deliver an event to every subscriber, as the core would. */
  emit(event: PkEvent): void;
  /** Requests of one type. */
  requestsOf<T extends Request['type']>(type: T): Extract<Request, { type: T }>[];
  /** The timer commands received, by name, oldest first. */
  commands(): TimerCommand['type'][];
  /** Forget the recorded requests. */
  clearRequests(): void;
  listenerCount(): number;
}

const MIN = 60_000;
const MAX_TASK_CHARS = 120;
/** pk-core's `AUTO_START_GRACE_MS`: how late a completion can be noticed and still chain the next phase. */
const AUTO_START_GRACE_MS = 120_000;

function localDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function emptyStats(): Stats {
  return {
    today: { pomodoros: 0, focus_ms: 0 },
    week: { pomodoros: 0, focus_ms: 0 },
    all_time: { pomodoros: 0, focus_ms: 0 },
    current_streak: 0,
    best_streak: 0,
    heatmap: [],
    by_hour: Array.from({ length: 24 }, () => 0),
    by_weekday: Array.from({ length: 7 }, () => 0),
    top_tasks: [],
    last_30_days: [],
    daily_avg: 0,
    best_day: null,
    completion_rate: 0,
    active_days: 0,
  };
}

export function emptyImportReport(dryRun: boolean): ImportReport {
  return {
    dry_run: dryRun, sessions_total: 0, sessions_added: 0, sessions_updated: 0, sessions_unchanged: 0,
    sessions_duplicate: 0, sessions_deleted: 0, goals_added: 0, goals_updated: 0, goals_unchanged: 0,
    settings_applied: false, errors: [],
  };
}

export function createFakeBackend(overrides: FakeOverrides = {}): FakeBackend {
  const listeners = new Set<(event: PkEvent) => void>();
  const responders = new Map<Request['type'], FakeResponder>();
  const deviceId = overrides.deviceId ?? 'fake-device';
  let idCounter = 0;

  const settings: Settings = {
    focus_min: 25, short_break_min: 5, long_break_min: 15, cycles_before_long: 4,
    auto_start_breaks: false, auto_start_focus: false, notifications: false,
    ...overrides.settings,
  };

  const durationOf = (phase: Phase): number =>
    (phase === 'focus' ? fake.settings.focus_min
      : phase === 'short_break' ? fake.settings.short_break_min
        : fake.settings.long_break_min) * MIN;

  const initialPhase = overrides.timer?.phase ?? 'focus';
  const initialDuration = overrides.timer?.duration_ms
    ?? (initialPhase === 'focus' ? settings.focus_min
      : initialPhase === 'short_break' ? settings.short_break_min : settings.long_break_min) * MIN;

  const fake: FakeBackend = {
    kind: overrides.kind ?? 'wasm',
    requests: [],
    timer: {
      phase: initialPhase, status: 'idle', ends_at_ms: null, remaining_ms: initialDuration,
      duration_ms: initialDuration, cycle_index: 0, task: '', session_id: null, started_at_ms: null,
      ...overrides.timer,
    },
    lastActiveMs: overrides.lastActiveMs ?? null,
    settings,
    prefs: overrides.prefs ?? null,
    today: { date: localDate(Date.now()), goal: null, pomodoros: 0, focus_ms: 0, ...overrides.today },
    sessions: overrides.sessions ? clone(overrides.sessions) : [],
    goals: [],

    async call(request: Request): Promise<Response> {
      fake.requests.push(clone(request));
      const responder = responders.get(request.type);
      if (responder !== undefined) return typeof responder === 'function' ? responder(request) : clone(responder);
      return clone(handle(request));
    },

    onEvent(listener: (event: PkEvent) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    respondWith(type, responder) {
      responders.set(type, responder);
    },
    clearResponse(type) {
      if (type === undefined) responders.clear();
      else responders.delete(type);
    },
    emit(event) {
      for (const listener of [...listeners]) listener(clone(event));
    },
    requestsOf<T extends Request['type']>(type: T) {
      return fake.requests.filter((r): r is Extract<Request, { type: T }> => r.type === type);
    },
    commands() {
      return fake.requestsOf('timer').map((r) => r.command.type);
    },
    clearRequests() {
      fake.requests.length = 0;
    },
    listenerCount() {
      return listeners.size;
    },
  };

  /** Roll `today` over when the local date has changed, as the core does on every snapshot. */
  function currentToday(now: number): TodaySummary {
    const date = localDate(now);
    if (fake.today.date !== date) {
      const goal = fake.goals.find((g) => g.date === date)?.target ?? null;
      fake.today = { date, goal, pomodoros: 0, focus_ms: 0 };
    }
    return fake.today;
  }

  function toIdle(phase: Phase): void {
    const duration = durationOf(phase);
    fake.timer = {
      ...fake.timer, phase, status: 'idle', ends_at_ms: null, remaining_ms: duration, duration_ms: duration,
      session_id: null, started_at_ms: null,
    };
  }

  /**
   * As the core does before every request: an idle timer last used on an earlier local day goes back to
   * an idle focus at the start of a cycle (a proposed break is dropped), keeping the task.
   */
  function rollDay(now: number, events: PkEvent[]): void {
    const t = fake.timer;
    if (t.status !== 'idle' || fake.lastActiveMs === null) return;
    if (localDate(fake.lastActiveMs) >= localDate(now)) return;
    if (t.cycle_index === 0 && t.phase === 'focus') return;
    toIdle('focus');
    fake.timer.cycle_index = 0;
    fake.lastActiveMs = now;
    events.push({ type: 'timer_changed', timer: fake.timer });
  }

  function begin(now: number): void {
    fake.timer = {
      ...fake.timer, status: 'running', ends_at_ms: now + fake.timer.remaining_ms,
      session_id: fake.timer.session_id ?? `fake-session-${++idCounter}`,
      started_at_ms: fake.timer.started_at_ms ?? now,
    };
  }

  /** Close the session in progress, if any. Returns it. */
  function record(now: number, completed: boolean): Session | null {
    const t = fake.timer;
    if (t.session_id === null || t.started_at_ms === null) return null;
    const left = t.status === 'running' && t.ends_at_ms !== null ? Math.max(0, t.ends_at_ms - now) : t.remaining_ms;
    const session: Session = {
      id: t.session_id,
      phase: t.phase,
      task: t.phase === 'focus' ? t.task : '',
      planned_ms: t.duration_ms,
      actual_ms: completed ? t.duration_ms : t.duration_ms - left,
      started_at_ms: t.started_at_ms,
      ended_at_ms: completed && t.ends_at_ms !== null ? t.ends_at_ms : now,
      completed,
      tz_offset_min: -new Date(t.started_at_ms).getTimezoneOffset(),
      updated_at_ms: now,
      deleted: false,
      device_id: deviceId,
    };
    fake.sessions.push(session);
    return session;
  }

  /** The phase after `phase` ends, advancing the cycle when a focus session was completed. */
  function advance(phase: Phase, completed: boolean): Phase {
    if (phase !== 'focus') {
      if (phase === 'long_break') fake.timer.cycle_index = 0;
      return 'focus';
    }
    if (completed) fake.timer.cycle_index += 1;
    return fake.timer.cycle_index >= fake.settings.cycles_before_long ? 'long_break' : 'short_break';
  }

  function timerCommand(command: TimerCommand, now: number): { response: Response; events: PkEvent[] } {
    const events: PkEvent[] = [];
    const before = JSON.stringify(fake.timer);
    const t = fake.timer;

    switch (command.type) {
      case 'start':
        if (t.status === 'idle') begin(now);
        break;
      case 'pause':
        if (t.status === 'running' && t.ends_at_ms !== null) {
          fake.timer = { ...t, status: 'paused', remaining_ms: Math.max(0, t.ends_at_ms - now), ends_at_ms: null };
        }
        break;
      case 'resume':
        if (t.status === 'paused') begin(now);
        break;
      case 'reset':
        if (record(now, false)) events.push({ type: 'data_changed' });
        toIdle(t.phase);
        break;
      case 'skip': {
        if (record(now, false)) events.push({ type: 'data_changed' });
        toIdle(advance(t.phase, false));
        break;
      }
      case 'tick': {
        if (t.status !== 'running' || t.ends_at_ms === null) break;
        if (t.ends_at_ms - now > t.duration_ms && now >= 0) {
          // As in the core (`Timer::reanchor`): an end further away than the whole phase means the
          // clock was set back. The countdown restarts from what was left at the last start or
          // resume, and the start moves with it.
          const left = Math.min(Math.max(0, t.remaining_ms), t.duration_ms);
          fake.timer = {
            ...t, ends_at_ms: now + left,
            started_at_ms: t.started_at_ms === null ? null : Math.min(t.started_at_ms, now - (t.duration_ms - left)),
          };
          break;
        }
        if (now < t.ends_at_ms) break;
        const session = record(now, true);
        if (session === null) break;
        // A session counts on the local day it started.
        const today = currentToday(now);
        if (session.phase === 'focus' && localDate(session.started_at_ms) === today.date) {
          today.pomodoros += 1;
          today.focus_ms += session.planned_ms;
        }
        const next = advance(session.phase, true);
        toIdle(next);
        fake.lastActiveMs = session.ended_at_ms;
        // As in the core: a completion noticed long after the fact starts nothing by itself, and a
        // phase that does start by itself starts now, not when the last one ended.
        const fresh = now - session.ended_at_ms <= AUTO_START_GRACE_MS;
        const autoStarted = fresh
          && (next === 'focus' ? fake.settings.auto_start_focus : fake.settings.auto_start_breaks);
        if (autoStarted) {
          begin(now);
          fake.lastActiveMs = now;
        } else {
          // As in the core, where the day changes right after the implicit tick: a phase that ran out
          // overnight is completed and the new day starts in the same answer (`timer_changed` below).
          rollDay(now, []);
        }
        events.push(
          { type: 'phase_completed', phase: session.phase, session, next_phase: next, auto_started: autoStarted },
          { type: 'data_changed' },
        );
        break;
      }
      case 'set_task':
        fake.timer = { ...t, task: command.task.trim().slice(0, MAX_TASK_CHARS) };
        break;
      case 'select_phase':
        if (t.status !== 'idle') {
          return { response: { type: 'error', message: 'La fase si può cambiare solo a timer fermo.' }, events };
        }
        // As in the core: turning down a long break that is due starts a new cycle.
        if (command.phase !== 'long_break' && t.cycle_index >= fake.settings.cycles_before_long) {
          fake.timer = { ...t, cycle_index: 0 };
        }
        toIdle(command.phase);
        break;
    }

    if (JSON.stringify(fake.timer) !== before) {
      // As in the core: ending a session left in progress (paused overnight) applies the change of
      // day, read from the old stamp, before the stamp moves to now.
      if (command.type === 'reset' || command.type === 'skip') rollDay(now, []);
      // A tick stamped the end of the phase itself; a task is not activity (as in the core).
      if (command.type !== 'tick' && command.type !== 'set_task') fake.lastActiveMs = now;
      events.unshift({ type: 'timer_changed', timer: fake.timer });
    }
    return { response: { type: 'timer', timer: fake.timer }, events };
  }

  function day(date: string): DayDetail {
    const sessions = fake.sessions.filter((s) => !s.deleted && localDate(s.started_at_ms) === date);
    const done = sessions.filter((s) => s.phase === 'focus' && s.completed);
    const totals = new Map<string, { pomodoros: number; focus_ms: number }>();
    for (const s of done) {
      const total = totals.get(s.task) ?? { pomodoros: 0, focus_ms: 0 };
      total.pomodoros += 1;
      total.focus_ms += s.actual_ms;
      totals.set(s.task, total);
    }
    return {
      date,
      goal: fake.goals.find((g) => g.date === date)?.target ?? (date === fake.today.date ? fake.today.goal : null),
      pomodoros: done.length,
      focus_ms: done.reduce((sum, s) => sum + s.actual_ms, 0),
      sessions,
      by_task: [...totals].map(([task, total]) => ({ task, ...total })).sort((a, b) => b.focus_ms - a.focus_ms),
    };
  }

  function handle(request: Request): Response {
    const now = Date.now();
    const events: PkEvent[] = [];
    let response: Response;
    rollDay(now, events);

    switch (request.type) {
      case 'get_snapshot': {
        const snapshot: Snapshot = {
          timer: fake.timer, settings: fake.settings, prefs: fake.prefs, today: currentToday(now),
          now_ms: now, device_id: deviceId,
        };
        response = { type: 'snapshot', snapshot };
        break;
      }
      case 'timer': {
        const result = timerCommand(request.command, now);
        response = result.response;
        events.push(...result.events);
        break;
      }
      case 'set_settings': {
        const s = request.settings;
        fake.settings = {
          focus_min: clampInt(s.focus_min, 1, 180, 25),
          short_break_min: clampInt(s.short_break_min, 1, 180, 5),
          long_break_min: clampInt(s.long_break_min, 1, 180, 15),
          cycles_before_long: clampInt(s.cycles_before_long, 1, 12, 4),
          auto_start_breaks: Boolean(s.auto_start_breaks),
          auto_start_focus: Boolean(s.auto_start_focus),
          notifications: Boolean(s.notifications),
        };
        events.push({ type: 'settings_changed', settings: fake.settings });
        // New durations apply at once to a timer that has not started; a session in progress keeps its own.
        if (fake.timer.status === 'idle' && fake.timer.duration_ms !== durationOf(fake.timer.phase)) {
          toIdle(fake.timer.phase);
          events.push({ type: 'timer_changed', timer: fake.timer });
        }
        response = { type: 'settings', settings: fake.settings };
        break;
      }
      case 'set_prefs':
        fake.prefs = request.prefs;
        events.push({ type: 'prefs_changed', prefs: fake.prefs });
        response = { type: 'prefs', prefs: fake.prefs };
        break;
      case 'set_goal': {
        const target = request.target === null ? null : clampInt(request.target, 1, 48, 1);
        const goal: Goal = { date: request.date, target, updated_at_ms: now };
        fake.goals = [...fake.goals.filter((g) => g.date !== goal.date), goal];
        if (currentToday(now).date === goal.date) fake.today.goal = target;
        events.push({ type: 'data_changed' });
        response = { type: 'goal', goal };
        break;
      }
      case 'list_sessions':
        response = {
          type: 'sessions',
          sessions: fake.sessions
            .filter((s) => !s.deleted && s.started_at_ms >= request.from_ms && s.started_at_ms < request.to_ms)
            .sort((a, b) => a.started_at_ms - b.started_at_ms),
        };
        break;
      case 'update_session_task': {
        const session = fake.sessions.find((s) => s.id === request.id && !s.deleted);
        if (!session) {
          response = { type: 'error', message: 'Sessione non trovata.' };
          break;
        }
        session.task = request.task.trim().slice(0, MAX_TASK_CHARS);
        session.updated_at_ms = now;
        events.push({ type: 'data_changed' });
        response = { type: 'session', session };
        break;
      }
      case 'delete_session': {
        const session = fake.sessions.find((s) => s.id === request.id && !s.deleted);
        if (!session) {
          response = { type: 'error', message: 'Sessione non trovata.' };
          break;
        }
        session.deleted = true;
        session.updated_at_ms = now;
        if (session.phase === 'focus' && session.completed && localDate(session.started_at_ms) === fake.today.date) {
          fake.today.pomodoros = Math.max(0, fake.today.pomodoros - 1);
          fake.today.focus_ms = Math.max(0, fake.today.focus_ms - session.actual_ms);
        }
        events.push({ type: 'data_changed' });
        response = { type: 'ok' };
        break;
      }
      case 'get_stats':
        response = { type: 'stats', stats: emptyStats() };
        break;
      case 'get_day':
        response = { type: 'day', day: day(request.date) };
        break;
      case 'recent_tasks': {
        const tasks: string[] = [];
        for (const s of [...fake.sessions].sort((a, b) => b.started_at_ms - a.started_at_ms)) {
          if (!s.deleted && s.task !== '' && !tasks.includes(s.task)) tasks.push(s.task);
        }
        response = { type: 'tasks', tasks: tasks.slice(0, request.limit) };
        break;
      }
      case 'export': {
        const file: ExportFile = {
          format: 'pomodoro-paws', version: 1, exported_at_ms: now, device_id: deviceId,
          sessions: fake.sessions, goals: fake.goals,
        };
        if (request.include_settings) {
          file.settings = fake.settings;
          file.prefs = fake.prefs;
        }
        response = { type: 'export', file };
        break;
      }
      case 'preview_import':
        response = { type: 'import_report', report: emptyImportReport(true) };
        break;
      case 'import':
        response = { type: 'import_report', report: emptyImportReport(false) };
        break;
      case 'clear_history':
        fake.sessions = [];
        fake.goals = [];
        fake.today = { date: localDate(now), goal: null, pomodoros: 0, focus_ms: 0 };
        events.push({ type: 'data_changed' });
        response = { type: 'ok' };
        break;
    }

    // Like the real backends: events reach the listeners before the caller gets its answer.
    if (events.length > 0) {
      const snapshot = clone(events);
      response = clone(response);
      for (const event of snapshot) fake.emit(event);
    }
    return response;
  }

  return fake;
}
