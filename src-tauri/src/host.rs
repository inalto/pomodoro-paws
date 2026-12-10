//! The bridge between the UI and the core: one [`Engine`] over the SQLite store, shared by
//! every window.
//!
//! [`Host`] itself knows nothing about Tauri, which keeps it testable:
//! - [`Host::call`] runs one request and queues the resulting events, in order, for
//!   [`broadcast_events`] (a thread that emits them to every window and shows the system
//!   notification). Nothing is emitted while the engine is locked.
//! - After every call the next wake-up is set to `engine.next_wake_ms()`.
//!   [`tick_on_time`] (a second thread) sleeps until then and sends `Tick`, so a phase
//!   ends on time even when the webview is hidden or throttled.
//! - After every call the host also works out the [`PhaseEndAlert`]: the notification the
//!   system itself must show when the running phase ends. Phones need it, because they
//!   suspend the whole app (the thread above included) once it is in the background; a
//!   change of plan is queued as an [`AlertChange`] next to the events. Desktops ignore it
//!   and notify when the phase is completed, as the process is always running there.

use std::path::Path;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use pk_core::time::MAX_TZ_OFFSET_MIN;
use pk_core::timer::Timer;
use pk_core::{
    keys, Ctx, Engine, Envelope, Event, Outcome, Request, Response, Store, StoreResult,
    TimerCommand,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};
#[cfg(desktop)]
use tauri_plugin_notification::NotificationExt;

use crate::messages as msg;
use crate::sqlite_store::SqliteStore;

/// Name of the Tauri event that carries one core [`Event`] to every window.
pub const EVENT_NAME: &str = "pk://event";

/// The waiting thread re-reads the clock at least this often, so that a deadline that
/// passed while the machine was asleep is noticed soon after it wakes up.
const MAX_SLEEP_MS: i64 = 5_000;
/// When a tick could not complete an overdue phase (the store refused the write), try
/// again after this long instead of spinning.
const RETRY_MS: i64 = 5_000;

/// One core event on its way to the windows.
#[derive(Debug, Clone, PartialEq)]
pub struct Broadcast {
    pub event: Event,
    /// Body of the system notification to show with it, if any. Shown at once on desktop;
    /// phones are told by the [`PhaseEndAlert`] scheduled beforehand instead.
    pub notification: Option<&'static str>,
}

/// The notification the system must show when the running phase ends, whether or not the
/// app is still awake by then.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhaseEndAlert {
    /// Identifies the alert to the system. Derived from `at_ms`, so two phases never share
    /// one and scheduling the next phase cannot replace an alert that is still to fire.
    pub id: i32,
    /// When the phase ends (`ends_at_ms`).
    pub at_ms: i64,
    pub body: &'static str,
    /// The device's offset from UTC (minutes east) when the alert was planned, as the
    /// windows report it. Only iOS needs it: see `mobile_alerts::schedule_of`.
    pub tz_offset_min: i32,
}

impl PhaseEndAlert {
    fn new(at_ms: i64, body: &'static str, tz_offset_min: i32) -> Self {
        // Whole seconds, folded into the positive `i32` range the mobile systems accept.
        let id = (at_ms.div_euclid(1_000) & i64::from(i32::MAX)) as i32;
        let tz_offset_min = tz_offset_min.clamp(-MAX_TZ_OFFSET_MIN, MAX_TZ_OFFSET_MIN);
        Self {
            id,
            at_ms,
            body,
            tz_offset_min,
        }
    }
}

/// Which scheduled alerts must not fire any more.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CancelAlerts {
    Nothing,
    /// The alert with this id: its phase was paused, reset, skipped, or the plan changed.
    One(i32),
    /// Everything still pending from an earlier run of the app.
    All,
}

/// A change of plan for the end-of-phase alert: first cancel, then schedule.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AlertChange {
    pub cancel: CancelAlerts,
    pub schedule: Option<PhaseEndAlert>,
}

/// What the host hands to [`broadcast_events`], in the order things happened.
#[derive(Debug, Clone, PartialEq)]
pub enum Outgoing {
    Event(Broadcast),
    Alert(AlertChange),
}

struct Core {
    engine: Engine<SqliteStore>,
    /// The last UTC offset a window sent. Ticks made by the host itself reuse it.
    tz_offset_min: i32,
    /// The alert plan last queued (`Some(None)` = "no alert"). `None` until the first
    /// call: what an earlier run left scheduled in the system is not known.
    alert: Option<Option<PhaseEndAlert>>,
}

pub struct Host {
    core: Mutex<Core>,
    wake: Wake,
    outbox: Sender<Outgoing>,
}

impl Host {
    /// Opens (or creates) the database and loads the engine. The receiver yields every
    /// event the engine produces from now on, in the order it produced them.
    pub fn open(db_path: &Path) -> StoreResult<(Self, Receiver<Outgoing>)> {
        let store = SqliteStore::open(db_path)?;
        let engine = Engine::new(store, &new_id())?;
        let (outbox, events) = mpsc::channel();
        let host = Self {
            core: Mutex::new(Core {
                engine,
                tz_offset_min: 0,
                alert: None,
            }),
            wake: Wake::default(),
            outbox,
        };
        Ok((host, events))
    }

    /// Runs one request now. `tz_offset_min` is `Some` when a window made the call.
    pub fn call(&self, request: Request, tz_offset_min: Option<i32>) -> Outcome {
        self.call_at(request, tz_offset_min, now_ms(), &new_id())
    }

    /// Runs what a window sent: an [`Envelope`] as JSON. Anything else is answered with the
    /// core's fixed sentence; what the parser found wrong goes to the log.
    pub fn call_json(&self, envelope: serde_json::Value) -> Outcome {
        match serde_json::from_value::<Envelope>(envelope) {
            Ok(envelope) => self.call(envelope.request, Some(envelope.tz_offset_min)),
            Err(error) => {
                log_failure("invalid request", &error.to_string());
                error_outcome(pk_core::messages::INVALID_REQUEST)
            }
        }
    }

    /// The host's own heartbeat: completes the running phase if its time is up.
    pub fn tick(&self) -> Outcome {
        self.call(
            Request::Timer {
                command: TimerCommand::Tick,
            },
            None,
        )
    }

    fn call_at(
        &self,
        request: Request,
        tz_offset_min: Option<i32>,
        now_ms: i64,
        new_id: &str,
    ) -> Outcome {
        let mut core = self.lock();
        if let Some(offset) = tz_offset_min {
            core.tz_offset_min = offset;
        }
        let ctx = Ctx {
            now_ms,
            tz_offset_min: core.tz_offset_min,
            new_id: new_id.to_string(),
        };
        let kind = request_kind(&request);
        let outcome = core.engine.handle(request, &ctx);
        // The response carries a sentence for the user; why it really failed is for the log.
        if let Some(detail) = core.engine.last_error_detail() {
            log_failure(kind, detail);
        }

        // Queued while the engine is still locked: two concurrent calls can never have
        // their events interleaved or reordered.
        let notifications = core.engine.settings().notifications;
        for event in &outcome.events {
            let notification = match event {
                Event::PhaseCompleted {
                    phase,
                    next_phase,
                    auto_started,
                    ..
                } if notifications => {
                    Some(msg::phase_completed(*phase, *next_phase, *auto_started))
                }
                _ => None,
            };
            // Fails only when the receiving thread is gone, i.e. the app is closing.
            let _ = self.outbox.send(Outgoing::Event(Broadcast {
                event: event.clone(),
                notification,
            }));
        }

        let alert = planned_alert(&core.engine, now_ms, core.tz_offset_min);
        if let Some(change) = alert_change(core.alert.as_ref(), &alert, now_ms) {
            let _ = self.outbox.send(Outgoing::Alert(change));
            core.alert = Some(alert);
        }

        let next = core.engine.next_wake_ms().map(|at| {
            // Still overdue after a call: the phase could not be completed. Do not spin.
            if at <= now_ms {
                now_ms.saturating_add(RETRY_MS)
            } else {
                at
            }
        });
        self.wake.set(next);
        outcome
    }

    /// Blocks until the running phase is due. Returns at once if it already is.
    pub fn wait_until_due(&self) {
        self.wake.wait_due(now_ms);
    }

    /// The "notifications" setting: the user wants system notifications.
    #[cfg(desktop)]
    pub fn notifications_enabled(&self) -> bool {
        self.lock().engine.settings().notifications
    }

    /// A value the host keeps next to the engine's own: the mini window position on
    /// desktop, the last scheduled alert on phones.
    pub fn kv_get(&self, key: &str) -> Option<String> {
        self.lock().engine.store().kv_get(key).ok().flatten()
    }

    pub fn kv_put(&self, key: &str, value: &str) -> StoreResult<()> {
        self.lock().engine.store().kv_put(key, value)
    }

    fn lock(&self) -> MutexGuard<'_, Core> {
        // A panic in another call must not take the whole app down with it: the engine
        // only changes its state after the store accepted the write.
        self.core.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The alert for the end of the phase that is running at `now_ms`; `None` when nothing is
/// running, notifications are off, or the phase is already overdue (the system refuses a
/// time in the past, and the completion itself is what is late then).
fn planned_alert<S: Store>(
    engine: &Engine<S>,
    now_ms: i64,
    tz_offset_min: i32,
) -> Option<PhaseEndAlert> {
    let settings = engine.settings();
    if !settings.notifications {
        return None;
    }
    let at_ms = engine.next_wake_ms().filter(|at| *at > now_ms)?;
    // What will follow is the core's decision, not the host's: let the core's own timer
    // complete a copy of the state it saved. A running timer is always the saved one.
    let saved = engine.store().kv_get(keys::TIMER).ok().flatten()?;
    let mut timer = Timer::restore(&saved, settings);
    let phase = timer.state.phase;
    let ends_at = timer.state.ends_at_ms.filter(|ends_at| *ends_at == at_ms)?;
    let completion = timer.tick(settings, ends_at, 0, "")?;
    // Written before the fact, shown by the system with the app possibly suspended: it
    // names the phase that follows and never says that it "has started". The core starts
    // it only if the app is awake to notice the end within its grace time, which nobody
    // can promise in advance.
    let body = msg::phase_completed(phase, completion.next_phase, false);
    Some(PhaseEndAlert::new(at_ms, body, tz_offset_min))
}

/// What must change in the system when the plan goes from `queued` to `wanted` at `now_ms`;
/// `None` when it is the same plan.
fn alert_change(
    queued: Option<&Option<PhaseEndAlert>>,
    wanted: &Option<PhaseEndAlert>,
    now_ms: i64,
) -> Option<AlertChange> {
    let cancel = match queued {
        // First call since the app started: the engine's state is the truth, whatever an
        // earlier run (killed, crashed, or restored from a damaged snapshot) left behind.
        None => CancelAlerts::All,
        Some(queued) if queued == wanted => return None,
        // An alert whose time has come belongs to the system: it has been shown or is
        // about to be. Cancelling it now would take it away from the user (the phase
        // completing on time is exactly this case).
        Some(Some(old)) if old.at_ms > now_ms => CancelAlerts::One(old.id),
        Some(_) => CancelAlerts::Nothing,
    };
    Some(AlertChange {
        cancel,
        schedule: wanted.clone(),
    })
}

/// When the host must wake up next. One slot: setting it replaces (cancels) the previous one.
#[derive(Default)]
struct Wake {
    at_ms: Mutex<Option<i64>>,
    changed: Condvar,
}

impl Wake {
    fn set(&self, at_ms: Option<i64>) {
        *self.at_ms.lock().unwrap_or_else(PoisonError::into_inner) = at_ms;
        self.changed.notify_all();
    }

    /// Blocks until a wake-up time is set and `clock` has reached it, then clears it.
    ///
    /// The time is compared with the wall clock on every pass (never a single long sleep):
    /// a sleeping laptop stops monotonic timers, but the deadline is a wall-clock time.
    fn wait_due(&self, clock: impl Fn() -> i64) {
        let mut at_ms = self.at_ms.lock().unwrap_or_else(PoisonError::into_inner);
        loop {
            at_ms = match *at_ms {
                None => self
                    .changed
                    .wait(at_ms)
                    .unwrap_or_else(PoisonError::into_inner),
                Some(due) => {
                    let left = due.saturating_sub(clock());
                    if left <= 0 {
                        *at_ms = None;
                        return;
                    }
                    let nap = Duration::from_millis(left.min(MAX_SLEEP_MS) as u64);
                    self.changed
                        .wait_timeout(at_ms, nap)
                        .unwrap_or_else(PoisonError::into_inner)
                        .0
                }
            };
        }
    }
}

pub fn now_ms() -> i64 {
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(since) => i64::try_from(since.as_millis()).unwrap_or(i64::MAX),
        // A clock set before 1970.
        Err(before) => i64::try_from(before.duration().as_millis())
            .map(|ms| -ms)
            .unwrap_or(i64::MIN),
    }
}

fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn error_outcome(message: &str) -> Outcome {
    Outcome {
        response: Response::Error {
            message: message.to_string(),
        },
        events: Vec::new(),
    }
}

/// The host's log (standard error): the technical side of a failure, in the words of the
/// store or of the parser. Nothing written here is ever shown to the user.
fn log_failure(what: &str, detail: &str) {
    eprintln!("[pk] {what}: {detail}");
    #[cfg(test)]
    tests::LOGGED.with(|lines| lines.borrow_mut().push(format!("{what}: {detail}")));
}

/// The name of a request for the log: its `type` on the wire. Never its content, which is
/// the user's (a task, a whole export file).
fn request_kind(request: &Request) -> &'static str {
    match request {
        Request::GetSnapshot => "get_snapshot",
        Request::Timer { .. } => "timer",
        Request::SetSettings { .. } => "set_settings",
        Request::SetPrefs { .. } => "set_prefs",
        Request::SetGoal { .. } => "set_goal",
        Request::ListSessions { .. } => "list_sessions",
        Request::UpdateSessionTask { .. } => "update_session_task",
        Request::DeleteSession { .. } => "delete_session",
        Request::GetStats => "get_stats",
        Request::GetDay { .. } => "get_day",
        Request::RecentTasks { .. } => "recent_tasks",
        Request::Export { .. } => "export",
        Request::PreviewImport { .. } => "preview_import",
        Request::Import { .. } => "import",
        Request::ClearHistory => "clear_history",
    }
}

/// Thread body: sends `Tick` whenever the running phase is due. Never returns.
pub fn tick_on_time(app: AppHandle) {
    let host = app.state::<Host>();
    loop {
        host.wait_until_due();
        host.tick();
    }
}

/// Thread body: delivers every core event to all windows, and gives the system the
/// notification that goes with it. Returns when the host is dropped.
///
/// The end-of-phase notification has one source per platform, so it is never shown twice:
/// - desktop: shown here when the phase is completed (the process never sleeps while the
///   machine is awake, and the desktop systems cannot schedule one for later);
/// - Android / iOS: scheduled in the system for `ends_at_ms` as soon as the phase starts,
///   because the app is suspended in the background and would notify only when reopened.
pub fn broadcast_events(app: AppHandle, outbox: Receiver<Outgoing>) {
    for outgoing in outbox {
        match outgoing {
            Outgoing::Event(Broadcast {
                event,
                notification,
            }) => {
                if let Err(error) = app.emit(EVENT_NAME, &event) {
                    eprintln!("[pk] could not emit an event: {error}");
                }
                #[cfg(desktop)]
                if let Some(body) = notification {
                    notify(&app, body);
                }
                #[cfg(mobile)]
                let _ = notification;
            }
            Outgoing::Alert(change) => {
                #[cfg(mobile)]
                mobile_alerts::apply(&app, &change);
                #[cfg(desktop)]
                let _ = change;
            }
        }
    }
}

/// The title of every notification is the product name, which lives in tauri.conf.json only.
fn notification_title<R: Runtime>(app: &AppHandle<R>) -> String {
    app.config()
        .product_name
        .clone()
        .unwrap_or_else(|| app.package_info().name.clone())
}

#[cfg(desktop)]
pub(crate) fn notify(app: &AppHandle, body: &str) {
    if let Err(error) = app
        .notification()
        .builder()
        .title(notification_title(app))
        .body(body)
        .show()
    {
        eprintln!("[pk] could not show the notification: {error}");
    }
}

/// The [`PhaseEndAlert`] as a notification scheduled in the system (Android, iOS).
///
/// Compiled for the tests too, so the types and the wire format are checked on every
/// `cargo test`, not only in the (slow) phone builds.
#[cfg(any(mobile, test))]
#[cfg_attr(not(mobile), allow(dead_code))]
mod mobile_alerts {
    use tauri::{AppHandle, Runtime};
    use tauri_plugin_notification::{NotificationBuilder, NotificationExt, Schedule};
    use time::OffsetDateTime;

    use super::{notification_title, PhaseEndAlert};

    /// The moment the alert fires: the end of the phase, rounded up to a whole second.
    /// `None` only for a time no calendar can express.
    ///
    /// Whole seconds because of how the notification plugin (2.8.1) passes the date on:
    /// it writes the fraction with nine digits, and its Android side reads those digits
    /// as a number of milliseconds (`SimpleDateFormat`, pattern `ss.SSS`), which moves
    /// the alert by up to eleven days. A fraction of zero is read as zero. Rounded up,
    /// not down: an alert must not announce the end of a phase that is still running.
    pub fn fire_time(alert: &PhaseEndAlert) -> Option<OffsetDateTime> {
        let late = i64::from(alert.at_ms.rem_euclid(1_000) != 0);
        OffsetDateTime::from_unix_timestamp(alert.at_ms.div_euclid(1_000).checked_add(late)?).ok()
    }

    /// The same moment, written the way the plugin's iOS side (2.8.1) reads it.
    ///
    /// `ios/Sources/Notification.swift` parses the date with a `DateFormatter` that has no
    /// time zone set, so it takes the digits as local time and treats the final "Z" as a
    /// plain letter: a UTC date fires early or late by the device's offset (one hour
    /// early, i.e. "already past" and refused, in Italy). Until the plugin sets the time
    /// zone, iOS is given the local wall-clock time of the moment instead. When the
    /// plugin is updated, check that file again: if it reads UTC, remove this function.
    #[cfg(any(target_os = "ios", test))]
    pub fn as_the_ios_plugin_reads_it(
        moment: OffsetDateTime,
        tz_offset_min: i32,
    ) -> Option<OffsetDateTime> {
        moment.checked_add(time::Duration::minutes(i64::from(tz_offset_min)))
    }

    pub fn schedule_of(alert: &PhaseEndAlert) -> Option<Schedule> {
        let date = fire_time(alert)?;
        #[cfg(target_os = "ios")]
        let date = as_the_ios_plugin_reads_it(date, alert.tz_offset_min)?;
        // `allow_while_idle`: Android must deliver it in Doze too, which is exactly when
        // the app cannot do it itself.
        Some(Schedule::At {
            date,
            repeating: false,
            allow_while_idle: true,
        })
    }

    /// `src-tauri/gen/android/app/src/main/res/drawable/ic_stat_paws.xml`.
    const ANDROID_STATUS_ICON: &str = "ic_stat_paws";
    /// The red of the app logo (`design/logo-mark.svg`).
    const ANDROID_ICON_COLOR: &str = "#D8352B";

    pub fn scheduled<R: Runtime>(
        app: &AppHandle<R>,
        alert: &PhaseEndAlert,
    ) -> Option<NotificationBuilder<R>> {
        let builder = app
            .notification()
            .builder()
            .id(alert.id)
            .title(notification_title(app))
            .body(alert.body)
            // Android only (iOS ignores it): without it the plugin (2.8.1) picks an inbox
            // style with no lines, and the expanded notification shows the title alone.
            .large_body(alert.body)
            // Android only: the status-bar icon (the paw and stopwatch, a drawable of the Android
            // project) and its tint; without them the plugin shows the system "info" icon.
            // Per notification because the plugin's Rust side (2.8.1) accepts no
            // `plugins.notification` configuration: the app would not even start.
            .icon(ANDROID_STATUS_ICON)
            .icon_color(ANDROID_ICON_COLOR)
            .schedule(schedule_of(alert)?);
        Some(builder)
    }

    /// kv key of the last alert handed to the system, as `"<id> <at_ms>"` (phones only).
    ///
    /// Needed because the plugin (2.8.1) cannot cancel "everything" on iOS: `cancel_all()`
    /// sends no arguments and the Swift side refuses them ("DecodingError.valueNotFound …
    /// found null value instead", seen in the iOS 27.2 simulator), and `pending()` cannot
    /// be used instead because its iOS answer has no `schedule` and does not decode either.
    /// Remembering the last alert is enough: every alert is cancelled by id when the next
    /// one replaces it (unless its time has come), so only the last one can be left over.
    pub const LAST_ALERT_KEY: &str = "phone_alert";

    pub fn remembered(alert: &PhaseEndAlert) -> String {
        format!("{} {}", alert.id, alert.at_ms)
    }

    /// The alert an earlier run left in the system that must not fire any more: the last
    /// one scheduled, unless its time has come (it belongs to the system then, and on
    /// Android cancelling it would also take it off the screen).
    pub fn left_over(saved: Option<&str>, now_ms: i64) -> Option<i32> {
        let (id, at_ms) = saved?.split_once(' ')?;
        let (id, at_ms) = (id.parse::<i32>().ok()?, at_ms.parse::<i64>().ok()?);
        (at_ms > now_ms).then_some(id)
    }

    #[cfg(mobile)]
    pub fn apply(app: &AppHandle, change: &super::AlertChange) {
        use tauri::Manager;

        use super::{CancelAlerts, Host};

        let host = app.try_state::<Host>();
        let cancelled = match change.cancel {
            CancelAlerts::Nothing => Ok(()),
            CancelAlerts::One(id) => app.notification().cancel(vec![id]),
            CancelAlerts::All => {
                let saved = host.as_ref().and_then(|host| host.kv_get(LAST_ALERT_KEY));
                match left_over(saved.as_deref(), super::now_ms()) {
                    Some(id) => app.notification().cancel(vec![id]),
                    None => Ok(()),
                }
            }
        };
        if let Err(error) = cancelled {
            eprintln!("[pk] could not cancel the scheduled notification: {error}");
        }
        let Some(alert) = &change.schedule else {
            return;
        };
        // A refusal (permission not granted, a time that has just passed) is not fatal:
        // the phase is still completed and shown in the app.
        match scheduled(app, alert).map(NotificationBuilder::show) {
            Some(Ok(())) => {
                let saved = host.map(|host| host.kv_put(LAST_ALERT_KEY, &remembered(alert)));
                if let Some(Err(error)) = saved {
                    eprintln!("[pk] could not remember the scheduled notification: {error}");
                }
            }
            Some(Err(error)) => eprintln!("[pk] could not schedule the notification: {error}"),
            None => eprintln!(
                "[pk] could not schedule the notification: no such time ({} ms)",
                alert.at_ms
            ),
        }
    }
}

/// The one door of the UI into the core: `envelope` is an [`Envelope`], the result an
/// [`Outcome`]. The events of the outcome are also emitted to every window as [`EVENT_NAME`].
#[tauri::command(async)]
pub fn pk_call(app: AppHandle, envelope: serde_json::Value) -> serde_json::Value {
    let outcome = match app.try_state::<Host>() {
        None => error_outcome(msg::NOT_READY),
        Some(host) => host.call_json(envelope),
    };
    serde_json::to_value(&outcome).unwrap_or_else(|_| {
        serde_json::json!({
            "response": { "type": "error", "message": pk_core::messages::INVALID_REQUEST },
            "events": [],
        })
    })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicI64, Ordering};
    use std::sync::Arc;
    use std::time::Instant;

    use pk_core::{Phase, Settings, TimerStatus};
    use tempfile::TempDir;

    use super::*;
    use crate::sqlite_store::DB_FILE_NAME;

    thread_local! {
        /// Every line [`log_failure`] wrote on this thread.
        pub(super) static LOGGED: std::cell::RefCell<Vec<String>> = const { std::cell::RefCell::new(Vec::new()) };
    }

    const T0: i64 = 1_796_800_000_000;
    const MINUTE: i64 = 60_000;

    fn timer(command: TimerCommand) -> Request {
        Request::Timer { command }
    }

    fn open(dir: &TempDir) -> (Host, Receiver<Outgoing>) {
        Host::open(&dir.path().join(DB_FILE_NAME)).unwrap()
    }

    /// The core events queued since the last look (the alert changes among them are dropped).
    fn sent(outbox: &Receiver<Outgoing>) -> Vec<Broadcast> {
        outbox
            .try_iter()
            .filter_map(|outgoing| match outgoing {
                Outgoing::Event(broadcast) => Some(broadcast),
                Outgoing::Alert(_) => None,
            })
            .collect()
    }

    /// The alert changes queued since the last look (the events among them are dropped).
    fn alert_changes(outbox: &Receiver<Outgoing>) -> Vec<AlertChange> {
        outbox
            .try_iter()
            .filter_map(|outgoing| match outgoing {
                Outgoing::Alert(change) => Some(change),
                Outgoing::Event(_) => None,
            })
            .collect()
    }

    /// An alert planned by a device on UTC, like the windows of most tests here.
    fn alert(at_ms: i64, body: &'static str) -> PhaseEndAlert {
        PhaseEndAlert::new(at_ms, body, 0)
    }

    /// A host with notifications on (plus `more`), past its first call.
    fn open_notifying(dir: &TempDir, more: Settings) -> (Host, Receiver<Outgoing>) {
        let (host, outbox) = open(dir);
        let settings = Settings {
            notifications: true,
            ..more
        };
        host.call_at(Request::SetSettings { settings }, Some(0), T0, "id-0");
        outbox.try_iter().for_each(drop);
        (host, outbox)
    }

    fn wake_of(host: &Host) -> Option<i64> {
        *host.wake.at_ms.lock().unwrap()
    }

    fn kinds(broadcasts: &[Broadcast]) -> Vec<&'static str> {
        broadcasts
            .iter()
            .map(|b| match b.event {
                Event::TimerChanged { .. } => "timer_changed",
                Event::PhaseCompleted { .. } => "phase_completed",
                Event::DataChanged => "data_changed",
                Event::SettingsChanged { .. } => "settings_changed",
                Event::PrefsChanged { .. } => "prefs_changed",
            })
            .collect()
    }

    #[test]
    fn start_schedules_a_wake_at_the_end_and_pause_cancels_it() {
        let dir = TempDir::new().unwrap();
        let (host, events) = open(&dir);

        assert_eq!(wake_of(&host), None);
        host.call_at(timer(TimerCommand::Start), Some(60), T0, "id-1");
        assert_eq!(wake_of(&host), Some(T0 + 25 * MINUTE));
        assert_eq!(kinds(&sent(&events)), ["timer_changed"]);

        host.call_at(timer(TimerCommand::Pause), Some(60), T0 + MINUTE, "id-2");
        assert_eq!(wake_of(&host), None, "nothing to wake up for while paused");

        host.call_at(
            timer(TimerCommand::Resume),
            Some(60),
            T0 + 10 * MINUTE,
            "id-3",
        );
        assert_eq!(
            wake_of(&host),
            Some(T0 + 34 * MINUTE),
            "the pause pushed the end back"
        );
    }

    #[test]
    fn the_host_tick_completes_the_phase_and_broadcasts_every_event_in_order() {
        let dir = TempDir::new().unwrap();
        let (host, events) = open(&dir);
        host.call_at(timer(TimerCommand::Start), Some(-300), T0, "id-1");
        events.try_iter().for_each(drop);

        // Woken up late (the machine slept): the session still ends when it was due.
        let late = T0 + 25 * MINUTE + 3 * 60 * MINUTE;
        let outcome = host.call_at(timer(TimerCommand::Tick), None, late, "id-2");
        let sent: Vec<Broadcast> = sent(&events);

        assert_eq!(
            kinds(&sent),
            ["phase_completed", "timer_changed", "data_changed"]
        );
        assert_eq!(
            outcome.events,
            sent.iter().map(|b| b.event.clone()).collect::<Vec<_>>()
        );
        let Event::PhaseCompleted {
            session,
            next_phase,
            ..
        } = &sent[0].event
        else {
            unreachable!()
        };
        assert_eq!(session.ended_at_ms, T0 + 25 * MINUTE);
        assert_eq!(
            session.tz_offset_min, -300,
            "the offset the window sent at Start"
        );
        assert_eq!(*next_phase, Phase::ShortBreak);
        assert_eq!(wake_of(&host), None, "the break waits for the user");
        assert!(
            sent.iter().all(|b| b.notification.is_none()),
            "notifications are off by default"
        );
    }

    #[test]
    fn a_notification_goes_with_phase_completed_only_when_enabled() {
        let dir = TempDir::new().unwrap();
        let (host, events) = open(&dir);
        let settings = Settings {
            notifications: true,
            auto_start_breaks: true,
            ..Settings::default()
        };
        host.call_at(Request::SetSettings { settings }, Some(0), T0, "id-0");
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        events.try_iter().for_each(drop);

        host.call_at(timer(TimerCommand::Tick), None, T0 + 25 * MINUTE, "id-2");
        let sent: Vec<Broadcast> = sent(&events);

        assert_eq!(
            sent[0].notification,
            Some("Focus completato. La pausa è iniziata.")
        );
        assert!(
            sent[1..].iter().all(|b| b.notification.is_none()),
            "one notification per completion"
        );
        assert_eq!(
            wake_of(&host),
            Some(T0 + 30 * MINUTE),
            "the auto-started break gets its own wake-up"
        );
    }

    const FOCUS_THEN_BREAK: &str = "Focus completato. Tempo di pausa!";

    #[test]
    fn starting_a_phase_plans_the_alert_for_its_end() {
        let dir = TempDir::new().unwrap();
        let (host, outbox) = open_notifying(&dir, Settings::default());

        host.call_at(timer(TimerCommand::Start), Some(60), T0, "id-1");
        let end = T0 + 25 * MINUTE;
        let planned = PhaseEndAlert::new(end, FOCUS_THEN_BREAK, 60);
        assert_eq!(
            (planned.at_ms, planned.body, planned.tz_offset_min),
            (end, FOCUS_THEN_BREAK, 60)
        );
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::Nothing,
                schedule: Some(planned)
            }],
            "a suspended phone must still be told at the planned end, so the system is asked now",
        );

        // Nothing about the plan changes: the system is not asked again.
        host.call_at(Request::GetSnapshot, Some(60), T0 + MINUTE, "id-2");
        host.call_at(
            timer(TimerCommand::SetTask {
                task: "capitolo 3".to_string(),
            }),
            Some(60),
            T0 + MINUTE,
            "id-3",
        );
        host.call_at(timer(TimerCommand::Tick), None, T0 + 2 * MINUTE, "id-4");
        assert_eq!(alert_changes(&outbox), []);
    }

    #[test]
    fn pause_reset_and_skip_withdraw_the_planned_alert() {
        let dir = TempDir::new().unwrap();
        let (host, outbox) = open_notifying(&dir, Settings::default());
        let start = |now: i64, id: &str| host.call_at(timer(TimerCommand::Start), Some(0), now, id);
        let planned = alert(T0 + 25 * MINUTE, FOCUS_THEN_BREAK);

        start(T0, "id-1");
        outbox.try_iter().for_each(drop);
        host.call_at(timer(TimerCommand::Pause), Some(0), T0 + MINUTE, "id-2");
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::One(planned.id),
                schedule: None
            }],
            "paused: it must not fire at the old time",
        );

        host.call_at(
            timer(TimerCommand::Resume),
            Some(0),
            T0 + 10 * MINUTE,
            "id-3",
        );
        let pushed_back = alert(T0 + 34 * MINUTE, FOCUS_THEN_BREAK);
        assert_ne!(pushed_back.id, planned.id);
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::Nothing,
                schedule: Some(pushed_back.clone())
            }],
        );

        host.call_at(
            timer(TimerCommand::Reset),
            Some(0),
            T0 + 11 * MINUTE,
            "id-4",
        );
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::One(pushed_back.id),
                schedule: None
            }]
        );

        start(T0 + 12 * MINUTE, "id-5");
        let again = alert(T0 + 37 * MINUTE, FOCUS_THEN_BREAK);
        outbox.try_iter().for_each(drop);
        host.call_at(timer(TimerCommand::Skip), Some(0), T0 + 13 * MINUTE, "id-6");
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::One(again.id),
                schedule: None
            }]
        );
    }

    #[test]
    fn a_phase_that_ends_on_time_keeps_its_alert_and_plans_the_next_one() {
        let dir = TempDir::new().unwrap();
        let (host, outbox) = open_notifying(
            &dir,
            Settings {
                auto_start_breaks: true,
                ..Settings::default()
            },
        );
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        let end = T0 + 25 * MINUTE;
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::Nothing,
                schedule: Some(alert(end, FOCUS_THEN_BREAK))
            }],
        );

        // The host's own tick, at the very moment the system is showing the alert.
        host.call_at(timer(TimerCommand::Tick), None, end, "id-2");
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                // Cancelling here would remove from the screen the alert the user is owed.
                cancel: CancelAlerts::Nothing,
                schedule: Some(alert(end + 5 * MINUTE, "Pausa finita. Si riparte?")),
            }],
        );

        // The break ends too, and focus waits for the user: nothing left to plan.
        host.call_at(
            timer(TimerCommand::Tick),
            None,
            end + 5 * MINUTE + 3,
            "id-3",
        );
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::Nothing,
                schedule: None
            }]
        );
    }

    #[test]
    fn the_alert_names_the_phase_the_core_will_propose_next() {
        let dir = TempDir::new().unwrap();
        let settings = Settings {
            cycles_before_long: 2,
            ..Settings::default()
        };
        let (host, outbox) = open_notifying(&dir, settings.clone());
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        let end = T0 + 25 * MINUTE;
        let short_break = alert(end, FOCUS_THEN_BREAK);
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::Nothing,
                schedule: Some(short_break.clone())
            }]
        );

        // The answer changes while the phase runs: same time, new text, the old one withdrawn.
        let one_cycle = Settings {
            notifications: true,
            cycles_before_long: 1,
            ..settings
        };
        host.call_at(
            Request::SetSettings {
                settings: one_cycle,
            },
            Some(0),
            T0 + MINUTE,
            "id-2",
        );
        let long_break = alert(end, "Focus completato. Tempo di una pausa lunga!");
        assert_eq!(long_break.id, short_break.id, "same moment, same alert");
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::One(short_break.id),
                schedule: Some(long_break)
            }],
        );

        // What was announced is what happens.
        host.call_at(timer(TimerCommand::Tick), None, end, "id-3");
        let completed = sent(&outbox);
        let Event::PhaseCompleted { next_phase, .. } = &completed[0].event else {
            unreachable!()
        };
        assert_eq!(*next_phase, Phase::LongBreak);
        assert_eq!(
            completed[0].notification,
            Some("Focus completato. Tempo di una pausa lunga!")
        );
    }

    #[test]
    fn the_alert_never_promises_that_the_next_phase_has_started() {
        let dir = TempDir::new().unwrap();
        let auto = Settings {
            auto_start_breaks: true,
            auto_start_focus: true,
            ..Settings::default()
        };
        let (host, outbox) = open_notifying(&dir, auto);
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        let end = T0 + 25 * MINUTE;
        // A phone shows this with the app suspended: nothing starts until it is reopened,
        // and after the core's grace time nothing starts at all.
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::Nothing,
                schedule: Some(alert(end, FOCUS_THEN_BREAK))
            }],
        );

        // Noticed on time (the app is awake): the break does start, and the notification
        // the app itself shows on desktop says so.
        host.call_at(timer(TimerCommand::Tick), None, end, "id-2");
        let outgoing: Vec<Outgoing> = outbox.try_iter().collect();
        assert!(outgoing.contains(&Outgoing::Alert(AlertChange {
            cancel: CancelAlerts::Nothing,
            schedule: Some(alert(end + 5 * MINUTE, "Pausa finita. Si riparte?")),
        })));
        let said: Vec<_> = outgoing
            .iter()
            .filter_map(|outgoing| match outgoing {
                Outgoing::Event(broadcast) => broadcast.notification,
                Outgoing::Alert(_) => None,
            })
            .collect();
        assert_eq!(said, ["Focus completato. La pausa è iniziata."]);
    }

    #[test]
    fn the_notifications_setting_switches_the_alert_on_and_off_while_a_phase_runs() {
        let dir = TempDir::new().unwrap();
        let (host, outbox) = open(&dir);
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::All,
                schedule: None
            }],
            "notifications are off by default: nothing is planned",
        );

        let on = Settings {
            notifications: true,
            ..Settings::default()
        };
        host.call_at(
            Request::SetSettings { settings: on },
            Some(0),
            T0 + MINUTE,
            "id-2",
        );
        let planned = alert(T0 + 25 * MINUTE, FOCUS_THEN_BREAK);
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::Nothing,
                schedule: Some(planned.clone())
            }]
        );

        host.call_at(
            Request::SetSettings {
                settings: Settings::default(),
            },
            Some(0),
            T0 + 2 * MINUTE,
            "id-3",
        );
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::One(planned.id),
                schedule: None
            }]
        );
    }

    #[test]
    fn the_first_call_after_a_restart_replaces_what_the_previous_run_left_scheduled() {
        let dir = TempDir::new().unwrap();
        {
            let (host, _outbox) = open_notifying(&dir, Settings::default());
            host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        }
        let end = T0 + 25 * MINUTE;

        // Reopened while the phase is still running: the alert is armed again.
        {
            let (host, outbox) = open(&dir);
            host.call_at(Request::GetSnapshot, Some(0), T0 + 10 * MINUTE, "id-2");
            assert_eq!(
                alert_changes(&outbox),
                [AlertChange {
                    cancel: CancelAlerts::All,
                    schedule: Some(alert(end, FOCUS_THEN_BREAK))
                }],
            );
        }

        // Reopened after the end: the phase is completed by that call, nothing to plan.
        let (host, outbox) = open(&dir);
        host.call_at(Request::GetSnapshot, Some(0), end + 60 * MINUTE, "id-3");
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::All,
                schedule: None
            }]
        );
        host.call_at(Request::GetSnapshot, Some(0), end + 61 * MINUTE, "id-4");
        assert_eq!(
            alert_changes(&outbox),
            [],
            "only the first call wipes the slate"
        );
    }

    #[test]
    fn an_overdue_phase_that_could_not_be_completed_has_no_alert_in_the_past() {
        let dir = TempDir::new().unwrap();
        let (host, outbox) = open_notifying(&dir, Settings::default());
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        outbox.try_iter().for_each(drop);
        host.lock().engine.store().refuse_session_writes();

        host.call_at(
            timer(TimerCommand::Tick),
            None,
            T0 + 25 * MINUTE + 1,
            "id-2",
        );
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange { cancel: CancelAlerts::Nothing, schedule: None }],
            "the alert for the planned end is the system's by now; no new one for a time that has passed",
        );
    }

    #[test]
    fn alert_ids_are_positive_and_differ_from_one_phase_to_the_next() {
        let first = alert(T0, FOCUS_THEN_BREAK);
        let next = alert(T0 + MINUTE, FOCUS_THEN_BREAK);
        assert!(first.id > 0 && next.id > 0);
        assert_ne!(first.id, next.id);
        assert_eq!(
            alert(T0 + 999, FOCUS_THEN_BREAK).id,
            first.id,
            "one id per second"
        );
        for at_ms in [i64::MIN, -1, 0, i64::MAX] {
            assert!(alert(at_ms, FOCUS_THEN_BREAK).id >= 0, "{at_ms}");
        }
    }

    #[test]
    fn the_alert_reaches_the_phone_as_a_one_shot_schedule_at_the_end_of_the_phase() {
        // The phase ends at 2026-12-09T10:25:00.250Z.
        let at_ms = 1_796_811_900_250;
        let schedule = mobile_alerts::schedule_of(&alert(at_ms, FOCUS_THEN_BREAK)).unwrap();
        // This is the JSON the Android side of the notification plugin receives. Its
        // parser reads the digits after the point as a count of milliseconds, so they
        // must all be zero: "00.250000000" would fire almost three days late.
        assert_eq!(
            serde_json::to_value(&schedule).unwrap(),
            serde_json::json!({
                "at": { "date": "2026-12-09T10:25:01.000000000Z", "repeating": false, "allowWhileIdle": true }
            }),
        );
        assert!(
            mobile_alerts::schedule_of(&alert(i64::MAX, FOCUS_THEN_BREAK)).is_none(),
            "no panic on an absurd time"
        );
        assert!(mobile_alerts::schedule_of(&alert(i64::MIN, FOCUS_THEN_BREAK)).is_none());
    }

    #[test]
    fn the_alert_never_fires_before_the_phase_ends_and_at_most_a_second_after() {
        let second = |at_ms: i64| {
            mobile_alerts::fire_time(&alert(at_ms, FOCUS_THEN_BREAK))
                .unwrap()
                .unix_timestamp()
        };
        assert_eq!(second(T0), T0 / 1_000, "a whole second stays where it is");
        assert_eq!(second(T0 + 1), T0 / 1_000 + 1);
        assert_eq!(second(T0 + 999), T0 / 1_000 + 1);
        assert_eq!(second(T0 + 1_000), T0 / 1_000 + 1);
        assert_eq!(second(-1), 0, "before 1970 too");
        for at_ms in [T0, T0 + 1, T0 + 500, T0 + 999] {
            let fires_at_ms = second(at_ms) * 1_000;
            assert!(
                (at_ms..at_ms + 1_000).contains(&fires_at_ms),
                "{at_ms} -> {fires_at_ms}"
            );
        }
    }

    #[test]
    fn ios_gets_the_wall_clock_time_its_side_of_the_plugin_expects() {
        // 2026-12-09T10:25:00Z, planned on a phone in Italy (UTC+1) and one in New York (UTC-5).
        let at_ms = 1_796_811_900_000;
        let moment = mobile_alerts::fire_time(&alert(at_ms, FOCUS_THEN_BREAK)).unwrap();
        let read_as = |tz_offset_min: i32| {
            let shown = mobile_alerts::as_the_ios_plugin_reads_it(moment, tz_offset_min).unwrap();
            (shown.hour(), shown.minute(), shown.second())
        };
        assert_eq!(
            read_as(60),
            (11, 25, 0),
            "10:25 UTC is 11:25 on the phone's clock in Italy"
        );
        assert_eq!(read_as(-300), (5, 25, 0));
        assert_eq!(read_as(0), (10, 25, 0));
        // The offset travels with the alert, limited to what a real time zone can be.
        assert_eq!(
            PhaseEndAlert::new(at_ms, FOCUS_THEN_BREAK, 60).tz_offset_min,
            60
        );
        assert_eq!(
            PhaseEndAlert::new(at_ms, FOCUS_THEN_BREAK, i32::MAX).tz_offset_min,
            MAX_TZ_OFFSET_MIN
        );
        assert_eq!(
            PhaseEndAlert::new(at_ms, FOCUS_THEN_BREAK, i32::MIN).tz_offset_min,
            -MAX_TZ_OFFSET_MIN
        );
    }

    #[test]
    fn after_a_restart_only_the_last_alert_still_to_come_is_cancelled() {
        use mobile_alerts::{left_over, remembered};

        let planned = alert(T0 + 25 * 60_000, FOCUS_THEN_BREAK);
        let saved = remembered(&planned);
        assert_eq!(
            left_over(Some(&saved), T0),
            Some(planned.id),
            "still to come: cancelled"
        );
        assert_eq!(
            left_over(Some(&saved), planned.at_ms),
            None,
            "its time has come: the system's now"
        );
        assert_eq!(left_over(None, T0), None, "nothing was ever scheduled");
        for damaged in ["", "12", "x 1", "1 y", "99999999999 1"] {
            assert_eq!(left_over(Some(damaged), T0), None, "{damaged:?}");
        }
    }

    #[test]
    fn the_last_alert_is_remembered_next_to_the_engines_values() {
        use mobile_alerts::{left_over, remembered, LAST_ALERT_KEY};

        let dir = TempDir::new().unwrap();
        let (host, _outbox) = open(&dir);
        let planned = alert(T0, FOCUS_THEN_BREAK);
        host.kv_put(LAST_ALERT_KEY, &remembered(&planned)).unwrap();
        assert_eq!(
            left_over(host.kv_get(LAST_ALERT_KEY).as_deref(), T0 - 1),
            Some(planned.id)
        );
        for core_key in [keys::SETTINGS, keys::PREFS, keys::TIMER, keys::DEVICE_ID] {
            assert_ne!(LAST_ALERT_KEY, core_key, "not one of the core's keys");
        }
    }

    #[test]
    fn a_change_of_time_zone_plans_the_alert_again() {
        let dir = TempDir::new().unwrap();
        let (host, outbox) = open_notifying(&dir, Settings::default());
        host.call_at(timer(TimerCommand::Start), Some(60), T0, "id-1");
        let end = T0 + 25 * MINUTE;
        outbox.try_iter().for_each(drop);

        // The windows now report another offset (travel, or the clocks changed).
        host.call_at(Request::GetSnapshot, Some(120), T0 + MINUTE, "id-2");
        let before = PhaseEndAlert::new(end, FOCUS_THEN_BREAK, 60);
        let after = PhaseEndAlert::new(end, FOCUS_THEN_BREAK, 120);
        assert_eq!(
            alert_changes(&outbox),
            [AlertChange {
                cancel: CancelAlerts::One(before.id),
                schedule: Some(after)
            }]
        );
    }

    /// What the host wrote to its log on this thread since the last look.
    fn logged() -> Vec<String> {
        LOGGED.with(|lines| lines.borrow_mut().drain(..).collect())
    }

    #[test]
    fn a_request_that_cannot_be_read_gets_the_fixed_sentence_and_the_reason_goes_to_the_log() {
        let dir = TempDir::new().unwrap();
        let (host, outbox) = open(&dir);
        logged();

        let unreadable =
            serde_json::json!({ "request": { "type": "launch_rockets" }, "tz_offset_min": 60 });
        let refused = host.call_json(unreadable);
        assert_eq!(
            refused.response,
            Response::Error {
                message: pk_core::messages::INVALID_REQUEST.to_string()
            },
            "the parser's words (English, technical) are not for the user",
        );
        assert!(refused.events.is_empty());
        assert_eq!(outbox.try_iter().count(), 0, "the engine was not called");
        let lines = logged();
        assert_eq!(lines.len(), 1, "{lines:?}");
        assert!(lines[0].starts_with("invalid request: "), "{lines:?}");
        assert!(
            lines[0].contains("launch_rockets"),
            "the log says what was wrong: {lines:?}"
        );

        let readable =
            serde_json::json!({ "request": { "type": "get_snapshot" }, "tz_offset_min": 60 });
        let answered = host.call_json(readable);
        assert!(
            matches!(answered.response, Response::Snapshot { .. }),
            "{:?}",
            answered.response
        );
        assert_eq!(
            host.lock().tz_offset_min,
            60,
            "the offset of the window came with it"
        );
        assert_eq!(logged(), [] as [String; 0]);
    }

    #[test]
    fn the_technical_reason_of_a_failed_call_goes_to_the_log_not_to_the_user() {
        let dir = TempDir::new().unwrap();
        let (host, _events) = open(&dir);
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        assert_eq!(
            logged(),
            [] as [String; 0],
            "nothing to say about a call that worked"
        );
        // Make the store refuse the completed session, as a full disk would.
        host.lock().engine.store().refuse_session_writes();

        let outcome = host.call_at(Request::GetStats, Some(0), T0 + 25 * MINUTE, "id-2");
        assert_eq!(
            outcome.response,
            Response::Error {
                message: pk_core::messages::STORAGE_FAILED.to_string()
            },
        );
        let lines = logged();
        assert_eq!(lines.len(), 1, "{lines:?}");
        assert!(
            lines[0].starts_with("get_stats: "),
            "which call it was: {lines:?}"
        );
        assert!(
            lines[0].contains("session refused"),
            "and the store's own words: {lines:?}"
        );
    }

    #[test]
    fn the_log_names_a_request_without_repeating_what_the_user_wrote() {
        let secret = "piano segreto";
        let requests = [
            timer(TimerCommand::SetTask {
                task: secret.to_string(),
            }),
            Request::UpdateSessionTask {
                id: "id-1".to_string(),
                task: secret.to_string(),
            },
            Request::Import {
                data: secret.to_string(),
            },
            Request::PreviewImport {
                data: secret.to_string(),
            },
        ];
        for request in requests {
            let kind = request_kind(&request);
            // The same word the wire format uses for the request.
            assert_eq!(serde_json::to_value(&request).unwrap()["type"], kind);
            assert!(!kind.contains(secret));
        }
    }

    #[test]
    fn host_ticks_reuse_the_last_offset_a_window_sent() {
        let dir = TempDir::new().unwrap();
        let (host, events) = open(&dir);
        let settings = Settings {
            auto_start_breaks: true,
            ..Settings::default()
        };
        host.call_at(Request::SetSettings { settings }, Some(120), T0, "id-0");
        host.call_at(timer(TimerCommand::Start), Some(120), T0, "id-1");
        host.call_at(timer(TimerCommand::Tick), None, T0 + 25 * MINUTE, "id-2");
        events.try_iter().for_each(drop);

        // The break started by the host's own tick must carry the same local offset.
        host.call_at(timer(TimerCommand::Tick), None, T0 + 30 * MINUTE, "id-3");
        let sent: Vec<Broadcast> = sent(&events);
        let Event::PhaseCompleted { session, .. } = &sent[0].event else {
            unreachable!()
        };
        assert_eq!(session.phase, Phase::ShortBreak);
        assert_eq!(session.tz_offset_min, 120);
    }

    #[test]
    fn a_running_timer_survives_a_restart_and_is_completed_by_the_first_call() {
        let dir = TempDir::new().unwrap();
        {
            let (host, _events) = open(&dir);
            host.call_at(timer(TimerCommand::Start), Some(60), T0, "id-1");
        }

        let (host, events) = open(&dir);
        let outcome = host.call_at(Request::GetSnapshot, Some(60), T0 + 2 * 60 * MINUTE, "id-2");
        let Response::Snapshot { snapshot } = outcome.response else {
            panic!("expected a snapshot")
        };
        assert_eq!(snapshot.timer.status, TimerStatus::Idle);
        assert_eq!(snapshot.timer.phase, Phase::ShortBreak);
        assert_eq!(
            snapshot.today.pomodoros, 1,
            "the overdue session was recorded before the snapshot was taken"
        );
        assert_eq!(kinds(&sent(&events))[0], "phase_completed");
    }

    #[test]
    fn host_values_live_next_to_the_engines_in_kv() {
        let dir = TempDir::new().unwrap();
        {
            let (host, _events) = open(&dir);
            assert_eq!(host.kv_get("mini_pos"), None);
            host.kv_put("mini_pos", "{\"x\":1,\"y\":2}").unwrap();
        }
        let (host, _events) = open(&dir);
        assert_eq!(
            host.kv_get("mini_pos").as_deref(),
            Some("{\"x\":1,\"y\":2}")
        );
    }

    #[test]
    fn wake_returns_when_the_clock_reaches_the_time() {
        let wake = Wake::default();
        let clock = AtomicI64::new(1_000);
        wake.set(Some(1_040));
        let started = Instant::now();
        // The clock advances 10 ms per look: due on the fifth look, after four short naps.
        wake.wait_due(|| clock.fetch_add(10, Ordering::SeqCst));
        assert!(clock.load(Ordering::SeqCst) >= 1_040);
        assert!(started.elapsed() < Duration::from_secs(2));
        assert_eq!(*wake.at_ms.lock().unwrap(), None, "a wake-up fires once");
    }

    #[test]
    fn wake_can_be_replaced_while_a_thread_is_waiting() {
        let wake = Arc::new(Wake::default());
        let real = || now_ms();
        // Far in the future: the waiter must not return for this one.
        wake.set(Some(now_ms() + 3_600_000));
        let waiter = {
            let wake = Arc::clone(&wake);
            std::thread::spawn(move || {
                wake.wait_due(real);
                Instant::now()
            })
        };
        std::thread::sleep(Duration::from_millis(50));
        assert!(!waiter.is_finished(), "an hour has not passed");

        let replaced = Instant::now();
        wake.set(None);
        std::thread::sleep(Duration::from_millis(50));
        assert!(!waiter.is_finished(), "a cancelled wake-up never fires");

        wake.set(Some(now_ms() + 30));
        let fired = waiter.join().unwrap();
        assert!(fired.duration_since(replaced) >= Duration::from_millis(70));
        assert!(fired.duration_since(replaced) < Duration::from_secs(3));
    }

    #[test]
    fn an_overdue_wake_up_that_made_no_progress_is_retried_later_not_at_once() {
        let dir = TempDir::new().unwrap();
        let (host, _events) = open(&dir);
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        // Make the store refuse the completed session, as a full disk would.
        host.lock().engine.store().refuse_session_writes();

        let due = T0 + 25 * MINUTE;
        let outcome = host.call_at(timer(TimerCommand::Tick), None, due + 1, "id-2");
        assert!(
            matches!(outcome.response, Response::Error { .. }),
            "{:?}",
            outcome.response
        );
        assert_eq!(wake_of(&host), Some(due + 1 + RETRY_MS));
    }
}
