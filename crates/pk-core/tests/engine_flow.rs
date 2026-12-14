//! End-to-end behaviour of the engine through its only door, `Engine::handle`,
//! over a `MemoryStore` and a clock the test controls.

use std::cell::{Cell, RefCell};
use std::collections::VecDeque;

use pk_core::time::{day_start_ms, local_day_key, parse_day_key, MS_PER_HOUR, MS_PER_MINUTE};
use pk_core::*;
use serde_json::{json, Value};

const MIN: i64 = MS_PER_MINUTE;
const HOUR: i64 = MS_PER_HOUR;
/// Rome in winter.
const TZ: i32 = 60;
const TODAY: &str = "2026-12-09";

/// UTC timestamp of local `date` at `hour:minute` in the test time zone.
fn local(date: &str, hour: i64, minute: i64) -> i64 {
    day_start_ms(parse_day_key(date).unwrap(), TZ) + hour * HOUR + minute * MIN
}

/// A host: owns the engine, the clock and the id generator.
struct Host {
    engine: Engine<MemoryStore>,
    now: i64,
    tz: i32,
    ids: u32,
}

impl Host {
    fn new() -> Self {
        Self::over(MemoryStore::new(), local(TODAY, 9, 0))
    }

    fn over(store: MemoryStore, now: i64) -> Self {
        Self {
            engine: Engine::new(store, "device-test").unwrap(),
            now,
            tz: TZ,
            ids: 0,
        }
    }

    fn call(&mut self, request: Request) -> Outcome {
        self.ids += 1;
        let ctx = Ctx {
            now_ms: self.now,
            tz_offset_min: self.tz,
            new_id: format!("id-{}", self.ids),
        };
        self.engine.handle(request, &ctx)
    }

    fn timer(&mut self, command: TimerCommand) -> Outcome {
        self.call(Request::Timer { command })
    }

    /// Sends a timer command and returns the resulting state.
    fn state_after(&mut self, command: TimerCommand) -> TimerState {
        timer_of(&self.timer(command))
    }

    fn advance(&mut self, ms: i64) {
        self.now += ms;
    }

    fn snapshot(&mut self) -> Snapshot {
        match self.call(Request::GetSnapshot).response {
            Response::Snapshot { snapshot } => snapshot,
            other => panic!("expected a snapshot, got {other:?}"),
        }
    }

    fn stats(&mut self) -> Stats {
        match self.call(Request::GetStats).response {
            Response::Stats { stats } => stats,
            other => panic!("expected stats, got {other:?}"),
        }
    }

    fn export(&mut self, include_settings: bool) -> ExportFile {
        match self.call(Request::Export { include_settings }).response {
            Response::Export { file } => file,
            other => panic!("expected an export, got {other:?}"),
        }
    }

    fn set_settings(&mut self, settings: Settings) -> Outcome {
        self.call(Request::SetSettings { settings })
    }

    /// Starts the current phase, lets it run out and ticks. Returns the completion.
    fn run_phase(&mut self) -> Completed {
        let running = self.state_after(TimerCommand::Start);
        assert_eq!(running.status, TimerStatus::Running);
        self.now = running.ends_at_ms.unwrap();
        completion_of(&self.timer(TimerCommand::Tick)).expect("the phase should complete")
    }

    /// One full pomodoro on `task`, then back to an idle focus phase.
    fn pomodoro(&mut self, task: &str) -> Session {
        self.timer(TimerCommand::SetTask {
            task: task.to_string(),
        });
        let done = self.run_phase();
        assert_eq!(done.phase, Phase::Focus);
        self.timer(TimerCommand::Skip);
        self.advance(5 * MIN);
        done.session
    }

    /// Every stored row, tombstones included.
    fn rows(&self) -> Vec<Session> {
        self.engine.store().all_sessions(true).unwrap()
    }

    fn dump(&self) -> String {
        serde_json::to_string(self.engine.store()).unwrap()
    }

    /// Closes the app and opens it again: the store goes through its serialized form.
    fn restart(self) -> Self {
        let store: MemoryStore = serde_json::from_str(&self.dump()).unwrap();
        Self {
            engine: Engine::new(store, "another-seed").unwrap(),
            now: self.now,
            tz: self.tz,
            ids: self.ids + 1_000,
        }
    }
}

#[derive(Debug, Clone)]
struct Completed {
    phase: Phase,
    session: Session,
    next_phase: Phase,
    auto_started: bool,
}

fn completions(outcome: &Outcome) -> Vec<Completed> {
    outcome
        .events
        .iter()
        .filter_map(|event| match event {
            Event::PhaseCompleted {
                phase,
                session,
                next_phase,
                auto_started,
            } => Some(Completed {
                phase: *phase,
                session: session.clone(),
                next_phase: *next_phase,
                auto_started: *auto_started,
            }),
            _ => None,
        })
        .collect()
}

fn completion_of(outcome: &Outcome) -> Option<Completed> {
    let mut all = completions(outcome);
    assert!(all.len() <= 1, "a call can complete at most one phase");
    all.pop()
}

fn timer_of(outcome: &Outcome) -> TimerState {
    match &outcome.response {
        Response::Timer { timer } => timer.clone(),
        other => panic!("expected a timer, got {other:?}"),
    }
}

fn report_of(outcome: &Outcome) -> ImportReport {
    match &outcome.response {
        Response::ImportReport { report } => report.clone(),
        other => panic!("expected an import report, got {other:?}"),
    }
}

fn is_error(outcome: &Outcome) -> bool {
    matches!(outcome.response, Response::Error { .. })
}

/// Event names, in order: enough to check what a call announced.
fn kinds(outcome: &Outcome) -> Vec<&'static str> {
    outcome
        .events
        .iter()
        .map(|event| match event {
            Event::TimerChanged { .. } => "timer",
            Event::PhaseCompleted { .. } => "completed",
            Event::DataChanged => "data",
            Event::SettingsChanged { .. } => "settings",
            Event::PrefsChanged { .. } => "prefs",
        })
        .collect()
}

fn text(file: &ExportFile) -> String {
    serde_json::to_string(file).unwrap()
}

// ---------------------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------------------

#[test]
fn starts_idle_with_defaults() {
    let mut host = Host::new();
    let snapshot = host.snapshot();
    assert_eq!(snapshot.settings, Settings::default());
    assert_eq!(snapshot.timer.phase, Phase::Focus);
    assert_eq!(snapshot.timer.status, TimerStatus::Idle);
    assert_eq!(snapshot.timer.remaining_ms, 25 * MIN);
    assert_eq!(snapshot.timer.duration_ms, 25 * MIN);
    assert_eq!(snapshot.timer.cycle_index, 0);
    assert_eq!(snapshot.prefs, Value::Null);
    assert_eq!(snapshot.device_id, "device-test");
    assert_eq!(snapshot.now_ms, host.now);
    assert_eq!(
        snapshot.today,
        TodaySummary {
            date: TODAY.into(),
            goal: None,
            pomodoros: 0,
            focus_ms: 0
        }
    );
    assert_eq!(host.engine.next_wake_ms(), None);
    assert!(host.rows().is_empty());
}

#[test]
fn full_cycle_four_focus_then_long_break() {
    let mut host = Host::new();
    for n in 1..=4u32 {
        let focus = host.run_phase();
        assert_eq!(focus.phase, Phase::Focus);
        assert!(focus.session.completed);
        assert!(!focus.auto_started);
        let state = host.snapshot().timer;
        assert_eq!(
            state.status,
            TimerStatus::Idle,
            "the next phase is proposed, not started"
        );
        assert_eq!(state.cycle_index, n);

        if n < 4 {
            assert_eq!(focus.next_phase, Phase::ShortBreak);
            assert_eq!(state.phase, Phase::ShortBreak);
            assert_eq!(state.remaining_ms, 5 * MIN);
            let rest = host.run_phase();
            assert_eq!(
                (rest.phase, rest.next_phase),
                (Phase::ShortBreak, Phase::Focus)
            );
            assert_eq!(
                host.snapshot().timer.cycle_index,
                n,
                "a short break keeps the count"
            );
        } else {
            assert_eq!(focus.next_phase, Phase::LongBreak);
            assert_eq!(state.phase, Phase::LongBreak);
            assert_eq!(state.remaining_ms, 15 * MIN);
            let rest = host.run_phase();
            assert_eq!(
                (rest.phase, rest.next_phase),
                (Phase::LongBreak, Phase::Focus)
            );
            assert_eq!(rest.session.planned_ms, 15 * MIN);
            assert_eq!(
                host.snapshot().timer.cycle_index,
                0,
                "a long break restarts the cycle"
            );
        }
        let state = host.snapshot().timer;
        assert_eq!(
            (state.phase, state.status, state.remaining_ms),
            (Phase::Focus, TimerStatus::Idle, 25 * MIN)
        );
    }

    // The fifth focus opens a new cycle: a short break follows again.
    assert_eq!(host.run_phase().next_phase, Phase::ShortBreak);
    assert_eq!(host.snapshot().timer.cycle_index, 1);

    let rows = host.rows();
    assert_eq!(rows.len(), 9);
    assert!(rows
        .iter()
        .all(|s| s.completed && !s.deleted && s.actual_ms == s.planned_ms));
    assert_eq!(rows.iter().filter(|s| s.phase == Phase::Focus).count(), 5);
    assert_eq!(
        rows.iter().filter(|s| s.phase == Phase::ShortBreak).count(),
        3
    );
    assert_eq!(
        rows.iter().filter(|s| s.phase == Phase::LongBreak).count(),
        1
    );
    let mut ids: Vec<&str> = rows.iter().map(|s| s.id.as_str()).collect();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), 9, "every session has its own id");

    // Breaks are stored but never counted.
    let today = host.snapshot().today;
    assert_eq!((today.pomodoros, today.focus_ms), (5, 125 * MIN));
    let stats = host.stats();
    assert_eq!(
        stats.all_time,
        PeriodStats {
            pomodoros: 5,
            focus_ms: 125 * MIN
        }
    );
    assert_eq!(stats.completion_rate, 1.0);
}

#[test]
fn cycle_length_follows_settings() {
    let mut host = Host::new();
    host.set_settings(Settings {
        cycles_before_long: 2,
        ..Settings::default()
    });
    assert_eq!(host.run_phase().next_phase, Phase::ShortBreak);
    host.run_phase();
    assert_eq!(host.run_phase().next_phase, Phase::LongBreak);

    let mut single = Host::new();
    single.set_settings(Settings {
        cycles_before_long: 1,
        ..Settings::default()
    });
    assert_eq!(
        single.run_phase().next_phase,
        Phase::LongBreak,
        "with one cycle every break is long"
    );
}

#[test]
fn tick_long_after_end_completes_once() {
    let mut host = Host::new();
    let started_at = host.now;
    let running = host.state_after(TimerCommand::Start);
    let session_id = running.session_id.clone().unwrap();
    let ends_at = running.ends_at_ms.unwrap();
    assert_eq!(ends_at, started_at + 25 * MIN);
    assert_eq!(host.engine.next_wake_ms(), Some(ends_at));

    // The machine sleeps for nine hours and wakes up in another time zone.
    host.advance(9 * HOUR);
    host.tz = -300;
    let woke = host.timer(TimerCommand::Tick);
    assert_eq!(kinds(&woke), ["completed", "timer", "data"]);
    let done = completion_of(&woke).unwrap();
    assert_eq!(done.phase, Phase::Focus);
    assert_eq!(done.next_phase, Phase::ShortBreak);
    assert!(!done.auto_started);
    let session = done.session;
    assert_eq!(session.id, session_id);
    assert!(session.completed);
    assert_eq!(session.planned_ms, 25 * MIN);
    assert_eq!(
        session.actual_ms, session.planned_ms,
        "sleeping is not working"
    );
    assert_eq!(session.started_at_ms, started_at);
    assert_eq!(
        session.ended_at_ms, ends_at,
        "ends when the countdown ended, not at wake-up"
    );
    assert_ne!(session.ended_at_ms, host.now);
    assert_eq!(
        session.tz_offset_min, TZ,
        "the offset in force when it started"
    );
    assert_eq!(session.device_id, "device-test");
    assert!(!session.deleted);

    let state = timer_of(&woke);
    assert_eq!(
        (state.phase, state.status),
        (Phase::ShortBreak, TimerStatus::Idle)
    );
    assert_eq!(state.cycle_index, 1);
    assert_eq!(state.session_id, None);
    assert_eq!(host.engine.next_wake_ms(), None);

    // More ticks, even much later (but the same day), complete nothing more.
    for _ in 0..5 {
        host.advance(HOUR);
        let again = host.timer(TimerCommand::Tick);
        assert!(again.events.is_empty());
        assert_eq!(timer_of(&again), state);
    }
    assert_eq!(host.rows(), vec![session]);
}

#[test]
fn overdue_phase_completes_once_after_app_restart() {
    let mut host = Host::new();
    let ends_at = host.state_after(TimerCommand::Start).ends_at_ms.unwrap();
    // The app is closed mid-session and reopened three hours later.
    host.advance(3 * HOUR);
    let mut host = host.restart();
    assert_eq!(
        host.engine.next_wake_ms(),
        Some(ends_at),
        "the host knows it is overdue"
    );

    // Whatever the first request is, the overdue phase is settled first and announced.
    let first = host.call(Request::GetSnapshot);
    assert_eq!(kinds(&first), ["completed", "timer", "data"]);
    let session = completion_of(&first).unwrap().session;
    assert_eq!(session.ended_at_ms, ends_at);
    assert_eq!(session.actual_ms, session.planned_ms);
    let Response::Snapshot { snapshot } = first.response else {
        panic!("snapshot expected")
    };
    assert_eq!(snapshot.timer.phase, Phase::ShortBreak);
    assert_eq!(
        snapshot.today.pomodoros, 1,
        "the response already reflects the completion"
    );

    assert!(host.call(Request::GetSnapshot).events.is_empty());
    let host = host.restart();
    assert_eq!(host.rows().len(), 1);
    assert_eq!(host.engine.next_wake_ms(), None);
}

#[test]
fn overdue_phase_is_settled_before_the_request_is_processed() {
    // Start pressed on a timer that silently ran out: the old phase completes, and Start
    // then applies to the phase that follows.
    let mut host = Host::new();
    host.timer(TimerCommand::Start);
    host.advance(2 * HOUR);
    let outcome = host.timer(TimerCommand::Start);
    assert_eq!(kinds(&outcome), ["completed", "timer", "data", "timer"]);
    let state = timer_of(&outcome);
    assert_eq!(
        (state.phase, state.status),
        (Phase::ShortBreak, TimerStatus::Running)
    );
    assert_eq!(state.started_at_ms, Some(host.now));
    assert_eq!(host.rows().len(), 1);

    // Reset on an overdue phase does not turn a finished pomodoro into an interrupted one.
    let mut host = Host::new();
    host.timer(TimerCommand::Start);
    host.advance(26 * MIN);
    let outcome = host.timer(TimerCommand::Reset);
    assert_eq!(completions(&outcome).len(), 1);
    assert_eq!(host.rows().len(), 1);
    assert!(host.rows()[0].completed);
}

#[test]
fn pause_resume_preserves_remaining() {
    let mut host = Host::new();
    let started_at = host.now;
    host.timer(TimerCommand::Start);
    host.advance(10 * MIN);

    let paused = host.timer(TimerCommand::Pause);
    assert_eq!(kinds(&paused), ["timer"]);
    let state = timer_of(&paused);
    assert_eq!(state.status, TimerStatus::Paused);
    assert_eq!(state.remaining_ms, 15 * MIN);
    assert_eq!(state.ends_at_ms, None);
    assert_eq!(host.engine.next_wake_ms(), None);

    // A long pause costs nothing, and ticking through it completes nothing.
    host.advance(4 * HOUR);
    let tick = host.timer(TimerCommand::Tick);
    assert!(tick.events.is_empty());
    assert_eq!(timer_of(&tick).remaining_ms, 15 * MIN);

    let resumed = host.state_after(TimerCommand::Resume);
    assert_eq!(resumed.status, TimerStatus::Running);
    assert_eq!(resumed.ends_at_ms, Some(host.now + 15 * MIN));
    assert_eq!(
        resumed.started_at_ms,
        Some(started_at),
        "still the same session"
    );

    host.advance(15 * MIN - 1);
    assert!(
        host.timer(TimerCommand::Tick).events.is_empty(),
        "one millisecond early"
    );
    host.advance(1);
    let done = completion_of(&host.timer(TimerCommand::Tick)).unwrap();
    assert_eq!(
        done.session.actual_ms,
        25 * MIN,
        "pauses are not part of the work"
    );
    assert_eq!(done.session.started_at_ms, started_at);
    assert_eq!(done.session.ended_at_ms, host.now);
    assert_eq!(
        done.session.ended_at_ms - done.session.started_at_ms,
        4 * HOUR + 25 * MIN
    );
}

#[test]
fn start_resumes_a_paused_timer_and_wrong_state_commands_do_nothing() {
    let mut host = Host::new();
    // Nothing to pause or resume yet: no error, no event, no change.
    for command in [
        TimerCommand::Pause,
        TimerCommand::Resume,
        TimerCommand::Tick,
    ] {
        let outcome = host.timer(command);
        assert!(outcome.events.is_empty());
        assert_eq!(timer_of(&outcome).status, TimerStatus::Idle);
    }

    let running = host.state_after(TimerCommand::Start);
    host.advance(MIN);
    // Start and Resume while running change nothing (same session, same end).
    for command in [TimerCommand::Start, TimerCommand::Resume] {
        let outcome = host.timer(command);
        assert!(outcome.events.is_empty());
        assert_eq!(timer_of(&outcome), running);
    }

    host.timer(TimerCommand::Pause);
    let paused_again = host.timer(TimerCommand::Pause);
    assert!(paused_again.events.is_empty());
    host.advance(HOUR);
    let resumed = host.state_after(TimerCommand::Start);
    assert_eq!(resumed.status, TimerStatus::Running);
    assert_eq!(
        resumed.session_id, running.session_id,
        "Start on a paused timer resumes, it does not restart"
    );
    assert_eq!(resumed.ends_at_ms, Some(host.now + 24 * MIN));
}

#[test]
fn reset_restores_full_duration() {
    let mut host = Host::new();
    host.timer(TimerCommand::SetTask {
        task: "tesi".into(),
    });
    let started_at = host.now;
    let session_id = host.state_after(TimerCommand::Start).session_id.unwrap();
    host.advance(7 * MIN);

    let reset = host.timer(TimerCommand::Reset);
    assert_eq!(kinds(&reset), ["timer", "data"]);
    let state = timer_of(&reset);
    assert_eq!(
        (state.phase, state.status),
        (Phase::Focus, TimerStatus::Idle)
    );
    assert_eq!(state.remaining_ms, 25 * MIN);
    assert_eq!(state.duration_ms, 25 * MIN);
    assert_eq!(
        (
            state.ends_at_ms,
            state.session_id.clone(),
            state.started_at_ms
        ),
        (None, None, None)
    );
    assert_eq!(state.cycle_index, 0);
    assert_eq!(state.task, "tesi", "the task stays");
    assert_eq!(host.engine.next_wake_ms(), None);

    // What was done is kept, as an interrupted session.
    let rows = host.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].id, session_id);
    assert!(!rows[0].completed);
    assert_eq!(rows[0].actual_ms, 7 * MIN);
    assert_eq!(rows[0].planned_ms, 25 * MIN);
    assert_eq!(
        (rows[0].started_at_ms, rows[0].ended_at_ms),
        (started_at, started_at + 7 * MIN)
    );
    assert_eq!(rows[0].task, "tesi");

    // Reset with nothing in progress: nothing happens.
    let idle = host.timer(TimerCommand::Reset);
    assert!(idle.events.is_empty());
    assert_eq!(timer_of(&idle), state);

    // Reset while paused: the pause is not counted as work.
    host.timer(TimerCommand::Start);
    host.advance(3 * MIN);
    host.timer(TimerCommand::Pause);
    host.advance(HOUR);
    let state = host.state_after(TimerCommand::Reset);
    assert_eq!(
        (state.status, state.remaining_ms),
        (TimerStatus::Idle, 25 * MIN)
    );
    let rows = host.rows();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[1].actual_ms, 3 * MIN);
    assert_eq!(rows[1].ended_at_ms, host.now);

    // An accidental start (under five seconds) leaves no trace.
    host.timer(TimerCommand::Start);
    host.advance(4_999);
    let reset = host.timer(TimerCommand::Reset);
    assert_eq!(kinds(&reset), ["timer"]);
    assert_eq!(host.rows().len(), 2);

    // The next start is a brand new session.
    let again = host.state_after(TimerCommand::Start);
    assert_ne!(again.session_id.unwrap(), session_id);
    assert_eq!(again.ends_at_ms, Some(host.now + 25 * MIN));
}

#[test]
fn skip_focus_records_incomplete_session() {
    let mut host = Host::new();
    host.timer(TimerCommand::SetTask {
        task: "mail".into(),
    });
    let started_at = host.now;
    host.timer(TimerCommand::Start);
    host.advance(10 * MIN);

    let skipped = host.timer(TimerCommand::Skip);
    assert_eq!(kinds(&skipped), ["timer", "data"]);
    assert!(
        completions(&skipped).is_empty(),
        "a skip is not a completion"
    );
    let state = timer_of(&skipped);
    assert_eq!(
        (state.phase, state.status),
        (Phase::ShortBreak, TimerStatus::Idle)
    );
    assert_eq!(state.remaining_ms, 5 * MIN);
    assert_eq!(
        state.cycle_index, 0,
        "a skipped focus does not advance the cycle"
    );

    let rows = host.rows();
    assert_eq!(rows.len(), 1);
    let session = &rows[0];
    assert_eq!(session.phase, Phase::Focus);
    assert!(!session.completed);
    assert_eq!(session.actual_ms, 10 * MIN);
    assert_eq!(session.planned_ms, 25 * MIN);
    assert_eq!(session.started_at_ms, started_at);
    assert_eq!(session.ended_at_ms, host.now);
    assert_eq!(session.task, "mail");
    assert_eq!(session.tz_offset_min, TZ);

    // It is focus time, but not a pomodoro.
    let today = host.snapshot().today;
    assert_eq!((today.pomodoros, today.focus_ms), (0, 10 * MIN));
    let stats = host.stats();
    assert_eq!(stats.completion_rate, 0.0);
    assert_eq!(stats.current_streak, 0);

    // Skipping focus never reaches the long break early: four skips, still short breaks.
    for _ in 0..4 {
        host.timer(TimerCommand::Skip); // leave the break
        host.timer(TimerCommand::Start);
        host.advance(MIN);
        let state = host.state_after(TimerCommand::Skip);
        assert_eq!(state.phase, Phase::ShortBreak);
        assert_eq!(state.cycle_index, 0);
    }

    // An accidental start that is skipped at once is not recorded.
    host.timer(TimerCommand::Skip);
    let before = host.rows().len();
    host.timer(TimerCommand::Start);
    host.advance(2_000);
    let skipped = host.timer(TimerCommand::Skip);
    assert_eq!(kinds(&skipped), ["timer"]);
    assert_eq!(host.rows().len(), before);
}

#[test]
fn skip_break_returns_to_focus() {
    let mut host = Host::new();
    host.run_phase();
    assert_eq!(host.snapshot().timer.phase, Phase::ShortBreak);

    // A break that never started: skipping it records nothing.
    let skipped = host.timer(TimerCommand::Skip);
    assert_eq!(kinds(&skipped), ["timer"]);
    let state = timer_of(&skipped);
    assert_eq!(
        (state.phase, state.status, state.remaining_ms),
        (Phase::Focus, TimerStatus::Idle, 25 * MIN)
    );
    assert_eq!(state.cycle_index, 1, "the completed focus still counts");
    assert_eq!(host.rows().len(), 1);

    // A break cut short after two minutes is recorded as interrupted, and never counted.
    host.run_phase();
    host.timer(TimerCommand::Start);
    host.advance(2 * MIN);
    let state = host.state_after(TimerCommand::Skip);
    assert_eq!((state.phase, state.cycle_index), (Phase::Focus, 2));
    let rows = host.rows();
    let rest = rows.last().unwrap();
    assert_eq!(
        (rest.phase, rest.completed, rest.actual_ms),
        (Phase::ShortBreak, false, 2 * MIN)
    );
    assert_eq!(host.snapshot().today.focus_ms, 50 * MIN);

    // Skipping the long break also returns to focus, and restarts the cycle.
    host.run_phase();
    assert_eq!(host.run_phase().phase, Phase::ShortBreak);
    assert_eq!(host.run_phase().next_phase, Phase::LongBreak);
    assert_eq!(host.snapshot().timer.cycle_index, 4);
    let state = host.state_after(TimerCommand::Skip);
    assert_eq!(
        (state.phase, state.status, state.cycle_index),
        (Phase::Focus, TimerStatus::Idle, 0)
    );
    assert_eq!(host.snapshot().today.pomodoros, 4);
}

#[test]
fn auto_start_breaks_runs_next_phase() {
    let mut host = Host::new();
    host.set_settings(Settings {
        auto_start_breaks: true,
        ..Settings::default()
    });
    let focus_id = host.state_after(TimerCommand::Start).session_id.unwrap();
    host.advance(25 * MIN);

    let outcome = host.timer(TimerCommand::Tick);
    assert_eq!(kinds(&outcome), ["completed", "timer", "data"]);
    let done = completion_of(&outcome).unwrap();
    assert_eq!(
        (done.phase, done.next_phase),
        (Phase::Focus, Phase::ShortBreak)
    );
    assert!(done.auto_started);
    assert_eq!(done.session.id, focus_id);

    let state = timer_of(&outcome);
    assert_eq!(
        (state.phase, state.status),
        (Phase::ShortBreak, TimerStatus::Running)
    );
    assert_eq!(state.started_at_ms, Some(host.now));
    assert_eq!(state.ends_at_ms, Some(host.now + 5 * MIN));
    let break_id = state.session_id.clone().unwrap();
    assert_ne!(
        break_id, focus_id,
        "the break is a new session with its own id"
    );
    assert_eq!(host.engine.next_wake_ms(), state.ends_at_ms);

    // The break ends: focus is proposed but does not start (auto_start_focus is off).
    host.advance(5 * MIN);
    let outcome = host.timer(TimerCommand::Tick);
    let done = completion_of(&outcome).unwrap();
    assert_eq!(
        (done.phase, done.next_phase, done.auto_started),
        (Phase::ShortBreak, Phase::Focus, false)
    );
    assert_eq!(done.session.id, break_id);
    assert_eq!(timer_of(&outcome).status, TimerStatus::Idle);
    assert_eq!(host.engine.next_wake_ms(), None);
    assert_eq!(host.rows().len(), 2);
}

#[test]
fn auto_start_after_a_long_sleep_only_proposes_the_next_phase() {
    let mut host = Host::new();
    host.set_settings(Settings {
        auto_start_breaks: true,
        auto_start_focus: true,
        ..Settings::default()
    });
    let ends_at = host.state_after(TimerCommand::Start).ends_at_ms.unwrap();

    // Asleep for six hours: only the phase that was running is completed. Nobody was there
    // when it ended, so the break is proposed, not started from the wake-up time, and no
    // chain of phantom sessions is invented for the time spent asleep.
    host.advance(6 * HOUR);
    let outcome = host.timer(TimerCommand::Tick);
    assert_eq!(kinds(&outcome), ["completed", "timer", "data"]);
    let done = completion_of(&outcome).unwrap();
    assert_eq!(done.session.ended_at_ms, ends_at);
    assert_eq!(done.session.actual_ms, 25 * MIN);
    assert!(
        !done.auto_started,
        "the event says what really happened, not what the setting says"
    );
    let state = timer_of(&outcome);
    assert_eq!(
        (state.phase, state.status),
        (Phase::ShortBreak, TimerStatus::Idle)
    );
    assert_eq!(
        (
            state.session_id.clone(),
            state.started_at_ms,
            state.ends_at_ms
        ),
        (None, None, None)
    );
    assert_eq!(host.engine.next_wake_ms(), None);
    assert_eq!(host.rows().len(), 1);

    // Left alone for the rest of the day, nothing more is recorded.
    for _ in 0..4 {
        host.advance(2 * HOUR);
        assert!(host.timer(TimerCommand::Tick).events.is_empty());
    }
    assert_eq!(host.rows().len(), 1);
    assert_eq!(host.snapshot().today.pomodoros, 1);

    // The same after a restart: the app reopened the next morning does not open on a
    // running break, nor on the break of the evening before: a new day is a new cycle.
    let mut closed = Host::new();
    closed.set_settings(Settings {
        auto_start_breaks: true,
        auto_start_focus: true,
        ..Settings::default()
    });
    closed.timer(TimerCommand::Start);
    closed.advance(20 * HOUR);
    let mut reopened = closed.restart();
    let state = reopened.snapshot().timer;
    assert_eq!(
        (state.phase, state.status, state.cycle_index),
        (Phase::Focus, TimerStatus::Idle, 0)
    );
    assert_eq!(reopened.rows().len(), 1);

    // Once the user is back and starts the break, the phases chain again, one per tick.
    host.timer(TimerCommand::Start);
    host.advance(5 * MIN);
    let done = completion_of(&host.timer(TimerCommand::Tick)).unwrap();
    assert_eq!(
        (done.phase, done.next_phase, done.auto_started),
        (Phase::ShortBreak, Phase::Focus, true)
    );
    let state = host.snapshot().timer;
    assert_eq!(
        (state.phase, state.status),
        (Phase::Focus, TimerStatus::Running)
    );
    assert_eq!(state.ends_at_ms, Some(host.now + 25 * MIN));

    // A tick that is only a little late (a hidden tab's timers fire once a minute) still chains.
    host.advance(25 * MIN + 61_000);
    let outcome = host.timer(TimerCommand::Tick);
    let done = completion_of(&outcome).unwrap();
    assert!(done.auto_started);
    assert_eq!(done.session.ended_at_ms, host.now - 61_000);
    let state = timer_of(&outcome);
    assert_eq!(
        (state.phase, state.status, state.started_at_ms),
        (Phase::ShortBreak, TimerStatus::Running, Some(host.now))
    );
}

#[test]
fn a_clock_set_back_while_running_is_noticed_by_the_next_call() {
    let mut host = Host::new();
    let started = host.now;
    host.timer(TimerCommand::Start);
    host.advance(5 * MIN);

    // The system clock is corrected three hours back. Any call notices: the countdown is
    // given a new end and the UI is told.
    host.now = started - 3 * HOUR;
    let outcome = host.timer(TimerCommand::Tick);
    assert_eq!(kinds(&outcome), ["timer"]);
    let timer = timer_of(&outcome);
    assert_eq!(timer.status, TimerStatus::Running);
    assert_eq!(timer.ends_at_ms, Some(host.now + 25 * MIN));
    assert_eq!(host.engine.next_wake_ms(), Some(host.now + 25 * MIN));
    // It is stored, so a restart does not bring the stall back.
    let mut host = host.restart();
    assert_eq!(host.snapshot().timer.ends_at_ms, Some(host.now + 25 * MIN));

    // Nothing more happens on later calls, and the phase completes once, on the new clock.
    host.advance(MIN);
    assert!(host.timer(TimerCommand::Tick).events.is_empty());
    host.advance(24 * MIN);
    let done = completion_of(&host.timer(TimerCommand::Tick)).expect("the focus completes");
    assert!(done.session.completed);
    assert_eq!(done.session.actual_ms, 25 * MIN);
    assert_eq!(done.session.ended_at_ms, host.now);
    assert!(done.session.started_at_ms <= done.session.ended_at_ms);
    assert_eq!(host.rows().len(), 1);
}

#[test]
fn choosing_another_phase_instead_of_the_long_break_starts_a_new_cycle() {
    for chosen in [Phase::Focus, Phase::ShortBreak] {
        let mut host = Host::new();
        for n in 1..=4 {
            let done = host.run_phase();
            if n < 4 {
                assert_eq!(done.next_phase, Phase::ShortBreak);
                host.timer(TimerCommand::Skip);
            } else {
                assert_eq!(done.next_phase, Phase::LongBreak);
            }
        }
        assert_eq!(host.snapshot().timer.cycle_index, 4);

        // The long break is proposed, but the user clicks another tab.
        let outcome = host.timer(TimerCommand::SelectPhase { phase: chosen });
        assert_eq!(kinds(&outcome), ["timer"]);
        let state = timer_of(&outcome);
        assert_eq!(
            (state.phase, state.cycle_index),
            (chosen, 0),
            "turning the long break down opens a new cycle"
        );
        if chosen == Phase::ShortBreak {
            assert_eq!(host.run_phase().next_phase, Phase::Focus);
        }

        // The next pomodoros follow the normal rhythm again: three short breaks, then a long one.
        for n in 1..=4u32 {
            let done = host.run_phase();
            assert_eq!(done.phase, Phase::Focus);
            let expected = if n < 4 {
                Phase::ShortBreak
            } else {
                Phase::LongBreak
            };
            assert_eq!(
                done.next_phase, expected,
                "{chosen:?}: focus {n} of the new cycle"
            );
            assert_eq!(host.snapshot().timer.cycle_index, n);
            if n < 4 {
                host.timer(TimerCommand::Skip);
            }
        }

        // It survives a restart on the proposed long break too.
        let mut host = host.restart();
        assert_eq!(host.snapshot().timer.cycle_index, 4);
        host.timer(TimerCommand::SelectPhase {
            phase: Phase::Focus,
        });
        let mut host = host.restart();
        assert_eq!(host.snapshot().timer.cycle_index, 0);
        assert_eq!(host.run_phase().next_phase, Phase::ShortBreak);
    }

    // Mid-cycle, looking at the long break tab and coming back keeps the count.
    let mut host = Host::new();
    host.run_phase();
    host.timer(TimerCommand::SelectPhase {
        phase: Phase::LongBreak,
    });
    assert_eq!(
        host.state_after(TimerCommand::SelectPhase {
            phase: Phase::Focus
        })
        .cycle_index,
        1
    );
}

#[test]
fn a_shorter_cycle_gives_one_long_break_then_restarts() {
    let mut host = Host::new();
    for _ in 0..3 {
        host.run_phase();
        host.timer(TimerCommand::Skip);
    }
    let state = host.snapshot().timer;
    assert_eq!((state.phase, state.cycle_index), (Phase::Focus, 3));

    // Three focus sessions done, and the cycle is shortened to two.
    let outcome = host.set_settings(Settings {
        cycles_before_long: 2,
        ..Settings::default()
    });
    assert_eq!(kinds(&outcome), ["settings", "timer"]);
    let state = host.snapshot().timer;
    assert_eq!(
        (state.phase, state.status, state.cycle_index),
        (Phase::Focus, TimerStatus::Idle, 1)
    );

    // Skipping the focus is not a way to earn the long break …
    assert_eq!(
        host.state_after(TimerCommand::Skip).phase,
        Phase::ShortBreak
    );
    host.timer(TimerCommand::Skip);
    // … finishing it is: one long break, then the count starts again.
    assert_eq!(host.run_phase().next_phase, Phase::LongBreak);
    let rest = host.run_phase();
    assert_eq!(
        (rest.phase, rest.next_phase),
        (Phase::LongBreak, Phase::Focus)
    );
    assert_eq!(host.snapshot().timer.cycle_index, 0);
    assert_eq!(host.run_phase().next_phase, Phase::ShortBreak);
    assert_eq!(host.snapshot().timer.cycle_index, 1);
}

#[test]
fn a_cycle_count_stuck_past_the_limit_heals_on_load() {
    // What a build without the reset could leave behind: idle on focus, seven of four.
    let mut store = MemoryStore::new();
    store
        .kv_set(keys::TIMER, r#"{"phase":"focus","status":"idle","ends_at_ms":null,"remaining_ms":1500000,"duration_ms":1500000,"cycle_index":7,"task":"tesi","session_id":null,"started_at_ms":null}"#)
        .unwrap();
    let mut host = Host::over(store, local(TODAY, 9, 0));
    let state = host.snapshot().timer;
    assert_eq!(
        (state.phase, state.cycle_index, state.task.as_str()),
        (Phase::Focus, 3, "tesi")
    );
    assert_eq!(host.run_phase().next_phase, Phase::LongBreak);
    host.run_phase();
    assert_eq!(host.snapshot().timer.cycle_index, 0);
    assert_eq!(
        host.run_phase().next_phase,
        Phase::ShortBreak,
        "no more long breaks after every focus"
    );
}

#[test]
fn select_phase_only_while_idle() {
    let mut host = Host::new();
    host.run_phase();
    host.timer(TimerCommand::Skip);
    assert_eq!(host.snapshot().timer.cycle_index, 1);

    let outcome = host.timer(TimerCommand::SelectPhase {
        phase: Phase::LongBreak,
    });
    assert_eq!(kinds(&outcome), ["timer"]);
    let state = timer_of(&outcome);
    assert_eq!(
        (state.phase, state.status, state.remaining_ms),
        (Phase::LongBreak, TimerStatus::Idle, 15 * MIN)
    );
    assert_eq!(
        state.cycle_index, 1,
        "choosing a phase by hand does not touch the cycle"
    );
    // Selecting the phase it is already on changes nothing.
    assert!(host
        .timer(TimerCommand::SelectPhase {
            phase: Phase::LongBreak
        })
        .events
        .is_empty());

    host.timer(TimerCommand::SelectPhase {
        phase: Phase::Focus,
    });
    let running = host.state_after(TimerCommand::Start);
    for _ in 0..2 {
        let refused = host.timer(TimerCommand::SelectPhase {
            phase: Phase::ShortBreak,
        });
        assert!(is_error(&refused));
        assert!(refused.events.is_empty());
        assert_eq!(host.snapshot().timer.phase, Phase::Focus);
        host.timer(TimerCommand::Pause);
    }
    assert_eq!(host.snapshot().timer.session_id, running.session_id);
}

#[test]
fn set_task_normalizes_and_is_recorded_when_the_session_ends() {
    let mut host = Host::new();
    let outcome = host.timer(TimerCommand::SetTask {
        task: "  scrivere \n\n  il   capitolo 3 ".into(),
    });
    assert_eq!(kinds(&outcome), ["timer"]);
    assert_eq!(timer_of(&outcome).task, "scrivere il capitolo 3");
    // Setting the same text again (after normalization) announces nothing.
    assert!(host
        .timer(TimerCommand::SetTask {
            task: "scrivere il capitolo 3  ".into()
        })
        .events
        .is_empty());

    // Changed while running: the session records the task it ends with.
    host.timer(TimerCommand::Start);
    host.advance(10 * MIN);
    let html = "<b>grassetto</b> & <script>alert('x')</script>";
    assert_eq!(
        host.state_after(TimerCommand::SetTask { task: html.into() })
            .task,
        html
    );
    host.advance(15 * MIN);
    let done = completion_of(&host.timer(TimerCommand::Tick)).unwrap();
    assert_eq!(
        done.session.task, html,
        "HTML is plain text here; the UI renders it as text"
    );

    // The task outlives the phase; the break does not record it; long input is capped.
    assert_eq!(host.snapshot().timer.task, html);
    assert_eq!(host.run_phase().session.task, "");
    let long = "parola ".repeat(100);
    let capped = host.state_after(TimerCommand::SetTask { task: long }).task;
    assert_eq!(capped.chars().count(), MAX_TASK_CHARS);
    assert!(capped.starts_with("parola parola ") && !capped.ends_with(' '));
    let unicode = host
        .state_after(TimerCommand::SetTask {
            task: "è".repeat(500),
        })
        .task;
    assert_eq!(unicode.chars().count(), MAX_TASK_CHARS);
    assert_eq!(
        host.state_after(TimerCommand::SetTask {
            task: " \n ".into()
        })
        .task,
        ""
    );
}

// ---------------------------------------------------------------------------------------
// Settings, prefs, goals
// ---------------------------------------------------------------------------------------

#[test]
fn settings_change_applies_only_when_idle() {
    let mut host = Host::new();

    // Idle: the timer follows at once.
    let outcome = host.set_settings(Settings {
        focus_min: 50,
        ..Settings::default()
    });
    assert_eq!(kinds(&outcome), ["settings", "timer"]);
    let state = host.snapshot().timer;
    assert_eq!(
        (state.duration_ms, state.remaining_ms),
        (50 * MIN, 50 * MIN)
    );
    // Saving the same settings again still confirms them, but the timer did not change.
    assert_eq!(
        kinds(&host.set_settings(Settings {
            focus_min: 50,
            ..Settings::default()
        })),
        ["settings"]
    );

    // Running: the session keeps the length it started with.
    let running = host.state_after(TimerCommand::Start);
    host.advance(10 * MIN);
    let outcome = host.set_settings(Settings {
        focus_min: 10,
        short_break_min: 3,
        ..Settings::default()
    });
    assert_eq!(kinds(&outcome), ["settings"]);
    let state = host.snapshot().timer;
    assert_eq!(state.status, TimerStatus::Running);
    assert_eq!(state.duration_ms, 50 * MIN);
    assert_eq!(state.ends_at_ms, running.ends_at_ms);

    // Paused: the same.
    host.timer(TimerCommand::Pause);
    let outcome = host.set_settings(Settings {
        focus_min: 20,
        short_break_min: 3,
        ..Settings::default()
    });
    assert_eq!(kinds(&outcome), ["settings"]);
    let state = host.snapshot().timer;
    assert_eq!(
        (state.duration_ms, state.remaining_ms),
        (50 * MIN, 40 * MIN)
    );

    // It completes with its original length; the phase that follows uses the new settings.
    host.timer(TimerCommand::Resume);
    host.advance(40 * MIN);
    let done = completion_of(&host.timer(TimerCommand::Tick)).unwrap();
    assert_eq!(
        (done.session.planned_ms, done.session.actual_ms),
        (50 * MIN, 50 * MIN)
    );
    assert_eq!(host.snapshot().timer.remaining_ms, 3 * MIN);
    assert_eq!(host.state_after(TimerCommand::Skip).remaining_ms, 20 * MIN);

    // Idle on a break: only that phase's length matters.
    host.timer(TimerCommand::SelectPhase {
        phase: Phase::LongBreak,
    });
    host.set_settings(Settings {
        long_break_min: 30,
        ..Settings::default()
    });
    assert_eq!(host.snapshot().timer.remaining_ms, 30 * MIN);

    // Out-of-range values are clamped, in the response, in the event and in the timer.
    let outcome = host.set_settings(Settings {
        focus_min: 0,
        short_break_min: 181,
        long_break_min: u32::MAX,
        cycles_before_long: 0,
        ..Settings::default()
    });
    let Response::Settings { settings } = &outcome.response else {
        panic!("settings expected")
    };
    assert_eq!(settings.focus_min, 1);
    assert_eq!(settings.short_break_min, 180);
    assert_eq!(settings.long_break_min, 180);
    assert_eq!(settings.cycles_before_long, 1);
    assert_eq!(
        outcome.events[0],
        Event::SettingsChanged {
            settings: settings.clone()
        }
    );
    assert_eq!(host.snapshot().timer.remaining_ms, 180 * MIN);
    let outcome = host.set_settings(Settings {
        cycles_before_long: 13,
        focus_min: 180,
        ..Settings::default()
    });
    let Response::Settings { settings } = outcome.response else {
        panic!("settings expected")
    };
    assert_eq!((settings.cycles_before_long, settings.focus_min), (12, 180));
    assert_eq!(host.engine.settings(), &settings);

    // And they persist.
    let mut host = host.restart();
    assert_eq!(host.snapshot().settings, settings);
}

#[test]
fn prefs_are_stored_verbatim() {
    let mut host = Host::new();
    let prefs = json!({
        "theme": "dark",
        "sound": { "volume": 0.4, "ambient": { "rain": 0.2 } },
        "character": { "id": "cat", "colors": ["#fff", "#000"] },
        "nota": "perché no 🐱",
    });
    let outcome = host.call(Request::SetPrefs {
        prefs: prefs.clone(),
    });
    assert_eq!(
        outcome.response,
        Response::Prefs {
            prefs: prefs.clone()
        }
    );
    assert_eq!(
        outcome.events,
        vec![Event::PrefsChanged {
            prefs: prefs.clone()
        }]
    );
    assert_eq!(host.snapshot().prefs, prefs);

    let stored = host.engine.store().kv_get(keys::PREFS).unwrap().unwrap();
    assert_eq!(serde_json::from_str::<Value>(&stored).unwrap(), prefs);
    let mut host = host.restart();
    assert_eq!(host.snapshot().prefs, prefs);

    // Any JSON is accepted: the core does not interpret prefs.
    for odd in [json!(null), json!([1, 2]), json!("x"), json!(3.5)] {
        host.call(Request::SetPrefs { prefs: odd.clone() });
        assert_eq!(host.snapshot().prefs, odd);
    }
}

#[test]
fn goal_is_set_clamped_and_cleared() {
    let mut host = Host::new();
    let outcome = host.call(Request::SetGoal {
        date: TODAY.into(),
        target: Some(6),
    });
    assert_eq!(kinds(&outcome), ["data"]);
    assert_eq!(
        outcome.response,
        Response::Goal {
            goal: Goal {
                date: TODAY.into(),
                target: Some(6),
                updated_at_ms: host.now
            }
        }
    );
    assert_eq!(host.snapshot().today.goal, Some(6));

    // Another day's goal is not today's.
    host.call(Request::SetGoal {
        date: "2026-12-10".into(),
        target: Some(2),
    });
    assert_eq!(host.snapshot().today.goal, Some(6));

    for (asked, stored) in [
        (Some(0), Some(1)),
        (Some(49), Some(MAX_GOAL)),
        (Some(u32::MAX), Some(MAX_GOAL)),
        (Some(1), Some(1)),
    ] {
        host.advance(1);
        host.call(Request::SetGoal {
            date: TODAY.into(),
            target: asked,
        });
        assert_eq!(host.snapshot().today.goal, stored);
    }

    // Clearing keeps a row (so the clearing itself can travel) with no target.
    host.advance(1);
    host.call(Request::SetGoal {
        date: TODAY.into(),
        target: None,
    });
    assert_eq!(host.snapshot().today.goal, None);
    let goals = host.engine.store().all_goals().unwrap();
    assert_eq!(goals.len(), 2);
    assert_eq!(
        goals[0],
        Goal {
            date: TODAY.into(),
            target: None,
            updated_at_ms: host.now
        }
    );

    for bad in [
        "",
        "oggi",
        "2026-12-9",
        "2026-02-30",
        "09/12/2026",
        "2026-12-09T10:00",
    ] {
        let outcome = host.call(Request::SetGoal {
            date: bad.into(),
            target: Some(3),
        });
        assert!(is_error(&outcome), "{bad:?} must be refused");
        assert!(outcome.events.is_empty());
    }
    assert_eq!(host.engine.store().all_goals().unwrap().len(), 2);
}

#[test]
fn today_follows_the_local_day_of_the_caller() {
    let mut host = Host::new();
    // 23:50 local: a pomodoro that ends after midnight.
    host.now = local(TODAY, 23, 50);
    host.call(Request::SetGoal {
        date: TODAY.into(),
        target: Some(4),
    });
    let session = host.run_phase().session;
    assert_eq!(local_day_key(session.ended_at_ms, TZ), "2026-12-10");

    // After midnight "today" is the 10th, and the pomodoro stays on the 9th where it started.
    host.now = local("2026-12-10", 0, 20);
    let today = host.snapshot().today;
    assert_eq!(
        today,
        TodaySummary {
            date: "2026-12-10".into(),
            goal: None,
            pomodoros: 0,
            focus_ms: 0
        }
    );
    let Response::Day { day } = host.call(Request::GetDay { date: TODAY.into() }).response else {
        panic!("day expected")
    };
    assert_eq!(
        (day.pomodoros, day.goal, day.sessions.len()),
        (1, Some(4), 1)
    );
    assert_eq!(
        host.stats().current_streak,
        1,
        "yesterday's pomodoro keeps the streak"
    );

    // The same instant seen from New York is still the 9th.
    host.tz = -300;
    assert_eq!(host.snapshot().today.date, TODAY);
    assert_eq!(host.snapshot().today.pomodoros, 1);
}

// ---------------------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------------------

#[test]
fn sessions_can_be_listed_retitled_and_deleted() {
    let mut host = Host::new();
    let first = host.pomodoro("tesi");
    let second = host.pomodoro("mail");
    let third = host.pomodoro("tesi");

    let list = |host: &mut Host, from_ms: i64, to_ms: i64| -> Vec<Session> {
        match host.call(Request::ListSessions { from_ms, to_ms }).response {
            Response::Sessions { sessions } => sessions,
            other => panic!("sessions expected, got {other:?}"),
        }
    };
    assert_eq!(
        list(&mut host, i64::MIN, i64::MAX),
        vec![first.clone(), second.clone(), third.clone()]
    );
    assert_eq!(
        list(&mut host, second.started_at_ms, third.started_at_ms),
        vec![second.clone()],
        "from inclusive, to exclusive"
    );

    // Retitle: normalized, stamped, announced.
    host.advance(MIN);
    let outcome = host.call(Request::UpdateSessionTask {
        id: second.id.clone(),
        task: "  posta \n elettronica ".into(),
    });
    assert_eq!(kinds(&outcome), ["data"]);
    let Response::Session { session: updated } = outcome.response else {
        panic!("session expected")
    };
    assert_eq!(updated.task, "posta elettronica");
    assert_eq!(updated.updated_at_ms, host.now);
    assert!(updated.updated_at_ms > second.updated_at_ms);
    assert_eq!(
        Session {
            task: second.task.clone(),
            updated_at_ms: second.updated_at_ms,
            ..updated.clone()
        },
        second
    );

    let Response::Tasks { tasks } = host.call(Request::RecentTasks { limit: 5 }).response else {
        panic!("tasks expected")
    };
    assert_eq!(tasks, ["tesi", "posta elettronica"]);
    let Response::Tasks { tasks } = host.call(Request::RecentTasks { limit: 1 }).response else {
        panic!("tasks expected")
    };
    assert_eq!(tasks, ["tesi"]);

    // Delete: a tombstone, gone from every view.
    host.advance(MIN);
    let outcome = host.call(Request::DeleteSession {
        id: third.id.clone(),
    });
    assert_eq!(outcome.response, Response::Ok);
    assert_eq!(kinds(&outcome), ["data"]);
    assert_eq!(
        list(&mut host, i64::MIN, i64::MAX),
        vec![first.clone(), updated.clone()]
    );
    let tombstone = host.engine.store().get_session(&third.id).unwrap().unwrap();
    assert!(tombstone.deleted);
    assert_eq!(tombstone.updated_at_ms, host.now);
    assert_eq!(host.snapshot().today.pomodoros, 2);
    assert_eq!(host.stats().all_time.pomodoros, 2);
    let Response::Day { day } = host.call(Request::GetDay { date: TODAY.into() }).response else {
        panic!("day expected")
    };
    assert_eq!(day.sessions, vec![first.clone(), updated.clone()]);
    assert_eq!(
        day.by_task,
        vec![
            TaskTotal {
                task: "posta elettronica".into(),
                pomodoros: 1,
                focus_ms: 25 * MIN
            },
            TaskTotal {
                task: "tesi".into(),
                pomodoros: 1,
                focus_ms: 25 * MIN
            },
        ]
    );

    // Unknown ids and already deleted sessions are errors, and write nothing.
    let before = host.dump();
    for request in [
        Request::DeleteSession {
            id: third.id.clone(),
        },
        Request::UpdateSessionTask {
            id: third.id.clone(),
            task: "x".into(),
        },
        Request::DeleteSession { id: "nope".into() },
        Request::UpdateSessionTask {
            id: String::new(),
            task: "x".into(),
        },
    ] {
        let outcome = host.call(request);
        assert!(is_error(&outcome));
        assert!(outcome.events.is_empty());
    }
    assert_eq!(host.dump(), before);
    assert!(is_error(&host.call(Request::GetDay {
        date: "ieri".into()
    })));
}

#[test]
fn deleting_a_session_erases_what_it_said() {
    let mut host = Host::new();
    let kept = host.pomodoro("Relazione");
    let secret = host.pomodoro("SEGRETO-clinica-privata");
    // The task field under the timer is the user's to clear; it is not part of the history.
    host.timer(TimerCommand::SetTask {
        task: String::new(),
    });
    host.advance(MIN);
    assert!(host.dump().contains("SEGRETO"));
    assert_eq!(
        host.call(Request::DeleteSession {
            id: secret.id.clone()
        })
        .response,
        Response::Ok
    );

    // What stays is an anonymous marker: enough for a later import to repeat the deletion.
    let tombstone = host
        .engine
        .store()
        .get_session(&secret.id)
        .unwrap()
        .unwrap();
    assert_eq!(
        tombstone,
        Session {
            task: String::new(),
            deleted: true,
            updated_at_ms: host.now,
            ..secret.clone()
        }
    );
    assert!(
        !host.dump().contains("SEGRETO"),
        "the text is gone from the store"
    );

    // Nothing of it reaches an export, with or without settings.
    for include_settings in [false, true] {
        let file = host.export(include_settings);
        assert_eq!(file.sessions, vec![kept.clone(), tombstone.clone()]);
        assert!(!text(&file).contains("SEGRETO"));
        assert!(text(&file).contains("Relazione"));
    }
    let Response::Tasks { tasks } = host.call(Request::RecentTasks { limit: 10 }).response else {
        panic!("tasks expected")
    };
    assert_eq!(tasks, ["Relazione"]);
    let host = host.restart();
    assert!(!host.dump().contains("SEGRETO"));

    // The deletion still travels: a device that has the session loses it, text included.
    let mut host = host;
    let mut other = Host::new();
    let mut original = host.export(false);
    original.sessions = vec![kept.clone(), secret.clone()];
    assert_eq!(
        report_of(&other.call(Request::Import {
            data: text(&original)
        }))
        .sessions_added,
        2
    );
    assert!(other.dump().contains("SEGRETO"));
    let report = report_of(&other.call(Request::Import {
        data: text(&host.export(false)),
    }));
    assert_eq!((report.sessions_deleted, report.sessions_unchanged), (1, 1));
    assert!(!other.dump().contains("SEGRETO"));
    assert_eq!(other.rows(), host.rows());
}

#[test]
fn tombstones_that_still_carry_text_are_scrubbed() {
    let live = Session {
        id: "live".into(),
        phase: Phase::Focus,
        task: "tesi".into(),
        planned_ms: 25 * MIN,
        actual_ms: 25 * MIN,
        started_at_ms: local(TODAY, 8, 0),
        ended_at_ms: local(TODAY, 8, 25),
        completed: true,
        tz_offset_min: TZ,
        updated_at_ms: local(TODAY, 8, 25),
        deleted: false,
        device_id: "old-build".into(),
    };
    let dead = Session {
        id: "dead".into(),
        task: "SEGRETO sul disco".into(),
        deleted: true,
        started_at_ms: local(TODAY, 7, 0),
        ..live.clone()
    };
    let scrubbed = Session {
        task: String::new(),
        ..dead.clone()
    };

    // Left on disk by a build that kept the text of deleted sessions: erased when the
    // engine starts, without touching the write time the merge relies on.
    let mut store = MemoryStore::new();
    store.upsert_session(&live).unwrap();
    store.upsert_session(&dead).unwrap();
    let mut host = Host::over(store, local(TODAY, 9, 0));
    assert_eq!(host.rows(), vec![scrubbed.clone(), live.clone()]);
    assert!(!host.dump().contains("SEGRETO"));

    // Arriving in a file written by such a build: stored without the text.
    let mut file = host.export(false);
    file.sessions = vec![Session {
        id: "imported-dead".into(),
        task: "SEGRETO nel file".into(),
        started_at_ms: local(TODAY, 6, 0),
        ..dead.clone()
    }];
    let report = report_of(&host.call(Request::Import { data: text(&file) }));
    assert!(report.errors.is_empty());
    assert!(!host.dump().contains("SEGRETO"));
    assert_eq!(
        host.engine
            .store()
            .get_session("imported-dead")
            .unwrap()
            .unwrap()
            .task,
        ""
    );
    // A newer tombstone over a live local session takes its text away as well.
    file.sessions = vec![Session {
        task: "SEGRETO due".into(),
        deleted: true,
        updated_at_ms: live.updated_at_ms + 1,
        ..live.clone()
    }];
    assert_eq!(
        report_of(&host.call(Request::Import { data: text(&file) })).sessions_deleted,
        1
    );
    assert!(!host.dump().contains("tesi") && !host.dump().contains("SEGRETO"));
}

#[test]
fn edits_stay_newer_even_if_the_clock_goes_back() {
    let mut host = Host::new();
    let session = host.pomodoro("a");
    host.now = session.started_at_ms - HOUR;
    let Response::Session { session: updated } = host
        .call(Request::UpdateSessionTask {
            id: session.id.clone(),
            task: "b".into(),
        })
        .response
    else {
        panic!("session expected")
    };
    assert!(
        updated.updated_at_ms > session.updated_at_ms,
        "otherwise a later import would undo the edit"
    );
}

#[test]
fn clear_history_removes_sessions_and_goals() {
    let mut host = Host::new();
    host.set_settings(Settings {
        focus_min: 30,
        ..Settings::default()
    });
    let prefs = json!({ "theme": "dark" });
    host.call(Request::SetPrefs {
        prefs: prefs.clone(),
    });
    host.call(Request::SetGoal {
        date: TODAY.into(),
        target: Some(5),
    });
    host.pomodoro("a");
    let deleted = host.pomodoro("b");
    host.call(Request::DeleteSession { id: deleted.id });

    // A session is in progress while the history is cleared.
    host.timer(TimerCommand::SetTask {
        task: "in corso".into(),
    });
    let running = host.state_after(TimerCommand::Start);
    host.advance(10 * MIN);

    let outcome = host.call(Request::ClearHistory);
    assert_eq!(outcome.response, Response::Ok);
    assert_eq!(kinds(&outcome), ["data"]);
    assert!(
        host.rows().is_empty(),
        "sessions and tombstones are physically gone"
    );
    assert!(host.engine.store().all_goals().unwrap().is_empty());
    let raw = host.dump();
    assert!(
        !raw.contains("\"a\"") && !raw.contains("2026-12-09"),
        "nothing of the history is left in the store"
    );

    let snapshot = host.snapshot();
    assert_eq!(
        snapshot.today,
        TodaySummary {
            date: TODAY.into(),
            goal: None,
            pomodoros: 0,
            focus_ms: 0
        }
    );
    assert_eq!(snapshot.settings.focus_min, 30, "settings are kept");
    assert_eq!(snapshot.prefs, prefs, "prefs are kept");
    assert_eq!(snapshot.device_id, "device-test");
    assert_eq!(
        snapshot.timer, running,
        "the session in progress keeps running"
    );
    assert_eq!(host.stats().all_time, PeriodStats::default());

    // When it ends it is written as usual.
    host.advance(20 * MIN);
    let done = completion_of(&host.timer(TimerCommand::Tick)).unwrap();
    assert_eq!(done.session.task, "in corso");
    assert_eq!(host.rows(), vec![done.session]);

    // Clearing an already empty history is fine.
    host.call(Request::ClearHistory);
    assert_eq!(host.call(Request::ClearHistory).response, Response::Ok);
}

#[test]
fn stats_reflect_recorded_sessions_across_days() {
    let mut host = Host::new();
    // Three days in a row, two pomodoros a day, ending today.
    for date in ["2026-12-07", "2026-12-08", TODAY] {
        host.now = local(date, 9, 0);
        host.pomodoro("tesi");
        host.pomodoro("mail");
    }
    host.now = local(TODAY, 18, 0);
    let stats = host.stats();
    assert_eq!(stats.today.pomodoros, 2);
    assert_eq!(stats.week.pomodoros, 6, "Monday the 7th opens this week");
    assert_eq!(
        stats.all_time,
        PeriodStats {
            pomodoros: 6,
            focus_ms: 150 * MIN
        }
    );
    assert_eq!(
        (stats.current_streak, stats.best_streak, stats.active_days),
        (3, 3, 3)
    );
    assert_eq!(stats.daily_avg, 2.0);
    assert_eq!(
        stats.best_day,
        Some(BestDay {
            date: "2026-12-07".into(),
            pomodoros: 2
        })
    );
    assert_eq!(stats.heatmap.len(), 371);
    assert_eq!(
        stats
            .heatmap
            .iter()
            .filter(|c| c.pomodoros == 2 && c.level == 1)
            .count(),
        3
    );
    assert_eq!(stats.by_hour[9], 6);
    assert_eq!(stats.by_weekday, [2, 2, 2, 0, 0, 0, 0]);
    assert_eq!(stats.top_tasks.len(), 2);
    assert_eq!(
        stats.top_tasks[0],
        TaskTotal {
            task: "mail".into(),
            pomodoros: 3,
            focus_ms: 75 * MIN
        }
    );
    assert_eq!(stats.last_30_days.last().unwrap().pomodoros, 2);

    // The stats response survives the JSON boundary unchanged.
    let json = serde_json::to_string(&stats).unwrap();
    assert_eq!(serde_json::from_str::<Stats>(&json).unwrap(), stats);
}

// ---------------------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------------------

#[test]
fn state_survives_engine_restart() {
    let mut host = Host::new();
    let settings = Settings {
        focus_min: 40,
        cycles_before_long: 3,
        auto_start_breaks: true,
        notifications: true,
        ..Settings::default()
    };
    host.set_settings(settings.clone());
    let prefs = json!({ "theme": "light", "character": { "id": "fox" } });
    host.call(Request::SetPrefs {
        prefs: prefs.clone(),
    });
    host.call(Request::SetGoal {
        date: TODAY.into(),
        target: Some(7),
    });
    host.pomodoro("prima");
    host.timer(TimerCommand::SetTask {
        task: "seconda".into(),
    });
    let running = host.state_after(TimerCommand::Start);
    host.advance(5 * MIN);
    let before = host.snapshot();

    // Running: same session, same end timestamp, nothing completed by the restart itself.
    let mut host = host.restart();
    assert_eq!(host.engine.next_wake_ms(), running.ends_at_ms);
    assert_eq!(host.engine.settings(), &settings);
    let first = host.call(Request::GetSnapshot);
    assert!(first.events.is_empty());
    let Response::Snapshot { snapshot } = first.response else {
        panic!("snapshot expected")
    };
    assert_eq!(snapshot, before);
    assert_eq!(snapshot.timer, running);
    assert_eq!(
        snapshot.device_id, "device-test",
        "the device id is created once, not re-seeded"
    );
    assert_eq!(snapshot.today.goal, Some(7));
    assert_eq!(snapshot.today.pomodoros, 1);

    // Paused: what was left is kept across the restart, however long the app stays closed.
    host.advance(5 * MIN);
    host.timer(TimerCommand::Pause);
    let mut host = host.restart();
    host.advance(48 * HOUR);
    let state = host.snapshot().timer;
    assert_eq!(
        (state.status, state.remaining_ms),
        (TimerStatus::Paused, 30 * MIN)
    );
    assert_eq!(state.session_id, running.session_id);
    assert_eq!(state.task, "seconda");
    assert_eq!(state.cycle_index, 1);

    // It can be resumed and finished; the session remembers the offset it started with.
    host.tz = -480;
    host.timer(TimerCommand::Resume);
    let mut host = host.restart();
    host.advance(30 * MIN);
    let done = completion_of(&host.timer(TimerCommand::Tick)).unwrap();
    assert_eq!(Some(done.session.id.clone()), running.session_id);
    assert_eq!(done.session.started_at_ms, running.started_at_ms.unwrap());
    assert_eq!(done.session.actual_ms, 40 * MIN);
    assert_eq!(done.session.tz_offset_min, TZ);
    assert_eq!(done.session.task, "seconda");
    assert!(done.auto_started, "settings survived too");

    // Idle state (phase and cycle position) survives as well.
    host.timer(TimerCommand::Reset);
    let idle = host.snapshot().timer;
    assert_eq!(
        (idle.phase, idle.status, idle.cycle_index),
        (Phase::ShortBreak, TimerStatus::Idle, 2)
    );
    let mut host = host.restart();
    assert_eq!(host.snapshot().timer, idle);
}

#[test]
fn corrupt_stored_values_fall_back_to_defaults() {
    let mut store = MemoryStore::new();
    store.kv_set(keys::SETTINGS, "{ not json").unwrap();
    store.kv_set(keys::TIMER, "\"garbage\"").unwrap();
    store.kv_set(keys::PREFS, "{{{{").unwrap();
    store.kv_set(keys::DEVICE_ID, "   ").unwrap();
    let mut host = Host::over(store, local(TODAY, 9, 0));
    let snapshot = host.snapshot();
    assert_eq!(snapshot.settings, Settings::default());
    assert_eq!(snapshot.timer.status, TimerStatus::Idle);
    assert_eq!(snapshot.timer.remaining_ms, 25 * MIN);
    assert_eq!(snapshot.prefs, Value::Null);
    assert_eq!(snapshot.device_id, "device-test");
    // And the engine works normally from there.
    assert_eq!(host.run_phase().next_phase, Phase::ShortBreak);

    // Stored settings that parse but are out of range are clamped on load; missing fields
    // take their defaults; a timer snapshot with impossible content is dropped.
    let mut store = MemoryStore::new();
    store
        .kv_set(
            keys::SETTINGS,
            r#"{"focus_min":9999,"cycles_before_long":0}"#,
        )
        .unwrap();
    store
        .kv_set(keys::TIMER, r#"{"phase":"focus","status":"running","ends_at_ms":null,"remaining_ms":1,"duration_ms":1,"cycle_index":0,"task":"","session_id":null,"started_at_ms":null}"#)
        .unwrap();
    let mut host = Host::over(store, local(TODAY, 9, 0));
    let snapshot = host.snapshot();
    assert_eq!(snapshot.settings.focus_min, MAX_MINUTES);
    assert_eq!(snapshot.settings.cycles_before_long, MIN_CYCLES);
    assert_eq!(snapshot.settings.short_break_min, 5);
    assert_eq!(snapshot.timer.status, TimerStatus::Idle);
    assert_eq!(snapshot.timer.remaining_ms, i64::from(MAX_MINUTES) * MIN);
    assert!(host.rows().is_empty());

    // An empty seed still yields a usable device id.
    let engine = Engine::new(MemoryStore::new(), "  ").unwrap();
    assert!(!engine
        .store()
        .kv_get(keys::DEVICE_ID)
        .unwrap()
        .unwrap()
        .trim()
        .is_empty());
}

#[test]
fn unusable_ids_from_the_host_never_overwrite_a_session() {
    let mut engine = Engine::new(MemoryStore::new(), "dev").unwrap();
    let mut now = local(TODAY, 9, 0);
    let call = |engine: &mut Engine<MemoryStore>, now: i64, command: TimerCommand, id: &str| {
        engine.handle(
            Request::Timer { command },
            &Ctx {
                now_ms: now,
                tz_offset_min: TZ,
                new_id: id.to_string(),
            },
        )
    };
    // The host keeps sending the same id (or none at all).
    for id in ["same", "same", "", "  ", "same"] {
        call(&mut engine, now, TimerCommand::Start, id);
        now += 25 * MIN;
        assert_eq!(
            completions(&call(&mut engine, now, TimerCommand::Tick, id)).len(),
            1
        );
        call(&mut engine, now, TimerCommand::Skip, id);
        now += MIN;
    }
    let rows = engine.store().all_sessions(true).unwrap();
    assert_eq!(rows.len(), 5, "five pomodoros, five rows");
    assert!(rows.iter().all(|s| !s.id.trim().is_empty()));

    // Auto-start with the id of the session that is just finishing.
    let settings = Settings {
        auto_start_breaks: true,
        ..Settings::default()
    };
    engine.handle(
        Request::SetSettings { settings },
        &Ctx {
            now_ms: now,
            tz_offset_min: TZ,
            new_id: String::new(),
        },
    );
    let started = timer_of(&call(&mut engine, now, TimerCommand::Start, "reused"));
    now += 25 * MIN;
    let outcome = call(&mut engine, now, TimerCommand::Tick, "reused");
    assert_eq!(completion_of(&outcome).unwrap().session.id, "reused");
    let next = timer_of(&outcome);
    assert_eq!(next.status, TimerStatus::Running);
    assert_ne!(next.session_id, started.session_id);
}

// ---------------------------------------------------------------------------------------
// Store failures
// ---------------------------------------------------------------------------------------

/// A store whose writes can be switched off, to check that a failed write changes nothing.
#[derive(Default)]
struct FlakyStore {
    inner: MemoryStore,
    broken: Cell<bool>,
    writes: Cell<u32>,
    /// What the next writes do, in order (`true` = fail); once used up, `broken` decides.
    script: RefCell<VecDeque<bool>>,
}

impl FlakyStore {
    fn write(&self) -> StoreResult<()> {
        let fails = self
            .script
            .borrow_mut()
            .pop_front()
            .unwrap_or_else(|| self.broken.get());
        if fails {
            return Err(StoreError("disk full".into()));
        }
        self.writes.set(self.writes.get() + 1);
        Ok(())
    }

    /// The next writes succeed (`false`) or fail (`true`) as listed.
    fn plan(&self, outcomes: &[bool]) {
        *self.script.borrow_mut() = outcomes.iter().copied().collect();
    }
}

impl Store for FlakyStore {
    fn kv_get(&self, key: &str) -> StoreResult<Option<String>> {
        self.inner.kv_get(key)
    }
    fn kv_set(&mut self, key: &str, value: &str) -> StoreResult<()> {
        self.write()?;
        self.inner.kv_set(key, value)
    }
    fn upsert_session(&mut self, session: &Session) -> StoreResult<()> {
        self.write()?;
        self.inner.upsert_session(session)
    }
    fn get_session(&self, id: &str) -> StoreResult<Option<Session>> {
        self.inner.get_session(id)
    }
    fn sessions_between(
        &self,
        from_ms: i64,
        to_ms: i64,
        include_deleted: bool,
    ) -> StoreResult<Vec<Session>> {
        self.inner.sessions_between(from_ms, to_ms, include_deleted)
    }
    fn upsert_goal(&mut self, goal: &Goal) -> StoreResult<()> {
        self.write()?;
        self.inner.upsert_goal(goal)
    }
    fn get_goal(&self, date: &str) -> StoreResult<Option<Goal>> {
        self.inner.get_goal(date)
    }
    fn all_goals(&self) -> StoreResult<Vec<Goal>> {
        self.inner.all_goals()
    }
    fn apply_batch(&mut self, sessions: &[Session], goals: &[Goal]) -> StoreResult<()> {
        self.write()?;
        self.inner.apply_batch(sessions, goals)
    }
    fn clear_history(&mut self) -> StoreResult<()> {
        self.write()?;
        self.inner.clear_history()
    }
}

#[test]
fn a_failed_write_changes_nothing_and_the_next_call_retries() {
    let mut engine = Engine::new(FlakyStore::default(), "dev").unwrap();
    let mut now = local(TODAY, 9, 0);
    let ctx = |now: i64, id: &str| Ctx {
        now_ms: now,
        tz_offset_min: TZ,
        new_id: id.to_string(),
    };
    let tick = Request::Timer {
        command: TimerCommand::Tick,
    };

    let started = timer_of(&engine.handle(
        Request::Timer {
            command: TimerCommand::Start,
        },
        &ctx(now, "a"),
    ));
    let ends_at = started.ends_at_ms.unwrap();

    // The countdown ends while the disk is full: the completion cannot be recorded.
    now += 2 * HOUR;
    engine.store().broken.set(true);
    for _ in 0..3 {
        let outcome = engine.handle(tick.clone(), &ctx(now, "b"));
        assert!(is_error(&outcome));
        assert!(
            outcome.events.is_empty(),
            "nothing is announced that did not happen"
        );
        assert_eq!(
            engine.next_wake_ms(),
            Some(ends_at),
            "the timer is still waiting to complete"
        );
        now += MIN;
    }
    // Other writes fail too, and leave memory alone.
    let refused = engine.handle(
        Request::SetSettings {
            settings: Settings {
                focus_min: 50,
                ..Settings::default()
            },
        },
        &ctx(now, "c"),
    );
    assert!(is_error(&refused));
    assert_eq!(engine.settings().focus_min, 25);
    assert!(engine.store().inner.all_sessions(true).unwrap().is_empty());

    // The disk is back: the phase completes, once, with its real end time.
    engine.store().broken.set(false);
    let outcome = engine.handle(tick.clone(), &ctx(now, "d"));
    let done = completion_of(&outcome).unwrap();
    assert_eq!(done.session.id, "a");
    assert_eq!(done.session.ended_at_ms, ends_at);
    assert_eq!(done.session.actual_ms, 25 * MIN);
    assert!(engine.handle(tick, &ctx(now, "e")).events.is_empty());
    assert_eq!(engine.store().inner.all_sessions(true).unwrap().len(), 1);

    // Requests that change nothing do not write at all.
    let writes = engine.store().writes.get();
    engine.handle(Request::GetSnapshot, &ctx(now, "f"));
    engine.handle(Request::GetStats, &ctx(now, "g"));
    engine.handle(
        Request::Timer {
            command: TimerCommand::Pause,
        },
        &ctx(now, "h"),
    );
    engine.handle(Request::PreviewImport { data: "{}".into() }, &ctx(now, "i"));
    assert_eq!(engine.store().writes.get(), writes);

    // An import whose batch fails is reported as rejected, with nothing written.
    let file = match engine
        .handle(
            Request::Export {
                include_settings: true,
            },
            &ctx(now, "j"),
        )
        .response
    {
        Response::Export { mut file } => {
            file.sessions[0].id = "imported".into();
            file.sessions[0].started_at_ms += 1;
            file
        }
        other => panic!("export expected, got {other:?}"),
    };
    engine.store().broken.set(true);
    let outcome = engine.handle(Request::Import { data: text(&file) }, &ctx(now, "k"));
    let report = report_of(&outcome);
    assert_eq!(report.errors.len(), 1);
    assert_eq!((report.sessions_added, report.settings_applied), (0, false));
    assert!(outcome.events.is_empty());
    assert_eq!(engine.store().inner.all_sessions(true).unwrap().len(), 1);
}

#[test]
fn a_settings_change_that_is_only_half_written_changes_nothing() {
    let now = local(TODAY, 9, 0);
    let ctx = |id: &str| Ctx {
        now_ms: now,
        tz_offset_min: TZ,
        new_id: id.to_string(),
    };
    let wanted = Settings {
        focus_min: 50,
        ..Settings::default()
    };
    let snapshot_of = |engine: &mut Engine<FlakyStore>| match engine
        .handle(Request::GetSnapshot, &ctx("s"))
        .response
    {
        Response::Snapshot { snapshot } => snapshot,
        other => panic!("snapshot expected, got {other:?}"),
    };

    // Saving settings on an idle timer takes two writes (the settings and the timer that
    // follows them). The first fails; or the second fails and the store works again right
    // after; or the second fails and the store stays broken.
    for script in [vec![true], vec![false, true], vec![false, true, true]] {
        let mut engine = Engine::new(FlakyStore::default(), "dev").unwrap();
        engine.store().plan(&script);
        let outcome = engine.handle(
            Request::SetSettings {
                settings: wanted.clone(),
            },
            &ctx("a"),
        );
        assert!(is_error(&outcome), "{script:?}");
        assert!(
            outcome.events.is_empty(),
            "{script:?}: nothing is announced that did not happen"
        );
        assert_eq!(engine.last_error_detail(), Some("disk full"));
        engine.store().plan(&[]);

        // Memory is as it was: the settings and the timer still agree.
        assert_eq!(engine.settings(), &Settings::default(), "{script:?}");
        let snapshot = snapshot_of(&mut engine);
        assert_eq!(snapshot.settings, Settings::default(), "{script:?}");
        assert_eq!(
            (snapshot.timer.duration_ms, snapshot.timer.remaining_ms),
            (25 * MIN, 25 * MIN),
            "{script:?}"
        );
        // So does what a restart would load, even if the store never recovered.
        let mut reloaded = Host::over(engine.store().inner.clone(), now);
        let after_restart = reloaded.snapshot();
        assert_eq!(after_restart.settings.focus_min, 25, "{script:?}");
        assert_eq!(after_restart.timer.duration_ms, 25 * MIN, "{script:?}");

        // Start runs the length the settings page shows.
        let running = timer_of(&engine.handle(
            Request::Timer {
                command: TimerCommand::Start,
            },
            &ctx("b"),
        ));
        assert_eq!(running.ends_at_ms, Some(now + 25 * MIN), "{script:?}");
        engine.handle(
            Request::Timer {
                command: TimerCommand::Reset,
            },
            &ctx("c"),
        );

        // The next attempt goes through and announces both changes.
        let outcome = engine.handle(
            Request::SetSettings {
                settings: wanted.clone(),
            },
            &ctx("d"),
        );
        assert_eq!(kinds(&outcome), ["settings", "timer"], "{script:?}");
        let snapshot = snapshot_of(&mut engine);
        assert_eq!(snapshot.settings.focus_min, 50);
        assert_eq!(snapshot.timer.duration_ms, 50 * MIN);
    }
}

#[test]
fn an_import_whose_settings_cannot_be_saved_reports_what_was_imported() {
    let file = seeded().export(true);
    assert!(file.settings.is_some() && file.prefs.is_some());
    let data = text(&file);
    let ctx = Ctx {
        now_ms: local(TODAY, 20, 0),
        tz_offset_min: TZ,
        new_id: "x".into(),
    };

    // The batch is written; then the timer, the settings or the prefs cannot be.
    for (script, settings_changed) in [
        (vec![false, true], false),
        (vec![false, false, true], false),
        (vec![false, false, false, true], true),
    ] {
        let mut engine = Engine::new(FlakyStore::default(), "dev").unwrap();
        engine.store().plan(&script);
        let outcome = engine.handle(Request::Import { data: data.clone() }, &ctx);
        let report = report_of(&outcome);
        assert!(
            report.errors.is_empty(),
            "{script:?}: the history was imported, this is not a rejection"
        );
        assert_eq!(
            (
                report.sessions_total,
                report.sessions_added,
                report.goals_added
            ),
            (4, 3, 2),
            "{script:?}"
        );
        assert!(
            !report.settings_applied,
            "{script:?}: not everything the file carried was applied"
        );
        assert_eq!(
            engine.last_error_detail(),
            Some("disk full"),
            "{script:?}: the reason is there for the log"
        );
        assert_eq!(
            engine.store().inner.all_sessions(true).unwrap().len(),
            4,
            "{script:?}"
        );
        assert_eq!(
            engine.store().inner.all_goals().unwrap().len(),
            2,
            "{script:?}"
        );

        // Events tell exactly what changed; memory and store agree.
        let expected: &[&str] = if settings_changed {
            &["data", "settings", "timer"]
        } else {
            &["data"]
        };
        assert_eq!(kinds(&outcome), expected, "{script:?}");
        let focus_min = if settings_changed { 30 } else { 25 };
        assert_eq!(engine.settings().focus_min, focus_min, "{script:?}");
        let Response::Snapshot { snapshot } = engine.handle(Request::GetSnapshot, &ctx).response
        else {
            panic!("snapshot expected")
        };
        assert_eq!(
            snapshot.timer.duration_ms,
            i64::from(focus_min) * MIN,
            "{script:?}"
        );
        assert_eq!(snapshot.prefs, Value::Null, "{script:?}");

        // Importing again once the store works applies the rest and adds nothing twice.
        let report = report_of(&engine.handle(Request::Import { data: data.clone() }, &ctx));
        assert_eq!(
            (
                report.sessions_added,
                report.sessions_unchanged,
                report.settings_applied
            ),
            (0, 4, true),
            "{script:?}"
        );
        assert_eq!(engine.settings().focus_min, 30);
    }
}

#[test]
fn messages_for_the_user_carry_no_technical_text() {
    use pk_core::messages as msg;

    // A file with the right envelope but a number where it cannot be.
    let mut host = seeded();
    let good = text(&host.export(false));
    let with_fraction = good.replacen("\"tz_offset_min\":60", "\"tz_offset_min\":60.5", 1);
    assert_ne!(with_fraction, good);
    for data in [
        with_fraction,
        good.replace("\"completed\":true", "\"completed\":\"yes\""),
    ] {
        for dry_run in [true, false] {
            let request = if dry_run {
                Request::PreviewImport { data: data.clone() }
            } else {
                Request::Import { data: data.clone() }
            };
            assert_eq!(
                report_of(&host.call(request)).errors,
                [msg::IMPORT_MALFORMED]
            );
            // What the parser said is not lost: the host can log it.
            let detail = host
                .engine
                .last_error_detail()
                .expect("the technical reason is kept for the log");
            assert!(detail.contains("invalid type"), "{detail}");
        }
    }
    // The detail belongs to the last call only.
    host.snapshot();
    assert_eq!(host.engine.last_error_detail(), None);

    // A store that refuses to write: the sentence for the user, nothing appended.
    let mut engine = Engine::new(FlakyStore::default(), "dev").unwrap();
    let ctx = Ctx {
        now_ms: local(TODAY, 9, 0),
        tz_offset_min: TZ,
        new_id: "a".into(),
    };
    engine.store().broken.set(true);
    let outcome = engine.handle(
        Request::SetSettings {
            settings: Settings::default(),
        },
        &ctx,
    );
    assert_eq!(
        outcome.response,
        Response::Error {
            message: msg::STORAGE_FAILED.to_string()
        }
    );
    assert_eq!(engine.last_error_detail(), Some("disk full"));
    let outcome = engine.handle(Request::Import { data: good.clone() }, &ctx);
    assert_eq!(report_of(&outcome).errors, [msg::STORAGE_FAILED]);
    assert_eq!(engine.last_error_detail(), Some("disk full"));
    engine.store().broken.set(false);
    assert!(
        report_of(&engine.handle(Request::Import { data: good.clone() }, &ctx))
            .errors
            .is_empty()
    );
    assert_eq!(
        engine.last_error_detail(),
        None,
        "a call that works leaves nothing to log"
    );

    // A request the engine cannot read.
    let out: Value = serde_json::from_str(&engine.handle_json(
        "{\"request\":{\"type\":\"nope\"}}",
        ctx.now_ms,
        "id",
    ))
    .unwrap();
    assert_eq!(out["response"]["message"], msg::INVALID_REQUEST);
    assert!(engine
        .last_error_detail()
        .is_some_and(|detail| detail.contains("nope")));

    // Every message is a plain Italian sentence or fragment: no serde or SQLite wording.
    for message in [
        msg::STORAGE_FAILED,
        msg::IMPORT_MALFORMED,
        msg::INVALID_REQUEST,
    ] {
        for english in ["invalid", "expected", "error", "disk", "column"] {
            assert!(!message.to_lowercase().contains(english), "{message}");
        }
    }
}

// ---------------------------------------------------------------------------------------
// Export / import
// ---------------------------------------------------------------------------------------

/// A host with a bit of everything: pomodoros, an interrupted session, a tombstone, goals,
/// non-default settings and prefs. Ends idle on focus.
fn seeded() -> Host {
    let mut host = Host::new();
    host.set_settings(Settings {
        focus_min: 30,
        cycles_before_long: 3,
        ..Settings::default()
    });
    host.call(Request::SetPrefs {
        prefs: json!({ "theme": "dark", "character": { "id": "cat" } }),
    });
    host.call(Request::SetGoal {
        date: TODAY.into(),
        target: Some(6),
    });
    host.call(Request::SetGoal {
        date: "2026-12-10".into(),
        target: None,
    });
    host.pomodoro("tesi");
    host.pomodoro("mail");
    let deleted = host.pomodoro("da cancellare");
    host.timer(TimerCommand::SetTask {
        task: "interrotta".into(),
    });
    host.timer(TimerCommand::Start);
    host.advance(10 * MIN);
    host.timer(TimerCommand::Reset);
    host.advance(MIN);
    host.call(Request::DeleteSession { id: deleted.id });
    host.advance(MIN);
    host
}

#[test]
fn export_contains_everything_and_settings_only_on_request() {
    let mut host = seeded();
    let file = host.export(true);
    assert_eq!(file.format, EXPORT_FORMAT);
    assert_eq!(file.version, EXPORT_VERSION);
    assert_eq!(file.exported_at_ms, host.now);
    assert_eq!(file.device_id, "device-test");
    assert_eq!(file.sessions, host.rows(), "tombstones included");
    assert_eq!(file.sessions.len(), 4);
    assert_eq!(file.sessions.iter().filter(|s| s.deleted).count(), 1);
    assert_eq!(file.goals, host.engine.store().all_goals().unwrap());
    assert_eq!(file.goals.len(), 2);
    assert_eq!(file.settings.as_ref().map(|s| s.focus_min), Some(30));
    assert_eq!(
        file.prefs,
        Some(json!({ "theme": "dark", "character": { "id": "cat" } }))
    );

    let bare = host.export(false);
    assert_eq!((bare.settings.clone(), bare.prefs.clone()), (None, None));
    assert_eq!(bare.sessions, file.sessions);
    let json: Value = serde_json::from_str(&text(&bare)).unwrap();
    assert!(json.get("settings").is_none() && json.get("prefs").is_none());
    assert_eq!(json["format"], "pomodoro-paws");
    assert_eq!(json["version"], 1);

    // Exporting writes nothing and announces nothing.
    let before = host.dump();
    assert!(host
        .call(Request::Export {
            include_settings: true
        })
        .events
        .is_empty());
    assert_eq!(host.dump(), before);

    // Prefs never saved: there is nothing to export for them.
    let mut fresh = Host::new();
    let file = fresh.export(true);
    assert_eq!(file.prefs, None);
    assert_eq!(file.settings, Some(Settings::default()));
}

#[test]
fn export_import_roundtrip_is_noop() {
    let mut host = seeded();
    let file = host.export(true);
    let stats = host.stats();
    let before = host.dump();

    // Importing one's own export changes nothing at all.
    let outcome = host.call(Request::Import { data: text(&file) });
    let report = report_of(&outcome);
    assert_eq!(
        report,
        ImportReport {
            dry_run: false,
            sessions_total: 4,
            sessions_unchanged: 4,
            goals_unchanged: 2,
            settings_applied: true,
            ..ImportReport::default()
        }
    );
    assert_eq!(kinds(&outcome), ["data", "settings", "prefs"]);
    assert_eq!(host.dump(), before, "the store is byte-for-byte the same");
    assert_eq!(host.stats(), stats);

    // Importing it into an empty app rebuilds the same history.
    let mut other = Host::new();
    other.now = host.now;
    let outcome = other.call(Request::Import { data: text(&file) });
    let report = report_of(&outcome);
    assert_eq!(
        report,
        ImportReport {
            dry_run: false,
            sessions_total: 4,
            sessions_added: 3,
            goals_added: 2,
            settings_applied: true,
            ..ImportReport::default()
        },
        "the tombstone travels but is not counted as an added session"
    );
    assert_eq!(kinds(&outcome), ["data", "settings", "timer", "prefs"]);
    assert_eq!(other.rows(), host.rows());
    assert_eq!(
        other.engine.store().all_goals().unwrap(),
        host.engine.store().all_goals().unwrap()
    );
    assert_eq!(other.stats(), stats);
    assert_eq!(other.snapshot().settings, host.snapshot().settings);
    assert_eq!(other.snapshot().prefs, host.snapshot().prefs);
    assert_eq!(
        other.snapshot().timer.remaining_ms,
        30 * MIN,
        "the idle timer follows the imported settings"
    );
    assert_eq!(other.snapshot().device_id, "device-test");

    // And its own export, re-imported in the first app, is again a no-op.
    let back = other.export(true);
    assert_eq!(back.sessions, file.sessions);
    let report = report_of(&host.call(Request::Import { data: text(&back) }));
    assert_eq!((report.sessions_unchanged, report.goals_unchanged), (4, 2));
    assert_eq!(host.dump(), before);
}

#[test]
fn preview_import_writes_nothing() {
    let mut source = seeded();
    source.advance(HOUR);
    source.pomodoro("nuova");
    let file = source.export(true);

    // The receiving app has its own, different data and settings.
    let mut host = Host::new();
    host.now = source.now;
    host.call(Request::SetGoal {
        date: TODAY.into(),
        target: Some(2),
    });
    let before = host.dump();
    let settings_before = host.snapshot().settings;

    let outcome = host.call(Request::PreviewImport { data: text(&file) });
    let preview = report_of(&outcome);
    assert!(preview.dry_run);
    assert!(preview.errors.is_empty());
    assert_eq!(preview.sessions_total, 5);
    assert_eq!(preview.sessions_added, 4);
    assert_eq!(
        (
            preview.goals_added,
            preview.goals_unchanged,
            preview.goals_updated
        ),
        (1, 1, 0),
        "the local goal for today is newer"
    );
    assert!(!preview.settings_applied, "a preview applies nothing");
    assert!(outcome.events.is_empty());
    assert_eq!(host.dump(), before);
    assert!(host.rows().is_empty());
    assert_eq!(host.snapshot().settings, settings_before);
    assert_eq!(host.snapshot().prefs, Value::Null);
    assert_eq!(host.snapshot().today.goal, Some(2));

    // Previewing twice gives the same answer; the real import then does what was promised.
    assert_eq!(
        report_of(&host.call(Request::PreviewImport { data: text(&file) })),
        preview
    );
    let outcome = host.call(Request::Import { data: text(&file) });
    let report = report_of(&outcome);
    assert_eq!(
        report,
        ImportReport {
            dry_run: false,
            settings_applied: true,
            ..preview.clone()
        }
    );
    assert_eq!(kinds(&outcome), ["data", "settings", "timer", "prefs"]);
    assert_eq!(host.rows().len(), 5);
    assert_eq!(host.snapshot().settings.focus_min, 30);
    assert_eq!(host.snapshot().today.goal, Some(2));
    assert_eq!(host.snapshot().today.pomodoros, 3);

    // A file without settings leaves settings alone, and says so.
    let mut plain = Host::new();
    plain.now = source.now;
    let outcome = plain.call(Request::Import {
        data: text(&source.export(false)),
    });
    assert!(!report_of(&outcome).settings_applied);
    assert_eq!(kinds(&outcome), ["data"]);
    assert_eq!(plain.snapshot().settings, Settings::default());
}

#[test]
fn an_import_never_replaces_prefs_with_something_that_is_not_prefs() {
    let source = seeded().export(true);
    let own = json!({ "theme": "light", "character": { "id": "fox" } });

    // Prefs are an object the UI reads field by field: a file carrying a string, a number, a
    // list or a boolean there must leave the stored prefs alone. The rest of the file is fine
    // and is imported.
    for bad in [json!("x"), json!(5), json!([1, 2]), json!(true)] {
        let mut file = serde_json::to_value(&source).unwrap();
        file["prefs"] = bad.clone();
        file.as_object_mut().unwrap().remove("settings");

        let mut host = Host::new();
        host.call(Request::SetPrefs { prefs: own.clone() });
        let outcome = host.call(Request::Import {
            data: file.to_string(),
        });
        let report = report_of(&outcome);
        assert!(report.errors.is_empty(), "{bad}: {:?}", report.errors);
        assert_eq!(report.sessions_added, 3, "{bad}");
        assert!(
            !report.settings_applied,
            "{bad}: nothing of the settings was applied"
        );
        assert_eq!(kinds(&outcome), ["data"], "{bad}");
        assert_eq!(host.snapshot().prefs, own, "{bad}");
        let stored = host.engine.store().kv_get(keys::PREFS).unwrap().unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&stored).unwrap(),
            own,
            "{bad}"
        );
    }

    // An object is applied as before, whatever is inside: the UI normalizes its fields.
    let mut file = serde_json::to_value(&source).unwrap();
    file["prefs"] = json!({ "sound": null });
    let mut host = Host::new();
    host.call(Request::SetPrefs { prefs: own.clone() });
    let outcome = host.call(Request::Import {
        data: file.to_string(),
    });
    assert!(report_of(&outcome).settings_applied);
    assert_eq!(host.snapshot().prefs, json!({ "sound": null }));
}

#[test]
fn import_rejects_bad_files_atomically() {
    let mut host = seeded();
    let good = host.export(true);

    // Valid rows that would be written if the file were accepted row by row …
    let mut with_news = good.clone();
    with_news.sessions.push(Session {
        id: "brand-new".into(),
        started_at_ms: host.now + HOUR,
        ended_at_ms: host.now + HOUR + 25 * MIN,
        updated_at_ms: host.now + HOUR + 25 * MIN,
        ..good.sessions[0].clone()
    });
    with_news.goals.push(Goal {
        date: "2027-01-01".into(),
        target: Some(3),
        updated_at_ms: host.now,
    });
    with_news.settings = Some(Settings {
        focus_min: 99,
        ..Settings::default()
    });
    with_news.prefs = Some(json!({ "theme": "imported" }));
    // … next to one bad row each.
    let invalid = |change: fn(&mut ExportFile)| {
        let mut file = with_news.clone();
        change(&mut file);
        text(&file)
    };
    let truncated = {
        let full = text(&with_news);
        full[..full.len() / 2].to_string()
    };

    let bad_files: Vec<(&str, String)> = vec![
        ("empty", String::new()),
        ("not json", "ciao, non sono un file".into()),
        ("truncated json", truncated),
        ("json but not an object", "[1, 2, 3]".into()),
        (
            "foreign file",
            r#"{"app":"another-timer","entries":[{"id":"x"}]}"#.into(),
        ),
        (
            "foreign format",
            invalid(|f| f.format = "tomato-timer".into()),
        ),
        ("newer version", invalid(|f| f.version = EXPORT_VERSION + 1)),
        ("much newer version", invalid(|f| f.version = u32::MAX)),
        (
            "session without id",
            invalid(|f| f.sessions[1].id = String::new()),
        ),
        (
            "negative planned",
            invalid(|f| f.sessions[0].planned_ms = -1),
        ),
        (
            "negative actual",
            invalid(|f| f.sessions.last_mut().unwrap().actual_ms = -25),
        ),
        (
            "ends before it starts",
            invalid(|f| f.sessions[2].ended_at_ms = f.sessions[2].started_at_ms - 1),
        ),
        (
            "absurd offset",
            invalid(|f| f.sessions[0].tz_offset_min = 100_000),
        ),
        (
            "start beyond any calendar",
            invalid(|f| {
                f.sessions[0].started_at_ms = 9_000_000_000_000_000;
                f.sessions[0].ended_at_ms = 9_000_000_000_000_000;
            }),
        ),
        (
            "start at the end of time",
            invalid(|f| {
                f.sessions[0].started_at_ms = i64::MAX;
                f.sessions[0].ended_at_ms = i64::MAX;
            }),
        ),
        (
            "start at the beginning of time",
            invalid(|f| f.sessions[0].started_at_ms = i64::MIN),
        ),
        (
            "start before 1970",
            invalid(|f| f.sessions[0].started_at_ms = -1),
        ),
        (
            "end beyond any calendar",
            invalid(|f| f.sessions[1].ended_at_ms = i64::MAX),
        ),
        (
            "written at the end of time",
            invalid(|f| f.sessions[0].updated_at_ms = i64::MAX),
        ),
        (
            "tombstone written at the end of time",
            invalid(|f| {
                let tombstone = f.sessions.iter_mut().find(|s| s.deleted).unwrap();
                tombstone.updated_at_ms = i64::MAX;
            }),
        ),
        (
            "written before 1970",
            invalid(|f| f.sessions[0].updated_at_ms = -1),
        ),
        (
            "endless focus",
            invalid(|f| f.sessions[0].actual_ms = i64::MAX),
        ),
        (
            "planned longer than any phase",
            invalid(|f| f.sessions[0].planned_ms = 181 * MIN),
        ),
        (
            "goal written at the end of time",
            invalid(|f| f.goals[0].updated_at_ms = i64::MAX),
        ),
        (
            "bad goal date",
            invalid(|f| f.goals[0].date = "2026-02-31".into()),
        ),
        (
            "goal date not a date",
            invalid(|f| f.goals.last_mut().unwrap().date = "domani".into()),
        ),
        (
            "wrong field type",
            text(&with_news).replace("\"completed\":true", "\"completed\":\"yes\""),
        ),
        (
            "missing sessions",
            text(&with_news).replace("\"sessions\":", "\"sezioni\":"),
        ),
    ];

    let before = host.dump();
    let snapshot = host.snapshot();
    for (name, data) in &bad_files {
        for dry_run in [true, false] {
            let request = if dry_run {
                Request::PreviewImport { data: data.clone() }
            } else {
                Request::Import { data: data.clone() }
            };
            let outcome = host.call(request);
            let report = report_of(&outcome);
            assert!(!report.errors.is_empty(), "{name}: must be rejected");
            assert!(
                report.errors.iter().all(|e| !e.trim().is_empty()),
                "{name}: errors must say something"
            );
            assert_eq!(
                report,
                ImportReport {
                    dry_run,
                    errors: report.errors.clone(),
                    ..ImportReport::default()
                },
                "{name}: a rejected file reports no changes"
            );
            assert!(
                outcome.events.is_empty(),
                "{name}: nothing happened, nothing is announced"
            );
            assert_eq!(host.dump(), before, "{name}: nothing may be written");
        }
    }
    assert_eq!(
        host.snapshot(),
        snapshot,
        "settings, prefs and timer are untouched"
    );
    assert!(host
        .engine
        .store()
        .get_session("brand-new")
        .unwrap()
        .is_none());
    assert!(host
        .engine
        .store()
        .get_goal("2027-01-01")
        .unwrap()
        .is_none());

    // The same file without the bad rows is accepted, so it was the bad row that stopped it.
    let report = report_of(&host.call(Request::Import {
        data: text(&with_news),
    }));
    assert!(report.errors.is_empty());
    assert_eq!(
        (
            report.sessions_added,
            report.goals_added,
            report.settings_applied
        ),
        (1, 1, true)
    );
    assert_eq!(host.snapshot().settings.focus_min, 99);
}

#[test]
fn merge_newer_wins_and_tombstone_deletes() {
    let mut host = Host::new();
    host.call(Request::SetGoal {
        date: TODAY.into(),
        target: Some(4),
    });
    let a = host.pomodoro("a");
    let b = host.pomodoro("b");
    let c = host.pomodoro("c");
    let original = host.export(false);
    host.advance(MIN);

    // Another device edited the same history.
    let mut theirs = original.clone();
    theirs.device_id = "other-device".into();
    for session in &mut theirs.sessions {
        if session.id == a.id {
            session.task = "a rinominata".into();
            session.updated_at_ms += 1;
        } else if session.id == b.id {
            session.task = "b vecchia".into();
            session.updated_at_ms -= 1;
        } else {
            session.deleted = true;
            session.updated_at_ms += 1;
        }
    }
    theirs.goals[0].target = Some(8);
    theirs.goals[0].updated_at_ms += 1;

    let outcome = host.call(Request::Import {
        data: text(&theirs),
    });
    let report = report_of(&outcome);
    assert_eq!(
        report,
        ImportReport {
            sessions_total: 3,
            sessions_updated: 1,
            sessions_unchanged: 1,
            sessions_deleted: 1,
            goals_updated: 1,
            ..ImportReport::default()
        }
    );
    assert_eq!(kinds(&outcome), ["data"]);

    let Response::Sessions { sessions } = host
        .call(Request::ListSessions {
            from_ms: i64::MIN,
            to_ms: i64::MAX,
        })
        .response
    else {
        panic!("sessions expected")
    };
    assert_eq!(sessions.len(), 2);
    assert_eq!(
        sessions[0].task, "a rinominata",
        "their newer copy replaced ours"
    );
    assert_eq!(sessions[1], b, "our newer copy stayed");
    let tombstone = host.engine.store().get_session(&c.id).unwrap().unwrap();
    assert!(tombstone.deleted, "their newer tombstone deleted ours");
    let today = host.snapshot().today;
    assert_eq!((today.pomodoros, today.goal), (2, Some(8)));

    // The old export cannot bring the deleted session back, nor undo the rename.
    let report = report_of(&host.call(Request::Import {
        data: text(&original),
    }));
    assert_eq!((report.sessions_unchanged, report.goals_unchanged), (3, 1));
    assert_eq!(
        report.sessions_added + report.sessions_updated + report.sessions_deleted,
        0
    );
    assert_eq!(host.snapshot().today.pomodoros, 2);

    // A local edit made after their export wins over it, whatever order things arrive in.
    host.advance(MIN);
    host.call(Request::UpdateSessionTask {
        id: a.id.clone(),
        task: "a locale".into(),
    });
    let report = report_of(&host.call(Request::Import {
        data: text(&theirs),
    }));
    assert_eq!(report.sessions_unchanged, 3);
    assert_eq!(
        host.engine
            .store()
            .get_session(&a.id)
            .unwrap()
            .unwrap()
            .task,
        "a locale"
    );
}

#[test]
fn merge_detects_duplicate_by_start_and_phase() {
    let mut host = Host::new();
    host.pomodoro("a");
    host.pomodoro("b");
    // An interrupted break, to have another phase in the mix.
    host.timer(TimerCommand::SelectPhase {
        phase: Phase::ShortBreak,
    });
    host.timer(TimerCommand::Start);
    host.advance(MIN);
    host.timer(TimerCommand::Skip);
    let ours = host.export(false);
    assert_eq!(ours.sessions.len(), 3);

    // The same sessions as another tool or an older build would have exported them:
    // different ids, same phase and start time.
    let mut theirs = ours.clone();
    for session in &mut theirs.sessions {
        session.id = format!("other-{}", session.id);
        session.device_id = "other-device".into();
        session.updated_at_ms += 1_000_000;
        session.task = "altra".into();
    }
    // Plus one that really is new, and one at a known start time but in another phase.
    let mut new_one = theirs.sessions[0].clone();
    new_one.id = "really-new".into();
    new_one.started_at_ms += 1;
    new_one.ended_at_ms += 1;
    let mut other_phase = theirs.sessions[0].clone();
    other_phase.id = "other-phase".into();
    other_phase.phase = Phase::LongBreak;
    theirs.sessions.push(new_one);
    theirs.sessions.push(other_phase);

    let before = host.rows();
    let preview = report_of(&host.call(Request::PreviewImport {
        data: text(&theirs),
    }));
    assert_eq!(
        (
            preview.sessions_total,
            preview.sessions_duplicate,
            preview.sessions_added
        ),
        (5, 3, 2)
    );
    let report = report_of(&host.call(Request::Import {
        data: text(&theirs),
    }));
    assert_eq!(
        report,
        ImportReport {
            dry_run: false,
            ..preview
        }
    );

    let after = host.rows();
    assert_eq!(after.len(), before.len() + 2);
    for session in &before {
        assert!(
            after.contains(session),
            "local sessions are untouched by duplicates"
        );
    }
    assert!(
        after.iter().all(|s| !s.id.starts_with("other-id")),
        "no duplicate was stored"
    );
    assert_eq!(
        host.snapshot().today.pomodoros,
        3,
        "two of ours plus the really new one"
    );

    // Importing the same file again: the duplicates are still duplicates, the rest is known.
    let again = report_of(&host.call(Request::Import {
        data: text(&theirs),
    }));
    assert_eq!(
        (
            again.sessions_duplicate,
            again.sessions_unchanged,
            again.sessions_added
        ),
        (3, 2, 0)
    );
    assert_eq!(host.rows(), after);
}

// ---------------------------------------------------------------------------------------
// JSON boundary
// ---------------------------------------------------------------------------------------

fn json_call(engine: &mut Engine<MemoryStore>, envelope: &str, now: i64, id: &str) -> Value {
    let out = engine.handle_json(envelope, now, id);
    let value: Value = serde_json::from_str(&out).expect("the outcome is always valid JSON");
    assert!(
        value["response"]["type"].is_string(),
        "always a tagged response: {out}"
    );
    assert!(value["events"].is_array(), "always an event list: {out}");
    // And it is exactly what the typed API would give.
    serde_json::from_str::<Outcome>(&out).expect("the outcome matches the contract");
    value
}

#[test]
fn handle_json_speaks_the_wire_format() {
    let mut engine = Engine::new(MemoryStore::new(), "dev").unwrap();
    let now = local(TODAY, 9, 0);

    let out = json_call(
        &mut engine,
        r#"{"request":{"type":"timer","command":{"type":"set_task","task":"  tesi  "}},"tz_offset_min":60}"#,
        now,
        "x",
    );
    assert_eq!(out["response"]["timer"]["task"], "tesi");

    let out = json_call(
        &mut engine,
        r#"{"request":{"type":"timer","command":{"type":"start"}},"tz_offset_min":60}"#,
        now,
        "session-1",
    );
    assert_eq!(out["response"]["type"], "timer");
    assert_eq!(out["response"]["timer"]["status"], "running");
    assert_eq!(out["response"]["timer"]["phase"], "focus");
    assert_eq!(out["response"]["timer"]["session_id"], "session-1");
    assert_eq!(out["response"]["timer"]["ends_at_ms"], now + 25 * MIN);
    assert!(
        out["response"]["timer"]
            .get("start_tz_offset_min")
            .is_none(),
        "internal fields stay internal"
    );
    assert_eq!(out["events"][0]["type"], "timer_changed");

    // tz_offset_min is optional (UTC when missing).
    let out = json_call(
        &mut engine,
        r#"{"request":{"type":"timer","command":{"type":"tick"}}}"#,
        now + 25 * MIN,
        "session-2",
    );
    assert_eq!(out["events"][0]["type"], "phase_completed");
    assert_eq!(out["events"][0]["phase"], "focus");
    assert_eq!(out["events"][0]["next_phase"], "short_break");
    assert_eq!(out["events"][0]["auto_started"], false);
    assert_eq!(out["events"][0]["session"]["id"], "session-1");
    assert_eq!(out["events"][0]["session"]["task"], "tesi");
    assert_eq!(out["events"][0]["session"]["tz_offset_min"], 60);
    assert_eq!(out["events"][1]["type"], "timer_changed");
    assert_eq!(out["events"][2]["type"], "data_changed");

    let later = now + HOUR;
    let cases: Vec<(&str, &str)> = vec![
        (
            r#"{"request":{"type":"get_snapshot"},"tz_offset_min":60}"#,
            "snapshot",
        ),
        (
            r#"{"request":{"type":"timer","command":{"type":"select_phase","phase":"long_break"}}}"#,
            "timer",
        ),
        (
            r#"{"request":{"type":"timer","command":{"type":"pause"}}}"#,
            "timer",
        ),
        (
            r#"{"request":{"type":"timer","command":{"type":"resume"}}}"#,
            "timer",
        ),
        (
            r#"{"request":{"type":"timer","command":{"type":"reset"}}}"#,
            "timer",
        ),
        (
            r#"{"request":{"type":"timer","command":{"type":"skip"}}}"#,
            "timer",
        ),
        (
            r#"{"request":{"type":"set_settings","settings":{"focus_min":50}}}"#,
            "settings",
        ),
        (
            r#"{"request":{"type":"set_prefs","prefs":{"theme":"dark"}}}"#,
            "prefs",
        ),
        (
            r#"{"request":{"type":"set_goal","date":"2026-12-09","target":4}}"#,
            "goal",
        ),
        (
            r#"{"request":{"type":"set_goal","date":"2026-12-09","target":null}}"#,
            "goal",
        ),
        (
            r#"{"request":{"type":"list_sessions","from_ms":0,"to_ms":9007199254740991}}"#,
            "sessions",
        ),
        (
            r#"{"request":{"type":"update_session_task","id":"session-1","task":"altro"}}"#,
            "session",
        ),
        (
            r#"{"request":{"type":"get_stats"},"tz_offset_min":60}"#,
            "stats",
        ),
        (
            r#"{"request":{"type":"get_day","date":"2026-12-09"},"tz_offset_min":60}"#,
            "day",
        ),
        (r#"{"request":{"type":"recent_tasks","limit":5}}"#, "tasks"),
        (
            r#"{"request":{"type":"export","include_settings":true}}"#,
            "export",
        ),
        (
            r#"{"request":{"type":"preview_import","data":"{}"}}"#,
            "import_report",
        ),
        (
            r#"{"request":{"type":"import","data":"nope"}}"#,
            "import_report",
        ),
        (
            r#"{"request":{"type":"delete_session","id":"session-1"}}"#,
            "ok",
        ),
        (
            r#"{"request":{"type":"delete_session","id":"session-1"}}"#,
            "error",
        ),
        (r#"{"request":{"type":"clear_history"}}"#, "ok"),
    ];
    for (envelope, expected) in cases {
        let out = json_call(&mut engine, envelope, later, "y");
        assert_eq!(out["response"]["type"], expected, "{envelope} -> {out}");
    }

    // Settings sent partially take defaults for the rest (and came back clamped/complete).
    assert_eq!(engine.settings().focus_min, 50);
    assert_eq!(engine.settings().short_break_min, 5);
}

#[test]
fn handle_json_never_panics_on_bad_input() {
    let mut engine = Engine::new(MemoryStore::new(), "dev").unwrap();
    let now = local(TODAY, 9, 0);
    let before = serde_json::to_string(engine.store()).unwrap();

    for bad in [
        "",
        " ",
        "{",
        "null",
        "[]",
        "42",
        "\"start\"",
        "{}",
        r#"{"request":null}"#,
        r#"{"request":{}}"#,
        r#"{"request":{"type":"nope"}}"#,
        r#"{"request":{"type":"timer"}}"#,
        r#"{"request":{"type":"timer","command":{"type":"dance"}}}"#,
        r#"{"request":{"type":"timer","command":{"type":"select_phase","phase":"nap"}}}"#,
        r#"{"request":{"type":"timer","command":{"type":"set_task","task":7}}}"#,
        r#"{"request":{"type":"set_goal","date":"2026-12-09","target":-1}}"#,
        r#"{"request":{"type":"set_settings","settings":{"focus_min":-5}}}"#,
        r#"{"request":{"type":"list_sessions","from_ms":"a","to_ms":1}}"#,
        r#"{"request":{"type":"get_snapshot"},"tz_offset_min":"rome"}"#,
        r#"{"request":{"type":"get_snapshot"},"tz_offset_min":99999999999999}"#,
        "{\"request\":{\"type\":\"get_snapshot\"}}trailing",
        "\u{0}\u{1}\u{2}",
    ] {
        let out = json_call(&mut engine, bad, now, "id");
        assert_eq!(out["response"]["type"], "error", "{bad:?}");
        assert!(!out["response"]["message"].as_str().unwrap().is_empty());
        assert_eq!(out["events"].as_array().unwrap().len(), 0, "{bad:?}");
    }
    assert_eq!(
        serde_json::to_string(engine.store()).unwrap(),
        before,
        "bad requests write nothing"
    );

    // Valid envelopes chopped at every length, and with every byte flipped in turn: the
    // answer is always well-formed, whatever it is.
    let envelopes = [
        r#"{"request":{"type":"timer","command":{"type":"start"}},"tz_offset_min":60}"#,
        r#"{"request":{"type":"set_settings","settings":{"focus_min":50,"cycles_before_long":2}},"tz_offset_min":-300}"#,
        r#"{"request":{"type":"import","data":"{\"format\":\"pomodoro-paws\",\"version\":1}"},"tz_offset_min":0}"#,
        r#"{"request":{"type":"set_goal","date":"2026-12-09","target":4},"tz_offset_min":840}"#,
    ];
    for envelope in envelopes {
        for cut in 0..envelope.len() {
            json_call(&mut engine, &envelope[..cut], now, "id");
        }
        for position in 0..envelope.len() {
            let mut bytes = envelope.as_bytes().to_vec();
            bytes[position] = b"x9\"{}[]:,- "[position % 11];
            json_call(&mut engine, &String::from_utf8(bytes).unwrap(), now, "id");
        }
    }
}

#[test]
fn extreme_clocks_and_offsets_never_panic() {
    let requests = || {
        vec![
            Request::GetSnapshot,
            Request::Timer {
                command: TimerCommand::Start,
            },
            Request::Timer {
                command: TimerCommand::Tick,
            },
            Request::Timer {
                command: TimerCommand::Pause,
            },
            Request::Timer {
                command: TimerCommand::Resume,
            },
            Request::Timer {
                command: TimerCommand::Skip,
            },
            Request::Timer {
                command: TimerCommand::Start,
            },
            Request::Timer {
                command: TimerCommand::Reset,
            },
            Request::Timer {
                command: TimerCommand::SelectPhase {
                    phase: Phase::LongBreak,
                },
            },
            Request::SetSettings {
                settings: Settings {
                    focus_min: u32::MAX,
                    auto_start_breaks: true,
                    auto_start_focus: true,
                    ..Settings::default()
                },
            },
            Request::SetGoal {
                date: TODAY.into(),
                target: Some(u32::MAX),
            },
            Request::ListSessions {
                from_ms: i64::MAX,
                to_ms: i64::MIN,
            },
            Request::ListSessions {
                from_ms: i64::MIN,
                to_ms: i64::MAX,
            },
            Request::GetStats,
            Request::GetDay {
                date: "0000-01-01".into(),
            },
            Request::GetDay {
                date: "9999-12-31".into(),
            },
            Request::RecentTasks { limit: u32::MAX },
            Request::RecentTasks { limit: 0 },
            Request::Export {
                include_settings: true,
            },
            Request::ClearHistory,
        ]
    };
    let clocks = [
        i64::MIN,
        i64::MIN + 1,
        -1,
        0,
        1,
        local(TODAY, 9, 0),
        i64::MAX - 1,
        i64::MAX,
    ];
    let offsets = [i32::MIN, -720, 0, 840, i32::MAX];

    let mut engine = Engine::new(MemoryStore::new(), "dev").unwrap();
    let mut n = 0u32;
    // Clocks that jump wildly back and forth between calls.
    for round in 0..3 {
        for (i, request) in requests().into_iter().enumerate() {
            let now = clocks[(i * 3 + round) % clocks.len()];
            let tz_offset_min = offsets[(i + round) % offsets.len()];
            n += 1;
            let outcome = engine.handle(
                request,
                &Ctx {
                    now_ms: now,
                    tz_offset_min,
                    new_id: format!("n{n}"),
                },
            );
            // Whatever happened, it can be sent to the UI.
            let json = serde_json::to_string(&outcome).unwrap();
            serde_json::from_str::<Outcome>(&json).unwrap();
        }
    }
    // Recorded sessions, if any, are always well-formed, and can be exported and re-imported.
    for session in engine.store().all_sessions(true).unwrap() {
        assert!(session.ended_at_ms >= session.started_at_ms);
        assert!(session.actual_ms >= 0 && session.actual_ms <= session.planned_ms);
        assert!(session.tz_offset_min.abs() <= 24 * 60);
    }
}

// ---------------------------------------------------------------------------
// A new local day starts a new cycle
// ---------------------------------------------------------------------------

#[test]
fn a_new_day_starts_a_new_cycle() {
    let mut host = Host::new();
    host.now = local(TODAY, 22, 0);
    host.pomodoro("tesi");
    host.pomodoro("tesi");
    let evening = host.snapshot();
    assert_eq!(evening.today.pomodoros, 2);
    assert_eq!(
        (
            evening.timer.phase,
            evening.timer.status,
            evening.timer.cycle_index
        ),
        (Phase::Focus, TimerStatus::Idle, 2)
    );

    host.now = local("2026-12-10", 8, 0);
    let morning = host.call(Request::GetSnapshot);
    assert_eq!(
        kinds(&morning),
        ["timer"],
        "every window is told, once, through the event"
    );
    let Response::Snapshot { snapshot } = &morning.response else {
        panic!("expected a snapshot");
    };
    let timer = &snapshot.timer;
    assert_eq!(
        (timer.phase, timer.status, timer.cycle_index),
        (Phase::Focus, TimerStatus::Idle, 0)
    );
    assert_eq!(timer.task, "tesi", "the task is kept");
    assert_eq!(timer.remaining_ms, 25 * MIN);
    assert_eq!(snapshot.today.pomodoros, 0);
    match &morning.events[0] {
        Event::TimerChanged { timer: sent } => assert_eq!(sent, timer),
        other => panic!("expected a timer change, got {other:?}"),
    }

    // Once is enough, and it was written: a restart finds the same.
    assert!(host.call(Request::GetSnapshot).events.is_empty());
    let mut reopened = host.restart();
    let again = reopened.snapshot();
    assert_eq!(again.timer, *timer);
}

#[test]
fn the_break_proposed_the_evening_before_is_not_there_in_the_morning() {
    let mut host = Host::new();
    host.set_settings(Settings {
        cycles_before_long: 2,
        ..Settings::default()
    });
    host.now = local(TODAY, 22, 0);
    host.run_phase();
    host.timer(TimerCommand::Skip);
    host.run_phase();
    let evening = host.snapshot().timer;
    assert_eq!(
        (evening.phase, evening.cycle_index),
        (Phase::LongBreak, 2),
        "a long break is waiting"
    );

    // The first command of the day acts on a fresh timer: here a start.
    host.now = local("2026-12-10", 8, 0);
    let started = host.timer(TimerCommand::Start);
    assert_eq!(kinds(&started), ["timer", "timer"]);
    let state = timer_of(&started);
    assert_eq!(
        (state.phase, state.status, state.cycle_index),
        (Phase::Focus, TimerStatus::Running, 0)
    );
    assert_eq!(state.duration_ms, 25 * MIN);
}

#[test]
fn a_session_in_progress_crosses_midnight_untouched() {
    let mut host = Host::new();
    host.now = local(TODAY, 23, 50);
    host.timer(TimerCommand::Start);
    host.advance(5 * MIN);
    let paused = host.state_after(TimerCommand::Pause);
    host.now = local("2026-12-10", 9, 0);
    assert_eq!(host.snapshot().timer, paused);
    let resumed = host.state_after(TimerCommand::Resume);
    assert_eq!(resumed.status, TimerStatus::Running);
    assert_eq!(resumed.session_id, paused.session_id);
    assert_eq!(resumed.remaining_ms, paused.remaining_ms);
}

#[test]
fn a_session_paused_overnight_and_ended_in_the_morning_starts_the_new_day() {
    for command in [TimerCommand::Reset, TimerCommand::Skip] {
        let mut host = Host::new();
        host.now = local(TODAY, 21, 0);
        host.pomodoro("tesi");
        host.pomodoro("tesi");
        host.now = local(TODAY, 23, 40);
        host.timer(TimerCommand::Start);
        host.now = local(TODAY, 23, 55);
        host.timer(TimerCommand::Pause);
        let before = host.rows().len();

        // Still the same session at 08:00: nothing moves until it is ended.
        host.now = local("2026-12-10", 8, 0);
        let paused = host.snapshot().timer;
        assert_eq!(
            (paused.status, paused.cycle_index),
            (TimerStatus::Paused, 2)
        );

        let ended = host.timer(command.clone());
        let timer = timer_of(&ended);
        assert_eq!(
            (timer.phase, timer.status, timer.cycle_index),
            (Phase::Focus, TimerStatus::Idle, 0),
            "{command:?}"
        );
        assert_eq!(timer.task, "tesi", "{command:?}");
        assert_eq!(timer.remaining_ms, 25 * MIN, "{command:?}");
        assert_eq!(
            host.rows().len(),
            before + 1,
            "{command:?}: the interrupted session stays"
        );
        assert_eq!(
            kinds(&ended),
            ["timer", "data"],
            "{command:?}: one change for every window, and the session in the history"
        );

        // Hours later nothing else rolls: it is the new day's timer.
        host.now = local("2026-12-10", 10, 0);
        assert!(host.call(Request::GetSnapshot).events.is_empty());
        assert_eq!(host.snapshot().timer, timer);
    }
}

#[test]
fn a_timer_stored_by_an_older_build_is_never_rolled_over() {
    let mut store = MemoryStore::new();
    store
        .kv_set(keys::TIMER, r#"{"phase":"short_break","status":"idle","ends_at_ms":null,"remaining_ms":300000,"duration_ms":300000,"cycle_index":2,"task":"","session_id":null,"started_at_ms":null}"#)
        .unwrap();
    let mut host = Host::over(store, local(TODAY, 22, 0));
    host.now = local("2026-12-12", 8, 0);
    let timer = host.snapshot().timer;
    assert_eq!(
        (timer.phase, timer.cycle_index),
        (Phase::ShortBreak, 2),
        "unknown last use: nothing is guessed"
    );
    // The first real activity stamps it; from then on days count.
    host.timer(TimerCommand::Start);
    host.timer(TimerCommand::Pause);
    host.timer(TimerCommand::Reset);
    host.now = local("2026-12-13", 8, 0);
    let timer = host.snapshot().timer;
    assert_eq!((timer.phase, timer.cycle_index), (Phase::Focus, 0));
}
