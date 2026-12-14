//! The single entry point of the core: one [`Request`] in, one [`Outcome`] out.
//!
//! The engine owns the store and keeps settings, timer and prefs in memory, writing each
//! of them back on every change so that a restart resumes exactly where things were.
//!
//! Two rules hold for every call:
//! - it starts with an implicit `Tick` at `ctx.now_ms`, so a countdown that ran out while
//!   the app was closed or the machine asleep is completed before anything else happens,
//!   followed by the change of day: an idle timer left over from an earlier local day goes
//!   back to the start of a cycle (see [`Timer::roll_day`]);
//! - state changes only after the store accepted the write. If the store fails the call
//!   returns `Response::Error`, memory is left as it was, and the next call retries. Where
//!   one change takes two writes (settings and the timer that follows them) a failure of
//!   the second undoes the first, in memory and, as far as the store allows, on disk.
//!
//! What the user reads is always one of the sentences in `messages`. The words of the
//! store or of the parser never reach a response: they are kept in
//! [`Engine::last_error_detail`] for the host to log.

use serde_json::Value;

use crate::api::{Ctx, Envelope, Event, Outcome, Request, Response, TimerCommand};
use crate::messages as msg;
use crate::model::{
    keys, Goal, ImportReport, Session, Settings, Snapshot, TimerStatus, TodaySummary,
};
use crate::stats;
use crate::store::{Store, StoreError, StoreResult};
use crate::time::{day_key, local_day, parse_day_key, MAX_TZ_OFFSET_MIN, MS_PER_DAY};
use crate::timer::{clamp_settings, normalize_task, Timer};
use crate::transfer;

pub struct Engine<S: Store> {
    store: S,
    settings: Settings,
    timer: Timer,
    prefs: Value,
    device_id: String,
    /// See [`Engine::last_error_detail`].
    last_error_detail: Option<String>,
}

impl<S: Store> Engine<S> {
    /// Loads settings/timer from the store; creates the device id from `seed_device_id` if missing.
    ///
    /// A stored value that cannot be read (corrupt settings, timer or prefs) falls back to
    /// its default instead of failing: only a store that cannot be read at all is an error.
    pub fn new(mut store: S, seed_device_id: &str) -> StoreResult<Self> {
        let device_id = match store.kv_get(keys::DEVICE_ID)? {
            Some(id) if !id.trim().is_empty() => id,
            _ => {
                let seed = seed_device_id.trim();
                let id = if seed.is_empty() { "local" } else { seed }.to_string();
                store.kv_set(keys::DEVICE_ID, &id)?;
                id
            }
        };
        let settings = store
            .kv_get(keys::SETTINGS)?
            .and_then(|json| serde_json::from_str::<Settings>(&json).ok())
            .map(clamp_settings)
            .unwrap_or_default();
        let timer = match store.kv_get(keys::TIMER)? {
            Some(json) => Timer::restore(&json, &settings),
            None => Timer::new(&settings),
        };
        let prefs = store
            .kv_get(keys::PREFS)?
            .and_then(|json| serde_json::from_str::<Value>(&json).ok())
            .unwrap_or(Value::Null);
        scrub_tombstones(&mut store);
        Ok(Self {
            store,
            settings,
            timer,
            prefs,
            device_id,
            last_error_detail: None,
        })
    }

    pub fn handle(&mut self, request: Request, ctx: &Ctx) -> Outcome {
        // An absurd offset from the host must not scatter sessions across the calendar.
        let ctx = &Ctx {
            tz_offset_min: ctx
                .tz_offset_min
                .clamp(-MAX_TZ_OFFSET_MIN, MAX_TZ_OFFSET_MIN),
            ..ctx.clone()
        };
        self.last_error_detail = None;
        let mut events = Vec::new();
        let result = self
            .tick(ctx, &mut events)
            .and_then(|()| self.roll_day(ctx, &mut events))
            .and_then(|()| self.dispatch(request, ctx, &mut events));
        let response = result.unwrap_or_else(|error| {
            self.last_error_detail = Some(error.to_string());
            Response::Error {
                message: msg::STORAGE_FAILED.to_string(),
            }
        });
        Outcome { response, events }
    }

    /// `envelope_json` = serialized `Envelope`; returns serialized `Outcome`
    /// (a `Response::Error` outcome if the JSON is invalid).
    pub fn handle_json(&mut self, envelope_json: &str, now_ms: i64, new_id: &str) -> String {
        let outcome = match serde_json::from_str::<Envelope>(envelope_json) {
            Ok(envelope) => {
                let ctx = Ctx {
                    now_ms,
                    tz_offset_min: envelope.tz_offset_min,
                    new_id: new_id.to_string(),
                };
                self.handle(envelope.request, &ctx)
            }
            Err(error) => {
                self.last_error_detail = Some(error.to_string());
                Outcome {
                    response: Response::Error {
                        message: msg::INVALID_REQUEST.to_string(),
                    },
                    events: Vec::new(),
                }
            }
        };
        serde_json::to_string(&outcome).unwrap_or_else(|_| {
            format!(
                r#"{{"response":{{"type":"error","message":"{}"}},"events":[]}}"#,
                msg::INVALID_REQUEST
            )
        })
    }

    /// When the host must send `Tick` next (`ends_at_ms` while running).
    pub fn next_wake_ms(&self) -> Option<i64> {
        match self.timer.state.status {
            TimerStatus::Running => self.timer.state.ends_at_ms,
            TimerStatus::Idle | TimerStatus::Paused => None,
        }
    }

    pub fn store(&self) -> &S {
        &self.store
    }

    pub fn settings(&self) -> &Settings {
        &self.settings
    }

    /// The technical reason behind the last call, if it failed or was only partly done: the
    /// store's or the parser's own words (English, not for the user). Hosts write it to
    /// their log; the response carries only a sentence from `messages`. Cleared by every call.
    pub fn last_error_detail(&self) -> Option<&str> {
        self.last_error_detail.as_deref()
    }

    /// Completes the running phase if its countdown is over. Runs before every request.
    fn tick(&mut self, ctx: &Ctx, events: &mut Vec<Event>) -> StoreResult<()> {
        if !self.timer.is_due(ctx.now_ms) {
            // The opposite case: the clock was set back and the end is out of reach.
            let mut next = self.timer.clone();
            if next.reanchor(ctx.now_ms) && self.save_timer(next)? {
                events.push(Event::TimerChanged {
                    timer: self.timer.state.clone(),
                });
            }
            return Ok(());
        }
        let new_id = self.fresh_id(ctx)?;
        let mut next = self.timer.clone();
        let Some(completion) = next.tick(&self.settings, ctx.now_ms, ctx.tz_offset_min, &new_id)
        else {
            return Ok(());
        };
        let session = completion.ended.into_session(&self.device_id, ctx.now_ms);
        // Session first: if the timer write then fails, the retry rewrites the same row.
        self.store.upsert_session(&session)?;
        self.save_timer(next)?;
        events.push(Event::PhaseCompleted {
            phase: session.phase,
            session,
            next_phase: completion.next_phase,
            auto_started: completion.auto_started,
        });
        events.push(Event::TimerChanged {
            timer: self.timer.state.clone(),
        });
        events.push(Event::DataChanged);
        Ok(())
    }

    /// Starts a new cycle when the local day has changed since the timer was last used.
    /// Runs before every request, so a window that wakes up at midnight (or the next
    /// morning) and asks for the snapshot, or sends any command, finds the timer already new.
    fn roll_day(&mut self, ctx: &Ctx, events: &mut Vec<Event>) -> StoreResult<()> {
        let mut next = self.timer.clone();
        if next.roll_day(&self.settings, ctx.now_ms, ctx.tz_offset_min) && self.save_timer(next)? {
            events.push(Event::TimerChanged {
                timer: self.timer.state.clone(),
            });
        }
        Ok(())
    }

    fn dispatch(
        &mut self,
        request: Request,
        ctx: &Ctx,
        events: &mut Vec<Event>,
    ) -> StoreResult<Response> {
        let error = |message: &str| {
            Ok(Response::Error {
                message: message.to_string(),
            })
        };
        match request {
            Request::GetSnapshot => Ok(Response::Snapshot {
                snapshot: Snapshot {
                    timer: self.timer.state.clone(),
                    settings: self.settings.clone(),
                    prefs: self.prefs.clone(),
                    today: self.today(ctx)?,
                    now_ms: ctx.now_ms,
                    device_id: self.device_id.clone(),
                },
            }),
            Request::Timer { command } => self.timer_command(command, ctx, events),
            Request::SetSettings { settings } => {
                self.apply_settings(settings, events)?;
                Ok(Response::Settings {
                    settings: self.settings.clone(),
                })
            }
            Request::SetPrefs { prefs } => {
                self.apply_prefs(prefs, events)?;
                Ok(Response::Prefs {
                    prefs: self.prefs.clone(),
                })
            }
            Request::SetGoal { date, target } => {
                if parse_day_key(&date).is_none() {
                    return error(msg::INVALID_DATE);
                }
                let goal = Goal {
                    date,
                    target: transfer::clamp_goal_target(target),
                    updated_at_ms: ctx.now_ms,
                };
                self.store.upsert_goal(&goal)?;
                events.push(Event::DataChanged);
                Ok(Response::Goal { goal })
            }
            Request::ListSessions { from_ms, to_ms } => Ok(Response::Sessions {
                sessions: self.store.sessions_between(from_ms, to_ms, false)?,
            }),
            Request::UpdateSessionTask { id, task } => {
                let Some(mut session) = self.live_session(&id)? else {
                    return error(msg::UNKNOWN_SESSION);
                };
                session.task = normalize_task(&task);
                session.updated_at_ms = later(ctx.now_ms, session.updated_at_ms);
                self.store.upsert_session(&session)?;
                events.push(Event::DataChanged);
                Ok(Response::Session { session })
            }
            Request::DeleteSession { id } => {
                let Some(mut session) = self.live_session(&id)? else {
                    return error(msg::UNKNOWN_SESSION);
                };
                // Deleting erases what the session said. What stays is an anonymous marker
                // (id, phase, times) so that a later import or sync repeats the deletion.
                session.deleted = true;
                session.task.clear();
                session.updated_at_ms = later(ctx.now_ms, session.updated_at_ms);
                self.store.upsert_session(&session)?;
                events.push(Event::DataChanged);
                Ok(Response::Ok)
            }
            Request::GetStats => Ok(Response::Stats {
                stats: stats::compute(
                    &self.store.all_sessions(false)?,
                    ctx.now_ms,
                    ctx.tz_offset_min,
                ),
            }),
            Request::GetDay { date } => {
                let Some(day) = parse_day_key(&date) else {
                    return error(msg::INVALID_DATE);
                };
                let goal = self.store.get_goal(&date)?.and_then(|goal| goal.target);
                Ok(Response::Day {
                    day: stats::day_detail(day, goal, self.sessions_around(day)?),
                })
            }
            Request::RecentTasks { limit } => Ok(Response::Tasks {
                tasks: stats::recent_tasks(&self.store.all_sessions(false)?, limit as usize),
            }),
            Request::Export { include_settings } => Ok(Response::Export {
                file: transfer::build_export(
                    ctx.now_ms,
                    &self.device_id,
                    self.store.all_sessions(true)?,
                    self.store.all_goals()?,
                    include_settings.then(|| self.settings.clone()),
                    include_settings.then(|| self.prefs.clone()),
                ),
            }),
            Request::PreviewImport { data } => Ok(Response::ImportReport {
                report: self.import(&data, true, events)?,
            }),
            Request::Import { data } => Ok(Response::ImportReport {
                report: self.import(&data, false, events)?,
            }),
            Request::ClearHistory => {
                self.store.clear_history()?;
                events.push(Event::DataChanged);
                Ok(Response::Ok)
            }
        }
    }

    fn timer_command(
        &mut self,
        command: TimerCommand,
        ctx: &Ctx,
        events: &mut Vec<Event>,
    ) -> StoreResult<Response> {
        let now = ctx.now_ms;
        let mut next = self.timer.clone();
        let mut ended = None;
        let writes_task = matches!(command, TimerCommand::SetTask { .. });
        let ends_session = matches!(command, TimerCommand::Reset | TimerCommand::Skip);
        match command {
            TimerCommand::Start => {
                if next.state.status == TimerStatus::Idle {
                    let new_id = self.fresh_id(ctx)?;
                    next.start(now, ctx.tz_offset_min, &new_id);
                } else {
                    // Start on a paused timer means "carry on".
                    next.resume(now);
                }
            }
            TimerCommand::Pause => next.pause(now),
            TimerCommand::Resume => next.resume(now),
            TimerCommand::Reset => ended = next.reset(&self.settings, now),
            TimerCommand::Skip => ended = next.skip(&self.settings, now),
            // The implicit tick at the top of `handle` already did the work.
            TimerCommand::Tick => {}
            TimerCommand::SetTask { task } => next.set_task(&task),
            TimerCommand::SelectPhase { phase } => {
                if !next.select_phase(&self.settings, phase) {
                    return Ok(Response::Error {
                        message: msg::SELECT_PHASE_NOT_IDLE.to_string(),
                    });
                }
            }
        }
        // Only a command that changed something counts as activity: a pause with nothing
        // running must not move the day of the last use. Writing a task does not either: it
        // says nothing about the cycle, and stamping it would make a count left from an
        // earlier day look fresh.
        if !writes_task && next.state != self.timer.state {
            // A session left paused overnight is still in progress when the request starts, so
            // the change of day at the top of `handle` passed it by. Ending it now leaves an idle
            // timer that still carries the stamp of the evening: roll it before the stamp moves
            // to today, or yesterday's cycle would look fresh for the rest of the day.
            if ends_session {
                next.roll_day(&self.settings, now, ctx.tz_offset_min);
            }
            next.touch(now, ctx.tz_offset_min);
        }
        let recorded = match ended {
            Some(ended) => {
                self.store
                    .upsert_session(&ended.into_session(&self.device_id, now))?;
                true
            }
            None => false,
        };
        if self.save_timer(next)? {
            events.push(Event::TimerChanged {
                timer: self.timer.state.clone(),
            });
        }
        if recorded {
            events.push(Event::DataChanged);
        }
        Ok(Response::Timer {
            timer: self.timer.state.clone(),
        })
    }

    /// Persists `next` and makes it current. `Ok(false)` if nothing changed (nothing written).
    fn save_timer(&mut self, next: Timer) -> StoreResult<bool> {
        if next == self.timer {
            return Ok(false);
        }
        self.store.kv_set(keys::TIMER, &to_json(&next)?)?;
        self.timer = next;
        Ok(true)
    }

    /// Settings and the idle timer that follows them change together or not at all.
    fn apply_settings(&mut self, settings: Settings, events: &mut Vec<Event>) -> StoreResult<()> {
        let settings = clamp_settings(settings);
        let settings_json = to_json(&settings)?;
        let previous = self.timer.clone();
        let mut next = self.timer.clone();
        next.apply_settings(&settings);
        // The timer goes first: it is derived from the settings, so if the store dies
        // between the two writes a restart recomputes it from the settings still on disk.
        let timer_changed = self.save_timer(next)?;
        if let Err(error) = self.store.kv_set(keys::SETTINGS, &settings_json) {
            if timer_changed {
                // Best effort: the store has just refused a write and may refuse this one.
                if let Ok(json) = to_json(&previous) {
                    let _ = self.store.kv_set(keys::TIMER, &json);
                }
                self.timer = previous;
            }
            return Err(error);
        }
        self.settings = settings;
        events.push(Event::SettingsChanged {
            settings: self.settings.clone(),
        });
        if timer_changed {
            events.push(Event::TimerChanged {
                timer: self.timer.state.clone(),
            });
        }
        Ok(())
    }

    fn apply_prefs(&mut self, prefs: Value, events: &mut Vec<Event>) -> StoreResult<()> {
        self.store.kv_set(keys::PREFS, &to_json(&prefs)?)?;
        self.prefs = prefs;
        events.push(Event::PrefsChanged {
            prefs: self.prefs.clone(),
        });
        Ok(())
    }

    fn import(
        &mut self,
        data: &str,
        dry_run: bool,
        events: &mut Vec<Event>,
    ) -> StoreResult<ImportReport> {
        let rejected = |errors: Vec<String>| ImportReport {
            dry_run,
            errors,
            ..ImportReport::default()
        };
        let file = match transfer::parse_detailed(data) {
            Ok(file) => file,
            Err(rejection) => {
                self.last_error_detail = rejection.detail;
                return Ok(rejected(rejection.errors));
            }
        };
        let plan = transfer::plan(
            &file,
            &self.store.all_sessions(true)?,
            &self.store.all_goals()?,
        );
        let mut report = ImportReport {
            dry_run,
            ..plan.report
        };
        if dry_run {
            return Ok(report);
        }
        // One atomic batch: if it fails nothing was written, which is what a rejected
        // import promises.
        if let Err(error) = self.store.apply_batch(&plan.sessions, &plan.goals) {
            self.last_error_detail = Some(error.to_string());
            return Ok(rejected(vec![msg::STORAGE_FAILED.to_string()]));
        }
        events.push(Event::DataChanged);
        // From here on the history is in: a failure must not turn the report into an error,
        // or the user would be told that nothing was imported. The report keeps its counts
        // and says the truth about the rest: `settings_applied` is true only if everything
        // the file carried (settings and prefs) was applied.
        match self.apply_imported(file.settings, file.prefs, events) {
            Ok(applied) => report.settings_applied = applied,
            Err(error) => self.last_error_detail = Some(error.to_string()),
        }
        Ok(report)
    }

    /// Applies the settings and prefs of an imported file. `Ok(true)` if there was something
    /// to apply and all of it was applied; stops at the first write that fails.
    fn apply_imported(
        &mut self,
        settings: Option<Settings>,
        prefs: Option<Value>,
        events: &mut Vec<Event>,
    ) -> StoreResult<bool> {
        let mut applied = false;
        if let Some(settings) = settings {
            self.apply_settings(settings, events)?;
            applied = true;
        }
        // Prefs belong to the UI, which reads them as an object. A file that carries anything
        // else there (a string, a list…) is not allowed to replace the ones in use.
        if let Some(prefs) = prefs.filter(Value::is_object) {
            self.apply_prefs(prefs, events)?;
            applied = true;
        }
        Ok(applied)
    }

    fn today(&self, ctx: &Ctx) -> StoreResult<TodaySummary> {
        let day = local_day(ctx.now_ms, ctx.tz_offset_min);
        let goal = self
            .store
            .get_goal(&day_key(day))?
            .and_then(|goal| goal.target);
        Ok(stats::today_summary(day, goal, &self.sessions_around(day)?))
    }

    /// Live sessions that may belong to local day `day`. A session's day depends on its own
    /// offset (at most a day either way), so the query spans the neighbouring days and the
    /// caller keeps the ones whose day matches.
    fn sessions_around(&self, day: i64) -> StoreResult<Vec<Session>> {
        let from_ms = day.saturating_sub(1).saturating_mul(MS_PER_DAY);
        let to_ms = day.saturating_add(2).saturating_mul(MS_PER_DAY);
        self.store.sessions_between(from_ms, to_ms, false)
    }

    /// A stored session that has not been deleted.
    fn live_session(&self, id: &str) -> StoreResult<Option<Session>> {
        Ok(self
            .store
            .get_session(id)?
            .filter(|session| !session.deleted))
    }

    /// The id for a session about to start: the host's `new_id`, unless it is unusable
    /// (empty, or already taken by a stored session or by the one in progress), in which
    /// case one is derived so that no session can ever overwrite another.
    fn fresh_id(&self, ctx: &Ctx) -> StoreResult<String> {
        let wanted = ctx.new_id.trim();
        if !wanted.is_empty() && self.id_is_free(wanted)? {
            return Ok(wanted.to_string());
        }
        let mut attempt: u32 = 0;
        loop {
            let candidate = format!("{}-{}-{attempt}", self.device_id, ctx.now_ms);
            if self.id_is_free(&candidate)? {
                return Ok(candidate);
            }
            attempt = attempt.wrapping_add(1);
        }
    }

    fn id_is_free(&self, id: &str) -> StoreResult<bool> {
        Ok(self.timer.state.session_id.as_deref() != Some(id)
            && self.store.get_session(id)?.is_none())
    }
}

/// Erases the task text of tombstones that still carry it: rows deleted by a build that kept
/// the text, or written by a sync that did. The write time is not touched, so merges behave
/// as before. Best effort: a store that cannot do it now is asked again at the next start,
/// and exports never include that text anyway (`transfer::build_export`).
fn scrub_tombstones<S: Store>(store: &mut S) {
    let Ok(sessions) = store.all_sessions(true) else {
        return;
    };
    for mut session in sessions
        .into_iter()
        .filter(|s| s.deleted && !s.task.is_empty())
    {
        session.task.clear();
        if store.upsert_session(&session).is_err() {
            return;
        }
    }
}

/// A write must never look older than the row it replaces, even if the clock went back:
/// "newer wins" on import depends on it.
fn later(now_ms: i64, previous_ms: i64) -> i64 {
    now_ms.max(previous_ms.saturating_add(1))
}

fn to_json<T: serde::Serialize>(value: &T) -> StoreResult<String> {
    serde_json::to_string(value).map_err(|error| StoreError(error.to_string()))
}
