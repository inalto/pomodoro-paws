//! The two windows of the desktop app: `main`, and `mini` — a small square that stays on
//! top of everything with only the character and the time.
//!
//! Rules kept here:
//! - exactly one of the two is on screen: showing the mini hides main, and the other way round;
//! - the mini is described in `tauri.conf.json` (`create: false`) and built on first use;
//!   afterwards it is only hidden, so it comes back instantly and where it was;
//! - its position is remembered in kv `mini_pos` and reused only if it is still on a
//!   connected monitor;
//! - the app never survives without a window: closing main quits, closing the mini brings
//!   main back.
//!
//! Phones have no floating windows: there the two commands exist but answer with an error.

use tauri::{AppHandle, Window, WindowEvent};

#[cfg(any(desktop, test))]
pub const MAIN: &str = "main";
#[cfg(any(desktop, test))]
pub const MINI: &str = "mini";

/// Shows the mini window (creating it the first time) and hides the main one.
#[tauri::command(async)]
pub fn mini_show(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        desktop::show_mini(&app).map_err(desktop::failed)
    }
    #[cfg(mobile)]
    {
        let _ = app;
        Err(crate::messages::MINI_UNSUPPORTED.to_string())
    }
}

/// Hides the mini window and brings the main one back, focused.
#[tauri::command(async)]
pub fn mini_hide(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        desktop::hide_mini(&app).map_err(desktop::failed)
    }
    #[cfg(mobile)]
    {
        let _ = app;
        Err(crate::messages::MINI_UNSUPPORTED.to_string())
    }
}

/// Call once at startup, before any window event can arrive.
pub fn setup(app: &AppHandle) {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        app.manage(desktop::MiniState::default());
    }
    #[cfg(mobile)]
    let _ = app;
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    #[cfg(desktop)]
    desktop::on_window_event(window, event);
    #[cfg(mobile)]
    let _ = (window, event);
}

/// Call when the app is about to exit: a position still waiting to be saved is written now.
pub fn before_exit(app: &AppHandle) {
    #[cfg(desktop)]
    desktop::save_position_now(app);
    #[cfg(mobile)]
    let _ = app;
}

#[cfg(desktop)]
mod desktop {
    use std::sync::{Mutex, MutexGuard, PoisonError};
    use std::time::Instant;

    use tauri::{
        AppHandle, Manager, Monitor, PhysicalPosition, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
    };

    use super::geometry::{self, Point, Rect};
    use super::tracking::{Settled, Tracker, SETTLE};
    use super::{MAIN, MINI};
    use crate::host::Host;
    use crate::messages as msg;

    /// kv key of the remembered position: `{"x":…,"y":…}` in physical pixels.
    const MINI_POS_KEY: &str = "mini_pos";
    /// Gap between a freshly placed mini window and the screen edges, in logical pixels.
    const EDGE_MARGIN: f64 = 24.0;

    #[derive(Default)]
    pub struct MiniState {
        /// Serializes `mini_show` / `mini_hide`. Never taken by window-event handlers: those
        /// run on the main thread, which the commands wait on.
        gate: Mutex<()>,
        position: Mutex<Tracker>,
    }

    fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
        mutex.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn failed(error: tauri::Error) -> String {
        format!("{}: {error}", msg::MINI_FAILED)
    }

    pub fn show_mini(app: &AppHandle) -> tauri::Result<()> {
        let state = app.state::<MiniState>();
        let _gate = lock(&state.gate);
        let (mini, created) = match app.get_webview_window(MINI) {
            Some(mini) => (mini, false),
            None => {
                let config = app
                    .config()
                    .app
                    .windows
                    .iter()
                    .find(|window| window.label == MINI)
                    .ok_or(tauri::Error::WindowNotFound)?;
                (WebviewWindowBuilder::from_config(app, config)?.build()?, true)
            }
        };
        place(app, &mini, created);
        mini.show()?;
        // Some window managers drop the flag while a window is hidden.
        mini.set_always_on_top(true)?;
        let _ = mini.set_focus();
        // Main goes away only once the mini is really there.
        if let Some(main) = app.get_webview_window(MAIN) {
            main.hide()?;
        }
        Ok(())
    }

    pub fn hide_mini(app: &AppHandle) -> tauri::Result<()> {
        let state = app.state::<MiniState>();
        let _gate = lock(&state.gate);
        swap_back_to_main(app)
    }

    /// Main first, then the mini: there is never a moment with no window on screen.
    fn swap_back_to_main(app: &AppHandle) -> tauri::Result<()> {
        save_position_now(app);
        if let Some(main) = app.get_webview_window(MAIN) {
            main.show()?;
            let _ = main.unminimize();
            let _ = main.set_focus();
        }
        if let Some(mini) = app.get_webview_window(MINI) {
            mini.hide()?;
        }
        Ok(())
    }

    fn mini_is_visible(app: &AppHandle) -> bool {
        app.get_webview_window(MINI)
            .and_then(|mini| mini.is_visible().ok())
            .unwrap_or(false)
    }

    pub fn on_window_event(window: &Window, event: &WindowEvent) {
        let app = window.app_handle();
        match (window.label(), event) {
            (MINI, WindowEvent::Moved(at)) => moved(app, Point { x: at.x, y: at.y }),
            (MINI, WindowEvent::CloseRequested { api, .. }) => {
                // Alt+F4 on the mini means "back to the app", not "quit from a hidden window".
                api.prevent_close();
                if let Err(error) = swap_back_to_main(app) {
                    eprintln!("[pk] could not bring the main window back: {error}");
                }
            }
            (MAIN, WindowEvent::CloseRequested { api, .. }) if mini_is_visible(app) => {
                // The timer lives on in the mini window.
                api.prevent_close();
                let _ = window.hide();
            }
            (MAIN, WindowEvent::Destroyed) => {
                // A hidden mini window would keep the process alive with nothing on screen.
                save_position_now(app);
                app.exit(0);
            }
            _ => {}
        }
    }

    // --- Position -----------------------------------------------------------

    fn monitor_rect(monitor: &Monitor) -> Rect {
        let (at, size) = (monitor.position(), monitor.size());
        Rect { x: at.x, y: at.y, width: size.width, height: size.height }
    }

    fn work_rect(monitor: &Monitor) -> Rect {
        let area = monitor.work_area();
        Rect { x: area.position.x, y: area.position.y, width: area.size.width, height: area.size.height }
    }

    /// Puts the mini window where the user left it, if that place still exists; otherwise
    /// in the bottom-right corner of the screen the main window is on.
    fn place(app: &AppHandle, mini: &WebviewWindow, created: bool) {
        let Ok(size) = mini.outer_size() else { return };
        let size = (size.width, size.height);
        let screens: Vec<Rect> = mini
            .available_monitors()
            .map(|monitors| monitors.iter().map(monitor_rect).collect())
            .unwrap_or_default();

        let remembered = if created {
            saved_position(app)
        } else {
            mini.outer_position().ok().map(|at| Point { x: at.x, y: at.y })
        };
        if let Some(at) = remembered.filter(|at| geometry::is_on_screen(*at, size, &screens)) {
            if created {
                let _ = mini.set_position(PhysicalPosition::new(at.x, at.y));
            }
            return;
        }

        let main = app.get_webview_window(MAIN);
        let monitor = main
            .as_ref()
            .and_then(|main| main.current_monitor().ok().flatten())
            .or_else(|| mini.primary_monitor().ok().flatten())
            .or_else(|| mini.available_monitors().ok().and_then(|all| all.into_iter().next()));
        if let Some(monitor) = monitor {
            let margin = (EDGE_MARGIN * monitor.scale_factor()).round() as i32;
            let at = geometry::bottom_right(work_rect(&monitor), size, margin);
            let _ = mini.set_position(PhysicalPosition::new(at.x, at.y));
        }
    }

    fn saved_position(app: &AppHandle) -> Option<Point> {
        let json = app.try_state::<Host>()?.kv_get(MINI_POS_KEY)?;
        serde_json::from_str(&json).ok()
    }

    fn persist(app: &AppHandle, at: Point) {
        let Some(host) = app.try_state::<Host>() else { return };
        let saved = serde_json::to_string(&at)
            .map_err(|error| error.to_string())
            .and_then(|json| host.kv_put(MINI_POS_KEY, &json).map_err(|error| error.to_string()));
        if let Err(error) = saved {
            eprintln!("[pk] could not save the mini window position: {error}");
        }
    }

    /// A drag produces a burst of moves: remember the last one and write it once the
    /// window has been still for a moment.
    fn moved(app: &AppHandle, at: Point) {
        if geometry::is_minimized_sentinel(at) {
            return;
        }
        let start_saver = lock(&app.state::<MiniState>().position).moved(at, Instant::now());
        if start_saver {
            let saver_app = app.clone();
            let spawned = std::thread::Builder::new()
                .name("pk-mini-position".to_string())
                .spawn(move || save_when_settled(saver_app));
            if spawned.is_err() {
                // No thread: the position is still written when the mini is hidden or the app exits.
                lock(&app.state::<MiniState>().position).saver_stopped();
            }
        }
    }

    fn save_when_settled(app: AppHandle) {
        let state = app.state::<MiniState>();
        loop {
            std::thread::sleep(SETTLE);
            let settled = lock(&state.position).settle(Instant::now());
            match settled {
                Settled::NotYet => continue,
                Settled::Done(Some(at)) => persist(&app, at),
                Settled::Done(None) => {}
            }
            return;
        }
    }

    pub fn save_position_now(app: &AppHandle) {
        let Some(state) = app.try_state::<MiniState>() else { return };
        let pending = lock(&state.position).take();
        if let Some(at) = pending {
            persist(app, at);
        }
    }
}

/// Debounce of the mini window position, kept free of threads and windows so it can be tested.
#[cfg(any(desktop, test))]
mod tracking {
    use std::time::{Duration, Instant};

    use super::geometry::Point;

    /// How long the window must stay still before its position is written.
    pub const SETTLE: Duration = Duration::from_millis(400);

    #[derive(Debug, PartialEq)]
    pub enum Settled {
        /// The window moved again less than [`SETTLE`] ago: look again later.
        NotYet,
        /// The saver is done; `Some` = the position to write.
        Done(Option<Point>),
    }

    #[derive(Debug, Default)]
    pub struct Tracker {
        /// The last position that has not been written yet.
        unsaved: Option<Point>,
        moved_at: Option<Instant>,
        saver_running: bool,
    }

    impl Tracker {
        /// Records a move. Returns `true` when the caller must start a saver.
        pub fn moved(&mut self, at: Point, now: Instant) -> bool {
            self.unsaved = Some(at);
            self.moved_at = Some(now);
            !std::mem::replace(&mut self.saver_running, true)
        }

        /// Called by the saver after each wait.
        pub fn settle(&mut self, now: Instant) -> Settled {
            let still_moving = self
                .moved_at
                .is_some_and(|at| now.saturating_duration_since(at) < SETTLE);
            if still_moving && self.unsaved.is_some() {
                return Settled::NotYet;
            }
            self.saver_running = false;
            Settled::Done(self.unsaved.take())
        }

        /// The position still to be written, for an immediate save (hide, exit).
        pub fn take(&mut self) -> Option<Point> {
            self.unsaved.take()
        }

        /// The saver could not be started.
        pub fn saver_stopped(&mut self) {
            self.saver_running = false;
        }
    }
}

/// Screen arithmetic in physical pixels, free of any window so it can be tested.
#[cfg(any(desktop, test))]
mod geometry {
    use serde::{Deserialize, Serialize};

    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
    pub struct Point {
        pub x: i32,
        pub y: i32,
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub struct Rect {
        pub x: i32,
        pub y: i32,
        pub width: u32,
        pub height: u32,
    }

    impl Rect {
        fn contains(&self, x: i64, y: i64) -> bool {
            let (left, top) = (i64::from(self.x), i64::from(self.y));
            x >= left && x < left + i64::from(self.width) && y >= top && y < top + i64::from(self.height)
        }
    }

    /// A window is usable where it is if its centre is on one of the screens (a monitor
    /// may have been unplugged, or the layout changed, since the position was saved).
    pub fn is_on_screen(at: Point, size: (u32, u32), screens: &[Rect]) -> bool {
        let centre_x = i64::from(at.x) + i64::from(size.0) / 2;
        let centre_y = i64::from(at.y) + i64::from(size.1) / 2;
        screens.iter().any(|screen| screen.contains(centre_x, centre_y))
    }

    /// Bottom-right corner of `area`, `margin` away from its edges; never outside its
    /// top-left corner, even on a screen smaller than the window.
    pub fn bottom_right(area: Rect, size: (u32, u32), margin: i32) -> Point {
        let corner = |start: i32, length: u32, window: u32| -> i32 {
            let wanted = i64::from(start) + i64::from(length) - i64::from(window) - i64::from(margin);
            wanted.max(i64::from(start)).clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
        };
        Point { x: corner(area.x, area.width, size.0), y: corner(area.y, area.height, size.1) }
    }

    /// Windows reports a minimized window at (-32000, -32000): not a place to remember.
    pub fn is_minimized_sentinel(at: Point) -> bool {
        at.x <= -32_000 || at.y <= -32_000
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::geometry::{bottom_right, is_minimized_sentinel, is_on_screen, Point, Rect};
    use super::tracking::{Settled, Tracker, SETTLE};

    const MINI_SIZE: (u32, u32) = (180, 180);
    const LAPTOP: Rect = Rect { x: 0, y: 0, width: 1920, height: 1080 };
    /// A second monitor to the left of the first one, taller than it.
    const LEFT: Rect = Rect { x: -2560, y: -200, width: 2560, height: 1440 };

    fn at(x: i32, y: i32) -> Point {
        Point { x, y }
    }

    #[test]
    fn labels_match_the_configuration_file() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let windows = config["app"]["windows"].as_array().unwrap();
        let labels: Vec<&str> = windows.iter().map(|w| w["label"].as_str().unwrap()).collect();
        assert_eq!(labels, [super::MAIN, super::MINI]);

        let mini = &windows[1];
        assert_eq!(mini["create"], false, "the mini window is built on demand");
        assert_eq!(mini["url"], "index.html#/mini");
        assert_eq!((mini["width"].as_u64(), mini["height"].as_u64()), (Some(180), Some(180)));
        for (key, wanted) in [
            ("decorations", false),
            ("transparent", true),
            ("alwaysOnTop", true),
            ("skipTaskbar", true),
            ("resizable", false),
            ("shadow", false),
        ] {
            assert_eq!(mini[key], wanted, "mini.{key}");
        }
    }

    #[test]
    fn a_saved_position_is_reused_only_on_a_connected_screen() {
        assert!(is_on_screen(at(100, 100), MINI_SIZE, &[LAPTOP]));
        assert!(is_on_screen(at(-2000, 300), MINI_SIZE, &[LAPTOP, LEFT]), "negative coordinates are normal");
        assert!(!is_on_screen(at(-2000, 300), MINI_SIZE, &[LAPTOP]), "the left monitor was unplugged");
        assert!(!is_on_screen(at(100, 100), MINI_SIZE, &[]), "no monitor information");
    }

    #[test]
    fn a_window_hanging_over_an_edge_counts_while_its_centre_is_visible() {
        assert!(is_on_screen(at(-80, 500), MINI_SIZE, &[LAPTOP]), "centre at x = 10");
        assert!(!is_on_screen(at(-100, 500), MINI_SIZE, &[LAPTOP]), "centre at x = -10");
        assert!(is_on_screen(at(1829, 989), MINI_SIZE, &[LAPTOP]), "centre on the last pixel");
        assert!(!is_on_screen(at(1830, 500), MINI_SIZE, &[LAPTOP]), "centre one pixel past the right edge");
        assert!(!is_on_screen(at(500, 990), MINI_SIZE, &[LAPTOP]), "centre one pixel past the bottom edge");
        assert!(!is_on_screen(at(i32::MAX, i32::MAX), (u32::MAX, u32::MAX), &[LAPTOP]), "no overflow");
    }

    #[test]
    fn the_default_place_is_the_bottom_right_corner_of_the_work_area() {
        // 1920×1040 work area (a 40 px taskbar at the bottom).
        let work = Rect { x: 0, y: 0, width: 1920, height: 1040 };
        assert_eq!(bottom_right(work, MINI_SIZE, 24), at(1716, 836));
        assert_eq!(bottom_right(LEFT, MINI_SIZE, 24), at(-204, 1036));
        assert!(is_on_screen(bottom_right(LEFT, MINI_SIZE, 24), MINI_SIZE, &[LEFT]));
    }

    #[test]
    fn the_default_place_stays_inside_a_tiny_screen() {
        let tiny = Rect { x: 50, y: 60, width: 100, height: 100 };
        assert_eq!(bottom_right(tiny, MINI_SIZE, 24), at(50, 60));
    }

    #[test]
    fn the_minimized_placeholder_position_is_never_remembered() {
        assert!(is_minimized_sentinel(at(-32_000, -32_000)));
        assert!(!is_minimized_sentinel(at(-2000, 300)));
    }

    #[test]
    fn a_position_round_trips_through_its_kv_form() {
        let json = serde_json::to_string(&at(-12, 34)).unwrap();
        assert_eq!(json, "{\"x\":-12,\"y\":34}");
        assert_eq!(serde_json::from_str::<Point>(&json).unwrap(), at(-12, 34));
        assert!(serde_json::from_str::<Point>("{\"x\":1}").is_err(), "a damaged value is ignored, not guessed");
    }

    #[test]
    fn a_drag_is_saved_once_after_the_window_stops() {
        let start = Instant::now();
        let ms = |n: u64| start + Duration::from_millis(n);
        let mut tracker = Tracker::default();

        assert!(tracker.moved(at(1, 1), ms(0)), "the first move starts the saver");
        assert!(!tracker.moved(at(2, 2), ms(100)), "later moves reuse it");
        assert!(!tracker.moved(at(3, 3), ms(300)));

        assert_eq!(tracker.settle(ms(400)), Settled::NotYet, "moved 100 ms ago");
        assert_eq!(tracker.settle(ms(300) + SETTLE), Settled::Done(Some(at(3, 3))), "only the last position");
        assert!(tracker.moved(at(4, 4), ms(2_000)), "a new drag starts a new saver");
    }

    #[test]
    fn an_immediate_save_leaves_nothing_for_the_saver() {
        let start = Instant::now();
        let mut tracker = Tracker::default();
        tracker.moved(at(5, 6), start);

        assert_eq!(tracker.take(), Some(at(5, 6)), "hide / exit write it at once");
        assert_eq!(tracker.take(), None);
        assert_eq!(tracker.settle(start + Duration::from_millis(1)), Settled::Done(None), "nothing to write twice");
        assert!(tracker.moved(at(7, 8), start + SETTLE), "and the next drag starts a saver again");
    }
}
