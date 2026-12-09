//! Export and import files. The UI asks the system dialog for a location and hands it
//! here; the core builds and merges the data, this module only moves the text.
//!
//! Files are opened through the fs plugin's Rust API, which understands plain paths
//! (desktop) as well as the `content://` and `file://` locations the pickers return on
//! Android and iOS. The plugin's JavaScript commands are not granted to any window.

use std::io::{Read, Write};

use pk_core::{Request, Response};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::host::Host;
use crate::messages as msg;

/// Larger files are refused: a history of many years is a few megabytes.
const MAX_IMPORT_BYTES: u64 = 50 * 1024 * 1024;

fn location(path: &str) -> Result<FilePath, std::io::Error> {
    if path.trim().is_empty() {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "empty path"));
    }
    // Infallible: anything that is not a URL is a path.
    Ok(path.parse::<FilePath>().unwrap_or_else(|never| match never {}))
}

/// Writes the history (and, if asked, settings and preferences) to `path` as an export file.
#[tauri::command(async)]
pub fn export_to_file(app: AppHandle, path: String, include_settings: bool) -> Result<(), String> {
    let host = app.try_state::<Host>().ok_or(msg::NOT_READY)?;
    let file = match host.call(Request::Export { include_settings }, None).response {
        Response::Export { file } => file,
        Response::Error { message } => return Err(message),
        _ => return Err(msg::EXPORT_FAILED.to_string()),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|_| msg::EXPORT_FAILED.to_string())?;

    let mut options = OpenOptions::new();
    options.read(false).write(true).create(true).truncate(true);
    location(&path)
        .and_then(|target| app.fs().open(target, options))
        .and_then(|mut out| {
            out.write_all(json.as_bytes())?;
            out.flush()
        })
        .map_err(|error| format!("{}: {error}", msg::FILE_WRITE_FAILED))
}

/// Returns the text of the file at `path`, for `preview_import` / `import`.
#[tauri::command(async)]
pub fn import_read_file(app: AppHandle, path: String) -> Result<String, String> {
    let mut options = OpenOptions::new();
    options.read(true);
    let file = location(&path)
        .and_then(|source| app.fs().open(source, options))
        .map_err(|error| format!("{}: {error}", msg::FILE_READ_FAILED))?;
    // Refuse early when the size is known; `read_text` enforces the limit in any case.
    if file.metadata().is_ok_and(|meta| meta.len() > MAX_IMPORT_BYTES) {
        return Err(msg::FILE_TOO_LARGE.to_string());
    }
    read_text(file, MAX_IMPORT_BYTES)
}

/// Reads at most `limit` bytes of UTF-8 text. A byte-order mark is dropped, as browsers do.
fn read_text(source: impl Read, limit: u64) -> Result<String, String> {
    let mut bytes = Vec::new();
    source
        .take(limit.saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|error| format!("{}: {error}", msg::FILE_READ_FAILED))?;
    if bytes.len() as u64 > limit {
        return Err(msg::FILE_TOO_LARGE.to_string());
    }
    let text = String::from_utf8(bytes).map_err(|_| msg::FILE_NOT_TEXT.to_string())?;
    Ok(match text.strip_prefix('\u{feff}') {
        Some(rest) => rest.to_string(),
        None => text,
    })
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    #[test]
    fn text_within_the_limit_is_returned_as_it_is() {
        let text = "{\"format\":\"pomodoro-kitty\",\"task\":\"caffè ☕\"}";
        assert_eq!(read_text(text.as_bytes(), 1_000).unwrap(), text);
        assert_eq!(read_text(&b""[..], 1_000).unwrap(), "");
        assert_eq!(read_text(&b"12345"[..], 5).unwrap(), "12345", "exactly the limit is allowed");
    }

    #[test]
    fn text_over_the_limit_is_refused_without_reading_it_all() {
        assert_eq!(read_text(&b"123456"[..], 5).unwrap_err(), msg::FILE_TOO_LARGE);
        // An endless source must not be read to the end.
        assert_eq!(read_text(std::io::repeat(b'a'), 4_096).unwrap_err(), msg::FILE_TOO_LARGE);
    }

    #[test]
    fn bytes_that_are_not_utf8_are_refused() {
        assert_eq!(read_text(&[0xff, 0xfe, 0x00, 0x41][..], 1_000).unwrap_err(), msg::FILE_NOT_TEXT);
    }

    #[test]
    fn a_byte_order_mark_is_dropped() {
        assert_eq!(read_text(&b"\xef\xbb\xbf{\"a\":1}"[..], 1_000).unwrap(), "{\"a\":1}");
    }

    #[test]
    fn dialog_results_are_understood_on_every_platform() {
        let path = |text: &str| match location(text).unwrap() {
            FilePath::Path(path) => path,
            FilePath::Url(url) => panic!("{text} was read as the URL {url}"),
        };
        assert_eq!(path(r"C:\Users\ada\storico.json"), PathBuf::from(r"C:\Users\ada\storico.json"));
        assert_eq!(path("/home/ada/storico.json"), PathBuf::from("/home/ada/storico.json"));
        assert_eq!(path(r"\\nas\backup\storico.json"), PathBuf::from(r"\\nas\backup\storico.json"));

        let android = "content://com.android.providers.downloads.documents/document/42";
        assert!(matches!(location(android).unwrap(), FilePath::Url(url) if url.scheme() == "content"));
        let ios = "file:///private/var/mobile/Containers/Shared/storico.json";
        assert!(matches!(location(ios).unwrap(), FilePath::Url(url) if url.scheme() == "file"));

        assert!(location("  ").is_err(), "an empty path is an error, not the current directory");
    }
}
