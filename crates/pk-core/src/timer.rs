//! The timer state machine. Pure: it never touches the store or the clock; the engine
//! passes `now_ms` in and persists whatever comes out.
//!
//! Remaining time is never accumulated: while running it is always `ends_at_ms - now`.

use serde::{Deserialize, Serialize};

use crate::model::{
    Phase, Session, Settings, TimerState, TimerStatus, MAX_CYCLES, MAX_MINUTES, MAX_TASK_CHARS,
    MIN_CYCLES, MIN_MINUTES,
};
use crate::time::{local_day, timestamp_in_range, MAX_TZ_OFFSET_MIN, MS_PER_MINUTE};

/// An interrupted session shorter than this is treated as an accidental start and not recorded.
pub const MIN_RECORDED_MS: i64 = 5_000;

/// How late a completion may be noticed and still start the next phase on its own. Past
/// this the user was not there (machine asleep, app closed): the next phase is only proposed.
///
/// Browsers let the timers of a hidden tab fire as rarely as once a minute, so a user who
/// is working in another tab can be noticed up to a minute late; two minutes leave room
/// for that and are still far from "came back hours later".
pub const AUTO_START_GRACE_MS: i64 = 120_000;

/// Planned length of `phase` under `settings`.
pub fn phase_duration_ms(settings: &Settings, phase: Phase) -> i64 {
    let minutes = match phase {
        Phase::Focus => settings.focus_min,
        Phase::ShortBreak => settings.short_break_min,
        Phase::LongBreak => settings.long_break_min,
    };
    i64::from(minutes.clamp(MIN_MINUTES, MAX_MINUTES)) * MS_PER_MINUTE
}

/// Settings with every number forced into its allowed range.
pub fn clamp_settings(mut settings: Settings) -> Settings {
    settings.focus_min = settings.focus_min.clamp(MIN_MINUTES, MAX_MINUTES);
    settings.short_break_min = settings.short_break_min.clamp(MIN_MINUTES, MAX_MINUTES);
    settings.long_break_min = settings.long_break_min.clamp(MIN_MINUTES, MAX_MINUTES);
    settings.cycles_before_long = settings.cycles_before_long.clamp(MIN_CYCLES, MAX_CYCLES);
    settings
}

/// Characters that render as nothing, or that change how the text around them is drawn:
/// zero-width space, word joiner, BOM, and the bidirectional embedding/override/isolate
/// controls. Joiners (U+200C, U+200D), variation selectors and the plain direction marks
/// stay: emoji sequences and several scripts need them.
fn is_invisible(c: char) -> bool {
    matches!(c, '\u{200B}' | '\u{2060}' | '\u{FEFF}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}

/// Trims, collapses every run of whitespace (newlines included) to one space and keeps at
/// most [`MAX_TASK_CHARS`] characters. Control characters count as whitespace and invisible
/// ones are dropped, so a task nobody can see is no task and two tasks that look the same
/// are the same.
pub fn normalize_task(task: &str) -> String {
    let cleaned: String = task
        .chars()
        .filter(|c| !is_invisible(*c))
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let mut out = String::new();
    let mut chars = 0;
    for word in cleaned.split_whitespace() {
        if chars > 0 {
            if chars + 1 >= MAX_TASK_CHARS {
                break;
            }
            out.push(' ');
            chars += 1;
        }
        for c in word.chars() {
            if chars >= MAX_TASK_CHARS {
                return out;
            }
            out.push(c);
            chars += 1;
        }
    }
    out
}

/// A session that just ended, before the engine stamps it with device and write time.
#[derive(Debug, Clone, PartialEq)]
pub struct Ended {
    pub session_id: String,
    pub phase: Phase,
    pub task: String,
    pub planned_ms: i64,
    pub actual_ms: i64,
    pub started_at_ms: i64,
    pub ended_at_ms: i64,
    pub completed: bool,
    pub tz_offset_min: i32,
}

impl Ended {
    pub fn into_session(self, device_id: &str, now_ms: i64) -> Session {
        Session {
            id: self.session_id,
            phase: self.phase,
            task: self.task,
            planned_ms: self.planned_ms,
            actual_ms: self.actual_ms,
            started_at_ms: self.started_at_ms,
            ended_at_ms: self.ended_at_ms,
            completed: self.completed,
            tz_offset_min: self.tz_offset_min,
            updated_at_ms: now_ms,
            deleted: false,
            device_id: device_id.to_string(),
        }
    }
}

/// Result of a countdown reaching zero.
#[derive(Debug, Clone, PartialEq)]
pub struct Completion {
    pub ended: Ended,
    pub next_phase: Phase,
    pub auto_started: bool,
}

/// The public [`TimerState`] plus what the engine must remember but the UI does not need.
/// This is the value persisted under `keys::TIMER`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Timer {
    #[serde(flatten)]
    pub state: TimerState,
    /// Local offset (minutes east of UTC) when the session in progress started.
    #[serde(default)]
    pub start_tz_offset_min: i32,
    /// When the timer last did something the user did or waited for (a start, a pause, a
    /// skip, a phase that ran out…), and the local offset then. `None` when unknown: a timer
    /// stored by an older build, which [`Timer::roll_day`] therefore never touches until the
    /// next activity stamps it.
    #[serde(default)]
    pub last_active_ms: Option<i64>,
    #[serde(default)]
    pub last_active_tz_offset_min: i32,
}

impl Timer {
    /// Idle on focus, at the start of a cycle.
    pub fn new(settings: &Settings) -> Self {
        Self {
            state: idle_state(settings, Phase::Focus, 0, String::new()),
            start_tz_offset_min: 0,
            last_active_ms: None,
            last_active_tz_offset_min: 0,
        }
    }

    /// Rebuilds a timer from its stored JSON. Anything unreadable or inconsistent falls back
    /// to a fresh timer instead of failing.
    pub fn restore(json: &str, settings: &Settings) -> Self {
        let Ok(mut timer) = serde_json::from_str::<Timer>(json) else {
            return Self::new(settings);
        };
        timer.start_tz_offset_min = timer
            .start_tz_offset_min
            .clamp(-MAX_TZ_OFFSET_MIN, MAX_TZ_OFFSET_MIN);
        timer.last_active_tz_offset_min = timer
            .last_active_tz_offset_min
            .clamp(-MAX_TZ_OFFSET_MIN, MAX_TZ_OFFSET_MIN);
        // A moment outside the calendar cannot be placed on a day: as good as unknown.
        timer.last_active_ms = timer.last_active_ms.filter(|ms| timestamp_in_range(*ms));
        let state = &mut timer.state;
        state.task = normalize_task(&state.task);
        let in_progress_ok = state.session_id.as_deref().is_some_and(|id| !id.is_empty())
            && state.started_at_ms.is_some()
            && state.duration_ms > 0;
        match state.status {
            TimerStatus::Idle => {
                let task = std::mem::take(&mut state.task);
                // A count left past the limit (an older build never reset it) would make
                // every focus end on a long break.
                let cycle_index = cycle_within(settings, state.phase, state.cycle_index);
                *state = idle_state(settings, state.phase, cycle_index, task);
                timer.start_tz_offset_min = 0;
            }
            TimerStatus::Running => {
                if !in_progress_ok || state.ends_at_ms.is_none() {
                    return Self::new(settings);
                }
                state.remaining_ms = state.remaining_ms.clamp(0, state.duration_ms);
            }
            TimerStatus::Paused => {
                if !in_progress_ok {
                    return Self::new(settings);
                }
                state.ends_at_ms = None;
                state.remaining_ms = state.remaining_ms.clamp(0, state.duration_ms);
            }
        }
        timer
    }

    /// Notes that the user (or the countdown) did something at `now_ms`.
    pub fn touch(&mut self, now_ms: i64, tz_offset_min: i32) {
        self.last_active_ms = Some(now_ms);
        self.last_active_tz_offset_min = tz_offset_min;
    }

    /// A new local day starts a new cycle: the count of focus sessions, and a break that the
    /// evening before had left proposed, mean nothing to someone coming back in the morning.
    /// `true` if it changed anything.
    ///
    /// Only an idle timer is touched: a running or paused session belongs to whoever is in
    /// the middle of it, midnight or not. The task text stays. The day of the last activity
    /// is read with the offset it was stamped with, `now_ms` with `tz_offset_min`; a timer
    /// with no stamp, or one whose last activity lies in the future (clock set back), is left
    /// alone.
    pub fn roll_day(&mut self, settings: &Settings, now_ms: i64, tz_offset_min: i32) -> bool {
        if self.in_progress() || !timestamp_in_range(now_ms) {
            return false;
        }
        let Some(last_ms) = self.last_active_ms else {
            return false;
        };
        let last_day = local_day(last_ms, self.last_active_tz_offset_min);
        if last_day >= local_day(now_ms, tz_offset_min) {
            return false;
        }
        if self.state.cycle_index == 0 && self.state.phase == Phase::Focus {
            return false;
        }
        let task = std::mem::take(&mut self.state.task);
        self.state = idle_state(settings, Phase::Focus, 0, task);
        self.touch(now_ms, tz_offset_min);
        true
    }

    fn in_progress(&self) -> bool {
        self.state.status != TimerStatus::Idle
    }

    /// Time left at `now_ms`, never negative and never more than the phase length.
    pub fn remaining_at(&self, now_ms: i64) -> i64 {
        let state = &self.state;
        let remaining = match (state.status, state.ends_at_ms) {
            (TimerStatus::Running, Some(ends_at)) => ends_at.saturating_sub(now_ms),
            _ => state.remaining_ms,
        };
        remaining.clamp(0, state.duration_ms.max(0))
    }

    /// `true` when a running countdown has reached zero and [`Timer::tick`] would complete it.
    pub fn is_due(&self, now_ms: i64) -> bool {
        self.state.status == TimerStatus::Running
            && self
                .state
                .ends_at_ms
                .is_some_and(|ends_at| now_ms >= ends_at)
    }

    /// Gives a running countdown a new end when the clock was set back under it; `true` if it
    /// did. Does nothing in any other case.
    ///
    /// A countdown can never end further away than its whole phase. When it does, the system
    /// clock went backwards, and waiting for it to catch up could stall the session for
    /// hours. The countdown restarts from what was left at the last start or resume (the last
    /// moment the remaining time is known for sure), so it is never shortened; the start is
    /// moved with it so that the recorded session still ends after it starts. A step back
    /// smaller than the time already elapsed cannot be told from normal running and only
    /// makes the phase that much longer.
    pub fn reanchor(&mut self, now_ms: i64) -> bool {
        let state = &mut self.state;
        let (TimerStatus::Running, Some(ends_at)) = (state.status, state.ends_at_ms) else {
            return false;
        };
        let duration = state.duration_ms.max(0);
        // A `now` outside the calendar is a broken host, not a corrected clock.
        if !timestamp_in_range(now_ms) || ends_at.saturating_sub(now_ms) <= duration {
            return false;
        }
        let left = state.remaining_ms.clamp(0, duration);
        state.ends_at_ms = Some(now_ms.saturating_add(left));
        let begun = now_ms.saturating_sub(duration - left);
        state.started_at_ms = state.started_at_ms.map(|started| started.min(begun));
        true
    }

    /// Completes the phase if its countdown has reached zero; otherwise does nothing.
    ///
    /// The finished session ends at `ends_at_ms`, not at `now_ms`: waking up hours late must
    /// not stretch it. `new_id` is used only if the next phase starts on its own, which
    /// happens only when the setting asks for it and the completion is noticed within
    /// [`AUTO_START_GRACE_MS`].
    pub fn tick(
        &mut self,
        settings: &Settings,
        now_ms: i64,
        tz_offset_min: i32,
        new_id: &str,
    ) -> Option<Completion> {
        if !self.is_due(now_ms) {
            return None;
        }
        let ends_at = self.state.ends_at_ms?;
        let duration = self.state.duration_ms;
        let phase = self.state.phase;
        let ended = self.ended(duration, ends_at, true)?;

        let mut cycle_index = self.state.cycle_index;
        let next_phase = match phase {
            Phase::Focus => {
                cycle_index = cycle_index.saturating_add(1);
                break_after(settings, cycle_index)
            }
            Phase::ShortBreak => Phase::Focus,
            Phase::LongBreak => {
                cycle_index = 0;
                Phase::Focus
            }
        };
        // Auto-start chains phases while the user is working. A completion noticed long
        // after the fact means nobody was there: the next phase waits to be started.
        let fresh = now_ms.saturating_sub(ends_at) <= AUTO_START_GRACE_MS;
        let auto_started = fresh
            && match next_phase {
                Phase::Focus => settings.auto_start_focus,
                Phase::ShortBreak | Phase::LongBreak => settings.auto_start_breaks,
            };

        let task = std::mem::take(&mut self.state.task);
        self.state = idle_state(settings, next_phase, cycle_index, task);
        self.start_tz_offset_min = 0;
        // The phase ended when it ended, not when someone noticed: a completion found the
        // next morning still belongs to the evening before.
        self.touch(ends_at, tz_offset_min);
        if auto_started {
            self.start(now_ms, tz_offset_min, new_id);
            self.touch(now_ms, tz_offset_min);
        }
        Some(Completion {
            ended,
            next_phase,
            auto_started,
        })
    }

    /// Idle → running. No-op in any other state.
    pub fn start(&mut self, now_ms: i64, tz_offset_min: i32, new_id: &str) {
        if self.state.status != TimerStatus::Idle {
            return;
        }
        let state = &mut self.state;
        state.status = TimerStatus::Running;
        state.session_id = Some(new_id.to_string());
        state.started_at_ms = Some(now_ms);
        state.ends_at_ms = Some(now_ms.saturating_add(state.remaining_ms));
        self.start_tz_offset_min = tz_offset_min;
    }

    /// Running → paused, keeping exactly what was left. No-op in any other state.
    pub fn pause(&mut self, now_ms: i64) {
        if self.state.status != TimerStatus::Running {
            return;
        }
        let remaining = self.remaining_at(now_ms);
        let state = &mut self.state;
        state.status = TimerStatus::Paused;
        state.remaining_ms = remaining;
        state.ends_at_ms = None;
    }

    /// Paused → running. No-op in any other state.
    pub fn resume(&mut self, now_ms: i64) {
        if self.state.status != TimerStatus::Paused {
            return;
        }
        let state = &mut self.state;
        state.status = TimerStatus::Running;
        state.ends_at_ms = Some(now_ms.saturating_add(state.remaining_ms));
    }

    /// Back to idle on the same phase with the full duration. Returns the interrupted
    /// session, if one was in progress long enough to be worth recording.
    pub fn reset(&mut self, settings: &Settings, now_ms: i64) -> Option<Ended> {
        let ended = self.interrupted(now_ms);
        let task = std::mem::take(&mut self.state.task);
        self.state = idle_state(settings, self.state.phase, self.state.cycle_index, task);
        self.start_tz_offset_min = 0;
        ended
    }

    /// Leaves the current phase now. Focus → the break that would follow, without advancing
    /// the cycle; break → focus (leaving a long break restarts the cycle).
    pub fn skip(&mut self, settings: &Settings, now_ms: i64) -> Option<Ended> {
        let ended = self.interrupted(now_ms);
        let mut cycle_index = self.state.cycle_index;
        let next_phase = match self.state.phase {
            Phase::Focus => break_after(settings, cycle_index),
            Phase::ShortBreak => Phase::Focus,
            Phase::LongBreak => {
                cycle_index = 0;
                Phase::Focus
            }
        };
        let task = std::mem::take(&mut self.state.task);
        self.state = idle_state(settings, next_phase, cycle_index, task);
        self.start_tz_offset_min = 0;
        ended
    }

    pub fn set_task(&mut self, task: &str) {
        self.state.task = normalize_task(task);
    }

    /// Jumps to `phase` with its full duration. Only while idle; `false` otherwise.
    ///
    /// The cycle count is kept, except when a long break is due and the user picks another
    /// phase: turning the long break down starts a new cycle, exactly like skipping it.
    pub fn select_phase(&mut self, settings: &Settings, phase: Phase) -> bool {
        if self.in_progress() {
            return false;
        }
        let long_break_due = self.state.cycle_index >= settings.cycles_before_long;
        let cycle_index = if phase != Phase::LongBreak && long_break_due {
            0
        } else {
            self.state.cycle_index
        };
        let task = std::mem::take(&mut self.state.task);
        self.state = idle_state(settings, phase, cycle_index, task);
        true
    }

    /// An idle timer follows new settings at once; a session in progress keeps its length.
    /// If the cycle became shorter than the focus sessions already done, the focus in front
    /// of the user becomes the last of the cycle: one long break follows, then a new cycle.
    pub fn apply_settings(&mut self, settings: &Settings) {
        if self.in_progress() {
            return;
        }
        let duration = phase_duration_ms(settings, self.state.phase);
        self.state.duration_ms = duration;
        self.state.remaining_ms = duration;
        self.state.cycle_index = cycle_within(settings, self.state.phase, self.state.cycle_index);
    }

    /// The session in progress, interrupted at `now_ms`; `None` if idle or too short to record.
    fn interrupted(&self, now_ms: i64) -> Option<Ended> {
        if !self.in_progress() {
            return None;
        }
        let actual = self
            .state
            .duration_ms
            .saturating_sub(self.remaining_at(now_ms));
        if actual < MIN_RECORDED_MS {
            return None;
        }
        let started_at = self.state.started_at_ms?;
        // A clock set backwards must not produce a session that ends before it starts.
        self.ended(actual, now_ms.max(started_at), false)
    }

    fn ended(&self, actual_ms: i64, ended_at_ms: i64, completed: bool) -> Option<Ended> {
        let state = &self.state;
        let started_at_ms = state.started_at_ms?;
        Some(Ended {
            session_id: state.session_id.clone()?,
            phase: state.phase,
            // The task describes the work, so only focus sessions carry it.
            task: if state.phase == Phase::Focus {
                state.task.clone()
            } else {
                String::new()
            },
            planned_ms: state.duration_ms,
            actual_ms: actual_ms.clamp(0, state.duration_ms.max(0)),
            started_at_ms,
            ended_at_ms: ended_at_ms.max(started_at_ms),
            completed,
            tz_offset_min: self.start_tz_offset_min,
        })
    }
}

/// The break that follows a focus session once `cycle_index` focus sessions are done.
fn break_after(settings: &Settings, cycle_index: u32) -> Phase {
    if cycle_index >= settings.cycles_before_long {
        Phase::LongBreak
    } else {
        Phase::ShortBreak
    }
}

/// The cycle count an idle timer on `phase` may hold. Only a proposed long break sits at
/// the limit; anywhere else a count at or past it is pulled back to the last focus of the
/// cycle, so that exactly one long break follows.
fn cycle_within(settings: &Settings, phase: Phase, cycle_index: u32) -> u32 {
    if phase != Phase::LongBreak && cycle_index >= settings.cycles_before_long {
        settings.cycles_before_long.saturating_sub(1)
    } else {
        cycle_index
    }
}

fn idle_state(settings: &Settings, phase: Phase, cycle_index: u32, task: String) -> TimerState {
    let duration = phase_duration_ms(settings, phase);
    TimerState {
        phase,
        status: TimerStatus::Idle,
        ends_at_ms: None,
        remaining_ms: duration,
        duration_ms: duration,
        cycle_index,
        task,
        session_id: None,
        started_at_ms: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: i64 = MS_PER_MINUTE;

    fn settings() -> Settings {
        Settings::default()
    }

    #[test]
    fn new_timer_is_idle_focus_with_full_duration() {
        let timer = Timer::new(&settings());
        assert_eq!(timer.state.phase, Phase::Focus);
        assert_eq!(timer.state.status, TimerStatus::Idle);
        assert_eq!(timer.state.duration_ms, 25 * MIN);
        assert_eq!(timer.state.remaining_ms, 25 * MIN);
        assert_eq!(timer.state.ends_at_ms, None);
        assert_eq!(timer.state.session_id, None);
    }

    #[test]
    fn task_is_trimmed_and_capped() {
        assert_eq!(normalize_task(""), "");
        assert_eq!(normalize_task("   \n\t  "), "");
        assert_eq!(
            normalize_task("  scrivere   la\n\n tesi\t "),
            "scrivere la tesi"
        );
        // HTML is kept as plain text: escaping is the renderer's job, not a reason to alter it.
        assert_eq!(normalize_task(" <b>ciao</b> "), "<b>ciao</b>");

        let long = "a".repeat(500);
        assert_eq!(normalize_task(&long).chars().count(), MAX_TASK_CHARS);

        // The cap counts characters, not bytes, and never splits one.
        let accented = "è".repeat(300);
        let capped = normalize_task(&accented);
        assert_eq!(capped.chars().count(), MAX_TASK_CHARS);
        assert_eq!(capped.len(), MAX_TASK_CHARS * 2);
        let emoji = "🐱".repeat(200);
        assert_eq!(normalize_task(&emoji).chars().count(), MAX_TASK_CHARS);

        // Never ends with a dangling space when the cap falls between words.
        let words = "parola ".repeat(60);
        let capped = normalize_task(&words);
        assert!(capped.chars().count() <= MAX_TASK_CHARS);
        assert_eq!(capped, capped.trim());
        assert!(!capped.contains("  "));
        let edge = format!("{} b", "a".repeat(MAX_TASK_CHARS - 1));
        assert_eq!(normalize_task(&edge), "a".repeat(MAX_TASK_CHARS - 1));

        // Normalizing twice changes nothing.
        for sample in ["  x  y ", &long, &words, "uno\r\ndue"] {
            let once = normalize_task(sample);
            assert_eq!(normalize_task(&once), once);
        }

        let mut timer = Timer::new(&settings());
        timer.set_task(&format!("  {long}  "));
        assert_eq!(timer.state.task.chars().count(), MAX_TASK_CHARS);
    }

    #[test]
    fn settings_are_clamped() {
        let clamped = clamp_settings(Settings {
            focus_min: 0,
            short_break_min: 999,
            long_break_min: 181,
            cycles_before_long: 0,
            ..Settings::default()
        });
        assert_eq!(clamped.focus_min, MIN_MINUTES);
        assert_eq!(clamped.short_break_min, MAX_MINUTES);
        assert_eq!(clamped.long_break_min, MAX_MINUTES);
        assert_eq!(clamped.cycles_before_long, MIN_CYCLES);
        assert_eq!(
            clamp_settings(Settings {
                cycles_before_long: 99,
                ..settings()
            })
            .cycles_before_long,
            MAX_CYCLES
        );
        assert_eq!(clamp_settings(settings()), settings());
    }

    #[test]
    fn start_pause_resume_keep_the_end_timestamp_honest() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.start(1_000, 60, "a");
        assert_eq!(timer.state.status, TimerStatus::Running);
        assert_eq!(timer.state.ends_at_ms, Some(1_000 + 25 * MIN));
        assert_eq!(timer.state.started_at_ms, Some(1_000));
        assert_eq!(timer.start_tz_offset_min, 60);

        // Starting again changes nothing.
        let before = timer.clone();
        timer.start(5_000, 0, "b");
        assert_eq!(timer, before);

        timer.pause(61_000);
        assert_eq!(timer.state.status, TimerStatus::Paused);
        assert_eq!(timer.state.remaining_ms, 24 * MIN);
        assert_eq!(timer.state.ends_at_ms, None);
        let paused = timer.clone();
        timer.pause(99_000);
        assert_eq!(timer, paused, "pausing twice is a no-op");

        timer.resume(1_000_000);
        assert_eq!(timer.state.status, TimerStatus::Running);
        assert_eq!(timer.state.ends_at_ms, Some(1_000_000 + 24 * MIN));
        assert_eq!(timer.state.session_id.as_deref(), Some("a"));
        assert_eq!(timer.state.started_at_ms, Some(1_000));
        let running = timer.clone();
        timer.resume(2_000_000);
        assert_eq!(timer, running, "resuming while running is a no-op");
    }

    #[test]
    fn pause_resume_sequences_never_change_total_remaining() {
        // A cheap deterministic generator: the sum of running stretches must equal what
        // the countdown lost, whatever the pattern of pauses.
        let s = settings();
        let mut seed: u64 = 0x9E37_79B9_7F4A_7C15;
        let mut next = move |max: i64| -> i64 {
            seed = seed
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            ((seed >> 33) as i64) % max
        };
        for _ in 0..200 {
            let mut timer = Timer::new(&s);
            let mut now = next(1_000_000_000);
            let mut ran = 0;
            timer.start(now, 0, "x");
            for _ in 0..40 {
                let run = next(30_000);
                if ran + run >= timer.state.duration_ms {
                    break;
                }
                now += run;
                ran += run;
                timer.pause(now);
                assert_eq!(timer.state.remaining_ms, timer.state.duration_ms - ran);
                now += next(10_000_000);
                timer.resume(now);
                assert_eq!(timer.remaining_at(now), timer.state.duration_ms - ran);
            }
            let left = timer.state.duration_ms - ran;
            assert!(!timer.is_due(now + left - 1));
            assert!(timer.is_due(now + left));
        }
    }

    #[test]
    fn tick_before_the_end_does_nothing() {
        let s = settings();
        let mut timer = Timer::new(&s);
        assert_eq!(timer.tick(&s, 10, 0, "n"), None);
        timer.start(0, 0, "a");
        let before = timer.clone();
        assert_eq!(timer.tick(&s, 25 * MIN - 1, 0, "n"), None);
        assert_eq!(timer, before);
        timer.pause(1_000);
        assert_eq!(
            timer.tick(&s, 99 * MIN, 0, "n"),
            None,
            "a paused timer never completes"
        );
    }

    #[test]
    fn completion_uses_the_planned_end_and_the_start_offset() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.set_task("tesi");
        timer.start(1_000, 120, "a");
        let done = timer
            .tick(&s, 1_000 + 9 * 60 * MIN, -300, "n")
            .expect("overdue");
        assert_eq!(done.ended.session_id, "a");
        assert!(done.ended.completed);
        assert_eq!(done.ended.actual_ms, 25 * MIN);
        assert_eq!(done.ended.planned_ms, 25 * MIN);
        assert_eq!(done.ended.started_at_ms, 1_000);
        assert_eq!(done.ended.ended_at_ms, 1_000 + 25 * MIN);
        assert_eq!(done.ended.tz_offset_min, 120);
        assert_eq!(done.ended.task, "tesi");
        assert_eq!(done.next_phase, Phase::ShortBreak);
        assert!(!done.auto_started);
        assert_eq!(timer.state.status, TimerStatus::Idle);
        assert_eq!(timer.state.phase, Phase::ShortBreak);
        assert_eq!(timer.state.cycle_index, 1);
        assert_eq!(
            timer.state.task, "tesi",
            "the task stays until the user changes it"
        );
        assert_eq!(
            timer.tick(&s, i64::MAX, 0, "n"),
            None,
            "a phase completes only once"
        );
    }

    #[test]
    fn break_sessions_do_not_carry_the_task() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.set_task("tesi");
        assert!(timer.select_phase(&s, Phase::ShortBreak));
        timer.start(0, 0, "b");
        let done = timer.tick(&s, 5 * MIN, 0, "n").unwrap();
        assert_eq!(done.ended.phase, Phase::ShortBreak);
        assert_eq!(done.ended.task, "");
        assert_eq!(timer.state.task, "tesi");
    }

    #[test]
    fn skip_and_reset_record_only_real_work() {
        let s = settings();
        let mut timer = Timer::new(&s);
        assert_eq!(timer.reset(&s, 0), None, "nothing in progress");

        timer.start(0, 0, "a");
        assert_eq!(
            timer.reset(&s, MIN_RECORDED_MS - 1),
            None,
            "accidental start"
        );
        assert_eq!(timer.state.status, TimerStatus::Idle);

        timer.start(10_000, 30, "b");
        timer.pause(10_000 + 3 * MIN);
        let ended = timer
            .reset(&s, 10_000 + 50 * MIN)
            .expect("three minutes of work");
        assert_eq!(ended.session_id, "b");
        assert!(!ended.completed);
        assert_eq!(ended.actual_ms, 3 * MIN, "the pause is not work");
        assert_eq!(ended.ended_at_ms, 10_000 + 50 * MIN);
        assert_eq!(ended.tz_offset_min, 30);
        assert_eq!(timer.state.remaining_ms, 25 * MIN);
        assert_eq!(timer.state.phase, Phase::Focus);

        timer.start(0, 0, "c");
        let ended = timer
            .skip(&s, MIN_RECORDED_MS)
            .expect("exactly the threshold counts");
        assert_eq!(ended.actual_ms, MIN_RECORDED_MS);
        assert_eq!(timer.state.phase, Phase::ShortBreak);
        assert_eq!(
            timer.state.cycle_index, 0,
            "a skipped focus does not advance the cycle"
        );
    }

    #[test]
    fn skip_from_focus_goes_to_long_break_only_when_the_cycle_is_full() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.state.cycle_index = 4;
        timer.skip(&s, 0);
        assert_eq!(timer.state.phase, Phase::LongBreak);
        timer.skip(&s, 0);
        assert_eq!(timer.state.phase, Phase::Focus);
        assert_eq!(
            timer.state.cycle_index, 0,
            "leaving a long break restarts the cycle"
        );
    }

    #[test]
    fn select_phase_only_while_idle() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.state.cycle_index = 2;
        assert!(timer.select_phase(&s, Phase::LongBreak));
        assert_eq!(timer.state.duration_ms, 15 * MIN);
        assert_eq!(timer.state.cycle_index, 2);
        timer.start(0, 0, "a");
        assert!(!timer.select_phase(&s, Phase::Focus));
        timer.pause(10);
        assert!(!timer.select_phase(&s, Phase::Focus));
        assert_eq!(timer.state.phase, Phase::LongBreak);
    }

    #[test]
    fn restore_accepts_good_snapshots_and_repairs_bad_ones() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.set_task("x");
        timer.start(500, -60, "a");
        let json = serde_json::to_string(&timer).unwrap();
        assert_eq!(Timer::restore(&json, &s), timer);
        timer.pause(1_500);
        let json = serde_json::to_string(&timer).unwrap();
        assert_eq!(Timer::restore(&json, &s), timer);

        let fresh = Timer::new(&s);
        for bad in [
            "",
            "{",
            "null",
            "[]",
            r#"{"phase":"nap"}"#,
            // Running with no end, or with no session.
            r#"{"phase":"focus","status":"running","ends_at_ms":null,"remaining_ms":5,"duration_ms":10,"cycle_index":0,"task":"","session_id":"a","started_at_ms":1}"#,
            r#"{"phase":"focus","status":"running","ends_at_ms":9,"remaining_ms":5,"duration_ms":10,"cycle_index":0,"task":"","session_id":null,"started_at_ms":1}"#,
            r#"{"phase":"focus","status":"paused","ends_at_ms":null,"remaining_ms":5,"duration_ms":0,"cycle_index":0,"task":"","session_id":"a","started_at_ms":1}"#,
            r#"{"phase":"focus","status":"paused","ends_at_ms":null,"remaining_ms":5,"duration_ms":10,"cycle_index":0,"task":"","session_id":"","started_at_ms":1}"#,
        ] {
            assert_eq!(Timer::restore(bad, &s), fresh, "{bad}");
        }

        // An idle snapshot follows the current settings and drops leftovers.
        let stale = r#"{"phase":"short_break","status":"idle","ends_at_ms":77,"remaining_ms":1,"duration_ms":2,"cycle_index":3,"task":"  a   b ","session_id":"zzz","started_at_ms":5}"#;
        let restored = Timer::restore(stale, &s);
        assert_eq!(restored.state.phase, Phase::ShortBreak);
        assert_eq!(restored.state.remaining_ms, 5 * MIN);
        assert_eq!(restored.state.duration_ms, 5 * MIN);
        assert_eq!(restored.state.cycle_index, 3);
        assert_eq!(restored.state.task, "a b");
        assert_eq!(restored.state.ends_at_ms, None);
        assert_eq!(restored.state.session_id, None);

        // A paused snapshot with an impossible remaining time is pulled back in range.
        let odd = r#"{"phase":"focus","status":"paused","ends_at_ms":5,"remaining_ms":999999999,"duration_ms":60000,"cycle_index":0,"task":"","session_id":"a","started_at_ms":1}"#;
        let restored = Timer::restore(odd, &s);
        assert_eq!(restored.state.remaining_ms, 60_000);
        assert_eq!(restored.state.ends_at_ms, None);
    }

    #[test]
    fn extreme_clock_values_do_not_panic() {
        let s = settings();
        for now in [i64::MIN, -1, 0, i64::MAX - 1, i64::MAX] {
            let mut timer = Timer::new(&s);
            timer.start(now, i32::MAX, "a");
            timer.pause(now);
            timer.resume(now);
            let _ = timer.remaining_at(i64::MIN);
            let _ = timer.remaining_at(i64::MAX);
            let _ = timer.clone().tick(&s, i64::MAX, i32::MIN, "n");
            let _ = timer.clone().reset(&s, i64::MIN);
            let _ = timer.clone().skip(&s, i64::MAX);
        }
    }

    #[test]
    fn clock_going_backwards_never_inflates_remaining() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.start(1_000_000, 0, "a");
        timer.pause(0);
        assert_eq!(timer.state.remaining_ms, timer.state.duration_ms);
        let ended = {
            let mut t = Timer::new(&s);
            t.start(1_000_000, 0, "a");
            t.pause(1_000_000 + 10 * MIN);
            t.reset(&s, 5)
        }
        .unwrap();
        assert!(ended.ended_at_ms >= ended.started_at_ms);
    }

    #[test]
    fn a_clock_set_back_does_not_stall_the_countdown() {
        let s = settings();
        let t0 = 1_700_000_000_000;

        // Running for 5 minutes, then the clock goes back 3 hours: the end is now further
        // away than the whole phase, which no real countdown can be.
        let mut timer = Timer::new(&s);
        timer.start(t0, 60, "a");
        assert!(
            !timer.reanchor(t0 + 5 * MIN),
            "a clock that runs forward changes nothing"
        );
        let back = t0 + 5 * MIN - 180 * MIN;
        assert!(timer.reanchor(back));
        assert_eq!(timer.state.status, TimerStatus::Running);
        assert_eq!(
            timer.state.ends_at_ms,
            Some(back + 25 * MIN),
            "what was left at the last start"
        );
        assert_eq!(
            timer.remaining_at(back + MIN),
            24 * MIN,
            "and it counts down again"
        );
        assert!(!timer.reanchor(back + MIN), "once is enough");
        // The session it records fits the corrected clock: it never ends before it starts.
        let done = timer.tick(&s, back + 25 * MIN, 60, "n").unwrap();
        assert_eq!(
            (done.ended.started_at_ms, done.ended.ended_at_ms),
            (back, back + 25 * MIN)
        );
        assert_eq!(done.ended.actual_ms, 25 * MIN);

        // After a pause, what was left at the resume is what is given back: never more.
        let mut timer = Timer::new(&s);
        timer.start(t0, 0, "a");
        timer.pause(t0 + 10 * MIN);
        timer.resume(t0 + 20 * MIN);
        let back = t0 - 60 * MIN;
        assert!(timer.reanchor(back));
        assert_eq!(timer.state.ends_at_ms, Some(back + 15 * MIN));
        assert_eq!(timer.state.started_at_ms, Some(back - 10 * MIN));

        // A small step back that leaves the end within the phase cannot be told from normal
        // running and is left alone; so are a paused or idle timer and a clock that is no clock.
        let mut timer = Timer::new(&s);
        timer.start(t0, 0, "a");
        assert!(!timer.reanchor(t0 + 10 * MIN - 5 * MIN));
        assert!(!timer.reanchor(i64::MIN) && !timer.reanchor(-1));
        assert_eq!(timer.state.ends_at_ms, Some(t0 + 25 * MIN));
        timer.pause(t0 + MIN);
        assert!(!timer.reanchor(t0 - 180 * MIN));
        assert!(!Timer::new(&s).reanchor(t0 - 180 * MIN));
    }

    #[test]
    fn turning_down_a_due_long_break_starts_a_new_cycle() {
        let s = settings();
        for chosen in [Phase::Focus, Phase::ShortBreak] {
            let mut timer = Timer::new(&s);
            for n in 0..4 {
                timer.start(0, 0, "f");
                timer.tick(&s, 25 * MIN, 0, "n").unwrap();
                if n < 3 {
                    timer.skip(&s, 0);
                }
            }
            assert_eq!(
                (timer.state.phase, timer.state.cycle_index),
                (Phase::LongBreak, 4)
            );

            // The long break is proposed; the user picks another tab instead.
            assert!(timer.select_phase(&s, chosen));
            assert_eq!(timer.state.cycle_index, 0, "{chosen:?}: a new cycle starts");
            if chosen == Phase::ShortBreak {
                timer.skip(&s, 0);
            }
            timer.start(0, 0, "g");
            let done = timer.tick(&s, 25 * MIN, 0, "n").unwrap();
            assert_eq!(
                done.next_phase,
                Phase::ShortBreak,
                "{chosen:?}: not a long break after every focus"
            );
            assert_eq!(timer.state.cycle_index, 1);
        }

        // Looking at the long break tab and coming back mid-cycle changes nothing.
        let mut timer = Timer::new(&s);
        timer.state.cycle_index = 1;
        assert!(timer.select_phase(&s, Phase::LongBreak));
        assert!(timer.select_phase(&s, Phase::Focus));
        assert_eq!(timer.state.cycle_index, 1);
        // Choosing the long break when it is due keeps the count: finishing it resets it.
        timer.state.cycle_index = 4;
        assert!(timer.select_phase(&s, Phase::LongBreak));
        assert_eq!(timer.state.cycle_index, 4);
    }

    #[test]
    fn a_shorter_cycle_makes_the_focus_in_front_the_last_one() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.state.cycle_index = 3;
        let shorter = Settings {
            cycles_before_long: 2,
            ..settings()
        };
        timer.apply_settings(&shorter);
        assert_eq!(
            timer.state.cycle_index, 1,
            "inside the new cycle, one focus from its end"
        );
        timer.start(0, 0, "a");
        assert_eq!(
            timer.tick(&shorter, 25 * MIN, 0, "n").unwrap().next_phase,
            Phase::LongBreak
        );
        timer.skip(&shorter, 25 * MIN);
        assert_eq!(
            (timer.state.phase, timer.state.cycle_index),
            (Phase::Focus, 0)
        );
        timer.start(0, 0, "b");
        assert_eq!(
            timer.tick(&shorter, 25 * MIN, 0, "n").unwrap().next_phase,
            Phase::ShortBreak
        );

        // A proposed long break keeps its count, and so does a session in progress.
        let mut timer = Timer::new(&s);
        timer.state.cycle_index = 4;
        assert!(timer.select_phase(&s, Phase::LongBreak));
        timer.apply_settings(&shorter);
        assert_eq!(timer.state.cycle_index, 4);
        let mut timer = Timer::new(&s);
        timer.state.cycle_index = 3;
        timer.start(0, 0, "c");
        timer.apply_settings(&shorter);
        assert_eq!(timer.state.cycle_index, 3);
        // A longer cycle, or a count already inside the cycle, is left alone.
        let mut timer = Timer::new(&s);
        timer.state.cycle_index = 3;
        timer.apply_settings(&Settings {
            cycles_before_long: 6,
            ..settings()
        });
        assert_eq!(timer.state.cycle_index, 3);
    }

    #[test]
    fn restore_heals_a_cycle_count_past_the_limit() {
        let s = settings();
        // What an older build left behind after "Focus" was chosen over the long break.
        let stuck = r#"{"phase":"focus","status":"idle","ends_at_ms":null,"remaining_ms":1500000,"duration_ms":1500000,"cycle_index":7,"task":"","session_id":null,"started_at_ms":null}"#;
        let mut timer = Timer::restore(stuck, &s);
        assert_eq!(timer.state.cycle_index, 3);
        timer.start(0, 0, "a");
        assert_eq!(
            timer.tick(&s, 25 * MIN, 0, "n").unwrap().next_phase,
            Phase::LongBreak
        );
        timer.skip(&s, 25 * MIN);
        timer.start(0, 0, "b");
        assert_eq!(
            timer.tick(&s, 25 * MIN, 0, "n").unwrap().next_phase,
            Phase::ShortBreak
        );

        // A long break that was due stays due.
        let due = stuck
            .replace("\"focus\"", "\"long_break\"")
            .replace(":7,", ":4,");
        let timer = Timer::restore(&due, &s);
        assert_eq!(
            (timer.state.phase, timer.state.cycle_index),
            (Phase::LongBreak, 4)
        );
    }

    #[test]
    fn a_stale_completion_never_starts_the_next_phase() {
        let s = Settings {
            auto_start_breaks: true,
            auto_start_focus: true,
            ..settings()
        };

        // Fresh: the user is there, the break starts on its own. A hidden browser tab may
        // notice the end a whole minute late; that is still "there".
        for late in [0, 1_000, 61_000, AUTO_START_GRACE_MS] {
            let mut timer = Timer::new(&s);
            timer.start(0, 0, "a");
            let now = 25 * MIN + late;
            let done = timer.tick(&s, now, 0, "n").unwrap();
            assert!(done.auto_started, "{late} ms late");
            assert_eq!(timer.state.status, TimerStatus::Running);
            assert_eq!(timer.state.started_at_ms, Some(now));
        }

        // Stale: the machine slept or the app was closed; the next phase is only proposed.
        for late in [
            AUTO_START_GRACE_MS + 1,
            10 * MIN,
            8 * 60 * MIN,
            i64::MAX - 25 * MIN,
        ] {
            let mut timer = Timer::new(&s);
            timer.start(0, 0, "a");
            let done = timer.tick(&s, 25 * MIN + late, 0, "n").unwrap();
            assert!(!done.auto_started, "{late} ms late");
            assert_eq!(done.ended.ended_at_ms, 25 * MIN);
            assert_eq!(
                (timer.state.phase, timer.state.status),
                (Phase::ShortBreak, TimerStatus::Idle)
            );
            assert_eq!(timer.state.session_id, None);
        }

        // The same holds for a break that ran out unattended: no phantom pomodoro follows.
        let mut timer = Timer::new(&s);
        assert!(timer.select_phase(&s, Phase::ShortBreak));
        timer.start(0, 0, "b");
        let done = timer.tick(&s, 9 * 60 * MIN, 0, "n").unwrap();
        assert!(!done.auto_started);
        assert_eq!(
            (timer.state.phase, timer.state.status),
            (Phase::Focus, TimerStatus::Idle)
        );
    }

    #[test]
    fn task_drops_invisible_and_control_characters() {
        // A task made only of characters nobody can see is no task.
        for invisible in [
            "\u{200B}",
            "\u{FEFF}",
            "\u{2060}\u{200B}",
            " \u{202E}\u{202C} ",
            "\u{0}\u{7}",
            "\u{2066}\u{2069}",
        ] {
            assert_eq!(normalize_task(invisible), "", "{invisible:?}");
        }
        assert_eq!(normalize_task("\u{FEFF}x"), "x");
        assert_eq!(normalize_task("te\u{200B}si"), "tesi");
        assert_eq!(
            normalize_task("\u{202E}evil"),
            "evil",
            "no bidi override reaches the page"
        );
        assert_eq!(
            normalize_task("a\u{0}b\u{7}c"),
            "a b c",
            "control characters separate words"
        );
        assert_eq!(normalize_task("uno\u{1B}[31m due"), "uno [31m due");

        // What visible text needs is kept: joiners, variation selectors, accents, RTL marks.
        for kept in [
            "👩\u{200D}💻 x",
            "❤\u{FE0F}",
            "caffe\u{301}",
            "می\u{200C}خواهم",
            "a\u{200F}b",
        ] {
            assert_eq!(normalize_task(kept), kept, "{kept:?}");
        }
        // Still idempotent, still capped after cleaning.
        for sample in ["\u{200B} a \u{0} b \u{FEFF}", "\u{202E}x  y"] {
            let once = normalize_task(sample);
            assert_eq!(normalize_task(&once), once);
        }
        let padded = format!("{}{}", "\u{200B}".repeat(300), "a".repeat(MAX_TASK_CHARS));
        assert_eq!(normalize_task(&padded), "a".repeat(MAX_TASK_CHARS));
    }
    // --- the change of day -------------------------------------------------------------

    use crate::time::{day_start_ms, MS_PER_HOUR};

    const HOUR: i64 = MS_PER_HOUR;
    /// Midnight UTC that opens an arbitrary day; the next one is `DAY + 24 * HOUR`.
    fn day() -> i64 {
        day_start_ms(20_000, 0)
    }

    /// An idle timer on `phase` with `cycle_index` focus sessions done, last used at `at`.
    fn idle_since(phase: Phase, cycle_index: u32, at: i64, tz: i32) -> Timer {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.state = idle_state(&s, phase, cycle_index, "tesi".to_string());
        timer.touch(at, tz);
        timer
    }

    #[test]
    fn a_new_day_resets_the_cycle_of_an_idle_focus() {
        let s = settings();
        let mut timer = idle_since(Phase::Focus, 2, day() + 22 * HOUR, 0);
        assert!(timer.roll_day(&s, day() + 24 * HOUR + 8 * HOUR, 0));
        assert_eq!(
            (
                timer.state.phase,
                timer.state.status,
                timer.state.cycle_index
            ),
            (Phase::Focus, TimerStatus::Idle, 0)
        );
        assert_eq!(timer.state.task, "tesi", "the task stays");
        assert_eq!(timer.state.remaining_ms, 25 * MIN);
        assert_eq!(timer.last_active_ms, Some(day() + 32 * HOUR), "stamped");
        // Done once: asking again changes nothing.
        let rolled = timer.clone();
        assert!(!timer.roll_day(&s, day() + 33 * HOUR, 0));
        assert_eq!(timer, rolled);
    }

    #[test]
    fn a_new_day_drops_the_break_proposed_the_evening_before() {
        let s = settings();
        for (phase, cycle_index) in [(Phase::ShortBreak, 1), (Phase::LongBreak, 4)] {
            let mut timer = idle_since(phase, cycle_index, day() + 23 * HOUR, 0);
            assert!(timer.roll_day(&s, day() + 25 * HOUR, 0), "{phase:?}");
            assert_eq!(
                (
                    timer.state.phase,
                    timer.state.status,
                    timer.state.cycle_index
                ),
                (Phase::Focus, TimerStatus::Idle, 0),
                "{phase:?}"
            );
            assert_eq!(timer.state.duration_ms, 25 * MIN);
            assert_eq!(timer.state.remaining_ms, 25 * MIN);
            assert_eq!(timer.state.task, "tesi");
        }
        // The length is the configured one, whatever the break had.
        let long = Settings {
            focus_min: 50,
            ..settings()
        };
        let mut timer = idle_since(Phase::LongBreak, 4, day() + 23 * HOUR, 0);
        assert!(timer.roll_day(&long, day() + 25 * HOUR, 0));
        assert_eq!(timer.state.duration_ms, 50 * MIN);
    }

    #[test]
    fn the_same_day_changes_nothing() {
        let s = settings();
        for (phase, cycle_index) in [
            (Phase::Focus, 2),
            (Phase::ShortBreak, 1),
            (Phase::LongBreak, 4),
        ] {
            let mut timer = idle_since(phase, cycle_index, day() + HOUR, 0);
            let before = timer.clone();
            assert!(!timer.roll_day(&s, day() + 24 * HOUR - 1, 0));
            assert_eq!(timer, before);
        }
        // A fresh start of the day has nothing to reset either, and nothing is written.
        let mut fresh = idle_since(Phase::Focus, 0, day(), 0);
        let before = fresh.clone();
        assert!(!fresh.roll_day(&s, day() + 40 * HOUR, 0));
        assert_eq!(fresh, before);
    }

    #[test]
    fn a_running_or_paused_session_is_never_rolled_over() {
        let s = settings();
        let mut running = Timer::new(&s);
        running.state.cycle_index = 3;
        running.start(day() + 23 * HOUR + 50 * MIN, 0, "a");
        running.touch(day() + 23 * HOUR + 50 * MIN, 0);
        let before = running.clone();
        assert!(!running.roll_day(&s, day() + 24 * HOUR + 5 * MIN, 0));
        assert_eq!(running, before);

        let mut paused = running.clone();
        paused.pause(day() + 23 * HOUR + 55 * MIN);
        let before = paused.clone();
        assert!(!paused.roll_day(&s, day() + 48 * HOUR, 0));
        assert_eq!(paused, before);
        assert_eq!(paused.state.cycle_index, 3);
    }

    #[test]
    fn the_day_boundary_follows_the_local_offset() {
        let s = settings();
        // 23:30 UTC is already tomorrow at +01:00.
        let late = day() + 23 * HOUR + 30 * MIN;
        let mut east = idle_since(Phase::Focus, 2, day() + 12 * HOUR, 60);
        assert!(east.roll_day(&s, late, 60));
        let mut utc = idle_since(Phase::Focus, 2, day() + 12 * HOUR, 0);
        assert!(!utc.roll_day(&s, late, 0));
        // The stamp keeps its own offset: 00:30 at +01:00 is 23:30 UTC the day before.
        let mut stamped = idle_since(Phase::Focus, 2, day() + 23 * HOUR + 30 * MIN, 60);
        assert!(!stamped.roll_day(&s, day() + 24 * HOUR + 10 * MIN, 60));
        assert!(stamped.roll_day(&s, day() + 48 * HOUR - 40 * MIN, 60));
        // Travelling west does not move yesterday into today.
        let mut flown = idle_since(Phase::Focus, 2, day() + 22 * HOUR, 60);
        assert!(!flown.roll_day(&s, day() + 24 * HOUR + 2 * HOUR, -300));
    }

    #[test]
    fn a_clock_set_back_does_not_roll_the_day() {
        let s = settings();
        let mut timer = idle_since(Phase::Focus, 2, day() + 30 * HOUR, 0);
        assert!(!timer.roll_day(&s, day() + HOUR, 0));
        assert_eq!(timer.state.cycle_index, 2);
    }

    #[test]
    fn a_timer_without_a_stamp_is_never_rolled_over() {
        let s = settings();
        let legacy = r#"{"phase":"short_break","status":"idle","ends_at_ms":null,"remaining_ms":300000,"duration_ms":300000,"cycle_index":2,"task":"","session_id":null,"started_at_ms":null}"#;
        let mut timer = Timer::restore(legacy, &s);
        assert_eq!(timer.last_active_ms, None);
        assert_eq!(timer.state.cycle_index, 2);
        assert!(!timer.roll_day(&s, day() + 400 * HOUR, 0));
        assert_eq!(timer.state.phase, Phase::ShortBreak);
        // The next activity stamps it.
        timer.start(day() + 400 * HOUR, 0, "x");
        timer.touch(day() + 400 * HOUR, 0);
        assert_eq!(timer.last_active_ms, Some(day() + 400 * HOUR));
    }

    #[test]
    fn the_stamp_survives_the_store_and_a_wild_one_is_dropped() {
        let s = settings();
        let timer = idle_since(Phase::ShortBreak, 1, day() + 5 * HOUR, 120);
        let json = serde_json::to_string(&timer).unwrap();
        assert_eq!(Timer::restore(&json, &s), timer);

        let wild = json.replace(
            &format!("\"last_active_ms\":{}", day() + 5 * HOUR),
            "\"last_active_ms\":9223372036854775807",
        );
        assert_ne!(wild, json);
        assert_eq!(Timer::restore(&wild, &s).last_active_ms, None);
    }

    #[test]
    fn completing_a_phase_stamps_when_it_ended() {
        let s = settings();
        let mut timer = Timer::new(&s);
        timer.start(day() + 21 * HOUR, 0, "a");
        // Noticed the next morning: the activity was the evening before.
        timer
            .tick(&s, day() + 32 * HOUR, 0, "n")
            .expect("completes");
        assert_eq!(timer.last_active_ms, Some(day() + 21 * HOUR + 25 * MIN));
        assert!(timer.roll_day(&s, day() + 32 * HOUR, 0));
        assert_eq!(
            (timer.state.phase, timer.state.cycle_index),
            (Phase::Focus, 0)
        );

        // A phase that chains on its own is stamped at the start of the next one.
        let auto = Settings {
            auto_start_breaks: true,
            ..settings()
        };
        let mut timer = Timer::new(&auto);
        timer.start(day(), 0, "a");
        let done = timer.tick(&auto, day() + 25 * MIN, 0, "b").unwrap();
        assert!(done.auto_started);
        assert_eq!(timer.last_active_ms, Some(day() + 25 * MIN));
    }

    #[test]
    fn a_break_proposed_just_before_midnight_is_dropped_at_midnight() {
        // The day is the unit, not the time idle: the cycle belongs to the day it was played in.
        let s = settings();
        let mut timer = idle_since(Phase::ShortBreak, 1, day() + 23 * HOUR + 58 * MIN, 0);
        assert!(!timer.roll_day(&s, day() + 24 * HOUR - 1, 0));
        assert!(timer.roll_day(&s, day() + 24 * HOUR, 0));
        assert_eq!(
            (timer.state.phase, timer.state.cycle_index),
            (Phase::Focus, 0)
        );
    }
}
