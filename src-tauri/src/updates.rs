//! The update notice and the in-app update (desktop only).
//!
//! This is the only place where the app talks to the network. It asks GitHub for the
//! `latest.json` of the newest *published* release (`plugins.updater.endpoints` in
//! `tauri.conf.json`; a test in `lib.rs` pins it)
//! and, when the user asks for it, downloads the package that file points to. The request
//! carries no data of the user: no identifier, no custom header, only what the updater
//! plugin sends (its own `User-Agent` and an `Accept` header).
//!
//! When to check, what to show and when an update may start is decided by the window
//! (`src/updates`), which calls the thin commands below. The window never talks to the
//! updater plugin itself: no `updater:*` or `process:*` permission is granted to any window.
//!
//! - [`update_check`] asks for the manifest and keeps what it found.
//! - [`update_download`] downloads and verifies the package in the background, reporting
//!   progress on a channel; [`update_cancel`] stops it (or drops a finished download).
//! - [`update_install`] installs the verified package and restarts the app. It refuses while
//!   the main window is hidden (only the mini window on screen): an update never starts
//!   behind the user's back.
//! - [`update_notify`] shows a system notification for the update the last check found.
//!
//! Policy, in [`is_offered`]: only a stable release newer than the running version is ever
//! offered. Pre-releases are ignored and a downgrade is never proposed.

use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Error as UpdaterError, Update, Updater, UpdaterExt};

use crate::host::Host;
use crate::messages as msg;

/// The check gives up after this long (the download has no time limit: it may be slow).
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);

/// Debug builds only: check this address instead of the configured one (a local test server, see
/// `src-tauri/README.md`). The code reading it does not exist in release builds.
#[cfg(debug_assertions)]
const TEST_ENDPOINT_ENV: &str = "POMODORO_PAWS_UPDATE_ENDPOINT";

/// True when `candidate` may be offered to an app running `current`: a stable release, newer.
pub fn is_offered(current: &semver::Version, candidate: &semver::Version) -> bool {
    candidate.pre.is_empty() && candidate > current
}

/// What went wrong, in the words the window shows (it has one sentence for each).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Failure {
    /// No connection, GitHub unreachable, or the request timed out.
    Offline,
    /// The endpoint answered without a manifest (404: no release published yet).
    NoRelease,
    /// The manifest has no package for this system, or the package could not be downloaded.
    NoPackage,
    /// The package does not match its signature, or the signature is not ours.
    BadSignature,
    /// No space left to unpack or run the installer.
    DiskFull,
    /// This install cannot update itself (or this system is not supported by the updater).
    Unsupported,
    /// Not now: the main window is hidden, or there is nothing to install.
    NotNow,
    /// Anything else (the detail goes to the log).
    Other,
}

/// The error of every command here: the kind, for the window, and the detail, for the log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UpdateError {
    pub kind: Failure,
    pub detail: String,
}

impl UpdateError {
    fn new(kind: Failure, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

impl From<UpdaterError> for UpdateError {
    fn from(error: UpdaterError) -> Self {
        Self::new(classify(&error), error.to_string())
    }
}

fn disk_full(error: &std::io::Error) -> bool {
    if error.kind() == std::io::ErrorKind::StorageFull {
        return true;
    }
    // ERROR_DISK_FULL, ERROR_HANDLE_DISK_FULL on Windows; ENOSPC elsewhere.
    #[cfg(windows)]
    let codes: &[i32] = &[112, 39];
    #[cfg(not(windows))]
    let codes: &[i32] = &[28];
    error
        .raw_os_error()
        .is_some_and(|code| codes.contains(&code))
}

/// The kind of an updater error.
pub fn classify(error: &UpdaterError) -> Failure {
    use UpdaterError as E;
    match error {
        E::Reqwest(error) if error.is_decode() => Failure::NoRelease,
        E::Reqwest(_) => Failure::Offline,
        E::ReleaseNotFound | E::Serialization(_) | E::Semver(_) => Failure::NoRelease,
        E::TargetNotFound(_) | E::TargetsNotFound(_) | E::Network(_) => Failure::NoPackage,
        E::Minisign(_)
        | E::Base64(_)
        | E::SignatureUtf8(_)
        | E::SignedVersionMismatch { .. }
        | E::MissingSignedVersion => Failure::BadSignature,
        E::Io(error) if disk_full(error) => Failure::DiskFull,
        E::UnsupportedOs | E::UnsupportedArch | E::InvalidUpdaterFormat => Failure::Unsupported,
        _ => Failure::Other,
    }
}

/// True when this copy of the app can replace itself with the update. Where it cannot (a
/// binary that was not installed from one of our packages, an AppImage or `.app` in a folder
/// it cannot write to), the window shows the notice with a link to the download page.
fn installable(
    bundle: Option<tauri::utils::config::BundleType>,
    folder_writable: impl FnOnce() -> bool,
) -> bool {
    use tauri::utils::config::BundleType as B;
    match bundle {
        // The installers ask for the permissions they need themselves.
        Some(B::Nsis | B::Msi | B::Deb | B::Rpm) => true,
        // Replaced in place: the folder must be writable.
        Some(B::AppImage | B::App) => folder_writable(),
        _ => false,
    }
}

fn can_install_here() -> bool {
    installable(tauri::utils::platform::bundle_type(), || {
        // The AppImage file, or the `.app` bundle, is replaced in its own folder.
        let target = std::env::var_os("APPIMAGE")
            .map(std::path::PathBuf::from)
            .or_else(|| tauri::utils::platform::current_exe().ok())
            .and_then(|exe| {
                // `.app/Contents/MacOS/<exe>` on macOS: the folder holding the `.app`.
                let folder = exe.parent()?.to_path_buf();
                if cfg!(target_os = "macos") {
                    folder
                        .ancestors()
                        .find(|dir| dir.extension().is_some_and(|ext| ext == "app"))
                        .and_then(|bundle| bundle.parent())
                        .map(std::path::Path::to_path_buf)
                } else {
                    Some(folder)
                }
            });
        target.is_some_and(|folder| writable(&folder))
    })
}

/// Tries to create (and removes) a file in `folder`.
fn writable(folder: &std::path::Path) -> bool {
    let probe = folder.join(format!(".pk-update-probe-{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(file) => {
            drop(file);
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// What the window learns about an update.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    /// The release notes, as plain text (the window never renders them as markup).
    pub notes: Option<String>,
    /// RFC 3339.
    pub date: Option<String>,
    /// False where this install cannot update itself: the window offers the download page.
    pub can_install: bool,
}

/// Download progress, and its end, as sent on the channel of [`update_download`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum DownloadEvent {
    Progress { downloaded: u64, total: Option<u64> },
    Finished,
    Failed { error: UpdateError },
}

#[derive(Default)]
struct Inner {
    update: Option<Update>,
    /// The verified package, once downloaded.
    bytes: Option<Vec<u8>>,
    download: Option<tauri::async_runtime::JoinHandle<()>>,
    /// Bumped by every check and cancel: a download that finishes after either is dropped.
    generation: u64,
}

/// The update the last check found, and its download.
#[derive(Default)]
pub struct Pending(Mutex<Inner>);

impl Pending {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Stops a download under way and forgets a finished one.
    fn drop_download(inner: &mut Inner) {
        if let Some(task) = inner.download.take() {
            task.abort();
        }
        inner.bytes = None;
        inner.generation += 1;
    }
}

fn updater(app: &AppHandle) -> Result<Updater, UpdateError> {
    let before_exit = app.clone();
    let builder = app
        .updater_builder()
        .version_comparator(|current, release| is_offered(&current, &release.version))
        .timeout(CHECK_TIMEOUT)
        // Windows: the installer is started and the app quits at once, without the usual
        // exit event. Save what the exit would save (the mini window's position).
        .on_before_exit(move || crate::windows::before_exit(&before_exit));
    #[cfg(debug_assertions)]
    let builder = match std::env::var(TEST_ENDPOINT_ENV) {
        Ok(url) if !url.is_empty() => {
            let url = url
                .parse()
                .map_err(|error| UpdateError::new(Failure::Other, format!("{url}: {error}")))?;
            eprintln!("[pk] debug build: checking for updates at {url}");
            builder.endpoints(vec![url])?
        }
        _ => builder,
    };
    Ok(builder.build()?)
}

fn not_now(detail: &str) -> UpdateError {
    UpdateError::new(Failure::NotNow, detail)
}

/// Asks the endpoint whether a newer version exists. `None`: this is the newest one.
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    pending: State<'_, Pending>,
) -> Result<Option<UpdateInfo>, UpdateError> {
    let found = updater(&app)?.check().await?;
    let info = found.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        notes: update.body.clone(),
        date: update.date.and_then(|date| {
            date.format(&time::format_description::well_known::Rfc3339)
                .ok()
        }),
        can_install: can_install_here(),
    });
    let mut inner = pending.lock();
    Pending::drop_download(&mut inner);
    inner.update = found;
    Ok(info)
}

/// Starts downloading (and verifying) the update the last check found. Returns at once;
/// progress, the end and any failure arrive on `on_event`.
#[tauri::command]
pub fn update_download(
    pending: State<'_, Pending>,
    app: AppHandle,
    on_event: Channel<DownloadEvent>,
) -> Result<(), UpdateError> {
    let mut inner = pending.lock();
    let update = inner
        .update
        .clone()
        .ok_or_else(|| not_now("no update to download"))?;
    Pending::drop_download(&mut inner);
    let generation = inner.generation;
    inner.download = Some(tauri::async_runtime::spawn(async move {
        let mut downloaded: u64 = 0;
        let mut last_percent: Option<u64> = None;
        let progress = on_event.clone();
        let result = update
            .download(
                |chunk, total| {
                    downloaded += chunk as u64;
                    // At most one message per percent (or per 64 KiB when the size is unknown).
                    let step = match total {
                        Some(total) if total > 0 => downloaded * 100 / total,
                        _ => downloaded / 65_536,
                    };
                    if last_percent != Some(step) {
                        last_percent = Some(step);
                        let _ = progress.send(DownloadEvent::Progress { downloaded, total });
                    }
                },
                || {},
            )
            .await;
        let state = app.state::<Pending>();
        let mut inner = state.lock();
        if inner.generation != generation {
            return; // cancelled, or a newer check came in
        }
        inner.download = None;
        let event = match result {
            Ok(bytes) => {
                inner.bytes = Some(bytes);
                DownloadEvent::Finished
            }
            Err(error) => {
                eprintln!("[pk] update download failed: {error}");
                DownloadEvent::Failed {
                    error: error.into(),
                }
            }
        };
        drop(inner);
        let _ = on_event.send(event);
    }));
    Ok(())
}

/// Stops the download under way, or forgets the downloaded package.
#[tauri::command]
pub fn update_cancel(pending: State<'_, Pending>) {
    Pending::drop_download(&mut pending.lock());
}

/// Installs the downloaded update and restarts the app (on Windows the installer restarts
/// it). Refused while the main window is hidden.
#[tauri::command(async)]
pub fn update_install(app: AppHandle, pending: State<'_, Pending>) -> Result<(), UpdateError> {
    let main_visible = app
        .get_webview_window("main")
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);
    if !main_visible {
        return Err(not_now("the main window is hidden"));
    }
    let (update, bytes) = {
        let mut inner = pending.lock();
        match (inner.update.clone(), inner.bytes.take()) {
            (Some(update), Some(bytes)) => (update, bytes),
            _ => return Err(not_now("nothing downloaded")),
        }
    };
    // Verifies the bytes again, then runs the installer (Windows: and quits).
    if let Err(error) = update.install(&bytes) {
        eprintln!("[pk] update install failed: {error}");
        return Err(error.into());
    }
    app.restart()
}

/// A system notification for the update the last check found. Nothing when notifications
/// are off in the settings, or when there is no update.
#[tauri::command]
pub fn update_notify(app: AppHandle, pending: State<'_, Pending>) {
    let Some(version) = pending.lock().update.as_ref().map(|u| u.version.clone()) else {
        return;
    };
    let enabled = app
        .try_state::<Host>()
        .is_some_and(|host| host.notifications_enabled());
    if enabled {
        crate::host::notify(&app, &msg::update_available(&version));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::utils::config::BundleType;

    fn v(text: &str) -> semver::Version {
        semver::Version::parse(text).unwrap()
    }

    #[test]
    fn only_a_newer_stable_release_is_offered() {
        assert!(is_offered(&v("0.1.0"), &v("0.1.1")));
        assert!(is_offered(&v("0.1.0"), &v("1.0.0")));
        assert!(
            is_offered(&v("0.9.9"), &v("0.10.0")),
            "semver, not text order"
        );
        // Same version, older version: nothing.
        assert!(!is_offered(&v("0.1.1"), &v("0.1.1")));
        assert!(!is_offered(&v("0.2.0"), &v("0.1.9")));
        // Pre-releases are never offered, not even newer ones.
        assert!(!is_offered(&v("0.1.0"), &v("0.2.0-beta.1")));
        assert!(!is_offered(&v("0.1.0"), &v("0.2.0-rc.1")));
        // A pre-release in use may move on to the stable release.
        assert!(is_offered(&v("0.2.0-beta.1"), &v("0.2.0")));
    }

    #[test]
    fn errors_are_sorted_into_what_the_window_can_say() {
        use UpdaterError as E;
        assert_eq!(classify(&E::ReleaseNotFound), Failure::NoRelease);
        assert_eq!(
            classify(&E::TargetsNotFound(vec!["windows-x86_64".into()])),
            Failure::NoPackage
        );
        assert_eq!(
            classify(&E::Network(
                "Download request failed with status: 404".into()
            )),
            Failure::NoPackage
        );
        assert_eq!(
            classify(&E::SignedVersionMismatch {
                signed: "0.1.0".into(),
                announced: "0.1.1".into()
            }),
            Failure::BadSignature
        );
        assert_eq!(classify(&E::MissingSignedVersion), Failure::BadSignature);
        assert_eq!(
            classify(&E::SignatureUtf8("x".into())),
            Failure::BadSignature
        );
        assert_eq!(
            classify(&E::Io(std::io::Error::from(
                std::io::ErrorKind::StorageFull
            ))),
            Failure::DiskFull
        );
        #[cfg(windows)]
        assert_eq!(
            classify(&E::Io(std::io::Error::from_raw_os_error(112))),
            Failure::DiskFull
        );
        assert_eq!(
            classify(&E::Io(std::io::Error::from(
                std::io::ErrorKind::PermissionDenied
            ))),
            Failure::Other
        );
        assert_eq!(classify(&E::UnsupportedOs), Failure::Unsupported);
        assert_eq!(classify(&E::InsecureTransportProtocol), Failure::Other);
    }

    #[test]
    fn only_installs_made_from_our_packages_can_update_themselves() {
        let never = || -> bool { panic!("the folder does not matter here") };
        assert!(installable(Some(BundleType::Nsis), never));
        assert!(installable(Some(BundleType::Msi), never));
        assert!(installable(Some(BundleType::Deb), never));
        assert!(installable(Some(BundleType::Rpm), never));
        // Replaced in place: only where the folder can be written.
        assert!(installable(Some(BundleType::AppImage), || true));
        assert!(!installable(Some(BundleType::AppImage), || false));
        assert!(installable(Some(BundleType::App), || true));
        assert!(!installable(Some(BundleType::App), || false));
        // A binary built by hand, or a package the updater cannot replace.
        assert!(!installable(None, never));
        assert!(!installable(Some(BundleType::Pacman), never));
    }

    #[test]
    fn errors_reach_the_window_as_a_kind_and_a_detail() {
        let error: UpdateError = UpdaterError::ReleaseNotFound.into();
        assert_eq!(
            serde_json::to_value(&error).unwrap(),
            serde_json::json!({
                "kind": "no_release",
                "detail": "Could not fetch a valid release JSON from the remote",
            })
        );
        assert_eq!(
            serde_json::to_value(DownloadEvent::Progress {
                downloaded: 10,
                total: Some(100)
            })
            .unwrap(),
            serde_json::json!({ "event": "progress", "downloaded": 10, "total": 100 })
        );
        assert_eq!(
            serde_json::to_value(DownloadEvent::Finished).unwrap(),
            serde_json::json!({ "event": "finished" })
        );
    }
}
