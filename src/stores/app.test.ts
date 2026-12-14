// The app store against the fake backend, with fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendForTests } from '@/backend';
import { createFakeBackend } from '@/backend/fake';
import type { FakeBackend } from '@/backend/fake';
import { defaultPrefs } from '@/prefs';
import type { PkEvent, Request, Session, TimerState } from '@/types';
import {
  __resetForTests, app, call, initApp, localDate, onEvent, pause, progress, refresh, reset, resume, savePrefs,
  saveSettings, selectPhase, setTask, setTodayGoal, skip, start, tzOffsetMin,
} from './app';

const MIN = 60_000;
/** Local 10:00 on 9 December 2026. */
const T0 = new Date(2026, 11, 9, 10, 0, 0).getTime();

let backend: FakeBackend;

function use(fake: FakeBackend): FakeBackend {
  backend = fake;
  setBackendForTests(fake);
  return fake;
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

const ticks = (): number => backend.commands().filter((c) => c === 'tick').length;
const snapshots = (): number => backend.requestsOf('get_snapshot').length;

/** Let pending promise callbacks run without moving the clock. */
const settle = (): Promise<void> => vi.advanceTimersByTimeAsync(0).then(() => undefined);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  use(createFakeBackend());
});

afterEach(() => {
  __resetForTests();
  setBackendForTests(null);
  Reflect.deleteProperty(document, 'visibilityState');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('initApp', () => {
  it('loads the snapshot and becomes ready', async () => {
    use(createFakeBackend({
      settings: { focus_min: 50 }, timer: { task: 'Tesi' }, today: { goal: 6, pomodoros: 2, focus_ms: 100 * MIN },
      prefs: { theme: 'dark', defaultGoal: 5 },
    }));
    expect(app.ready).toBe(false);

    await initApp();

    expect(app.ready).toBe(true);
    expect(app.fatalError).toBeNull();
    expect(app.timer).toMatchObject({ phase: 'focus', status: 'idle', task: 'Tesi', duration_ms: 50 * MIN });
    expect(app.settings.focus_min).toBe(50);
    expect(app.today).toEqual({ date: '2026-12-09', goal: 6, pomodoros: 2, focus_ms: 100 * MIN });
    expect(app.remainingMs).toBe(50 * MIN);
    expect(progress.value).toBe(0);
  });

  it('normalizes the stored prefs, whatever they are', async () => {
    use(createFakeBackend({ prefs: { theme: 'neon', sound: { master: 7 }, unknown: true } }));
    await initApp();

    expect(app.prefs.theme).toBe('system');
    expect(app.prefs.sound.master).toBe(1);
    expect(app.prefs.sound.bell).toBe(true);
    expect(app.prefs.character.id).toBe('cat');

    __resetForTests();
    use(createFakeBackend({ prefs: null }));
    await initApp();
    expect(app.prefs).toEqual(defaultPrefs());
  });

  it('is idempotent: one snapshot, one subscription, one refresh timer', async () => {
    const first = initApp();
    const second = initApp();
    await Promise.all([first, second]);
    await initApp();

    expect(snapshots()).toBe(1);
    expect(backend.listenerCount()).toBe(1);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('reports a backend that cannot start, and can be tried again', async () => {
    backend.respondWith('get_snapshot', () => {
      throw new Error('IPC non disponibile');
    });
    await initApp();

    expect(app.ready).toBe(false);
    expect(app.fatalError).toBe('IPC non disponibile');
    expect(backend.listenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    backend.clearResponse();
    await initApp();
    expect(app.ready).toBe(true);
    expect(app.fatalError).toBeNull();
  });

  it('reports a core error on the first snapshot', async () => {
    backend.respondWith('get_snapshot', { type: 'error', message: 'database danneggiato' });
    await initApp();
    expect(app.fatalError).toBe('database danneggiato');
  });
});

describe('timer commands', () => {
  beforeEach(async () => {
    await initApp();
  });

  it('start, pause, resume, reset update the state from the core answer', async () => {
    await start();
    expect(app.timer).toMatchObject({ status: 'running', ends_at_ms: T0 + 25 * MIN });

    await vi.advanceTimersByTimeAsync(10_000);
    await pause();
    expect(app.timer).toMatchObject({ status: 'paused', remaining_ms: 25 * MIN - 10_000 });
    expect(app.remainingMs).toBe(25 * MIN - 10_000);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(app.remainingMs).toBe(25 * MIN - 10_000); // paused time does not count

    await resume();
    expect(app.timer.status).toBe('running');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(app.remainingMs).toBe(25 * MIN - 15_000);

    await reset();
    expect(app.timer).toMatchObject({ status: 'idle', phase: 'focus', remaining_ms: 25 * MIN });
    expect(app.remainingMs).toBe(25 * MIN);
    expect(backend.commands()).toEqual(['start', 'pause', 'resume', 'reset']);
  });

  it('skip, setTask and selectPhase', async () => {
    await setTask('  Scrivere la tesi  ');
    expect(app.timer.task).toBe('Scrivere la tesi');

    await selectPhase('long_break');
    expect(app.timer).toMatchObject({ phase: 'long_break', remaining_ms: 15 * MIN });
    expect(app.remainingMs).toBe(15 * MIN);

    await skip();
    expect(app.timer.phase).toBe('focus');
  });

  it('rejects with the core message when a command is refused', async () => {
    await start();
    await expect(selectPhase('short_break')).rejects.toThrow('La fase si può cambiare solo a timer fermo.');
    expect(app.timer.phase).toBe('focus');
  });

  it('call() returns the typed response, and throws on an error or an unexpected one', async () => {
    const tasks = await call({ type: 'recent_tasks', limit: 3 }, 'tasks');
    expect(tasks.tasks).toEqual([]);

    backend.respondWith('get_stats', { type: 'error', message: 'statistiche non disponibili' });
    await expect(call({ type: 'get_stats' }, 'stats')).rejects.toThrow('statistiche non disponibili');

    backend.respondWith('get_day', { type: 'ok' });
    await expect(call({ type: 'get_day', date: '2026-12-09' }, 'day')).rejects.toThrow(/Unexpected response/);
  });
});

describe('countdown', () => {
  beforeEach(async () => {
    await initApp();
  });

  it('follows the clock about four times a second', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(250);
    expect(app.remainingMs).toBe(25 * MIN - 250);
    await vi.advanceTimersByTimeAsync(750);
    expect(app.remainingMs).toBe(25 * MIN - 1000);
    expect(progress.value).toBeCloseTo(1000 / (25 * MIN), 10);
  });

  it('moves the progress once a second, with the clock, not at every refresh', async () => {
    // The ring animates each change of progress (a 240 ms transition): changed four times a second it
    // would never stop animating, and the page would be redrawn at frame rate for the whole phase.
    await start();
    const seen = new Set<number>();
    for (let ms = 250; ms <= 3000; ms += 250) {
      await vi.advanceTimersByTimeAsync(250);
      seen.add(progress.value);
      expect(progress.value, `${ms} ms in`).toBeCloseTo(Math.floor(ms / 1000) * 1000 / (25 * MIN), 10);
    }
    expect(seen.size).toBe(4); // 0, 1, 2 and 3 seconds
  });

  it('shows no drift after a 10-minute gap in which no timer ran', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(1000);

    // A frozen background tab or a sleeping laptop: the clock moves, the timers do not fire.
    vi.setSystemTime(T0 + 1000 + 10 * MIN);
    expect(app.remainingMs).toBe(25 * MIN - 1000); // not refreshed yet

    setVisibility('visible');
    expect(app.remainingMs).toBe(15 * MIN - 1000);
    expect(app.timer.ends_at_ms).toBe(T0 + 25 * MIN);
    expect(ticks()).toBe(0);
  });

  it('never shows more than the length of the phase when the clock is set backwards', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(app.remainingMs).toBe(20 * MIN);

    // The wall clock jumps back three hours while the session runs.
    vi.setSystemTime(T0 - 180 * MIN);
    window.dispatchEvent(new Event('focus'));
    expect(app.remainingMs).toBe(app.timer.duration_ms);
    expect(progress.value).toBeGreaterThanOrEqual(0);
    expect(progress.value).toBeLessThanOrEqual(1);
  });

  it('asks the engine for a new end when the clock was set back, so the countdown does not stall', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(ticks()).toBe(0);

    const back = T0 - 180 * MIN;
    vi.setSystemTime(back);
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(ticks()).toBe(1);
    expect(app.timer).toMatchObject({ status: 'running', ends_at_ms: back + 25 * MIN });

    // The countdown moves again, and no further tick is sent until the phase is over.
    await vi.advanceTimersByTimeAsync(MIN);
    expect(app.remainingMs).toBe(24 * MIN);
    expect(ticks()).toBe(1);
  });

  it('does not tick for a clock that is only a moment behind', async () => {
    await start();
    vi.setSystemTime(T0 - 1500);
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(ticks()).toBe(0);
  });

  it('also refreshes on focus and pageshow', async () => {
    await start();
    vi.setSystemTime(T0 + MIN);
    window.dispatchEvent(new Event('focus'));
    expect(app.remainingMs).toBe(24 * MIN);

    vi.setSystemTime(T0 + 2 * MIN);
    window.dispatchEvent(new Event('pageshow'));
    expect(app.remainingMs).toBe(23 * MIN);
  });

  it('sends tick exactly once when the countdown reaches zero', async () => {
    use(createFakeBackend({ settings: { focus_min: 1 } }));
    __resetForTests();
    await initApp();
    const completed: PkEvent[] = [];
    onEvent((event) => event.type === 'phase_completed' && completed.push(event));
    await start();

    await vi.advanceTimersByTimeAsync(MIN - 1);
    expect(ticks()).toBe(0);
    expect(app.remainingMs).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(250);
    expect(ticks()).toBe(1);
    expect(completed).toHaveLength(1);
    expect(app.timer).toMatchObject({ phase: 'short_break', status: 'idle' });
    expect(app.remainingMs).toBe(5 * MIN);
    expect(app.today.pomodoros).toBe(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(ticks()).toBe(1);
  });

  it('sends tick at once when the user returns long after the end', async () => {
    use(createFakeBackend({ settings: { focus_min: 1 } }));
    __resetForTests();
    await initApp();
    await start();

    vi.setSystemTime(T0 + 3 * 60 * MIN);
    setVisibility('visible');
    expect(app.remainingMs).toBe(0);
    await settle();

    expect(ticks()).toBe(1);
    expect(app.timer.phase).toBe('short_break');
    expect(backend.sessions[0]).toMatchObject({ completed: true, actual_ms: MIN, ended_at_ms: T0 + MIN });
  });

  it('retries a tick that failed, without flooding the core', async () => {
    use(createFakeBackend({ settings: { focus_min: 1 } }));
    __resetForTests();
    await initApp();
    await start();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    backend.respondWith('timer', () => {
      throw new Error('ipc down');
    });

    await vi.advanceTimersByTimeAsync(MIN);
    expect(ticks()).toBe(1);
    await vi.advanceTimersByTimeAsync(750);
    expect(ticks()).toBe(1); // four refreshes later, still one

    backend.clearResponse('timer');
    await vi.advanceTimersByTimeAsync(500);
    expect(ticks()).toBe(2);
    expect(app.timer.phase).toBe('short_break');
    expect(error).toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(20_000);
    expect(ticks()).toBe(2);
  });

  it('ticks again for the next deadline when phases start on their own', async () => {
    use(createFakeBackend({ settings: { focus_min: 1, short_break_min: 1, auto_start_breaks: true } }));
    __resetForTests();
    await initApp();
    await start();

    await vi.advanceTimersByTimeAsync(MIN);
    expect(app.timer).toMatchObject({ phase: 'short_break', status: 'running', ends_at_ms: T0 + 2 * MIN });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(ticks()).toBe(2);
    expect(app.timer).toMatchObject({ phase: 'focus', status: 'idle' });
  });
});

describe('events', () => {
  beforeEach(async () => {
    await initApp();
  });

  it('a timer started in another window shows up here and counts down', async () => {
    const timer: TimerState = {
      phase: 'short_break', status: 'running', ends_at_ms: T0 + 5 * MIN, remaining_ms: 5 * MIN, duration_ms: 5 * MIN,
      cycle_index: 1, task: 'Tesi', session_id: 'other-window', started_at_ms: T0,
    };
    backend.emit({ type: 'timer_changed', timer });

    expect(app.timer).toEqual(timer);
    expect(app.remainingMs).toBe(5 * MIN);
    await vi.advanceTimersByTimeAsync(2000);
    expect(app.remainingMs).toBe(5 * MIN - 2000);
    expect(backend.commands()).toEqual([]); // nothing was sent from this window
  });

  it('settings and prefs changed elsewhere are applied (prefs normalized)', () => {
    backend.emit({ type: 'settings_changed', settings: { ...app.settings, focus_min: 40, notifications: true } });
    backend.emit({ type: 'prefs_changed', prefs: { theme: 'dark', motion: 'whatever' } });

    expect(app.settings).toMatchObject({ focus_min: 40, notifications: true });
    expect(app.prefs.theme).toBe('dark');
    expect(app.prefs.motion).toBe('system');
    expect(app.prefs.sound).toEqual(defaultPrefs().sound);
  });

  it('data_changed bumps dataVersion and reloads today', async () => {
    backend.today = { ...backend.today, pomodoros: 3, focus_ms: 75 * MIN, goal: 8 };
    expect(app.dataVersion).toBe(0);

    backend.emit({ type: 'data_changed' });
    expect(app.dataVersion).toBe(1);
    await settle();

    expect(app.today).toEqual({ date: '2026-12-09', goal: 8, pomodoros: 3, focus_ms: 75 * MIN });
    expect(snapshots()).toBe(2);
  });

  it('data_changed does not touch a timer that changed in the meantime', async () => {
    await start();
    backend.emit({ type: 'data_changed' });
    await settle();
    expect(app.timer.status).toBe('running');
  });

  it('forwards every event to onEvent listeners, after updating the state', async () => {
    const session: Session = {
      id: 's1', phase: 'focus', task: 'Tesi', planned_ms: 25 * MIN, actual_ms: 25 * MIN, started_at_ms: T0,
      ended_at_ms: T0 + 25 * MIN, completed: true, tz_offset_min: 60, updated_at_ms: T0, deleted: false, device_id: 'd',
    };
    const completed: PkEvent = { type: 'phase_completed', phase: 'focus', session, next_phase: 'short_break', auto_started: false };
    const seen: { type: string; focusMin: number }[] = [];
    const off = onEvent((event) => seen.push({ type: event.type, focusMin: app.settings.focus_min }));

    backend.emit(completed);
    backend.emit({ type: 'settings_changed', settings: { ...app.settings, focus_min: 33 } });
    expect(seen).toEqual([{ type: 'phase_completed', focusMin: 25 }, { type: 'settings_changed', focusMin: 33 }]);

    off();
    backend.emit(completed);
    expect(seen).toHaveLength(2);
  });

  it('a failing listener does not stop the others', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    onEvent(() => {
      throw new Error('boom');
    });
    onEvent(good);

    backend.emit({ type: 'data_changed' });
    expect(good).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
  });
});

describe('saveSettings', () => {
  beforeEach(async () => {
    await initApp();
  });

  it('updates at once, then applies the clamped answer of the core', async () => {
    const saving = saveSettings({ focus_min: 500, auto_start_breaks: true });
    expect(app.settings).toMatchObject({ focus_min: 500, auto_start_breaks: true, short_break_min: 5 }); // optimistic

    await saving;
    expect(app.settings).toMatchObject({ focus_min: 180, auto_start_breaks: true });
    expect(backend.settings.focus_min).toBe(180);
    expect(app.timer.duration_ms).toBe(180 * MIN); // the idle timer picked the new duration up
    expect(app.remainingMs).toBe(180 * MIN);
  });

  it('rolls back and rethrows when the core refuses', async () => {
    const before = { ...app.settings };
    backend.respondWith('set_settings', { type: 'error', message: 'valore non valido' });

    const saving = saveSettings({ focus_min: 40 });
    expect(app.settings.focus_min).toBe(40);

    await expect(saving).rejects.toThrow('valore non valido');
    expect(app.settings).toEqual(before);
  });

  it('rolls back and rethrows on a transport failure', async () => {
    const before = { ...app.settings };
    backend.respondWith('set_settings', () => Promise.reject(new Error('ipc down')));

    await expect(saveSettings({ notifications: true })).rejects.toThrow('ipc down');
    expect(app.settings).toEqual(before);
  });

  it('keeps the newest choice on screen while earlier saves are still answering', async () => {
    const answers: (() => void)[] = [];
    backend.respondWith('set_settings', (request: Request) => new Promise((resolve) => {
      if (request.type !== 'set_settings') throw new Error('unexpected');
      const settings = request.settings;
      answers.push(() => resolve({ type: 'settings', settings }));
    }));

    const first = saveSettings({ focus_min: 30 });
    const second = saveSettings({ focus_min: 35 });
    await settle();
    expect(app.settings.focus_min).toBe(35);

    answers[0]();
    await first;
    expect(app.settings.focus_min).toBe(35); // the answer to the older save does not flicker back

    // Nor does an event about the older save.
    backend.emit({ type: 'settings_changed', settings: { ...app.settings, focus_min: 30 } });
    expect(app.settings.focus_min).toBe(35);

    answers[1]();
    await second;
    expect(app.settings.focus_min).toBe(35);
  });

  it('falls back to the last confirmed value when the newest of several saves fails', async () => {
    let n = 0;
    backend.respondWith('set_settings', async (request: Request) => {
      if (request.type !== 'set_settings') throw new Error('unexpected');
      n += 1;
      if (n === 2) throw new Error('ipc down');
      return { type: 'settings', settings: request.settings };
    });

    const first = saveSettings({ focus_min: 30 });
    const second = saveSettings({ focus_min: 35 });
    await first;
    await expect(second).rejects.toThrow('ipc down');

    expect(app.settings.focus_min).toBe(30);
  });
});

describe('savePrefs', () => {
  beforeEach(async () => {
    await initApp();
  });

  it('shallow-merges, persists and applies at once', async () => {
    const sound = { ...defaultPrefs().sound, master: 0.2, tick: true };
    const saving = savePrefs({ theme: 'dark', sound });
    expect(app.prefs.theme).toBe('dark'); // optimistic
    await saving;

    expect(app.prefs.theme).toBe('dark');
    expect(app.prefs.sound).toEqual(sound);
    expect(app.prefs.character).toEqual(defaultPrefs().character);
    expect(backend.prefs).toMatchObject({ theme: 'dark', sound: { master: 0.2, tick: true }, askDailyGoal: true });
  });

  it('does not keep a reference to the objects it was given', async () => {
    const character = { id: 'fox', colors: { fur: '#aa5500' }, variants: {} };
    await savePrefs({ character });
    character.colors.fur = '#000000';

    expect(app.prefs.character.colors.fur).toBe('#aa5500');
  });

  it('rolls back and rethrows on failure', async () => {
    const before = JSON.parse(JSON.stringify(app.prefs)) as unknown;
    backend.respondWith('set_prefs', { type: 'error', message: 'disco pieno' });

    const saving = savePrefs({ theme: 'dark', askDailyGoal: false });
    expect(app.prefs.theme).toBe('dark');
    await expect(saving).rejects.toThrow('disco pieno');

    expect(app.prefs).toEqual(before);
  });
});

describe('today', () => {
  beforeEach(async () => {
    await initApp();
  });

  it('setTodayGoal sets and clears the goal of the local day', async () => {
    await setTodayGoal(6);
    expect(app.today.goal).toBe(6);
    expect(backend.requestsOf('set_goal')).toEqual([{ type: 'set_goal', date: '2026-12-09', target: 6 }]);

    await setTodayGoal(null);
    expect(app.today.goal).toBeNull();
  });

  it('refresh re-reads everything', async () => {
    backend.settings = { ...backend.settings, focus_min: 45 };
    backend.prefs = { theme: 'light' };
    backend.today = { ...backend.today, pomodoros: 4 };
    await refresh();

    expect(app.settings.focus_min).toBe(45);
    expect(app.prefs.theme).toBe('light');
    expect(app.today.pomodoros).toBe(4);
  });

  it('reloads when the local day changes', async () => {
    __resetForTests();
    vi.setSystemTime(new Date(2026, 11, 9, 23, 59, 50));
    use(createFakeBackend({ today: { pomodoros: 5, goal: 8, focus_ms: 125 * MIN } }));
    await initApp();
    expect(app.today).toMatchObject({ date: '2026-12-09', pomodoros: 5 });

    await vi.advanceTimersByTimeAsync(9_000);
    expect(snapshots()).toBe(1);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(app.today).toEqual({ date: '2026-12-10', goal: null, pomodoros: 0, focus_ms: 0 });
    expect(snapshots()).toBe(2);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(snapshots()).toBe(2); // once is enough
  });

  it('starts a new cycle when the local day changes', async () => {
    __resetForTests();
    vi.setSystemTime(new Date(2026, 11, 9, 23, 59, 50));
    use(createFakeBackend({
      timer: { cycle_index: 2, task: 'Tesi' }, lastActiveMs: new Date(2026, 11, 9, 23, 30).getTime(),
    }));
    const seen: PkEvent['type'][] = [];
    await initApp();
    onEvent((event) => seen.push(event.type));
    expect(app.timer.cycle_index).toBe(2);

    await vi.advanceTimersByTimeAsync(10_500);

    expect(app.today.date).toBe('2026-12-10');
    expect(app.timer).toMatchObject({ phase: 'focus', status: 'idle', cycle_index: 0, task: 'Tesi' });
    expect(seen).toEqual(['timer_changed']);
  });

  it('does not reset the cycle of a timer whose last use is unknown', async () => {
    __resetForTests();
    vi.setSystemTime(new Date(2026, 11, 9, 23, 59, 50));
    use(createFakeBackend({ timer: { cycle_index: 2 } }));
    await initApp();

    await vi.advanceTimersByTimeAsync(10_500);

    expect(app.today.date).toBe('2026-12-10');
    expect(app.timer.cycle_index).toBe(2);
  });

  it('waits for the page to be visible before reloading for a new day', async () => {
    __resetForTests();
    vi.setSystemTime(new Date(2026, 11, 9, 23, 59, 50));
    use(createFakeBackend());
    await initApp();
    setVisibility('hidden');

    await vi.advanceTimersByTimeAsync(60_000);
    expect(snapshots()).toBe(1);
    expect(app.today.date).toBe('2026-12-09');

    setVisibility('visible');
    await settle();
    expect(app.today.date).toBe('2026-12-10');
  });

  it('does not hammer the core when the reload for a new day keeps failing', async () => {
    __resetForTests();
    vi.setSystemTime(new Date(2026, 11, 9, 23, 59, 59));
    use(createFakeBackend());
    await initApp();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    backend.respondWith('get_snapshot', () => {
      throw new Error('ipc down');
    });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(snapshots()).toBe(2);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(snapshots()).toBe(3);
    expect(error).toHaveBeenCalled();
  });
});

describe('helpers', () => {
  it('localDate formats the local day', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDate(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
    expect(localDate()).toBe('2026-12-09');
  });

  it('tzOffsetMin is minutes east of UTC', () => {
    expect(tzOffsetMin()).toBe(-new Date().getTimezoneOffset());
  });

  it('__resetForTests restores the initial state', async () => {
    await initApp();
    await start();
    __resetForTests();

    expect(app.ready).toBe(false);
    expect(app.timer.status).toBe('idle');
    expect(backend.listenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
