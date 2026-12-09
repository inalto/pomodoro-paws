//! Request / response / event protocol. CONTRACT FILE — mirrored by `src/types.ts`.
//!
//! Wire format: internally tagged JSON, e.g. `{"type":"timer","command":{"type":"start"}}`.

use serde::{Deserialize, Serialize};

use crate::model::*;

/// Per-call context supplied by the host.
#[derive(Debug, Clone)]
pub struct Ctx {
    pub now_ms: i64,
    /// Minutes east of UTC.
    pub tz_offset_min: i32,
    /// A fresh UUID the engine may use for a new session.
    pub new_id: String,
}

/// What the UI sends: the request plus the local UTC offset.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Envelope {
    pub request: Request,
    #[serde(default)]
    pub tz_offset_min: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TimerCommand {
    /// Idle → running. Creates the session.
    Start,
    Pause,
    Resume,
    /// Back to idle on the same phase with the full duration. A started session is recorded as not completed.
    Reset,
    /// Leave the current phase now. Focus → next break (a started session is recorded as not
    /// completed and does not advance the cycle). Break → focus.
    Skip,
    /// Host heartbeat. Completes the phase if `now >= ends_at_ms`; otherwise no-op.
    Tick,
    SetTask {
        task: String,
    },
    /// Jump to a phase. Only allowed while idle.
    SelectPhase {
        phase: Phase,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Request {
    GetSnapshot,
    Timer {
        command: TimerCommand,
    },
    SetSettings {
        settings: Settings,
    },
    SetPrefs {
        prefs: serde_json::Value,
    },
    /// `date` = local `YYYY-MM-DD`.
    SetGoal {
        date: String,
        target: Option<u32>,
    },
    /// Non-deleted sessions with `from_ms <= started_at_ms < to_ms`, oldest first.
    ListSessions {
        from_ms: i64,
        to_ms: i64,
    },
    UpdateSessionTask {
        id: String,
        task: String,
    },
    /// Tombstones the session.
    DeleteSession {
        id: String,
    },
    GetStats,
    GetDay {
        date: String,
    },
    /// Distinct non-empty tasks, most recently used first.
    RecentTasks {
        limit: u32,
    },
    Export {
        include_settings: bool,
    },
    /// `data` = the text of an export file.
    PreviewImport {
        data: String,
    },
    Import {
        data: String,
    },
    /// Physically removes all sessions and goals. Settings and prefs are kept.
    ClearHistory,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Response {
    Snapshot { snapshot: Snapshot },
    Timer { timer: TimerState },
    Settings { settings: Settings },
    Prefs { prefs: serde_json::Value },
    Goal { goal: Goal },
    Sessions { sessions: Vec<Session> },
    Session { session: Session },
    Stats { stats: Stats },
    Day { day: DayDetail },
    Tasks { tasks: Vec<String> },
    Export { file: ExportFile },
    ImportReport { report: ImportReport },
    Ok,
    Error { message: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Event {
    /// The timer state changed (any command that changed it, including completion).
    TimerChanged {
        timer: TimerState,
    },
    /// A countdown reached zero. `timer` is already on `next_phase`.
    PhaseCompleted {
        phase: Phase,
        session: Session,
        next_phase: Phase,
        /// `true` if the next phase started on its own.
        auto_started: bool,
    },
    /// Sessions or goals changed: refresh today, history, stats.
    DataChanged,
    SettingsChanged {
        settings: Settings,
    },
    PrefsChanged {
        prefs: serde_json::Value,
    },
}

/// Result of one call. Hosts return `response` to the caller and broadcast `events` to every window.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Outcome {
    pub response: Response,
    pub events: Vec<Event>,
}
