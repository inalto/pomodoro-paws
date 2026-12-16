// CONTRACT FILE — mirrors crates/pk-core/src/model.rs and api.rs.
// Changing a type here requires the same change there.

export type Phase = 'focus' | 'short_break' | 'long_break';
export type TimerStatus = 'idle' | 'running' | 'paused';

export interface Settings {
  focus_min: number;
  short_break_min: number;
  long_break_min: number;
  cycles_before_long: number;
  auto_start_breaks: boolean;
  auto_start_focus: boolean;
  notifications: boolean;
}

export interface TimerState {
  phase: Phase;
  status: TimerStatus;
  ends_at_ms: number | null;
  remaining_ms: number;
  duration_ms: number;
  cycle_index: number;
  task: string;
  session_id: string | null;
  started_at_ms: number | null;
}

export interface Session {
  id: string;
  phase: Phase;
  task: string;
  planned_ms: number;
  actual_ms: number;
  started_at_ms: number;
  ended_at_ms: number;
  completed: boolean;
  tz_offset_min: number;
  updated_at_ms: number;
  deleted: boolean;
  device_id: string;
}

export interface Goal {
  date: string;
  target: number | null;
  updated_at_ms: number;
}

export interface TodaySummary {
  date: string;
  goal: number | null;
  pomodoros: number;
  focus_ms: number;
}

export interface Snapshot {
  timer: TimerState;
  settings: Settings;
  /** Raw stored prefs; `null` if never saved. Normalize with `normalizePrefs`. */
  prefs: unknown;
  today: TodaySummary;
  now_ms: number;
  device_id: string;
}

export interface PeriodStats {
  pomodoros: number;
  focus_ms: number;
}

export interface DayCell {
  date: string;
  pomodoros: number;
  focus_ms: number;
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

export interface TaskTotal {
  task: string;
  pomodoros: number;
  focus_ms: number;
}

export interface Stats {
  today: PeriodStats;
  week: PeriodStats;
  all_time: PeriodStats;
  current_streak: number;
  best_streak: number;
  /** 53 weeks × 7 days, oldest first, weeks Monday→Sunday. */
  heatmap: DayCell[];
  by_hour: number[];
  by_weekday: number[];
  top_tasks: TaskTotal[];
  last_30_days: DayCell[];
  daily_avg: number;
  best_day: { date: string; pomodoros: number } | null;
  completion_rate: number;
  active_days: number;
}

export interface DayDetail {
  date: string;
  goal: number | null;
  pomodoros: number;
  focus_ms: number;
  sessions: Session[];
  by_task: TaskTotal[];
}

export interface ExportFile {
  format: string;
  version: number;
  exported_at_ms: number;
  device_id: string;
  sessions: Session[];
  goals: Goal[];
  settings?: Settings;
  prefs?: unknown;
}

export interface ImportReport {
  dry_run: boolean;
  sessions_total: number;
  sessions_added: number;
  sessions_updated: number;
  sessions_unchanged: number;
  sessions_duplicate: number;
  sessions_deleted: number;
  goals_added: number;
  goals_updated: number;
  goals_unchanged: number;
  settings_applied: boolean;
  errors: string[];
}

export type TimerCommand =
  | { type: 'start' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'reset' }
  | { type: 'skip' }
  | { type: 'tick' }
  | { type: 'set_task'; task: string }
  | { type: 'select_phase'; phase: Phase };

export type Request =
  | { type: 'get_snapshot' }
  | { type: 'timer'; command: TimerCommand }
  | { type: 'set_settings'; settings: Settings }
  | { type: 'set_prefs'; prefs: Prefs }
  | { type: 'set_goal'; date: string; target: number | null }
  | { type: 'list_sessions'; from_ms: number; to_ms: number }
  | { type: 'update_session_task'; id: string; task: string }
  | { type: 'delete_session'; id: string }
  | { type: 'get_stats' }
  | { type: 'get_day'; date: string }
  | { type: 'recent_tasks'; limit: number }
  | { type: 'export'; include_settings: boolean }
  | { type: 'preview_import'; data: string }
  | { type: 'import'; data: string }
  | { type: 'clear_history' };

export type Response =
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'timer'; timer: TimerState }
  | { type: 'settings'; settings: Settings }
  | { type: 'prefs'; prefs: unknown }
  | { type: 'goal'; goal: Goal }
  | { type: 'sessions'; sessions: Session[] }
  | { type: 'session'; session: Session }
  | { type: 'stats'; stats: Stats }
  | { type: 'day'; day: DayDetail }
  | { type: 'tasks'; tasks: string[] }
  | { type: 'export'; file: ExportFile }
  | { type: 'import_report'; report: ImportReport }
  | { type: 'ok' }
  | { type: 'error'; message: string };

export type PkEvent =
  | { type: 'timer_changed'; timer: TimerState }
  | { type: 'phase_completed'; phase: Phase; session: Session; next_phase: Phase; auto_started: boolean }
  | { type: 'data_changed' }
  | { type: 'settings_changed'; settings: Settings }
  | { type: 'prefs_changed'; prefs: unknown };

export interface Envelope {
  request: Request;
  /** Minutes east of UTC: `-new Date().getTimezoneOffset()`. */
  tz_offset_min: number;
}

export interface Outcome {
  response: Response;
  events: PkEvent[];
}

// ---------------------------------------------------------------------------
// UI preferences. Stored by the core as an opaque JSON blob (kv "prefs").
// ---------------------------------------------------------------------------

export type ThemeChoice = 'system' | 'light' | 'dark';
export type MotionChoice = 'system' | 'reduced' | 'full';
export type AmbientId = 'rain' | 'cafe' | 'lofi';
/** The tunes of the lo-fi bed (src/audio/lofi-tracks.ts). */
export type LofiTrackId = 'sofa' | 'purr' | 'window' | 'blanket' | 'whiskers' | 'nap';
/** Which tune the lo-fi bed plays: one of them, or 'random' (a different one each time it starts). */
export type LofiChoice = 'random' | LofiTrackId;
export type CharacterState = 'idle' | 'focus' | 'break' | 'done';

export interface SoundPrefs {
  enabled: boolean;
  /** 0..1 */
  master: number;
  /** Gates the start of a focus (what plays: `eventSounds.start`). */
  bell: boolean;
  /** Gates the end of a focus (always a meow) and of a break (what plays: `eventSounds.breakEnd`). */
  meow: boolean;
  tick: boolean;
  /** 0..1 each; 0 = off. Ambient plays only while a focus session is running. */
  ambient: Record<AmbientId, number>;
  /** The tune of the lo-fi bed. */
  lofiTrack: LofiChoice;
  /** Which recorded meows the end of a session picks from (docs/custom-sounds-plan.md, §3). */
  meowSet: MeowSet;
  /** What plays at the start of a focus and at the end of a break (docs/custom-sounds-plan.md, §12). */
  eventSounds: EventSounds;
}

/** What plays at an event: the bell, a meow at random from the pool (`meowSet`), nothing (the end
 *  of a break only), one bundled meow ("bundled:meow-01"…) or one of the user's own sounds
 *  ("own:" + its 16-hex id). */
export type EventSound = 'bell' | 'meow' | 'none' | `bundled:${string}` | `own:${string}`;

export interface EventSounds {
  start: EventSound;
  breakEnd: EventSound;
}

/** The user's own sounds are switched on and off in their library (`CustomSound.enabled`). */
export interface MeowSet {
  /** 'mine': only the user's own sounds; with none of them on, the same as 'all'. */
  source: 'all' | 'mine';
  /** Ids of the bundled meows switched off ("meow-01"…). Never all of them. */
  bundledOff: string[];
}

/** How one character is customized. Slot and group names come from its manifest. */
export interface CharacterConfig {
  /** Character id, e.g. "cat". */
  id: string;
  /** Color slot → hex color (#rrggbb). Missing slots use the manifest default. */
  colors: Record<string, string>;
  /** Variant group → variant id. Missing groups use the manifest default. */
  variants: Record<string, string>;
}

export interface BackgroundPrefs {
  /** Background id from `src/backgrounds.ts`. */
  id: string;
  /** Optional tint override (#rrggbb). */
  color: string | null;
}

export interface Prefs {
  theme: ThemeChoice;
  motion: MotionChoice;
  sound: SoundPrefs;
  /** The active character. */
  character: CharacterConfig;
  /** Remembered customizations of characters that are not active, by id. */
  characterMemory: Record<string, CharacterConfig>;
  background: BackgroundPrefs;
  /** Ask "quanti pomodori oggi?" on the first visit of each day. */
  askDailyGoal: boolean;
  /** Pre-filled value in the goal prompt. */
  defaultGoal: number;
  /** Single-key shortcuts (Space, R, S, M, ?) are active. UI-only: the core stores prefs as an opaque blob. */
  shortcuts: boolean;
  /**
   * Characters the user added from a `.pkc.json` file (or a `character.svg` + `manifest.json`
   * pair), by id. Validated and sanitized when added and again by `normalizePrefs` on every load.
   */
  importedCharacters: Record<string, ImportedCharacter>;
  /** The update notice (desktop app only; the browser build and the phone apps never check). */
  updates: UpdatePrefs;
  /** See-through backgrounds (desktop app only, see `src/translucency.ts`). */
  appearance: AppearancePrefs;
  /** How the mini window sits among the other windows (desktop app only). */
  mini: MiniPrefs;
}

/** The mini window's foreground behaviour. Both default to on; a damaged value reads as on. */
export interface MiniPrefs {
  /** Stay above the other windows. */
  alwaysOnTop: boolean;
  /** Follow the user on every desktop and over full-screen apps (macOS, Linux). */
  allDesktops: boolean;
}

/**
 * How much of the desktop shows through the windows of the desktop app. Only the background
 * layers fade: the character, the digits, the text and the controls stay fully opaque, and the
 * surfaces that carry text never go below `SURFACE_FLOOR` (src/translucency.ts).
 */
export interface AppearancePrefs {
  /** Main window: opacity of the page background, an integer percentage, 30..100 (100 = opaque). */
  appOpacity: number;
  /** Mini window: opacity of the square panel behind the character, an integer percentage, 0..100
   *  (100 = the opaque panel it has always had; 0 = only the character and the time). */
  miniOpacity: number;
  /** The accent colour picked in Personalizza, `#rrggbb`, or null for the built-in colours. It is
   *  the hue only: the tokens are derived from it at fixed luminances (src/accent.ts). */
  accent: string | null;
  /** The same for the short and for the long break; null = the built-in blue and teal. */
  accentShort: string | null;
  accentLong: string | null;
}

/** Desktop app: what the update notice remembers. */
export interface UpdatePrefs {
  /** Look for a newer version on GitHub (at start and once a day). Off: no request, ever. */
  check: boolean;
  /** When the last check was made (ms since the epoch), or null if never. */
  lastCheckMs: number | null;
  /** "Salta questa versione": this version is not proposed again (a newer one is). */
  skippedVersion: string | null;
  /** The version the last system notification was about: one notification per version. */
  notifiedVersion: string | null;
}

/** A character the user added. `svg` is the sanitized artwork, never the file as it arrived. */
export interface ImportedCharacter {
  manifest: CharacterManifest;
  svg: string;
  /** When it was added (ms since the epoch): the order of the "Aggiunti" group. */
  addedAtMs: number;
}

/** The PKC manifest that accompanies each character SVG (docs/character-format.md). */
export interface CharacterManifest {
  pkc: 1;
  id: string;
  name: string;
  kind: 'animal' | 'plant';
  author: string;
  license: string;
  /** Color slots the user may change. */
  colors: { slot: string; label: string; default: string; presets?: string[] }[];
  /** Shape variants the user may choose. */
  variants: { group: string; label: string; default: string; options: { id: string; label: string }[] }[];
}
