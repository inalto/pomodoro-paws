//! Pomodoro Paws — the Tauri host.
//!
//! All the rules of the app live in `pk-core`. This crate gives the core what it cannot
//! have on its own: a database ([`sqlite_store`]), a clock and a wake-up call (`host`),
//! windows (`windows`), files (`files`) and system notifications.
//!
//! The whole app is this library so that Android and iOS can load it; `main.rs` only
//! calls [`run`].

mod files;
mod host;
#[cfg(any(desktop, test))]
mod instance;
mod messages;
mod sounds;
pub mod sqlite_store;
#[cfg(desktop)]
mod updates;
mod windows;

use std::path::PathBuf;
use std::sync::mpsc::Receiver;

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::host::{Host, Outgoing};
use crate::messages as msg;

/// Desktop only: keep the database in this directory instead of the per-user app data
/// directory (portable installs, tests).
#[cfg(desktop)]
const DATA_DIR_ENV: &str = "POMODORO_PAWS_DATA_DIR";

/// The directory [`DATA_DIR_ENV`] asks for, if any.
#[cfg(desktop)]
fn data_dir_override() -> Option<PathBuf> {
    std::env::var_os(DATA_DIR_ENV)
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // First of all plugins: a second launch stops here, before it creates a window or
    // opens the database, and the copy already running comes to the front instead.
    // Not with a data directory of its own: see `instance`.
    #[cfg(desktop)]
    let builder = if data_dir_override().is_none() {
        builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            windows::reveal(app)
        }))
    } else {
        builder
    };
    // The update check and the in-app update: desktop only (phones update from the stores).
    // Registered for its Rust API only; no window is granted the plugin's commands.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Pending::default());
    builder
        // Registered for its Rust API only (see `files`); no window is granted its commands.
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        // A webview has no tabs: the plugin's page script hands a click on a
        // `target="_blank"` link to the system browser. The main window may open exactly
        // five addresses that way: the source repository (About), the community characters
        // and the guide to drawing one (Personalizza), the community sounds (Impostazioni →
        // Suoni), and the page of the latest release (when an update cannot be installed from
        // the app); see `capabilities/main.json`.
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            windows::open_main(app.handle())?;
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
            files::export_character_to_file,
            files::export_sound_pack_to_file,
            files::sound_pack_read_file,
            sounds::sound_list,
            sounds::sound_read,
            sounds::sound_add,
            sounds::sound_update,
            sounds::sound_remove,
            #[cfg(mobile)]
            sounds::sound_pick_read,
            #[cfg(desktop)]
            updates::update_check,
            #[cfg(desktop)]
            updates::update_download,
            #[cfg(desktop)]
            updates::update_cancel,
            #[cfg(desktop)]
            updates::update_install,
            #[cfg(desktop)]
            updates::update_notify,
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
    let (host, events) = match open_data(app) {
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
    std::thread::Builder::new()
        .name(name.to_string())
        .spawn(body)
        .map(drop)
}

/// Makes this process the owner of the data directory and opens the database in it.
/// The error is the whole message to show before quitting.
fn open_data(app: &AppHandle) -> Result<(Host, Receiver<Outgoing>), String> {
    // When the data could not be reached nothing was written, which is worth saying.
    let untouched = |message: String| format!("{message}\n\n{}", msg::STARTUP_HINT);
    let dir = data_dir(app).map_err(untouched)?;

    #[cfg(desktop)]
    match instance::claim(&dir) {
        instance::Claim::Held(lock) => {
            // Kept, and so held, until the process ends.
            app.manage(lock);
        }
        instance::Claim::Taken => {
            return Err(format!(
                "{}\n\n{}",
                msg::STARTUP_ALREADY_RUNNING,
                dir.display()
            ));
        }
        instance::Claim::Unavailable(error) => {
            eprintln!(
                "[pk] could not lock the data directory {}: {error}",
                dir.display()
            );
        }
    }

    // The user's own meows live beside the database (see `sounds`).
    app.manage(sounds::Library::new(dir.join("sounds")));

    let path = dir.join(sqlite_store::DB_FILE_NAME);
    Host::open(&path).map_err(|error| {
        untouched(format!(
            "{}: {error}\n{}",
            msg::STARTUP_DB_FAILED,
            path.display()
        ))
    })
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    #[cfg(desktop)]
    let chosen = data_dir_override();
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
/// there, nor fight over it with another copy of itself: say what happened, then quit.
/// Until then every command answers with an error.
fn startup_failed(app: &AppHandle, message: &str) {
    eprintln!("[pk] {message}");
    let title = app
        .config()
        .product_name
        .clone()
        .unwrap_or_else(|| app.package_info().name.clone());
    let handle = app.clone();
    app.dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Error)
        .show(move |_| handle.exit(1));
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    /// The string value of `export const <name> = '…'` in a UI source file.
    fn constant_of_the_ui(source: &str, name: &str) -> String {
        let declaration = format!("export const {name} ");
        let line = source
            .lines()
            .find(|line| line.trim_start().starts_with(&declaration))
            .unwrap_or_else(|| panic!("the UI no longer declares {name}"));
        let quoted = line
            .split(['\'', '"'])
            .nth(1)
            .unwrap_or_else(|| panic!("{name} is not a string literal"));
        quoted.to_string()
    }

    /// `REPO_URL` in `src/config.ts`: the address the About page links to.
    fn repo_url_of_the_ui() -> String {
        constant_of_the_ui(include_str!("../../src/config.ts"), "REPO_URL")
    }

    /// `RELEASES_URL` in `src/config.ts`: where the update notice sends the user when the app
    /// cannot install the update itself.
    fn releases_url_of_the_ui() -> String {
        constant_of_the_ui(include_str!("../../src/config.ts"), "RELEASES_URL")
    }

    /// The link of Impostazioni → Suoni to the community's sound packs, in `src/audio/pack.ts`.
    fn sounds_url_of_the_ui() -> String {
        constant_of_the_ui(
            include_str!("../../src/audio/pack.ts"),
            "COMMUNITY_SOUNDS_URL",
        )
    }

    /// The two links of Personalizza, in `src/characters/transfer.ts`.
    fn character_urls_of_the_ui() -> [String; 2] {
        let source = include_str!("../../src/characters/transfer.ts");
        ["CHARACTERS_REPO_URL", "CHARACTER_GUIDE_URL"].map(|name| constant_of_the_ui(source, name))
    }

    fn opener_permissions(capability: &str) -> Vec<Value> {
        let capability: Value = serde_json::from_str(capability).unwrap();
        capability["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|permission| {
                let identifier = permission
                    .as_str()
                    .or_else(|| permission["identifier"].as_str());
                identifier.is_some_and(|identifier| identifier.starts_with("opener:"))
            })
            .cloned()
            .collect()
    }

    #[test]
    fn the_links_of_the_app_open_in_the_system_browser_and_nothing_else_can() {
        let repo = repo_url_of_the_ui();
        let [characters, guide] = character_urls_of_the_ui();
        let sounds = sounds_url_of_the_ui();
        let releases = releases_url_of_the_ui();
        assert_eq!(releases, format!("{repo}/releases/latest"));
        for url in [&repo, &characters, &guide, &sounds, &releases] {
            assert!(url.starts_with("https://github.com/inalto/"), "{url}");
            // The scope is a glob pattern: each address must stand for itself only.
            assert!(!url.contains(['*', '?', '[', ']']), "{url}");
        }

        // Without this permission the click on a link (`target="_blank"`) does nothing
        // in the app: a webview has no new tab to open, and the opener plugin refuses.
        assert_eq!(
            opener_permissions(include_str!("../capabilities/main.json")),
            [json!({
                "identifier": "opener:allow-open-url",
                "allow": [
                    { "url": repo },
                    { "url": characters },
                    { "url": guide },
                    { "url": sounds },
                    { "url": releases },
                ],
            })],
            "main may open exactly the addresses the About, Personalizza, Suoni and update pages link to",
        );
        assert_eq!(
            opener_permissions(include_str!("../capabilities/mini.json")),
            [] as [Value; 0]
        );
        assert_eq!(
            opener_permissions(include_str!("../capabilities/updates.json")),
            [] as [Value; 0]
        );
        assert_eq!(
            env!("CARGO_PKG_REPOSITORY"),
            repo,
            "Cargo.toml names the same repository"
        );
    }

    fn config() -> Value {
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap()
    }

    /// Every permission granted by the capability files, with the windows they apply to.
    fn granted() -> Vec<(String, Value, Value)> {
        [
            include_str!("../capabilities/main.json"),
            include_str!("../capabilities/mini.json"),
            include_str!("../capabilities/updates.json"),
            include_str!("../capabilities/translucency.json"),
            include_str!("../capabilities/sounds-mobile.json"),
        ]
        .iter()
        .flat_map(|file| {
            let capability: Value = serde_json::from_str(file).unwrap();
            let permissions = capability["permissions"].as_array().unwrap().clone();
            permissions.into_iter().map(move |permission| {
                let identifier = permission
                    .as_str()
                    .or_else(|| permission["identifier"].as_str())
                    .unwrap()
                    .to_string();
                (
                    identifier,
                    capability["windows"].clone(),
                    capability["platforms"].clone(),
                )
            })
        })
        .collect()
    }

    #[test]
    fn only_the_main_window_on_windows_may_make_its_webview_see_through() {
        let granted = granted();
        let background: Vec<_> = granted
            .iter()
            .filter(|(identifier, _, _)| identifier.contains("background-color"))
            .collect();
        assert_eq!(background.len(), 1, "{background:?}");
        let (identifier, windows, platforms) = background[0];
        assert_eq!(
            identifier,
            "core:webview:allow-set-webview-background-color"
        );
        assert_eq!(windows, &serde_json::json!(["main"]));
        assert_eq!(platforms, &serde_json::json!(["windows"]));
    }

    #[test]
    fn updates_come_only_from_the_published_releases_and_must_be_signed_by_us() {
        let config = config();
        let updater = &config["plugins"]["updater"];
        assert_eq!(
            updater["endpoints"],
            json!(["https://github.com/inalto/pomodoro-paws/releases/latest/download/latest.json"]),
        );
        assert_eq!(
            updater["pubkey"],
            "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDNDQkIxQjAxMjJBNEI5QzQKUldURXVhUWlBUnU3UEhnbHZ6aVYwWHl6ZkxnUnlSY2tuMnk5Ymx6NEE5aVdsMFh3ZXcyaDM2MEwK",
        );
        // Nothing that would weaken the check: no plain http, no downgrades, no bad certificates.
        for key in [
            "dangerousInsecureTransportProtocol",
            "dangerousAcceptInvalidCerts",
            "dangerousAcceptInvalidHostnames",
            "allowDowngrades",
        ] {
            assert!(updater.get(key).is_none(), "{key} must not be set");
        }
        // The version a package was signed for must be the one the manifest announces: a forged
        // manifest cannot dress up an older (genuinely signed) release as a newer one. Every
        // release is built by a CLI that records the version in the signature.
        assert_eq!(updater["requireSignedVersion"], json!(true));
        // Release builds produce the signed update packages and their signatures.
        assert_eq!(config["bundle"]["createUpdaterArtifacts"], json!(true));
        // The Rust side makes the request: the webview may still reach nothing remote.
        assert_eq!(
            config["app"]["security"]["csp"]["connect-src"],
            "'self' ipc: http://ipc.localhost"
        );
    }

    #[test]
    fn only_the_main_window_on_desktop_can_drive_an_update() {
        let granted = granted();
        // The plugins' own commands are granted to no window: the app's commands use them.
        for (identifier, _, _) in &granted {
            assert!(
                !identifier.starts_with("updater:") && !identifier.starts_with("process:"),
                "{identifier} must not be granted"
            );
        }
        let update_commands: Vec<_> = granted
            .iter()
            .filter(|(identifier, _, _)| identifier.starts_with("allow-update-"))
            .collect();
        let names: Vec<_> = update_commands
            .iter()
            .map(|(id, _, _)| id.as_str())
            .collect();
        assert_eq!(
            names,
            [
                "allow-update-check",
                "allow-update-download",
                "allow-update-cancel",
                "allow-update-install",
                "allow-update-notify",
            ]
        );
        for (_, windows, platforms) in update_commands {
            assert_eq!(windows, &json!(["main"]));
            assert_eq!(platforms, &json!(["linux", "macOS", "windows"]));
        }
    }

    #[test]
    fn the_windows_installers_speak_italian_and_english() {
        let config = config();
        let windows = &config["bundle"]["windows"];
        assert_eq!(windows["nsis"]["languages"], json!(["English", "Italian"]));
        assert_eq!(windows["nsis"]["displayLanguageSelector"], json!(true));
        assert_eq!(windows["wix"]["language"], json!(["it-IT", "en-US"]));
        assert_eq!(config["bundle"]["publisher"], "Alain Martini");
        assert_eq!(config["bundle"]["licenseFile"], "../LICENSE");
    }

    #[test]
    fn the_ui_shows_the_version_that_runs() {
        let ui = constant_of_the_ui(include_str!("../../src/config.ts"), "APP_VERSION");
        assert_eq!(
            ui,
            env!("CARGO_PKG_VERSION"),
            "run `npm run release:version`"
        );
        assert_eq!(config()["version"], env!("CARGO_PKG_VERSION"));
    }
}
