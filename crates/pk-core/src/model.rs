//! Shared data model. CONTRACT FILE — mirrored by `src/types.ts`.
//! Changing a type here requires the same change there.

use serde::{Deserialize, Serialize};

pub const MAX_TASK_CHARS: usize = 120;
pub const MIN_MINUTES: u32 = 1;
pub const MAX_MINUTES: u32 = 180;
pub const MIN_CYCLES: u32 = 1;
pub const MAX_CYCLES: u32 = 12;
pub const MAX_GOAL: u32 = 48;

pub const EXPORT_FORMAT: &str = "pomodoro-kitty";
pub const EXPORT_VERSION: u32 = 1;

/// kv keys used by the engine.
pub mod keys {
    pub const SETTINGS: &str = "settings";
    pub const PREFS: &str = "prefs";
    pub const TIMER: &str = "timer";
    pub const DEVICE_ID: &str = "device_id";
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Focus,
    ShortBreak,
    LongBreak,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TimerStatus {
    /// Not started: `remaining_ms == duration_ms`.
    Idle,
    /// Counting down to `ends_at_ms`.
    Running,
    /// Stopped mid-phase with `remaining_ms` left.
    Paused,
}

/// Timer-relevant settings. Validated and clamped by the engine.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub focus_min: u32,
    pub short_break_min: u32,
    pub long_break_min: u32,
    /// Focus sessions before a long break.
    pub cycles_before_long: u32,
    pub auto_start_breaks: bool,
    pub auto_start_focus: bool,
    /// System notification when a phase ends.
    pub notifications: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            focus_min: 25,
            short_break_min: 5,
            long_break_min: 15,
            cycles_before_long: 4,
            auto_start_breaks: false,
            auto_start_focus: false,
            notifications: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimerState {
    pub phase: Phase,
    pub status: TimerStatus,
    /// `Some` only while running.
    pub ends_at_ms: Option<i64>,
    /// Time left. Authoritative when idle or paused; while running it is the
    /// value at the last state change (clients compute `ends_at_ms - now`).
    pub remaining_ms: i64,
    /// Planned length of the current phase.
    pub duration_ms: i64,
    /// Focus sessions completed in the current cycle (0..cycles_before_long).
    pub cycle_index: u32,
    /// What the user is working on. Applies to focus sessions.
    pub task: String,
    /// Id of the session in progress (running or paused).
    pub session_id: Option<String>,
    /// When the session in progress first started.
    pub started_at_ms: Option<i64>,
}

/// One recorded phase. Only sessions that were actually started are recorded.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Session {
    /// UUID.
    pub id: String,
    pub phase: Phase,
    pub task: String,
    pub planned_ms: i64,
    /// Time actually spent counting down (excludes pauses).
    pub actual_ms: i64,
    pub started_at_ms: i64,
    pub ended_at_ms: i64,
    /// `true` if the countdown reached zero; `false` if skipped or reset.
    pub completed: bool,
    /// Local offset (minutes east of UTC) when the session started.
    pub tz_offset_min: i32,
    pub updated_at_ms: i64,
    /// Tombstone, kept so deletions survive import/sync.
    pub deleted: bool,
    pub device_id: String,
}

/// Daily target of completed focus sessions.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Goal {
    /// Local date `YYYY-MM-DD`.
    pub date: String,
    /// `None` = the user cleared the goal.
    pub target: Option<u32>,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TodaySummary {
    pub date: String,
    pub goal: Option<u32>,
    /// Completed focus sessions today.
    pub pomodoros: u32,
    pub focus_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Snapshot {
    pub timer: TimerState,
    pub settings: Settings,
    /// Opaque UI preferences (theme, sounds, character, background…). `null` if never saved.
    pub prefs: serde_json::Value,
    pub today: TodaySummary,
    pub now_ms: i64,
    pub device_id: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PeriodStats {
    pub pomodoros: u32,
    pub focus_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DayCell {
    pub date: String,
    pub pomodoros: u32,
    pub focus_ms: i64,
    /// 0 = nothing, 1..=4 = intensity (1: 1–2, 2: 3–4, 3: 5–7, 4: 8+ pomodoros).
    pub level: u8,
    /// `true` for days after today that pad the last week.
    pub future: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TaskTotal {
    /// Empty string = no task given.
    pub task: String,
    pub pomodoros: u32,
    pub focus_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BestDay {
    pub date: String,
    pub pomodoros: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Stats {
    pub today: PeriodStats,
    /// Current week, Monday to Sunday.
    pub week: PeriodStats,
    pub all_time: PeriodStats,
    /// Consecutive days with at least one pomodoro, ending today (or yesterday if today is still empty).
    pub current_streak: u32,
    pub best_streak: u32,
    /// Exactly 53 weeks × 7 days, oldest first, each week Monday→Sunday, last week contains today.
    pub heatmap: Vec<DayCell>,
    /// Completed pomodoros by local hour of start, 24 entries.
    pub by_hour: Vec<u32>,
    /// Completed pomodoros by weekday, 7 entries, Monday first.
    pub by_weekday: Vec<u32>,
    /// Top 10 tasks by focus time, all time.
    pub top_tasks: Vec<TaskTotal>,
    /// Last 30 days including today, oldest first.
    pub last_30_days: Vec<DayCell>,
    /// Average pomodoros on days with at least one.
    pub daily_avg: f64,
    pub best_day: Option<BestDay>,
    /// Completed focus sessions / started focus sessions, 0..=1 (0 when none).
    pub completion_rate: f64,
    pub active_days: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DayDetail {
    pub date: String,
    pub goal: Option<u32>,
    pub pomodoros: u32,
    pub focus_ms: i64,
    /// All non-deleted sessions that started on this local day, oldest first.
    pub sessions: Vec<Session>,
    /// Focus time per task, largest first.
    pub by_task: Vec<TaskTotal>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExportFile {
    pub format: String,
    pub version: u32,
    pub exported_at_ms: i64,
    pub device_id: String,
    /// Includes tombstones.
    pub sessions: Vec<Session>,
    pub goals: Vec<Goal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings: Option<Settings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prefs: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ImportReport {
    /// `true` for a preview: nothing was written.
    pub dry_run: bool,
    pub sessions_total: u32,
    pub sessions_added: u32,
    /// Same id, imported copy newer.
    pub sessions_updated: u32,
    /// Same id, local copy same or newer.
    pub sessions_unchanged: u32,
    /// Different id but same phase and start time as a local session: ignored.
    pub sessions_duplicate: u32,
    /// Imported tombstone newer than the local copy: local session deleted.
    pub sessions_deleted: u32,
    pub goals_added: u32,
    pub goals_updated: u32,
    pub goals_unchanged: u32,
    pub settings_applied: bool,
    /// Non-empty = the file was rejected and nothing was written.
    pub errors: Vec<String>,
}
