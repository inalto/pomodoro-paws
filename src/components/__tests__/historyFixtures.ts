// Test data shared by the History / Stats tests. Not a test file.
import type { DayCell, DayDetail, Session, Stats } from '@/types';

/** A Wednesday. */
export const TODAY = '2026-12-09';

export function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function shift(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return iso(new Date(y, m - 1, d + days));
}

/** 371 cells, oldest first, Monday→Sunday weeks, the last week contains `today`. */
export function makeHeatmap(today = TODAY, filled: Record<string, number> = {}): DayCell[] {
  const [y, m, d] = today.split('-').map(Number);
  const mondayOffset = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const first = shift(today, -mondayOffset - 52 * 7);
  return Array.from({ length: 371 }, (_, i) => {
    const date = shift(first, i);
    const pomodoros = filled[date] ?? 0;
    const level = pomodoros === 0 ? 0 : pomodoros <= 2 ? 1 : pomodoros <= 4 ? 2 : pomodoros <= 7 ? 3 : 4;
    return { date, pomodoros, focus_ms: pomodoros * 25 * 60_000, level, future: date > today } as DayCell;
  });
}

export function makeSession(over: Partial<Session> = {}): Session {
  const started = new Date(2026, 11, 9, 14, 5).getTime();
  return {
    id: 's1',
    phase: 'focus',
    task: 'Scrivere la tesi',
    planned_ms: 25 * 60_000,
    actual_ms: 25 * 60_000,
    started_at_ms: started,
    ended_at_ms: started + 25 * 60_000,
    completed: true,
    tz_offset_min: 60,
    updated_at_ms: started + 25 * 60_000,
    deleted: false,
    device_id: 'test',
    ...over,
  };
}

export function makeDay(over: Partial<DayDetail> = {}): DayDetail {
  const start = new Date(2026, 11, 9, 14, 5).getTime();
  return {
    date: TODAY,
    goal: 8,
    pomodoros: 2,
    focus_ms: 50 * 60_000,
    sessions: [
      makeSession({ id: 's1', task: 'Scrivere la tesi' }),
      makeSession({
        id: 'b1', phase: 'short_break', task: '', planned_ms: 5 * 60_000, actual_ms: 5 * 60_000,
        started_at_ms: start + 25 * 60_000, ended_at_ms: start + 30 * 60_000,
      }),
      makeSession({ id: 's2', task: '', started_at_ms: start + 30 * 60_000, ended_at_ms: start + 55 * 60_000 }),
      makeSession({
        id: 's3', task: 'Email', completed: false, actual_ms: 4 * 60_000,
        started_at_ms: start + 60 * 60_000, ended_at_ms: start + 64 * 60_000,
      }),
    ],
    by_task: [
      { task: 'Scrivere la tesi', pomodoros: 1, focus_ms: 25 * 60_000 },
      { task: '', pomodoros: 1, focus_ms: 25 * 60_000 },
      { task: 'Email', pomodoros: 0, focus_ms: 4 * 60_000 },
    ],
    ...over,
  };
}

export function emptyDay(date: string): DayDetail {
  return { date, goal: null, pomodoros: 0, focus_ms: 0, sessions: [], by_task: [] };
}

export function makeStats(over: Partial<Stats> = {}): Stats {
  const heatmap = makeHeatmap(TODAY, { [TODAY]: 5, [shift(TODAY, -1)]: 2, [shift(TODAY, -7)]: 9 });
  const byHour = Array.from({ length: 24 }, () => 0);
  byHour[9] = 6;
  byHour[14] = 10;
  return {
    today: { pomodoros: 5, focus_ms: 125 * 60_000 },
    week: { pomodoros: 7, focus_ms: 175 * 60_000 },
    all_time: { pomodoros: 16, focus_ms: 400 * 60_000 },
    current_streak: 2,
    best_streak: 3,
    heatmap,
    by_hour: byHour,
    by_weekday: [2, 2, 12, 0, 0, 0, 0],
    top_tasks: [
      { task: 'Scrivere la tesi', pomodoros: 10, focus_ms: 250 * 60_000 },
      { task: '', pomodoros: 6, focus_ms: 150 * 60_000 },
    ],
    last_30_days: heatmap.filter((c) => !c.future).slice(-30),
    daily_avg: 5.33,
    best_day: { date: shift(TODAY, -7), pomodoros: 9 },
    completion_rate: 0.8,
    active_days: 3,
    ...over,
  };
}

export function zeroStats(): Stats {
  const heatmap = makeHeatmap();
  return {
    today: { pomodoros: 0, focus_ms: 0 },
    week: { pomodoros: 0, focus_ms: 0 },
    all_time: { pomodoros: 0, focus_ms: 0 },
    current_streak: 0,
    best_streak: 0,
    heatmap,
    by_hour: Array.from({ length: 24 }, () => 0),
    by_weekday: Array.from({ length: 7 }, () => 0),
    top_tasks: [],
    last_30_days: heatmap.filter((c) => !c.future).slice(-30),
    daily_avg: 0,
    best_day: null,
    completion_rate: 0,
    active_days: 0,
  };
}
