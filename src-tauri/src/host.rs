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

use std::path::Path;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use pk_core::{Ctx, Engine, Envelope, Event, Outcome, Request, Response, Store, StoreResult, TimerCommand};
use tauri::{AppHandle, Emitter, Manager};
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
    /// Body of the system notification to show with it, if any.
    pub notification: Option<&'static str>,
}

struct Core {
    engine: Engine<SqliteStore>,
    /// The last UTC offset a window sent. Ticks made by the host itself reuse it.
    tz_offset_min: i32,
}

pub struct Host {
    core: Mutex<Core>,
    wake: Wake,
    outbox: Sender<Broadcast>,
}

impl Host {
    /// Opens (or creates) the database and loads the engine. The receiver yields every
    /// event the engine produces from now on, in the order it produced them.
    pub fn open(db_path: &Path) -> StoreResult<(Self, Receiver<Broadcast>)> {
        let store = SqliteStore::open(db_path)?;
        let engine = Engine::new(store, &new_id())?;
        let (outbox, events) = mpsc::channel();
        let host = Self {
            core: Mutex::new(Core { engine, tz_offset_min: 0 }),
            wake: Wake::default(),
            outbox,
        };
        Ok((host, events))
    }

    /// Runs one request now. `tz_offset_min` is `Some` when a window made the call.
    pub fn call(&self, request: Request, tz_offset_min: Option<i32>) -> Outcome {
        self.call_at(request, tz_offset_min, now_ms(), &new_id())
    }

    /// The host's own heartbeat: completes the running phase if its time is up.
    pub fn tick(&self) -> Outcome {
        self.call(Request::Timer { command: TimerCommand::Tick }, None)
    }

    fn call_at(&self, request: Request, tz_offset_min: Option<i32>, now_ms: i64, new_id: &str) -> Outcome {
        let mut core = self.lock();
        if let Some(offset) = tz_offset_min {
            core.tz_offset_min = offset;
        }
        let ctx = Ctx { now_ms, tz_offset_min: core.tz_offset_min, new_id: new_id.to_string() };
        let outcome = core.engine.handle(request, &ctx);

        // Queued while the engine is still locked: two concurrent calls can never have
        // their events interleaved or reordered.
        let notifications = core.engine.settings().notifications;
        for event in &outcome.events {
            let notification = match event {
                Event::PhaseCompleted { phase, next_phase, auto_started, .. } if notifications => {
                    Some(msg::phase_completed(*phase, *next_phase, *auto_started))
                }
                _ => None,
            };
            // Fails only when the receiving thread is gone, i.e. the app is closing.
            let _ = self.outbox.send(Broadcast { event: event.clone(), notification });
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

    /// A value the host keeps next to the engine's own (e.g. the mini window position).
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
                None => self.changed.wait(at_ms).unwrap_or_else(PoisonError::into_inner),
                Some(due) => {
                    let left = due.saturating_sub(clock());
                    if left <= 0 {
                        *at_ms = None;
                        return;
                    }
                    let nap = Duration::from_millis(left.min(MAX_SLEEP_MS) as u64);
                    self.changed.wait_timeout(at_ms, nap).unwrap_or_else(PoisonError::into_inner).0
                }
            };
        }
    }
}

pub fn now_ms() -> i64 {
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(since) => i64::try_from(since.as_millis()).unwrap_or(i64::MAX),
        // A clock set before 1970.
        Err(before) => i64::try_from(before.duration().as_millis()).map(|ms| -ms).unwrap_or(i64::MIN),
    }
}

fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn error_outcome(message: String) -> Outcome {
    Outcome { response: Response::Error { message }, events: Vec::new() }
}

/// Thread body: sends `Tick` whenever the running phase is due. Never returns.
pub fn tick_on_time(app: AppHandle) {
    let host = app.state::<Host>();
    loop {
        host.wait_until_due();
        host.tick();
    }
}

/// Thread body: delivers every core event to all windows, and shows the notification
/// that goes with it. Returns when the host is dropped.
pub fn broadcast_events(app: AppHandle, events: Receiver<Broadcast>) {
    for Broadcast { event, notification } in events {
        if let Err(error) = app.emit(EVENT_NAME, &event) {
            eprintln!("[pk] could not emit an event: {error}");
        }
        if let Some(body) = notification {
            notify(&app, body);
        }
    }
}

fn notify(app: &AppHandle, body: &str) {
    // The title is the product name, which lives in tauri.conf.json only.
    let title = app
        .config()
        .product_name
        .clone()
        .unwrap_or_else(|| app.package_info().name.clone());
    if let Err(error) = app.notification().builder().title(title).body(body).show() {
        eprintln!("[pk] could not show the notification: {error}");
    }
}

/// The one door of the UI into the core: `envelope` is an [`Envelope`], the result an
/// [`Outcome`]. The events of the outcome are also emitted to every window as [`EVENT_NAME`].
#[tauri::command(async)]
pub fn pk_call(app: AppHandle, envelope: serde_json::Value) -> serde_json::Value {
    let outcome = match (app.try_state::<Host>(), serde_json::from_value::<Envelope>(envelope)) {
        (None, _) => error_outcome(msg::NOT_READY.to_string()),
        (Some(_), Err(error)) => error_outcome(format!("{}: {error}", pk_core::messages::INVALID_REQUEST)),
        (Some(host), Ok(envelope)) => host.call(envelope.request, Some(envelope.tz_offset_min)),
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

    const T0: i64 = 1_796_800_000_000;
    const MINUTE: i64 = 60_000;

    fn timer(command: TimerCommand) -> Request {
        Request::Timer { command }
    }

    fn open(dir: &TempDir) -> (Host, Receiver<Broadcast>) {
        Host::open(&dir.path().join(DB_FILE_NAME)).unwrap()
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
        assert_eq!(kinds(&events.try_iter().collect::<Vec<_>>()), ["timer_changed"]);

        host.call_at(timer(TimerCommand::Pause), Some(60), T0 + MINUTE, "id-2");
        assert_eq!(wake_of(&host), None, "nothing to wake up for while paused");

        host.call_at(timer(TimerCommand::Resume), Some(60), T0 + 10 * MINUTE, "id-3");
        assert_eq!(wake_of(&host), Some(T0 + 34 * MINUTE), "the pause pushed the end back");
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
        let sent: Vec<Broadcast> = events.try_iter().collect();

        assert_eq!(kinds(&sent), ["phase_completed", "timer_changed", "data_changed"]);
        assert_eq!(outcome.events, sent.iter().map(|b| b.event.clone()).collect::<Vec<_>>());
        let Event::PhaseCompleted { session, next_phase, .. } = &sent[0].event else { unreachable!() };
        assert_eq!(session.ended_at_ms, T0 + 25 * MINUTE);
        assert_eq!(session.tz_offset_min, -300, "the offset the window sent at Start");
        assert_eq!(*next_phase, Phase::ShortBreak);
        assert_eq!(wake_of(&host), None, "the break waits for the user");
        assert!(sent.iter().all(|b| b.notification.is_none()), "notifications are off by default");
    }

    #[test]
    fn a_notification_goes_with_phase_completed_only_when_enabled() {
        let dir = TempDir::new().unwrap();
        let (host, events) = open(&dir);
        let settings = Settings { notifications: true, auto_start_breaks: true, ..Settings::default() };
        host.call_at(Request::SetSettings { settings }, Some(0), T0, "id-0");
        host.call_at(timer(TimerCommand::Start), Some(0), T0, "id-1");
        events.try_iter().for_each(drop);

        host.call_at(timer(TimerCommand::Tick), None, T0 + 25 * MINUTE, "id-2");
        let sent: Vec<Broadcast> = events.try_iter().collect();

        assert_eq!(sent[0].notification, Some("Focus completato. La pausa è iniziata."));
        assert!(sent[1..].iter().all(|b| b.notification.is_none()), "one notification per completion");
        assert_eq!(wake_of(&host), Some(T0 + 30 * MINUTE), "the auto-started break gets its own wake-up");
    }

    #[test]
    fn host_ticks_reuse_the_last_offset_a_window_sent() {
        let dir = TempDir::new().unwrap();
        let (host, events) = open(&dir);
        let settings = Settings { auto_start_breaks: true, ..Settings::default() };
        host.call_at(Request::SetSettings { settings }, Some(120), T0, "id-0");
        host.call_at(timer(TimerCommand::Start), Some(120), T0, "id-1");
        host.call_at(timer(TimerCommand::Tick), None, T0 + 25 * MINUTE, "id-2");
        events.try_iter().for_each(drop);

        // The break started by the host's own tick must carry the same local offset.
        host.call_at(timer(TimerCommand::Tick), None, T0 + 30 * MINUTE, "id-3");
        let sent: Vec<Broadcast> = events.try_iter().collect();
        let Event::PhaseCompleted { session, .. } = &sent[0].event else { unreachable!() };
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
        let Response::Snapshot { snapshot } = outcome.response else { panic!("expected a snapshot") };
        assert_eq!(snapshot.timer.status, TimerStatus::Idle);
        assert_eq!(snapshot.timer.phase, Phase::ShortBreak);
        assert_eq!(snapshot.today.pomodoros, 1, "the overdue session was recorded before the snapshot was taken");
        assert_eq!(kinds(&events.try_iter().collect::<Vec<_>>())[0], "phase_completed");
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
        assert_eq!(host.kv_get("mini_pos").as_deref(), Some("{\"x\":1,\"y\":2}"));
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
        assert!(matches!(outcome.response, Response::Error { .. }), "{:?}", outcome.response);
        assert_eq!(wake_of(&host), Some(due + 1 + RETRY_MS));
    }
}
