//! Pomodoro Kitty — the Tauri host.
//!
//! All the rules of the app live in `pk-core`. This crate gives the core what it cannot
//! have on its own: a database ([`sqlite_store`]), a clock and a wake-up call (`host`),
//! windows (`windows`), files (`files`) and system notifications.
//!
//! The whole app is this library so that Android and iOS can load it; `main.rs` only
//! calls [`run`].

mod files;
mod host;
mod messages;
pub mod sqlite_store;
mod windows;

use std::path::PathBuf;

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::host::Host;
use crate::messages as msg;

/// Desktop only: keep the database in this directory instead of the per-user app data
/// directory (portable installs, tests).
#[cfg(desktop)]
const DATA_DIR_ENV: &str = "POMODORO_KITTY_DATA_DIR";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Registered for its Rust API only (see `files`); no window is granted its commands.
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            start(app.handle());
            Ok(())
        })
        .on_window_event(windows::on_window_event)
        .invoke_handler(tauri::generate_handler![
            host::pk_call,
            windows::mini_show,
            windows::mini_hide,
            files::export_to_file,
            files::import_read_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while building the Tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                windows::before_exit(app);
            }
        });
}

/// Opens the database and starts the two background threads of the host.
fn start(app: &AppHandle) {
    windows::setup(app);
    let opened = data_dir(app).and_then(|dir| {
        let path = dir.join(sqlite_store::DB_FILE_NAME);
        Host::open(&path).map_err(|error| format!("{}: {error}\n{}", msg::STARTUP_DB_FAILED, path.display()))
    });
    let (host, events) = match opened {
        Ok(opened) => opened,
        Err(message) => return startup_failed(app, &message),
    };
    app.manage(host);

    let threads = [
        spawn("pk-events", {
            let app = app.clone();
            move || host::broadcast_events(app, events)
        }),
        spawn("pk-wake", {
            let app = app.clone();
            move || host::tick_on_time(app)
        }),
    ];
    for error in threads.into_iter().filter_map(Result::err) {
        eprintln!("[pk] could not start a background thread: {error}");
    }
}

fn spawn(name: &str, body: impl FnOnce() + Send + 'static) -> std::io::Result<()> {
    std::thread::Builder::new().name(name.to_string()).spawn(body).map(drop)
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    #[cfg(desktop)]
    let chosen = std::env::var_os(DATA_DIR_ENV).filter(|dir| !dir.is_empty()).map(PathBuf::from);
    #[cfg(mobile)]
    let chosen: Option<PathBuf> = None;

    let dir = match chosen {
        Some(dir) => dir,
        None => app
            .path()
            .app_data_dir()
            .map_err(|error| format!("{}: {error}", msg::STARTUP_NO_DATA_DIR))?,
    };
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("{}: {error}\n{}", msg::STARTUP_NO_DATA_DIR, dir.display()))?;
    Ok(dir)
}

/// Without its data the app cannot do anything useful and must not overwrite what is
/// there: say what happened, then quit. Until then every command answers with an error.
fn startup_failed(app: &AppHandle, message: &str) {
    eprintln!("[pk] {message}");
    let title = app
        .config()
        .product_name
        .clone()
        .unwrap_or_else(|| app.package_info().name.clone());
    let handle = app.clone();
    app.dialog()
        .message(format!("{message}\n\n{}", msg::STARTUP_HINT))
        .title(title)
        .kind(MessageDialogKind::Error)
        .show(move |_| handle.exit(1));
}
