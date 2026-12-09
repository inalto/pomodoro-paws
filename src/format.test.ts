import { describe, expect, it } from 'vitest';
import { formatClock, formatDateLong, formatDuration, formatTime, parseLocalDate } from './format';

describe('format', () => {
  it('shows the countdown rounded up to the second', () => {
    expect(formatClock(25 * 60_000)).toBe('25:00');
    expect(formatClock(1)).toBe('00:01');
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(-5)).toBe('00:00');
  });

  it('shows durations in hours and minutes', () => {
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(25 * 60_000)).toBe('25 min');
    expect(formatDuration(90 * 60_000)).toBe('1 h 30 min');
    expect(formatDuration(120 * 60_000)).toBe('2 h');
  });

  it('writes a local date in full', () => {
    expect(formatDateLong('2026-12-09')).toBe('mercoledì 9 dicembre 2026');
  });

  it('never throws on a date the calendar does not have: the text comes back as it is', () => {
    for (const odd of ['285428-06-01', '2026-02-31', '2026-13-01', '', 'oggi', '2026-12', '0000-00-00', '-2026-12-09']) {
      expect(() => formatDateLong(odd), odd).not.toThrow();
      expect(formatDateLong(odd)).toBe(odd);
      expect(parseLocalDate(odd)).toBeNull();
    }
  });

  it('reads a local date as local midnight', () => {
    const day = parseLocalDate('2026-12-09');
    expect(day).not.toBeNull();
    expect([day?.getFullYear(), day?.getMonth(), day?.getDate(), day?.getHours()]).toEqual([2026, 11, 9, 0]);
  });

  it('shows a time of day, and a placeholder for a moment that does not exist', () => {
    expect(formatTime(new Date(2026, 11, 9, 14, 5).getTime())).toBe('14:05');
    for (const odd of [Number.NaN, Number.POSITIVE_INFINITY, 8.7e15]) {
      expect(() => formatTime(odd)).not.toThrow();
      expect(formatTime(odd)).toBe('--:--');
    }
  });
});
