//! The two windows of the desktop app: `main`, and `mini` — a small square that stays on
//! top of everything with only the character and the time.
//!
//! Rules kept here:
//! - both are described in `tauri.conf.json` with `create: false` and built by this module:
//!   main at startup ([`open_main`]), the mini on first use; afterwards the mini is only
//!   hidden, so it comes back instantly and where it was;
//! - exactly one of the two is on screen: showing the mini hides main, and the other way round;
//! - the title of main follows the title of its page, so the countdown the page puts in
//!   `document.title` is also what the task bar and the window switcher show;
//! - launching the app again brings the window that is on screen to the front ([`reveal`]);
//! - its position is remembered in kv `mini_pos` and reused only if it is still on a
//!   connected monitor;
//! - the app never survives without a window: closing main quits, closing the mini brings
//!   main back;
//! - the page sends [`MiniOptions`] with every `mini_show` and they are applied each time; on
//!   macOS "every desktop" also lets the mini cover full-screen apps, which needs the app to be
//!   Accessory (no Dock icon) while the mini is shown — only with both options on
//!   ([`hides_dock_icon`]) — and every way back to main restores it. With both options on the
//!   mini is also made a non-activating panel ([`panel`]), above the menu bar level
//!   ([`mini_level`]); with either off it is a plain window again.
//!
//! Phones have no floating windows: there the two commands exist but answer with an error.

use tauri::utils::config::WindowConfig;
use tauri::{AppHandle, WebviewWindowBuilder, Window, WindowEvent};

pub const MAIN: &str = "main";
/// Whether the main window is built transparent. Must agree with `translucencySupport().app`
/// in `src/translucency.ts` (Windows only), which decides whether the app slider is shown.
const MAIN_TRANSPARENT: bool = cfg!(windows);
#[cfg(any(desktop, test))]
pub const MINI: &str = "mini";

/// The description of the window `label` in `tauri.conf.json`.
fn window_config<'a>(app: &'a AppHandle, label: &str) -> tauri::Result<&'a WindowConfig> {
    app.config()
        .app
        .windows
        .iter()
        .find(|window| window.label == label)
        .ok_or(tauri::Error::WindowNotFound)
}

/// Builds the main window. Call once, at startup.
///
/// Tauri would build it by itself from the configuration file; it is built here to give
/// it the one thing that file cannot say: its title follows the page's.
pub fn open_main(app: &AppHandle) -> tauri::Result<()> {
    let configured = window_config(app, MAIN)?;
    let config = main_window_config(configured);
    let builder = WebviewWindowBuilder::from_config(app, &config)?.on_navigation(stays_in_app(app));
    #[cfg(desktop)]
    let builder = builder.on_document_title_changed(|window, document_title| {
        use tauri::Manager;
        let product = window
            .app_handle()
            .config()
            .product_name
            .clone()
            .unwrap_or_default();
        if let Err(error) = window.set_title(titles::native_title(&document_title, &product)) {
            eprintln!("[pk] could not update the window title: {error}");
        }
    });
    let window = builder.build()?;
    #[cfg(desktop)]
    if config.transparent {
        paint_then_show(&window, configured.visible)?;
    }
    #[cfg(not(desktop))]
    let _ = window;
    Ok(())
}

/// Only the app's own pages may be shown in its windows: a link dropped on main (whose webview's
/// own drop handler is off, `dragDropEnabled` in tauri.conf.json; src/dropGuard.ts refuses drops
/// too) or any other way of loading another page is refused, so the app can never be replaced by
/// an outside page with no way back.
fn stays_in_app(app: &AppHandle) -> impl Fn(&tauri::Url) -> bool + Send + 'static {
    let dev = tauri::is_dev()
        .then(|| app.config().build.dev_url.clone())
        .flatten();
    move |url| is_app_page(url, dev.as_ref())
}

/// The app's own origin: `tauri://localhost` (macOS, iOS, Linux), `http(s)://tauri.localhost`
/// (Windows, Android), or the dev server in a development build.
fn is_app_page(url: &tauri::Url, dev: Option<&tauri::Url>) -> bool {
    if dev.is_some_and(|dev| dev.origin() == url.origin()) {
        return true;
    }
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost") && url.port().is_none(),
        // The blank page a webview may load first, or inside a frame: it holds nothing.
        "about" => url.as_str() == "about:blank",
        _ => false,
    }
}

/// The main window as [`open_main`] builds it: its description in `tauri.conf.json`, plus what
/// that file cannot say for one platform only (it has no per-platform switch for one window).
///
/// See-through background (Personalizza → Trasparenza, `src/translucency.ts`): on Windows the
/// window is transparent, and it starts hidden. [`paint_then_show`] gives its webview an opaque
/// background in the colour of the page and only then shows it, so at 100 % nothing ever shows
/// through, not even before the page has painted (half a second on a debug build). The page
/// makes the webview see-through only while the user asks for it. Elsewhere nothing changes,
/// and the page offers no app slider.
fn main_window_config(configured: &WindowConfig) -> WindowConfig {
    let mut config = configured.clone();
    if MAIN_TRANSPARENT {
        config.transparent = true;
        config.visible = false;
    }
    config
}

/// Paints the webview of a window built hidden (see [`main_window_config`]) in the page colour
/// of the system theme, then shows the window if the configuration wants it on screen. Building
/// the window creates its webview synchronously, so the colour is there before the first frame.
#[cfg(desktop)]
fn paint_then_show(window: &tauri::WebviewWindow, visible: bool) -> tauri::Result<()> {
    let dark = matches!(window.theme(), Ok(tauri::Theme::Dark));
    let (r, g, b) = startup_background(dark);
    let webview: &tauri::Webview = window.as_ref();
    if let Err(error) = webview.set_background_color(Some(tauri::window::Color(r, g, b, 255))) {
        eprintln!("[pk] could not paint the main window before its page: {error}");
    }
    if visible {
        window.show()?;
        let _ = window.set_focus();
    }
    Ok(())
}

/// The page colour (`--bg` in `src/styles/tokens.css`) of the light or the dark theme: what the
/// main window shows until its page has painted.
#[cfg(any(desktop, test))]
fn startup_background(dark: bool) -> (u8, u8, u8) {
    if dark {
        (0x1c, 0x22, 0x2d)
    } else {
        (0xfb, 0xf3, 0xe6)
    }
}

/// Brings the app to the front: the mini window if that is the one on screen, otherwise
/// the main one. Called when the user launches the app while it is already running.
#[cfg(desktop)]
pub fn reveal(app: &AppHandle) {
    desktop::reveal(app);
}

/// How the mini window behaves while it is shown (Impostazioni → Mini finestra). Sent by the
/// page with every `mini_show`; a missing field, or no options at all (a page cached from an
/// older version), means on. Not desktop-only: the phone variant of `mini_show` takes it too.
#[cfg_attr(mobile, allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MiniOptions {
    /// Above every other window.
    pub always_on_top: bool,
    /// On every virtual desktop and, on macOS, over full-screen apps too.
    pub all_desktops: bool,
}

impl Default for MiniOptions {
    fn default() -> Self {
        Self {
            always_on_top: true,
            all_desktops: true,
        }
    }
}

/// Whether the app gives up its Dock icon (macOS, Accessory) while the mini is shown: only
/// when the mini is both on top and on every desktop. A mini that other windows can cover,
/// with main hidden and no Dock icon nor Cmd+Tab entry, would be nearly unreachable.
#[cfg(any(desktop, test))]
fn hides_dock_icon(options: MiniOptions) -> bool {
    options.always_on_top && options.all_desktops
}

/// The `NSWindowCollectionBehavior` bits of the mini window. On every desktop it joins all
/// Spaces (`canJoinAllSpaces`), does not slide away with them in Mission Control
/// (`stationary`) and may sit in the Space of a full-screen app (`fullScreenAuxiliary`).
#[cfg(any(target_os = "macos", test))]
fn collection_behaviour(all_desktops: bool) -> usize {
    const CAN_JOIN_ALL_SPACES: usize = 1 << 0;
    const STATIONARY: usize = 1 << 4;
    const FULL_SCREEN_AUXILIARY: usize = 1 << 8;
    if all_desktops {
        CAN_JOIN_ALL_SPACES | STATIONARY | FULL_SCREEN_AUXILIARY
    } else {
        0
    }
}

/// The `NSWindowLevel` of the mini window (macOS). Over full-screen apps (both options on,
/// [`hides_dock_icon`]) it is the status level (`NSStatusWindowLevel`, 25): a full-screen app's
/// windows sit at the normal level, and the menu bar it slides down at 24. Only on top, the
/// floating level (`NSFloatingWindowLevel`, 3) that Tauri's `set_always_on_top` gives; otherwise
/// an ordinary window (`NSNormalWindowLevel`, 0).
#[cfg(any(target_os = "macos", test))]
fn mini_level(options: MiniOptions) -> isize {
    const NORMAL: isize = 0;
    const FLOATING: isize = 3;
    const STATUS: isize = 25;
    if hides_dock_icon(options) {
        STATUS
    } else if options.always_on_top {
        FLOATING
    } else {
        NORMAL
    }
}

/// macOS: the mini window as a panel. On recent macOS a window of another app's full-screen
/// Space is shown over it only if it is a non-activating `NSPanel` that joins all Spaces as a
/// full-screen auxiliary; tao builds every window as `TaoWindow`, a plain NSWindow subclass,
/// and Tauri cannot make a panel.
///
/// What the tauri-nspanel plugin does, without the plugin: the window's class is swapped at
/// runtime (`object_setClass`) to [`class`], a subclass of NSPanel made here, and its style
/// mask gets `NonactivatingPanel`. [`set`] with `false` gives it back the exact class it had.
///
/// Why the swap is sound: the object keeps its memory, so the new class must not put
/// instance variables where `TaoWindow` keeps its own (right after NSWindow's). NSPanel adds
/// none to NSWindow — checked before every swap ([`fits`]), and the class made here adds none
/// either — and tao reaches its ivars by offset through its own typed pointer, never through
/// the object's class. `TaoWindow` has no `dealloc` of its own (its ivars need no drop).
/// While a panel, `TaoWindow`'s overrides are out of the chain: `canBecomeKeyWindow` is given
/// back here (a borderless panel refuses to become key: no keyboard in the page);
/// `canBecomeMainWindow` stays NSPanel's (a panel never needs to be main); `setStyleMask:` only
/// greys out a zoom button the mini does not have; `sendEvent:` only drags windows movable by
/// their background, which Tauri never sets (`data-tauri-drag-region` drags through
/// `performWindowDragWithEvent`, whatever the class).
///
/// Key-value observing: a window that hosts a WKWebView is always observed (AppKit's
/// `_windowLayerContext`, WebKit's `contentLayoutRect` and `titlebarAppearsTransparent`), so
/// its real class is `NSKVONotifying_TaoWindow`, the subclass KVO makes, and that is the class
/// it gets back. While it is a panel those three get no automatic change notices (the KVO
/// subclass's setters are out of the chain), as with tauri-nspanel's own swap; the effect on
/// WebKit has not been seen. An observer added while it is a panel makes KVO swap in a
/// subclass of the panel class: still a panel for [`state`], and [`set`] with `false` still
/// gives back the class it had, accepting that the new observer then gets no notices (the
/// same loss the others had meanwhile) rather than leaving the window a panel for good.
///
/// Main thread only, like AppKit: [`ORIGINAL`] is per thread.
#[cfg(target_os = "macos")]
mod panel {
    use std::cell::Cell;
    use std::ffi::CStr;
    use std::ptr;

    use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
    use objc2::{sel, ClassType};
    use objc2_app_kit::{NSPanel, NSWindow, NSWindowStyleMask};

    const NAME: &CStr = c"PomodoroPawsMiniPanel";

    thread_local! {
        /// The class the mini window had before it became a panel.
        static ORIGINAL: Cell<Option<&'static AnyClass>> = const { Cell::new(None) };
    }

    /// The panel class, registered the first time.
    pub(super) fn class() -> Option<&'static AnyClass> {
        if let Some(class) = AnyClass::get(NAME) {
            return Some(class);
        }
        let mut builder = ClassBuilder::new(NAME, NSPanel::class())?;
        // SAFETY: the signature NSWindow declares, `- (BOOL)canBecomeKeyWindow`.
        unsafe {
            builder.add_method(
                sel!(canBecomeKeyWindow),
                can_become_key as extern "C-unwind" fn(_, _) -> _,
            );
        }
        Some(builder.register())
    }

    /// Clicks and keys reach the page, as in `TaoWindow` (the mini is focusable).
    extern "C-unwind" fn can_become_key(_: &AnyObject, _: Sel) -> Bool {
        Bool::YES
    }

    /// Whether an object of class `window` may become a panel: NSPanel adds no instance
    /// variables to NSWindow, so none lands on the subclass's own, and the object is that big.
    pub(super) fn fits(window: &AnyClass) -> bool {
        let panel = NSPanel::class().instance_size();
        panel == NSWindow::class().instance_size() && window.instance_size() >= panel
    }

    /// What the mini window is, by its real class (`object_getClass`, not `-class`, which
    /// KVO's subclasses answer with the class they stand for).
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub(super) enum State {
        /// Not a panel: `TaoWindow`, or KVO's subclass of it.
        Window,
        /// The panel class made here.
        Panel,
        /// A subclass of it: KVO began observing the window while it was a panel.
        ObservedPanel,
        /// A panel that is not ours: left alone.
        OtherPanel,
    }

    /// The [`State`] of an object of class `current`, `panel` being [`class`].
    pub(super) fn state(current: &AnyClass, panel: &AnyClass) -> State {
        let inherits = |ancestor: &AnyClass| {
            let mut class = Some(current);
            while let Some(c) = class {
                if ptr::eq(c, ancestor) {
                    return true;
                }
                class = c.superclass();
            }
            false
        };
        if ptr::eq(current, panel) {
            State::Panel
        } else if inherits(panel) {
            State::ObservedPanel
        } else if inherits(NSPanel::class()) {
            State::OtherPanel
        } else {
            State::Window
        }
    }

    /// Makes `window` a non-activating panel (`on`) or gives it back its own class. Changes
    /// nothing when it already is what is asked, so it is called on every show.
    pub(super) fn set(window: &NSWindow, on: bool) {
        let Some(panel) = class() else {
            eprintln!("[pk] could not make the panel class of the mini window");
            return;
        };
        let object: &AnyObject = window.as_ref();
        let current = object.class();
        let state = state(current, panel);
        let raw = ptr::from_ref(object).cast_mut();
        if on {
            match state {
                State::Panel | State::ObservedPanel => {}
                State::Window if fits(current) => {
                    // SAFETY: see the module documentation; main thread, as AppKit wants.
                    let previous = unsafe { objc2::ffi::object_setClass(raw, panel) };
                    // SAFETY: the class an object had is a registered class, never freed.
                    ORIGINAL.set(unsafe { previous.as_ref() });
                }
                State::Window | State::OtherPanel => {
                    eprintln!("[pk] the mini window cannot become a panel: {current:?}");
                }
            }
        }
        let mask = window.styleMask();
        // Honoured by panels; if the swap was refused it is still what Electron's "panel"
        // windows set on a plain NSWindow, best effort.
        let wanted = if on {
            mask | NSWindowStyleMask::NonactivatingPanel
        } else {
            mask & !NSWindowStyleMask::NonactivatingPanel
        };
        if wanted != mask {
            // A new style mask may take the keyboard from the page, as tao knows: give it back.
            let responder = window.firstResponder();
            window.setStyleMask(wanted);
            if let Some(responder) = responder {
                window.makeFirstResponder(Some(&responder));
            }
        }
        if !on && matches!(state, State::Panel | State::ObservedPanel) {
            if state == State::ObservedPanel {
                // Once per swap back: the window is then no longer a panel.
                eprintln!("[pk] the mini window was observed while a panel: {current:?}");
            }
            match ORIGINAL.take() {
                // SAFETY: back to the class it was built with; the memory never changed.
                Some(original) => unsafe {
                    objc2::ffi::object_setClass(raw, original);
                },
                None => eprintln!("[pk] the mini window's own class is unknown"),
            }
        }
    }
}

/// Shows the mini window (creating it the first time) and hides the main one.
#[tauri::command(async)]
pub fn mini_show(app: AppHandle, options: Option<MiniOptions>) -> Result<(), String> {
    #[cfg(desktop)]
    {
        desktop::show_mini(&app, options.unwrap_or_default()).map_err(desktop::failed)
    }
    #[cfg(mobile)]
    {
        let _ = (app, options);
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
        AppHandle, Manager, Monitor, PhysicalPosition, WebviewWindow, WebviewWindowBuilder, Window,
        WindowEvent,
    };

    use super::geometry::{self, Point, Rect};
    use super::tracking::{Settled, Tracker, SETTLE};
    use super::{frontmost_label, hides_dock_icon, window_config, MiniOptions, MAIN, MINI};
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
        /// The options of the last `mini_show`, for [`reveal`]. Held only to copy them in or
        /// out, so the main thread may take it.
        options: Mutex<MiniOptions>,
    }

    fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
        mutex.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn failed(error: tauri::Error) -> String {
        format!("{}: {error}", msg::MINI_FAILED)
    }

    pub fn show_mini(app: &AppHandle, options: MiniOptions) -> tauri::Result<()> {
        let state = app.state::<MiniState>();
        let _gate = lock(&state.gate);
        *lock(&state.options) = options;
        let (mini, created) = match app.get_webview_window(MINI) {
            Some(mini) => (mini, false),
            None => (
                WebviewWindowBuilder::from_config(app, window_config(app, MINI)?)?
                    .on_navigation(super::stays_in_app(app))
                    .build()?,
                true,
            ),
        };
        place(app, &mini, created);
        // A panel, or a plain window again, before it is ordered in.
        set_panel(&mini, options);
        mini.show()?;
        // Every time, not only when built: the options may have changed since, and some
        // window managers drop the flag while a window is hidden.
        mini.set_always_on_top(options.always_on_top)?;
        // A mini that can be buried needs a task bar button to be found again (Windows, Linux).
        let _ = mini.set_skip_taskbar(options.always_on_top);
        // Best effort: not every window manager has virtual desktops.
        let _ = mini.set_visible_on_all_workspaces(options.all_desktops);
        // After Tauri's own call above, so the full-screen bit is not overwritten.
        apply_native(&mini, options);
        let _ = mini.set_focus();
        // Main goes away only once the mini is really there.
        if let Some(main) = app.get_webview_window(MAIN) {
            main.hide()?;
        }
        // Last: the Dock icon goes only once nothing can fail any more, so an error never
        // leaves the app Accessory with main still on screen.
        set_dock_presence(app, !hides_dock_icon(options));
        // Changing the activation policy deactivates the app and reorders its windows: put
        // the mini back in front, at its level, once that has happened (same main-thread
        // queue, so it runs after the policy change).
        keep_in_front(&mini, options);
        Ok(())
    }

    /// macOS: runs `f` with the NSWindow of the mini on the main thread, as AppKit wants.
    /// Best effort: `what` says in the log what could not be done.
    #[cfg(target_os = "macos")]
    fn with_ns_window(
        mini: &WebviewWindow,
        what: &'static str,
        f: impl FnOnce(&objc2_app_kit::NSWindow) + Send + 'static,
    ) {
        let window = mini.clone();
        let scheduled = mini.run_on_main_thread(move || {
            let ns_window = match window.ns_window() {
                Ok(pointer) if !pointer.is_null() => pointer,
                Ok(_) => return,
                Err(error) => {
                    eprintln!("[pk] no native mini window: {error}");
                    return;
                }
            };
            // SAFETY: `ns_window` is the live NSWindow of `window`, which this closure keeps
            // alive, and we are on the main thread as AppKit requires.
            f(unsafe { &*ns_window.cast::<objc2_app_kit::NSWindow>() });
        });
        if let Err(error) = scheduled {
            eprintln!("[pk] could not {what}: {error}");
        }
    }

    /// macOS: a non-activating panel with both options on, a plain window otherwise
    /// ([`super::panel`]).
    #[cfg(target_os = "macos")]
    fn set_panel(mini: &WebviewWindow, options: MiniOptions) {
        with_ns_window(mini, "make the mini window a panel", move |ns_window| {
            super::panel::set(ns_window, hides_dock_icon(options));
        });
    }

    /// Only macOS has panels.
    #[cfg(not(target_os = "macos"))]
    fn set_panel(mini: &WebviewWindow, options: MiniOptions) {
        let _ = (mini, options);
    }

    /// macOS: after the policy change, sets the level again and orders the mini to the front
    /// even though the app may no longer be active (`orderFrontRegardless`).
    #[cfg(target_os = "macos")]
    fn keep_in_front(mini: &WebviewWindow, options: MiniOptions) {
        with_ns_window(
            mini,
            "bring the mini window to the front",
            move |ns_window| {
                ns_window.setLevel(super::mini_level(options));
                ns_window.orderFrontRegardless();
            },
        );
    }

    /// Elsewhere `set_always_on_top` and `set_focus` already did it.
    #[cfg(not(target_os = "macos"))]
    fn keep_in_front(mini: &WebviewWindow, options: MiniOptions) {
        let _ = (mini, options);
    }

    /// macOS: with the Dock icon (Regular) or without it (Accessory). An Accessory app's
    /// windows may sit over a full-screen app; a Regular one's may not. Best effort. When it
    /// goes: [`hides_dock_icon`].
    #[cfg(target_os = "macos")]
    fn set_dock_presence(app: &AppHandle, present: bool) {
        let policy = if present {
            tauri::ActivationPolicy::Regular
        } else {
            tauri::ActivationPolicy::Accessory
        };
        if let Err(error) = app.set_activation_policy(policy) {
            eprintln!("[pk] could not change the Dock presence: {error}");
        }
    }

    /// Only macOS has a Dock presence to change.
    #[cfg(not(target_os = "macos"))]
    fn set_dock_presence(app: &AppHandle, present: bool) {
        let _ = (app, present);
    }

    /// macOS: the collection behaviour of the mini ([`super::collection_behaviour`]), which
    /// Tauri cannot set whole (it has no full-screen bit), and its level
    /// ([`super::mini_level`]), which over full-screen apps is above Tauri's.
    #[cfg(target_os = "macos")]
    fn apply_native(mini: &WebviewWindow, options: MiniOptions) {
        with_ns_window(mini, "set the mini window behaviour", move |ns_window| {
            ns_window.setCollectionBehavior(objc2_app_kit::NSWindowCollectionBehavior(
                super::collection_behaviour(options.all_desktops),
            ));
            // Turning Accessory hides the windows that can hide, as tao's own Dock hiding
            // does; and a panel hides when its app is deactivated, unless told not to.
            ns_window.setCanHide(!hides_dock_icon(options));
            ns_window.setHidesOnDeactivate(false);
            ns_window.setLevel(super::mini_level(options));
        });
    }

    /// Elsewhere [`WebviewWindow::set_visible_on_all_workspaces`] already does it all.
    #[cfg(not(target_os = "macos"))]
    fn apply_native(mini: &WebviewWindow, options: MiniOptions) {
        let _ = (mini, options);
    }

    pub fn hide_mini(app: &AppHandle) -> tauri::Result<()> {
        let state = app.state::<MiniState>();
        let _gate = lock(&state.gate);
        swap_back_to_main(app)
    }

    /// Main first, then the mini: there is never a moment with no window on screen.
    /// The Dock icon comes back first, whichever way the mini is closed.
    fn swap_back_to_main(app: &AppHandle) -> tauri::Result<()> {
        set_dock_presence(app, true);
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

    /// Runs on the main thread (the second launch is announced there), so, like the
    /// window-event handlers, it must not take the gate.
    pub fn reveal(app: &AppHandle) {
        let label = frontmost_label(mini_is_visible(app));
        let Some(window) = app.get_webview_window(label) else {
            return;
        };
        // Best effort, one step at a time: a window manager may refuse any of them.
        let _ = window.show();
        let _ = window.unminimize();
        if label == MINI {
            // Some window managers drop the flag while a window is hidden; reapply the
            // user's choice, never more than it.
            let options = *lock(&app.state::<MiniState>().options);
            let _ = window.set_always_on_top(options.always_on_top);
            // macOS: Tauri's call above puts it back at the floating level.
            keep_in_front(&window, options);
        }
        let _ = window.set_focus();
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
        Rect {
            x: at.x,
            y: at.y,
            width: size.width,
            height: size.height,
        }
    }

    fn work_rect(monitor: &Monitor) -> Rect {
        let area = monitor.work_area();
        Rect {
            x: area.position.x,
            y: area.position.y,
            width: area.size.width,
            height: area.size.height,
        }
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
            mini.outer_position()
                .ok()
                .map(|at| Point { x: at.x, y: at.y })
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
            .or_else(|| {
                mini.available_monitors()
                    .ok()
                    .and_then(|all| all.into_iter().next())
            });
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
        let Some(host) = app.try_state::<Host>() else {
            return;
        };
        let saved = serde_json::to_string(&at)
            .map_err(|error| error.to_string())
            .and_then(|json| {
                host.kv_put(MINI_POS_KEY, &json)
                    .map_err(|error| error.to_string())
            });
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
        let Some(state) = app.try_state::<MiniState>() else {
            return;
        };
        let pending = lock(&state.position).take();
        if let Some(at) = pending {
            persist(app, at);
        }
    }
}

/// The window the user must get back when they ask for the app again. Main stays hidden
/// while the mini is shown: revealing it would put both on screen.
#[cfg(any(desktop, test))]
fn frontmost_label(mini_is_visible: bool) -> &'static str {
    if mini_is_visible {
        MINI
    } else {
        MAIN
    }
}

/// The native title of the main window, kept free of any window so it can be tested.
#[cfg(any(desktop, test))]
mod titles {
    /// The title to give the window when the page's title becomes `document_title`.
    ///
    /// Every title the page sets ends with the product name ("24:59 · Focus — <name>", or
    /// the name alone). Anything else is not the page speaking — an empty title, or the
    /// address a webview reports while a page is loading — and the plain name is shown.
    pub fn native_title<'a>(document_title: &'a str, product: &'a str) -> &'a str {
        let title = document_title.trim();
        if !product.is_empty() && title.ends_with(product) {
            title
        } else {
            product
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
            x >= left
                && x < left + i64::from(self.width)
                && y >= top
                && y < top + i64::from(self.height)
        }
    }

    /// A window is usable where it is if its centre is on one of the screens (a monitor
    /// may have been unplugged, or the layout changed, since the position was saved).
    pub fn is_on_screen(at: Point, size: (u32, u32), screens: &[Rect]) -> bool {
        let centre_x = i64::from(at.x) + i64::from(size.0) / 2;
        let centre_y = i64::from(at.y) + i64::from(size.1) / 2;
        screens
            .iter()
            .any(|screen| screen.contains(centre_x, centre_y))
    }

    /// Bottom-right corner of `area`, `margin` away from its edges; never outside its
    /// top-left corner, even on a screen smaller than the window.
    pub fn bottom_right(area: Rect, size: (u32, u32), margin: i32) -> Point {
        let corner = |start: i32, length: u32, window: u32| -> i32 {
            let wanted =
                i64::from(start) + i64::from(length) - i64::from(window) - i64::from(margin);
            wanted
                .max(i64::from(start))
                .clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
        };
        Point {
            x: corner(area.x, area.width, size.0),
            y: corner(area.y, area.height, size.1),
        }
    }

    /// Windows reports a minimized window at (-32000, -32000): not a place to remember.
    pub fn is_minimized_sentinel(at: Point) -> bool {
        at.x <= -32_000 || at.y <= -32_000
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    #[test]
    fn the_windows_show_only_the_app_itself() {
        let url = |text: &str| tauri::Url::parse(text).unwrap();
        for own in [
            "tauri://localhost",
            "tauri://localhost/index.html#/settings",
            "http://tauri.localhost/",
            "https://tauri.localhost/settings",
        ] {
            assert!(super::is_app_page(&url(own), None), "{own}");
        }
        for other in [
            "https://example.com/",
            "http://localhost:1420/",
            "http://tauri.localhost.example.com/",
            "http://tauri.localhost:8080/",
            "tauri://example.com/",
            "file:///C:/Users/ada/storico.json",
            "about:srcdoc",
            "data:text/html,<p>x</p>",
            "javascript:alert(1)",
        ] {
            assert!(!super::is_app_page(&url(other), None), "{other}");
        }
        // A development build also loads from its dev server, and only from there.
        let dev = url("http://localhost:1420");
        assert!(super::is_app_page(
            &url("http://localhost:1420/settings"),
            Some(&dev)
        ));
        assert!(!super::is_app_page(
            &url("http://localhost:1421/"),
            Some(&dev)
        ));
        assert!(super::is_app_page(&url("tauri://localhost/"), Some(&dev)));
    }

    use super::geometry::{bottom_right, is_minimized_sentinel, is_on_screen, Point, Rect};
    use super::tracking::{Settled, Tracker, SETTLE};

    const MINI_SIZE: (u32, u32) = (180, 180);
    const LAPTOP: Rect = Rect {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
    };
    /// A second monitor to the left of the first one, taller than it.
    const LEFT: Rect = Rect {
        x: -2560,
        y: -200,
        width: 2560,
        height: 1440,
    };

    fn at(x: i32, y: i32) -> Point {
        Point { x, y }
    }

    fn configured_windows() -> Vec<serde_json::Value> {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        config["app"]["windows"].as_array().unwrap().clone()
    }

    #[test]
    fn the_main_window_never_opens_larger_than_the_screen_can_show() {
        let main = &configured_windows()[0];
        assert_eq!(main["label"], super::MAIN);
        // Without this Tauri opens the window at its full configured size even when the
        // work area is smaller (1080p at 150 %, 1366×768), with the title bar above the
        // screen and the navigation bar under the task bar.
        let margin = &main["preventOverflow"];
        assert_eq!(margin["width"], 0, "preventOverflow: {margin}");
        // Tauri measures the title bar as if the screen were at 100 %: at 300 % it is
        // about 62 physical pixels taller than that. The margin covers the difference.
        assert!(
            margin["height"].as_u64().is_some_and(|height| height >= 62),
            "preventOverflow: {margin}"
        );
        assert_eq!(main["center"], true);

        // The smallest work area in common use is 672 logical pixels high; the window
        // must be allowed to shrink to fit it with room for the title bar and the margin.
        let min_height = main["minHeight"].as_u64().unwrap();
        assert!(
            min_height <= 600,
            "minHeight {min_height} leaves no room on a small laptop screen"
        );
    }

    #[test]
    fn the_main_window_is_built_by_the_app_so_that_its_title_can_follow_the_page() {
        let main = &configured_windows()[0];
        assert_eq!(main["label"], super::MAIN);
        assert_eq!(
            main["create"], false,
            "Tauri must not build it: `open_main` does, with the title handler"
        );
    }

    #[test]
    fn the_window_title_shows_the_countdown_the_page_puts_in_its_title() {
        use super::titles::native_title;
        // Any name will do: the real one comes from `productName` in tauri.conf.json.
        const NAME: &str = "Nome App";

        assert_eq!(
            native_title("24:59 · Focus — Nome App", NAME),
            "24:59 · Focus — Nome App"
        );
        assert_eq!(
            native_title("⏸ 12:00 · Pausa breve — Nome App", NAME),
            "⏸ 12:00 · Pausa breve — Nome App"
        );
        assert_eq!(native_title("Nome App", NAME), NAME, "idle: the plain name");
        // Not titles of the page: the window keeps its name.
        assert_eq!(native_title("", NAME), NAME);
        assert_eq!(native_title("http://tauri.localhost/", NAME), NAME);
        assert_eq!(native_title("about:blank", NAME), NAME);
        assert_eq!(
            native_title("anything", ""),
            "",
            "no product name: nothing to compare with"
        );
    }

    #[test]
    fn a_second_launch_brings_back_the_window_that_is_on_screen() {
        use super::frontmost_label;
        assert_eq!(frontmost_label(false), super::MAIN);
        assert_eq!(
            frontmost_label(true),
            super::MINI,
            "main stays hidden while the mini is shown"
        );
    }

    #[test]
    fn the_main_window_is_transparent_exactly_where_the_page_offers_the_app_slider() {
        // Decided in code, per platform, not in the configuration file (which has no
        // per-platform switch for one window).
        assert!(configured_windows()[0].get("transparent").is_none());
        let configured: tauri::utils::config::WindowConfig =
            serde_json::from_value(configured_windows()[0].clone()).unwrap();
        assert!(configured.visible && !configured.transparent);

        // What `open_main` builds: transparent and hidden on Windows (it is shown once
        // painted), exactly the configured window elsewhere.
        let built = super::main_window_config(&configured);
        assert_eq!(built.transparent, cfg!(windows));
        assert_eq!(built.visible, !cfg!(windows));
        let mut rest = built.clone();
        rest.transparent = configured.transparent;
        rest.visible = configured.visible;
        assert_eq!(rest, configured, "nothing else changes");

        // The page shows the app slider only where its user agent says Windows.
        let page = include_str!("../../src/translucency.ts");
        assert!(
            page.contains("/Windows NT/i.test(navigator.userAgent)"),
            "src/translucency.ts must offer the app slider on Windows only"
        );
    }

    /// The source of the function that starts with `signature`, up to its closing brace (the
    /// first one indented like the line the signature is on, so it works inside a module too).
    fn function_body<'a>(source: &'a str, signature: &str) -> &'a str {
        let start = source
            .find(signature)
            .unwrap_or_else(|| panic!("no `{signature}` in windows.rs"));
        let line = &source[source[..start].rfind('\n').map_or(0, |at| at + 1)..];
        let indent = &line[..line.len() - line.trim_start().len()];
        let len = source[start..]
            .find(&format!("\n{indent}}}\n"))
            .expect("the function ends with a closing brace indented like its signature");
        &source[start..start + len]
    }

    #[test]
    fn open_main_builds_that_window_and_shows_it_only_once_its_webview_is_painted() {
        // Read from the source: `open_main` needs a real window system, and Tauri's mock runtime
        // ignores `transparent` and `visible` (its builder drops them, `is_visible` is always
        // true), so it cannot tell a hidden window from a shown one.
        let source = include_str!("windows.rs");
        let open_main = function_body(source, "pub fn open_main(");
        let at = |body: &str, needle: &str| {
            body.find(needle)
                .unwrap_or_else(|| panic!("`{needle}` missing from:\n{body}"))
        };
        assert!(
            at(open_main, "main_window_config(configured)")
                < at(open_main, "WebviewWindowBuilder::from_config(app, &config)"),
            "the window must be built from `main_window_config`"
        );
        assert!(
            at(open_main, ".build()?") < at(open_main, "if config.transparent {"),
            "a transparent (hidden) window must be painted and shown after it is built"
        );
        assert!(
            at(open_main, "if config.transparent {")
                < at(open_main, "paint_then_show(&window, configured.visible)?")
        );

        let paint = function_body(source, "fn paint_then_show(");
        assert!(
            at(paint, "set_background_color(Some(") < at(paint, "window.show()?"),
            "the opaque page colour first, then the window"
        );
        assert!(at(paint, ", 255)))") > 0, "the startup colour is opaque");
    }

    #[test]
    fn before_its_page_paints_the_main_window_shows_the_page_colour() {
        let tokens = include_str!("../../src/styles/tokens.css");
        let hex = |(r, g, b): (u8, u8, u8)| format!("#{r:02x}{g:02x}{b:02x};");
        // Light: `--bg: var(--cream)`, dark: a colour of its own.
        assert!(tokens.contains("--bg: var(--cream);"));
        let light = format!("--cream: {}", hex(super::startup_background(false)));
        assert!(tokens.contains(&light), "{light}");
        let dark = format!("--bg: {}", hex(super::startup_background(true)));
        assert!(tokens.contains(&dark), "{dark}");
        assert_ne!(
            super::startup_background(false),
            super::startup_background(true)
        );
    }

    #[test]
    fn the_mini_options_default_to_on_top_on_every_desktop() {
        use super::MiniOptions;
        let on = MiniOptions {
            always_on_top: true,
            all_desktops: true,
        };
        assert_eq!(MiniOptions::default(), on);
        assert_eq!(serde_json::from_str::<MiniOptions>("{}").unwrap(), on);
        assert_eq!(
            serde_json::from_str::<MiniOptions>(r#"{"alwaysOnTop":false}"#).unwrap(),
            MiniOptions {
                always_on_top: false,
                all_desktops: true
            }
        );
    }

    #[test]
    fn on_every_desktop_the_mini_also_joins_full_screen_spaces() {
        use super::collection_behaviour;
        // NSWindowCollectionBehavior: canJoinAllSpaces 1<<0, stationary 1<<4, fullScreenAuxiliary 1<<8.
        assert_eq!(collection_behaviour(true), (1 << 0) | (1 << 4) | (1 << 8));
        assert_eq!(collection_behaviour(false), 0);
    }

    #[test]
    fn over_full_screen_apps_the_mini_sits_above_the_menu_bar() {
        use super::{mini_level, MiniOptions};
        let options = |always_on_top, all_desktops| MiniOptions {
            always_on_top,
            all_desktops,
        };
        assert_eq!(mini_level(options(true, true)), 25, "NSStatusWindowLevel");
        assert_eq!(mini_level(options(true, false)), 3, "NSFloatingWindowLevel");
        assert_eq!(mini_level(options(false, true)), 0, "NSNormalWindowLevel");
        assert_eq!(mini_level(options(false, false)), 0);
    }

    #[test]
    fn the_mini_becomes_a_panel_before_it_is_shown_and_comes_back_in_front_last() {
        let source = include_str!("windows.rs");
        let show = function_body(source, "pub fn show_mini(");
        let at = |needle: &str| {
            show.find(needle)
                .unwrap_or_else(|| panic!("`{needle}` missing from:\n{show}"))
        };
        assert!(
            at("set_panel(&mini, options)") < at("mini.show()?"),
            "a panel (or a plain window again) before it is ordered in"
        );
        assert!(
            at("apply_native(&mini, options)") > at("set_visible_on_all_workspaces("),
            "the native behaviour after Tauri's own"
        );
        assert!(
            at("set_dock_presence(app,") < at("keep_in_front(&mini, options)"),
            "the level and order are restored after the policy change"
        );
        // Panel and Dock follow the same rule, so the mini is a plain window again as soon
        // as either option is off.
        let set_panel = function_body(source, "    fn set_panel(");
        assert!(set_panel.contains("panel::set(ns_window, hides_dock_icon(options))"));
        let native = function_body(source, "    fn apply_native(");
        for needle in [
            "setLevel(super::mini_level(options))",
            "setHidesOnDeactivate(false)",
            "setCanHide(!hides_dock_icon(options))",
        ] {
            assert!(
                native.contains(needle),
                "`{needle}` missing from:\n{native}"
            );
        }
    }

    #[test]
    fn a_second_launch_puts_the_mini_back_at_its_level() {
        let source = include_str!("windows.rs");
        let reveal = function_body(source, "    pub fn reveal(");
        let on_top = reveal
            .find("set_always_on_top(options.always_on_top)")
            .expect("always on top reapplied");
        let front = reveal
            .find("keep_in_front(&window, options)")
            .unwrap_or_else(|| panic!("no keep_in_front in:\n{reveal}"));
        assert!(
            on_top < front,
            "Tauri's floating level first, then the mini's own"
        );
    }

    /// Runs on macOS only: AppKit's classes, from the running system.
    #[test]
    #[cfg(target_os = "macos")]
    fn the_panel_class_is_an_nspanel_with_room_for_taos_window() {
        use objc2::runtime::{AnyObject, Bool, Imp, NSObject, Sel};
        use objc2::{sel, ClassType};
        use objc2_app_kit::{NSPanel, NSWindow};

        let class = super::panel::class().expect("the panel class");
        assert!(
            std::ptr::eq(class, super::panel::class().unwrap()),
            "made once"
        );
        assert!(std::ptr::eq(class.superclass().unwrap(), NSPanel::class()));
        // Its own method (`class_copyMethodList`), not NSPanel's, which `instance_method`
        // would find as well: a borderless NSPanel refuses to become key.
        let methods = class.instance_methods();
        let own = methods
            .iter()
            .find(|method| method.name() == sel!(canBecomeKeyWindow))
            .expect("canBecomeKeyWindow is not overridden");
        // SAFETY: the signature it was added with; it does not look at its receiver.
        let can_become_key = unsafe {
            std::mem::transmute::<Imp, unsafe extern "C-unwind" fn(&AnyObject, Sel) -> Bool>(
                own.implementation(),
            )
        };
        let anything = NSObject::new();
        let receiver: &AnyObject = &anything;
        // SAFETY: as above.
        let answer = unsafe { can_become_key(receiver, sel!(canBecomeKeyWindow)) };
        assert!(answer.as_bool(), "the page needs the keyboard");
        // The swap needs NSPanel to add no instance variables to NSWindow; neither may ours.
        assert_eq!(
            NSPanel::class().instance_size(),
            NSWindow::class().instance_size(),
            "NSPanel adds instance variables: the swap would be refused"
        );
        assert_eq!(class.instance_size(), NSPanel::class().instance_size());
        assert!(super::panel::fits(NSWindow::class()));
        // An object with fewer bytes than a panel would be overrun.
        assert!(!super::panel::fits(NSObject::class()));
    }

    /// Runs on macOS only. The mini is observed with KVO, which gives it a subclass of its
    /// class: one added while it is a panel must not hide that it is one. A window cannot be
    /// made off the main thread, so KVO runs on a stand-in for the panel class: it subclasses
    /// any observed object the same way.
    #[test]
    #[cfg(target_os = "macos")]
    fn a_panel_subclassed_by_key_value_observing_is_still_a_panel() {
        use std::ffi::c_void;

        use objc2::rc::Retained;
        use objc2::runtime::{AnyClass, AnyObject, ClassBuilder, NSObject, Sel};
        use objc2::{msg_send, sel, ClassType};
        use objc2_app_kit::{NSPanel, NSWindow};

        use super::panel::{state, State};

        let panel = super::panel::class().expect("the panel class");
        assert_eq!(state(panel, panel), State::Panel);
        assert_eq!(state(NSWindow::class(), panel), State::Window);
        assert_eq!(state(NSPanel::class(), panel), State::OtherPanel);

        extern "C-unwind" fn level(_: &AnyObject, _: Sel) -> isize {
            0
        }
        extern "C-unwind" fn set_level(_: &AnyObject, _: Sel, _: isize) {}
        let name = c"PomodoroPawsObservedStandIn";
        let stand_in = AnyClass::get(name).unwrap_or_else(|| {
            let mut builder = ClassBuilder::new(name, NSObject::class()).expect("a new class");
            // SAFETY: the signatures of `- (NSInteger)level` and `- (void)setLevel:(NSInteger)`.
            unsafe {
                builder.add_method(sel!(level), level as extern "C-unwind" fn(_, _) -> _);
                builder.add_method(sel!(setLevel:), set_level as extern "C-unwind" fn(_, _, _));
            }
            builder.register()
        });
        // SAFETY: `+new` of an NSObject subclass; `+stringWithUTF8String:` with a C string.
        let (object, key): (Retained<AnyObject>, Retained<AnyObject>) = unsafe {
            (
                msg_send![stand_in, new],
                msg_send![
                    AnyClass::get(c"NSString").expect("NSString"),
                    stringWithUTF8String: c"level".as_ptr()
                ],
            )
        };
        let observer = NSObject::new();
        let observer: &AnyObject = &observer;
        assert_eq!(state(object.class(), stand_in), State::Panel);
        // SAFETY: the signatures NSObject declares; no change is made, so nothing is sent to
        // the observer, which is removed before either goes away.
        let observed = unsafe {
            let _: () = msg_send![
                &*object,
                addObserver: observer,
                forKeyPath: &*key,
                options: 0usize,
                context: std::ptr::null_mut::<c_void>()
            ];
            let observed = object.class();
            let _: () = msg_send![&*object, removeObserver: observer, forKeyPath: &*key];
            observed
        };
        assert!(
            !std::ptr::eq(observed, stand_in),
            "KVO did not subclass: {observed:?}"
        );
        assert_eq!(state(observed, stand_in), State::ObservedPanel);
    }

    #[test]
    fn a_panel_that_kvo_subclassed_still_turns_back_into_a_window() {
        let source = include_str!("windows.rs");
        let set = function_body(source, "    pub(super) fn set(");
        assert!(
            set.contains("if !on && matches!(state, State::Panel | State::ObservedPanel)"),
            "the way back must not need the exact panel class:\n{set}"
        );
        assert!(
            set.contains("State::Panel | State::ObservedPanel => {}"),
            "nor the way in:\n{set}"
        );
    }

    #[test]
    fn the_dock_icon_goes_only_when_the_mini_is_on_top_on_every_desktop() {
        use super::{hides_dock_icon, MiniOptions};
        let options = |always_on_top, all_desktops| MiniOptions {
            always_on_top,
            all_desktops,
        };
        assert!(hides_dock_icon(options(true, true)));
        assert!(
            !hides_dock_icon(options(false, true)),
            "a mini others can cover would be unreachable without the Dock icon"
        );
        assert!(!hides_dock_icon(options(true, false)));
        assert!(!hides_dock_icon(options(false, false)));
    }

    #[test]
    fn closing_the_mini_in_any_way_brings_the_dock_icon_back_before_main() {
        // Every way back to main (the expand button, Cmd+W / a close request) goes through
        // `swap_back_to_main`: the app must never be left Accessory without the mini.
        let source = include_str!("windows.rs");
        let swap = function_body(source, "fn swap_back_to_main(");
        let dock = swap
            .find("set_dock_presence(app, true)")
            .unwrap_or_else(|| panic!("no Dock icon restored in:\n{swap}"));
        let main = swap
            .find("main.show()?")
            .unwrap_or_else(|| panic!("main not shown in:\n{swap}"));
        assert!(dock < main, "the Dock icon first, then main:\n{swap}");
    }

    #[test]
    fn a_second_launch_keeps_the_always_on_top_choice() {
        let source = include_str!("windows.rs");
        // Indented: the one in `mod desktop`, not the wrapper at the top of the file.
        let reveal = function_body(source, "    pub fn reveal(");
        assert!(
            !reveal.contains("set_always_on_top(true)"),
            "reveal must not force the mini on top:\n{reveal}"
        );
        assert!(
            reveal.contains("set_always_on_top(options.always_on_top)"),
            "reveal must reapply the stored choice:\n{reveal}"
        );
    }

    #[test]
    fn labels_match_the_configuration_file() {
        let windows = configured_windows();
        let labels: Vec<&str> = windows
            .iter()
            .map(|w| w["label"].as_str().unwrap())
            .collect();
        assert_eq!(labels, [super::MAIN, super::MINI]);

        let mini = &windows[1];
        assert_eq!(mini["create"], false, "the mini window is built on demand");
        assert_eq!(mini["url"], "index.html#/mini");
        assert_eq!(
            (mini["width"].as_u64(), mini["height"].as_u64()),
            (Some(180), Some(180))
        );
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
        assert!(
            is_on_screen(at(-2000, 300), MINI_SIZE, &[LAPTOP, LEFT]),
            "negative coordinates are normal"
        );
        assert!(
            !is_on_screen(at(-2000, 300), MINI_SIZE, &[LAPTOP]),
            "the left monitor was unplugged"
        );
        assert!(
            !is_on_screen(at(100, 100), MINI_SIZE, &[]),
            "no monitor information"
        );
    }

    #[test]
    fn a_window_hanging_over_an_edge_counts_while_its_centre_is_visible() {
        assert!(
            is_on_screen(at(-80, 500), MINI_SIZE, &[LAPTOP]),
            "centre at x = 10"
        );
        assert!(
            !is_on_screen(at(-100, 500), MINI_SIZE, &[LAPTOP]),
            "centre at x = -10"
        );
        assert!(
            is_on_screen(at(1829, 989), MINI_SIZE, &[LAPTOP]),
            "centre on the last pixel"
        );
        assert!(
            !is_on_screen(at(1830, 500), MINI_SIZE, &[LAPTOP]),
            "centre one pixel past the right edge"
        );
        assert!(
            !is_on_screen(at(500, 990), MINI_SIZE, &[LAPTOP]),
            "centre one pixel past the bottom edge"
        );
        assert!(
            !is_on_screen(at(i32::MAX, i32::MAX), (u32::MAX, u32::MAX), &[LAPTOP]),
            "no overflow"
        );
    }

    #[test]
    fn the_default_place_is_the_bottom_right_corner_of_the_work_area() {
        // 1920×1040 work area (a 40 px taskbar at the bottom).
        let work = Rect {
            x: 0,
            y: 0,
            width: 1920,
            height: 1040,
        };
        assert_eq!(bottom_right(work, MINI_SIZE, 24), at(1716, 836));
        assert_eq!(bottom_right(LEFT, MINI_SIZE, 24), at(-204, 1036));
        assert!(is_on_screen(
            bottom_right(LEFT, MINI_SIZE, 24),
            MINI_SIZE,
            &[LEFT]
        ));
    }

    #[test]
    fn the_default_place_stays_inside_a_tiny_screen() {
        let tiny = Rect {
            x: 50,
            y: 60,
            width: 100,
            height: 100,
        };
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
        assert!(
            serde_json::from_str::<Point>("{\"x\":1}").is_err(),
            "a damaged value is ignored, not guessed"
        );
    }

    #[test]
    fn a_drag_is_saved_once_after_the_window_stops() {
        let start = Instant::now();
        let ms = |n: u64| start + Duration::from_millis(n);
        let mut tracker = Tracker::default();

        assert!(
            tracker.moved(at(1, 1), ms(0)),
            "the first move starts the saver"
        );
        assert!(!tracker.moved(at(2, 2), ms(100)), "later moves reuse it");
        assert!(!tracker.moved(at(3, 3), ms(300)));

        assert_eq!(tracker.settle(ms(400)), Settled::NotYet, "moved 100 ms ago");
        assert_eq!(
            tracker.settle(ms(300) + SETTLE),
            Settled::Done(Some(at(3, 3))),
            "only the last position"
        );
        assert!(
            tracker.moved(at(4, 4), ms(2_000)),
            "a new drag starts a new saver"
        );
    }

    #[test]
    fn an_immediate_save_leaves_nothing_for_the_saver() {
        let start = Instant::now();
        let mut tracker = Tracker::default();
        tracker.moved(at(5, 6), start);

        assert_eq!(
            tracker.take(),
            Some(at(5, 6)),
            "hide / exit write it at once"
        );
        assert_eq!(tracker.take(), None);
        assert_eq!(
            tracker.settle(start + Duration::from_millis(1)),
            Settled::Done(None),
            "nothing to write twice"
        );
        assert!(
            tracker.moved(at(7, 8), start + SETTLE),
            "and the next drag starts a saver again"
        );
    }
}
