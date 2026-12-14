// The fake must behave enough like the core for page tests to be meaningful.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PkEvent, Request, Response, TimerState } from '@/types';
import { createFakeBackend } from './fake';
import type { FakeBackend } from './fake';

const MIN = 60_000;
const T0 = new Date(2026, 11, 9, 10, 0, 0).getTime();

const cmd = (type: 'start' | 'pause' | 'resume' | 'reset' | 'skip' | 'tick'): Request => ({ type: 'timer', command: { type } });

const select = (phase: 'focus' | 'short_break' | 'long_break'): Request =>
  ({ type: 'timer', command: { type: 'select_phase', phase } });

async function timerOf(backend: FakeBackend, request: Request): Promise<TimerState> {
  const response = await backend.call(request);
  if (response.type !== 'timer') throw new Error(`unexpected ${response.type}`);
  return response.timer;
}

describe('FakeBackend', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts idle on a 25-minute focus and serves a snapshot', async () => {
    const backend = createFakeBackend();
    const response = await backend.call({ type: 'get_snapshot' });

    expect(response.type).toBe('snapshot');
    if (response.type !== 'snapshot') return;
    expect(response.snapshot.timer).toMatchObject({ phase: 'focus', status: 'idle', remaining_ms: 25 * MIN, duration_ms: 25 * MIN });
    expect(response.snapshot.today).toEqual({ date: '2026-12-09', goal: null, pomodoros: 0, focus_ms: 0 });
    expect(response.snapshot.prefs).toBeNull();
    expect(backend.requests).toEqual([{ type: 'get_snapshot' }]);
  });

  it('applies overrides', async () => {
    const backend = createFakeBackend({
      kind: 'tauri', settings: { focus_min: 50 }, timer: { task: 'Tesi' }, today: { goal: 6, pomodoros: 2 }, prefs: { theme: 'dark' },
    });

    expect(backend.kind).toBe('tauri');
    expect(backend.timer).toMatchObject({ duration_ms: 50 * MIN, remaining_ms: 50 * MIN, task: 'Tesi' });
    expect(backend.today).toMatchObject({ goal: 6, pomodoros: 2 });
    expect(backend.prefs).toEqual({ theme: 'dark' });
  });

  it('runs start, pause and resume on timestamps', async () => {
    const backend = createFakeBackend();
    const events: PkEvent[] = [];
    backend.onEvent((event) => events.push(event));

    const running = await timerOf(backend, cmd('start'));
    expect(running).toMatchObject({ status: 'running', ends_at_ms: T0 + 25 * MIN, started_at_ms: T0 });
    expect(running.session_id).not.toBeNull();

    vi.setSystemTime(T0 + 10 * MIN);
    const paused = await timerOf(backend, cmd('pause'));
    expect(paused).toMatchObject({ status: 'paused', ends_at_ms: null, remaining_ms: 15 * MIN });

    vi.setSystemTime(T0 + 30 * MIN);
    const resumed = await timerOf(backend, cmd('resume'));
    expect(resumed).toMatchObject({ status: 'running', ends_at_ms: T0 + 45 * MIN, session_id: running.session_id, started_at_ms: T0 });

    expect(events.map((e) => e.type)).toEqual(['timer_changed', 'timer_changed', 'timer_changed']);
    expect(backend.commands()).toEqual(['start', 'pause', 'resume']);
  });

  it('completes a phase on a tick after the end, and only then', async () => {
    const backend = createFakeBackend({ settings: { cycles_before_long: 2 } });
    const events: PkEvent[] = [];
    backend.onEvent((event) => events.push(event));
    await backend.call(cmd('start'));
    events.length = 0;

    vi.setSystemTime(T0 + 25 * MIN - 1);
    await backend.call(cmd('tick'));
    expect(events).toEqual([]);

    vi.setSystemTime(T0 + 3 * 60 * MIN); // hours late
    const after = await timerOf(backend, cmd('tick'));
    expect(after).toMatchObject({ phase: 'short_break', status: 'idle', remaining_ms: 5 * MIN, cycle_index: 1 });
    expect(events.map((e) => e.type)).toEqual(['timer_changed', 'phase_completed', 'data_changed']);
    const completed = events[1];
    if (completed.type !== 'phase_completed') throw new Error('expected phase_completed');
    expect(completed).toMatchObject({ phase: 'focus', next_phase: 'short_break', auto_started: false });
    expect(completed.session).toMatchObject({ completed: true, actual_ms: 25 * MIN, ended_at_ms: T0 + 25 * MIN });
    expect(backend.today).toMatchObject({ pomodoros: 1, focus_ms: 25 * MIN });

    await backend.call(cmd('tick'));
    expect(backend.sessions).toHaveLength(1);
  });

  it('goes to the long break after the configured number of focus sessions and starts phases on its own when asked', async () => {
    const backend = createFakeBackend({ settings: { cycles_before_long: 2, auto_start_breaks: true } });
    await backend.call(cmd('start'));
    vi.setSystemTime(T0 + 25 * MIN);
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({ phase: 'short_break', status: 'running', ends_at_ms: T0 + 30 * MIN });

    vi.setSystemTime(T0 + 30 * MIN);
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({ phase: 'focus', status: 'idle' });

    await backend.call(cmd('start'));
    vi.setSystemTime(T0 + 55 * MIN);
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({ phase: 'long_break', status: 'running', cycle_index: 2 });

    vi.setSystemTime(T0 + 70 * MIN);
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({ phase: 'focus', cycle_index: 0 });
  });

  it('does not start the next phase by itself when the end is noticed long afterwards', async () => {
    const backend = createFakeBackend({ settings: { auto_start_breaks: true } });
    await backend.call(cmd('start'));
    vi.setSystemTime(T0 + 25 * MIN + 3 * 60 * MIN); // the machine slept for three hours
    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({ phase: 'short_break', status: 'idle' });
    expect(seen.find((e) => e.type === 'phase_completed')).toMatchObject({ auto_started: false });
  });

  it('gives a running countdown a new end when the clock was set back under it', async () => {
    const backend = createFakeBackend();
    await backend.call(cmd('start'));
    vi.setSystemTime(T0 + 5 * MIN);
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({ status: 'running', ends_at_ms: T0 + 25 * MIN });

    // Three hours back: the end would be further away than the whole phase.
    const back = T0 - 180 * MIN;
    vi.setSystemTime(back);
    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({
      status: 'running', ends_at_ms: back + 25 * MIN, started_at_ms: back, remaining_ms: 25 * MIN,
    });
    expect(seen.map((e) => e.type)).toEqual(['timer_changed']);

    // Once is enough, and the phase then completes on the corrected clock.
    vi.setSystemTime(back + MIN);
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({ ends_at_ms: back + 25 * MIN });
    vi.setSystemTime(back + 25 * MIN);
    expect(await timerOf(backend, cmd('tick'))).toMatchObject({ phase: 'short_break', status: 'idle' });
    expect(backend.sessions).toHaveLength(1);
    expect(backend.sessions[0]).toMatchObject({ completed: true, started_at_ms: back, ended_at_ms: back + 25 * MIN });
  });

  it('starts a new cycle when the long break that is due is turned down', async () => {
    const backend = createFakeBackend({ timer: { phase: 'long_break', cycle_index: 4, duration_ms: 15 * MIN, remaining_ms: 15 * MIN } });
    expect(await timerOf(backend, select('focus'))).toMatchObject({ phase: 'focus', cycle_index: 0 });

    const midCycle = createFakeBackend({ timer: { cycle_index: 2 } });
    expect(await timerOf(midCycle, select('short_break'))).toMatchObject({ cycle_index: 2 });
  });

  it('resets and skips, recording the unfinished session', async () => {
    const backend = createFakeBackend();
    await backend.call(cmd('start'));
    vi.setSystemTime(T0 + 5 * MIN);

    expect(await timerOf(backend, cmd('reset'))).toMatchObject({ phase: 'focus', status: 'idle', remaining_ms: 25 * MIN, session_id: null });
    expect(backend.sessions).toMatchObject([{ completed: false, actual_ms: 5 * MIN }]);

    expect(await timerOf(backend, cmd('skip'))).toMatchObject({ phase: 'short_break', status: 'idle', cycle_index: 0 });
    expect(await timerOf(backend, cmd('skip'))).toMatchObject({ phase: 'focus', status: 'idle' });
    expect(backend.sessions).toHaveLength(1);
  });

  it('trims and caps the task, and refuses to change phase while a session is in progress', async () => {
    const backend = createFakeBackend();
    const task = await timerOf(backend, { type: 'timer', command: { type: 'set_task', task: `  ${'x'.repeat(200)}  ` } });
    expect(task.task).toHaveLength(120);

    expect(await timerOf(backend, { type: 'timer', command: { type: 'select_phase', phase: 'long_break' } }))
      .toMatchObject({ phase: 'long_break', remaining_ms: 15 * MIN });

    await backend.call(cmd('start'));
    const refused = await backend.call({ type: 'timer', command: { type: 'select_phase', phase: 'focus' } });
    expect(refused.type).toBe('error');
  });

  it('clamps settings and applies new durations only to an idle timer', async () => {
    const backend = createFakeBackend();
    const events: PkEvent[] = [];
    backend.onEvent((event) => events.push(event));

    const response = await backend.call({ type: 'set_settings', settings: { ...backend.settings, focus_min: 500, cycles_before_long: 0 } });
    expect(response).toMatchObject({ type: 'settings', settings: { focus_min: 180, cycles_before_long: 1 } });
    expect(backend.timer).toMatchObject({ duration_ms: 180 * MIN, remaining_ms: 180 * MIN });
    expect(events.map((e) => e.type)).toEqual(['settings_changed', 'timer_changed']);

    await backend.call(cmd('start'));
    await backend.call({ type: 'set_settings', settings: { ...backend.settings, focus_min: 10 } });
    expect(backend.timer.duration_ms).toBe(180 * MIN);
  });

  it('stores prefs and goals and reports them as events', async () => {
    const backend = createFakeBackend();
    const events: PkEvent[] = [];
    backend.onEvent((event) => events.push(event));

    await backend.call({ type: 'set_prefs', prefs: { theme: 'dark' } as never });
    await backend.call({ type: 'set_goal', date: '2026-12-09', target: 6 });

    expect(backend.prefs).toEqual({ theme: 'dark' });
    expect(backend.today.goal).toBe(6);
    expect(events.map((e) => e.type)).toEqual(['prefs_changed', 'data_changed']);
  });

  it('rolls today over when the date changes', async () => {
    const backend = createFakeBackend({ today: { pomodoros: 3, goal: 8 } });
    vi.setSystemTime(new Date(2026, 11, 10, 0, 0, 5));
    const response = await backend.call({ type: 'get_snapshot' });

    expect(response.type === 'snapshot' && response.snapshot.today).toEqual({ date: '2026-12-10', goal: null, pomodoros: 0, focus_ms: 0 });
  });

  it('lets a test set canned responses, simulate failures and emit events', async () => {
    const backend = createFakeBackend();
    const canned: Response = { type: 'tasks', tasks: ['Tesi', 'Email'] };
    backend.respondWith('recent_tasks', canned);
    backend.respondWith('get_stats', () => {
      throw new Error('offline');
    });
    backend.respondWith('get_day', (request) => ({ type: 'error', message: `no ${request.type}` }));

    expect(await backend.call({ type: 'recent_tasks', limit: 5 })).toEqual(canned);
    await expect(backend.call({ type: 'get_stats' })).rejects.toThrow('offline');
    expect(await backend.call({ type: 'get_day', date: '2026-12-09' })).toEqual({ type: 'error', message: 'no get_day' });

    backend.clearResponse('get_stats');
    expect((await backend.call({ type: 'get_stats' })).type).toBe('stats');
    expect(backend.requestsOf('get_stats')).toHaveLength(2);

    const seen: PkEvent[] = [];
    const off = backend.onEvent((event) => seen.push(event));
    expect(backend.listenerCount()).toBe(1);
    backend.emit({ type: 'data_changed' });
    off();
    backend.emit({ type: 'data_changed' });
    expect(seen).toEqual([{ type: 'data_changed' }]);

    backend.clearRequests();
    expect(backend.requests).toEqual([]);
  });

  it('answers the history requests from its recorded sessions', async () => {
    const backend = createFakeBackend({ settings: { focus_min: 1 } });
    await backend.call({ type: 'timer', command: { type: 'set_task', task: 'Tesi' } });
    await backend.call(cmd('start'));
    vi.setSystemTime(T0 + MIN);
    await backend.call(cmd('tick'));

    const sessions = await backend.call({ type: 'list_sessions', from_ms: T0, to_ms: T0 + 1 });
    const day = await backend.call({ type: 'get_day', date: '2026-12-09' });
    const tasks = await backend.call({ type: 'recent_tasks', limit: 5 });
    const exported = await backend.call({ type: 'export', include_settings: true });

    expect(sessions.type === 'sessions' && sessions.sessions).toHaveLength(1);
    expect(day).toMatchObject({ type: 'day', day: { pomodoros: 1, focus_ms: MIN, by_task: [{ task: 'Tesi', pomodoros: 1 }] } });
    expect(tasks).toEqual({ type: 'tasks', tasks: ['Tesi'] });
    expect(exported).toMatchObject({ type: 'export', file: { format: 'pomodoro-paws', version: 1, settings: { focus_min: 1 } } });

    const id = backend.sessions[0].id;
    expect(await backend.call({ type: 'update_session_task', id, task: ' Email ' })).toMatchObject({ type: 'session', session: { task: 'Email' } });
    expect(await backend.call({ type: 'delete_session', id })).toEqual({ type: 'ok' });
    expect(backend.today.pomodoros).toBe(0);
    expect((await backend.call({ type: 'delete_session', id })).type).toBe('error');

    expect(await backend.call({ type: 'clear_history' })).toEqual({ type: 'ok' });
    expect(backend.sessions).toEqual([]);
  });
  it('starts a new cycle on a new local day, like the core, only for a timer last used on an earlier day', async () => {
    const stale = createFakeBackend({
      timer: { phase: 'short_break', cycle_index: 2, task: 'Tesi' }, lastActiveMs: T0 - 12 * 60 * MIN,
    });
    const events: PkEvent[] = [];
    stale.onEvent((event) => events.push(event));
    const response = await stale.call({ type: 'get_snapshot' });
    expect(response.type === 'snapshot' && response.snapshot.timer)
      .toMatchObject({ phase: 'focus', status: 'idle', cycle_index: 0, task: 'Tesi', duration_ms: 25 * MIN });
    expect(events.map((e) => e.type)).toEqual(['timer_changed']);

    const sameDay = createFakeBackend({ timer: { cycle_index: 2 }, lastActiveMs: T0 - 60 * MIN });
    expect((await timerOf(sameDay, cmd('pause'))).cycle_index).toBe(2);

    const unknown = createFakeBackend({ timer: { phase: 'short_break', cycle_index: 2 } });
    expect(await timerOf(unknown, cmd('pause'))).toMatchObject({ phase: 'short_break', cycle_index: 2 });

    // Using the timer stamps it, so the next day counts from there.
    await timerOf(unknown, cmd('start'));
    await timerOf(unknown, cmd('reset'));
    vi.setSystemTime(T0 + 24 * 60 * MIN);
    expect(await timerOf(unknown, cmd('pause'))).toMatchObject({ phase: 'focus', cycle_index: 0 });
  });

  it('completes a phase that ran out overnight and starts the new day in the same answer, like the core', async () => {
    const evening = new Date(2026, 11, 8, 21, 0).getTime();
    vi.setSystemTime(evening);
    const backend = createFakeBackend({ timer: { cycle_index: 2, task: 'Tesi' } });
    await timerOf(backend, cmd('start'));
    vi.setSystemTime(T0);
    const timer = await timerOf(backend, cmd('tick'));
    expect(backend.sessions).toHaveLength(1);
    expect(timer).toMatchObject({ phase: 'focus', status: 'idle', cycle_index: 0, task: 'Tesi' });
  });

  it('applies the change of day when a session paused overnight is reset or skipped in the morning', async () => {
    for (const command of ['reset', 'skip'] as const) {
      vi.setSystemTime(new Date(2026, 11, 8, 23, 55).getTime());
      const backend = createFakeBackend({ timer: { cycle_index: 2, task: 'Tesi' } });
      await timerOf(backend, cmd('start'));
      await timerOf(backend, cmd('pause'));
      vi.setSystemTime(T0);
      expect(await timerOf(backend, cmd('tick'))).toMatchObject({ status: 'paused', cycle_index: 2 });
      expect(await timerOf(backend, cmd(command))).toMatchObject({
        phase: 'focus', status: 'idle', cycle_index: 0, task: 'Tesi',
      });
      expect(backend.sessions).toHaveLength(1);
      expect(await timerOf(backend, cmd('pause'))).toMatchObject({ phase: 'focus', cycle_index: 0 });
    }
  });
});
