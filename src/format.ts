// Small shared formatters.

/** 1500000 → "25:00". Rounds up so the display reaches 00:00 only when time is really over. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 5400000 → "1 h 30 min"; 1500000 → "25 min"; 0 → "0 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.round(Math.max(0, ms) / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/**
 * A local `YYYY-MM-DD` as a Date at local midnight, or `null` when the text is not a day the
 * calendar has ("285428-06-01", "2026-02-31", ""). Dates come from stored and imported data:
 * formatting one must never throw.
 */
export function parseLocalDate(date: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const parsed = new Date(y, m - 1, d);
  // Date rolls an impossible day over to the next month, and maps years 0-99 to 1900-1999.
  if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) return null;
  return parsed;
}

const longDate = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const clockTime = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });

/** "2026-12-09" → "mercoledì 9 dicembre 2026". Text that is not a date comes back as it is. */
export function formatDateLong(date: string): string {
  const parsed = parseLocalDate(date);
  return parsed === null ? date : longDate.format(parsed);
}

/** Epoch ms → "14:05" local time; "--:--" for a moment the calendar does not have. */
export function formatTime(ms: number): string {
  const moment = new Date(ms);
  return Number.isNaN(moment.getTime()) ? '--:--' : clockTime.format(moment);
}
