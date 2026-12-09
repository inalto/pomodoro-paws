// CONTRACT FILE (signatures). TODO(Task 4): implement the bodies; keep every export name and type.
//
// One reactive singleton shared by every component. It mirrors the core: it is filled by
// `initApp()` and kept current by core events (which also arrive from other windows).
import { computed, reactive, readonly } from 'vue';
import type { PkEvent, Phase, Prefs, Request, Response, Settings, TimerState, TodaySummary } from '@/types';
import { defaultPrefs } from '@/prefs';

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
}

const state = reactive<AppState>({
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
});

/** Read-only reactive view for components. */
export const app = readonly(state) as AppState;

/** 0..1 progress of the current phase. */
export const progress = computed(() =>
  state.timer.duration_ms > 0 ? 1 - state.remainingMs / state.timer.duration_ms : 0,
);

/** Load the first snapshot, subscribe to events, start the countdown refresh. Safe to call twice. */
export async function initApp(): Promise<void> { throw new Error('not implemented'); }

/** Low-level escape hatch: send any request. Throws an Error with the core message on `{type:'error'}`. */
export async function call<T extends Response['type']>(
  _request: Request, _expect: T,
): Promise<Extract<Response, { type: T }>> { throw new Error('not implemented'); }

/** Subscribe to core events (e.g. `phase_completed` for sounds). Returns unsubscribe. */
export function onEvent(_listener: (event: PkEvent) => void): () => void { throw new Error('not implemented'); }

export async function start(): Promise<void> { throw new Error('not implemented'); }
export async function pause(): Promise<void> { throw new Error('not implemented'); }
export async function resume(): Promise<void> { throw new Error('not implemented'); }
/** Resets without asking: the confirmation dialog is the caller's job. */
export async function reset(): Promise<void> { throw new Error('not implemented'); }
export async function skip(): Promise<void> { throw new Error('not implemented'); }
export async function setTask(_task: string): Promise<void> { throw new Error('not implemented'); }
export async function selectPhase(_phase: Phase): Promise<void> { throw new Error('not implemented'); }

/** Merge and persist at once (optimistic update, then the core's clamped answer). */
export async function saveSettings(_patch: Partial<Settings>): Promise<void> { throw new Error('not implemented'); }
/** Shallow-merge at the top level and persist at once. Pass whole sub-objects (`sound`, `character`…). */
export async function savePrefs(_patch: Partial<Prefs>): Promise<void> { throw new Error('not implemented'); }
/** Set (or clear with null) today's goal. */
export async function setTodayGoal(_target: number | null): Promise<void> { throw new Error('not implemented'); }
/** Re-read the snapshot (e.g. after import or when the day changes). */
export async function refresh(): Promise<void> { throw new Error('not implemented'); }

/** Local `YYYY-MM-DD` for a Date (default: now). */
export function localDate(_d: Date = new Date()): string { throw new Error('not implemented'); }
/** `-new Date().getTimezoneOffset()`. */
export function tzOffsetMin(): number { return -new Date().getTimezoneOffset(); }
