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

/// A character file (`<id>.pkc.json`) weighs at most this much (docs/character-format.md).
const MAX_CHARACTER_BYTES: usize = 80 * 1024;

/// A sound pack (`.pks.json`, docs/custom-sounds-plan.md §5): 20 sounds of at most 240 044
/// bytes each, in base64, plus their names. The UI's `MAX_PACK_BYTES` (src/audio/pack.ts).
const MAX_SOUND_PACK_BYTES: usize = 6_815_744;
/// The longest author a pack may name, in characters (src/audio/pack.ts: `cleanName` cuts at 40).
const MAX_PACK_AUTHOR_CHARS: usize = 40;
/// The one licence a pack may declare (src/audio/pack.ts, `PACK_LICENSE`).
const PACK_LICENSE: &str = "CC-BY-4.0";

fn location(path: &str) -> Result<FilePath, std::io::Error> {
    if path.trim().is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "empty path",
        ));
    }
    // Infallible: anything that is not a URL is a path.
    Ok(path
        .parse::<FilePath>()
        .unwrap_or_else(|never| match never {}))
}

/// Writes the history (and, if asked, settings and preferences) to `path` as an export file.
#[tauri::command(async)]
pub fn export_to_file(app: AppHandle, path: String, include_settings: bool) -> Result<(), String> {
    let host = app.try_state::<Host>().ok_or(msg::NOT_READY)?;
    let file = match host
        .call(Request::Export { include_settings }, None)
        .response
    {
        Response::Export { file } => file,
        Response::Error { message } => return Err(message),
        _ => return Err(msg::EXPORT_FAILED.to_string()),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|_| msg::EXPORT_FAILED.to_string())?;
    write_text(&app, &path, &json)
}

/// Writes a character the UI built (`{ "pkc": 1, "manifest": {…}, "svg": "…" }`) to `path`,
/// a location the save dialog returned. Only that shape, only that size, and only a `.json` file
/// ([`json_target`]): the window cannot use this command to write anything else anywhere.
#[tauri::command(async)]
pub fn export_character_to_file(
    app: AppHandle,
    path: String,
    contents: String,
) -> Result<(), String> {
    check_character_file(&contents)?;
    let target = json_target(&path, CONTENT_URIS).ok_or(msg::CHARACTER_FILE_NAME)?;
    write_file(&app, target, &contents)
}

/// Writes a sound pack the UI built (`{ "pks": 1, "author"?, "license"?, "sounds": [ … ] }`) to
/// `path`, a location the save dialog returned. Only that shape, only that size, and only a `.json`
/// file, like `export_character_to_file`.
#[tauri::command(async)]
pub fn export_sound_pack_to_file(
    app: AppHandle,
    path: String,
    contents: String,
) -> Result<(), String> {
    check_sound_pack(&contents)?;
    let target = json_target(&path, CONTENT_URIS).ok_or(msg::SOUND_PACK_FILE_NAME)?;
    write_file(&app, target, &contents)
}

/// Android's save dialog returns a `content://` document (it has no file name to check); no other
/// platform's dialog does, so elsewhere such a location is refused.
const CONTENT_URIS: bool = cfg!(target_os = "android");

/// Where an export command may write a file whose text the window chose: a `.json` file, given
/// as a plain path (desktop) or a `file://` URL (iOS), or, when `content_uris`, a `content://`
/// document. The name is checked on the path the file is really opened at (a `file://` URL is
/// opened as its path), so no other kind of file can be written, whatever form the location takes.
fn json_target(path: &str, content_uris: bool) -> Option<FilePath> {
    match location(path).ok()? {
        FilePath::Path(plain) => has_json_extension(&plain).then_some(FilePath::Path(plain)),
        FilePath::Url(url) => {
            let allowed = match url.scheme() {
                "file" => url
                    .to_file_path()
                    .is_ok_and(|plain| has_json_extension(&plain)),
                "content" => content_uris,
                _ => false,
            };
            allowed.then_some(FilePath::Url(url))
        }
    }
}

/// The text is a sound pack as the UI builds it (src/audio/pack.ts, `encodePack`): a JSON object
/// with `pks` 1 and a `sounds` array of at most 20 objects with only a `name` string, a `gain`
/// number and a `wav` string; and, optionally, an `author` (a text of 1 to 40 characters, none of
/// them a control character) and a `license` (exactly "CC-BY-4.0"). No other key. Whether each
/// sound is valid is checked by whoever imports it, never trusted.
fn check_sound_pack(contents: &str) -> Result<(), String> {
    use serde_json::Value;
    if contents.len() > MAX_SOUND_PACK_BYTES {
        return Err(msg::SOUND_PACK_TOO_LARGE.to_string());
    }
    let value: Value =
        serde_json::from_str(contents).map_err(|_| msg::SOUND_PACK_NOT_VALID.to_string())?;
    let sound_shaped = |sound: &Value| {
        sound.as_object().is_some_and(|fields| {
            fields.iter().all(|(key, field)| match key.as_str() {
                "name" | "wav" => field.is_string(),
                "gain" => field.is_number(),
                _ => false,
            })
        })
    };
    let top_level_shaped = |key: &str, field: &Value| match key {
        "pks" => field.as_u64() == Some(1),
        "sounds" => field.as_array().is_some_and(|sounds| {
            sounds.len() <= crate::sounds::MAX_SOUNDS && sounds.iter().all(sound_shaped)
        }),
        "author" => field.as_str().is_some_and(|author| {
            let length = author.chars().count();
            (1..=MAX_PACK_AUTHOR_CHARS).contains(&length) && !author.chars().any(char::is_control)
        }),
        "license" => field.as_str() == Some(PACK_LICENSE),
        _ => false,
    };
    let shaped = value.as_object().is_some_and(|fields| {
        fields.contains_key("pks")
            && fields.contains_key("sounds")
            && fields
                .iter()
                .all(|(key, field)| top_level_shaped(key, field))
    });
    if shaped {
        Ok(())
    } else {
        Err(msg::SOUND_PACK_NOT_VALID.to_string())
    }
}

/// Why `read_picked` failed.
#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(not(mobile), allow(dead_code))]
pub(crate) enum ReadError {
    TooLarge,
    Io,
}

/// The scheme of the locations the system file picker returns on this phone.
#[cfg(mobile)]
const PICKER_SCHEME: &str = if cfg!(target_os = "android") {
    "content"
} else {
    "file"
};

/// `path` if it is a location of the kind the phone's picker returns (`scheme`), never a plain
/// path or another kind of URL.
#[cfg_attr(not(mobile), allow(dead_code))]
fn picker_location(path: &str, scheme: &str) -> Option<FilePath> {
    match location(path).ok()? {
        FilePath::Url(url) if url.scheme() == scheme => Some(FilePath::Url(url)),
        _ => None,
    }
}

/// The bytes of a file the phone's picker returned (`content://` on Android, `file://` on iOS),
/// at most `limit`. Phones only: desktop reads audio files through the page's own file input.
#[cfg(mobile)]
pub(crate) fn read_picked(app: &AppHandle, path: &str, limit: u64) -> Result<Vec<u8>, ReadError> {
    let mut options = OpenOptions::new();
    options.read(true);
    let source = picker_location(path, PICKER_SCHEME).ok_or(ReadError::Io)?;
    let file = app.fs().open(source, options).map_err(|_| ReadError::Io)?;
    if file.metadata().is_ok_and(|meta| meta.len() > limit) {
        return Err(ReadError::TooLarge);
    }
    read_limited(file, limit)
}

/// Reads at most `limit` bytes; more is `TooLarge`, without reading the rest.
#[cfg_attr(not(mobile), allow(dead_code))]
fn read_limited(source: impl Read, limit: u64) -> Result<Vec<u8>, ReadError> {
    let mut bytes = Vec::new();
    source
        .take(limit.saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|_| ReadError::Io)?;
    if bytes.len() as u64 > limit {
        return Err(ReadError::TooLarge);
    }
    Ok(bytes)
}

/// True for `…\\gatto.pkc.json`, `…/gatto.JSON`.
fn has_json_extension(path: &std::path::Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
}

/// The text is a character bundle: a JSON object with `pkc` 1, a `manifest` object and an `svg` string.
fn check_character_file(contents: &str) -> Result<(), String> {
    if contents.len() > MAX_CHARACTER_BYTES {
        return Err(msg::CHARACTER_TOO_LARGE.to_string());
    }
    let value: serde_json::Value =
        serde_json::from_str(contents).map_err(|_| msg::CHARACTER_NOT_VALID.to_string())?;
    let shaped = value.get("pkc").and_then(serde_json::Value::as_u64) == Some(1)
        && value
            .get("manifest")
            .is_some_and(serde_json::Value::is_object)
        && value.get("svg").is_some_and(serde_json::Value::is_string);
    if shaped {
        Ok(())
    } else {
        Err(msg::CHARACTER_NOT_VALID.to_string())
    }
}

/// Creates or replaces the file at `path` with `text`.
fn write_text(app: &AppHandle, path: &str, text: &str) -> Result<(), String> {
    let target = location(path).map_err(|error| format!("{}: {error}", msg::FILE_WRITE_FAILED))?;
    write_file(app, target, text)
}

/// Creates or replaces the file at `target` with `text`.
fn write_file(app: &AppHandle, target: FilePath, text: &str) -> Result<(), String> {
    let mut options = OpenOptions::new();
    options.read(false).write(true).create(true).truncate(true);
    app.fs()
        .open(target, options)
        .and_then(|mut out| {
            out.write_all(text.as_bytes())?;
            out.flush()
        })
        .map_err(|error| format!("{}: {error}", msg::FILE_WRITE_FAILED))
}

/// Returns the text of the file at `path`, for `preview_import` / `import`.
#[tauri::command(async)]
pub fn import_read_file(app: AppHandle, path: String) -> Result<String, String> {
    read_text_file(&app, &path, MAX_IMPORT_BYTES)
}

/// Returns the text of a sound pack file (`.pks.json`) at `path`. A file over the pack's size is
/// refused unread (`sound:large`, as the browser refuses it from its size), not read and sent
/// to the page first.
#[tauri::command(async)]
pub fn sound_pack_read_file(app: AppHandle, path: String) -> Result<String, String> {
    read_text_file(&app, &path, MAX_SOUND_PACK_BYTES as u64).map_err(|error| {
        if error == msg::FILE_TOO_LARGE {
            SOUND_PACK_LARGE.to_string()
        } else {
            error
        }
    })
}

/// What `sound_pack_read_file` answers for a file too large to be a pack (src/audio/sound-files.ts).
const SOUND_PACK_LARGE: &str = "sound:large";

/// The text of the file at `path`, at most `limit` bytes (more is `FILE_TOO_LARGE`).
fn read_text_file(app: &AppHandle, path: &str, limit: u64) -> Result<String, String> {
    let mut options = OpenOptions::new();
    options.read(true);
    let file = location(path)
        .and_then(|source| app.fs().open(source, options))
        .map_err(|error| format!("{}: {error}", msg::FILE_READ_FAILED))?;
    // Refuse early when the size is known; `read_text` enforces the limit in any case.
    if file.metadata().is_ok_and(|meta| meta.len() > limit) {
        return Err(msg::FILE_TOO_LARGE.to_string());
    }
    read_text(file, limit)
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
        let text = "{\"format\":\"pomodoro-paws\",\"task\":\"caffè ☕\"}";
        assert_eq!(read_text(text.as_bytes(), 1_000).unwrap(), text);
        assert_eq!(read_text(&b""[..], 1_000).unwrap(), "");
        assert_eq!(
            read_text(&b"12345"[..], 5).unwrap(),
            "12345",
            "exactly the limit is allowed"
        );
    }

    #[test]
    fn text_over_the_limit_is_refused_without_reading_it_all() {
        assert_eq!(
            read_text(&b"123456"[..], 5).unwrap_err(),
            msg::FILE_TOO_LARGE
        );
        // An endless source must not be read to the end.
        assert_eq!(
            read_text(std::io::repeat(b'a'), 4_096).unwrap_err(),
            msg::FILE_TOO_LARGE
        );
    }

    #[test]
    fn bytes_that_are_not_utf8_are_refused() {
        assert_eq!(
            read_text(&[0xff, 0xfe, 0x00, 0x41][..], 1_000).unwrap_err(),
            msg::FILE_NOT_TEXT
        );
    }

    #[test]
    fn a_byte_order_mark_is_dropped() {
        assert_eq!(
            read_text(&b"\xef\xbb\xbf{\"a\":1}"[..], 1_000).unwrap(),
            "{\"a\":1}"
        );
    }

    #[test]
    fn only_a_character_bundle_is_written_as_a_character() {
        let good = r#"{"pkc":1,"manifest":{"id":"micio"},"svg":"<svg/>"}"#;
        assert_eq!(check_character_file(good), Ok(()));
        for bad in [
            "",
            "non è json",
            "[]",
            r#"{"pkc":2,"manifest":{},"svg":"<svg/>"}"#,
            r#"{"pkc":"1","manifest":{},"svg":"<svg/>"}"#,
            r#"{"pkc":1,"manifest":"x","svg":"<svg/>"}"#,
            r#"{"pkc":1,"manifest":{},"svg":5}"#,
            r#"{"format":"pomodoro-paws","sessions":[]}"#,
        ] {
            assert_eq!(
                check_character_file(bad),
                Err(msg::CHARACTER_NOT_VALID.to_string()),
                "{bad}"
            );
        }
        let huge = format!(
            r#"{{"pkc":1,"manifest":{{}},"svg":"{}"}}"#,
            "a".repeat(MAX_CHARACTER_BYTES)
        );
        assert_eq!(
            check_character_file(&huge),
            Err(msg::CHARACTER_TOO_LARGE.to_string())
        );
    }

    #[test]
    fn only_a_sound_pack_is_written_as_a_sound_pack() {
        assert_eq!(check_sound_pack(r#"{"pks":1,"sounds":[]}"#), Ok(()));
        assert_eq!(
            check_sound_pack(r#"{"pks":1,"sounds":[{"name":"a","gain":1,"wav":"UklGRg=="}]}"#),
            Ok(())
        );
        let many = format!(
            r#"{{"pks":1,"sounds":[{}]}}"#,
            vec!["{}"; crate::sounds::MAX_SOUNDS + 1].join(",")
        );
        for bad in [
            "",
            "non è json",
            "[]",
            r#"{"pks":2,"sounds":[]}"#,
            r#"{"pks":"1","sounds":[]}"#,
            r#"{"pks":1,"sounds":{}}"#,
            r#"{"pks":1}"#,
            r#"{"pkc":1,"manifest":{},"svg":"<svg/>"}"#,
            many.as_str(),
            // Only the shape the UI writes: no other key, no other kind of entry.
            r#"{"pks":1,"sounds":[],"x":"echo"}"#,
            r#"{"pks":1,"sounds":["UklGRg=="]}"#,
            r#"{"pks":1,"sounds":[{"name":"a","wav":"UklGRg==","x":1}]}"#,
            r#"{"pks":1,"sounds":[{"name":5}]}"#,
            r#"{"pks":1,"sounds":[{"gain":"1"}]}"#,
            r#"{"pks":1,"sounds":[{"wav":["U"]}]}"#,
        ] {
            assert_eq!(
                check_sound_pack(bad),
                Err(msg::SOUND_PACK_NOT_VALID.to_string()),
                "{bad:.60}"
            );
        }
        let huge = format!(
            r#"{{"pks":1,"sounds":[{{"wav":"{}"}}]}}"#,
            "A".repeat(MAX_SOUND_PACK_BYTES)
        );
        assert_eq!(
            check_sound_pack(&huge),
            Err(msg::SOUND_PACK_TOO_LARGE.to_string())
        );
    }

    #[test]
    fn a_sound_pack_may_name_its_author_and_licence() {
        let author_of = |author: &str| format!(r#"{{"pks":1,"author":{author},"sounds":[]}}"#);
        let name_40 = "é".repeat(MAX_PACK_AUTHOR_CHARS);
        let name_41 = "é".repeat(MAX_PACK_AUTHOR_CHARS + 1);
        for good in [
            r#"{"pks":1,"author":"Ada","sounds":[]}"#.to_string(),
            r#"{"pks":1,"license":"CC-BY-4.0","sounds":[]}"#.to_string(),
            r#"{"pks":1,"author":"Ada","license":"CC-BY-4.0","sounds":[]}"#.to_string(),
            r#"{"sounds":[],"license":"CC-BY-4.0","author":"Ada","pks":1}"#.to_string(),
            // Counted in characters, not bytes.
            author_of(&format!("\"{name_40}\"")),
        ] {
            assert_eq!(check_sound_pack(&good), Ok(()), "{good:.80}");
        }
        for bad in [
            author_of(&format!("\"{name_41}\"")),
            author_of("\"\""),
            author_of("\"Ada\\nLovelace\""),
            author_of("\"Ada\\u0000\""),
            author_of("5"),
            author_of("null"),
            author_of("[\"Ada\"]"),
            r#"{"pks":1,"license":"MIT","sounds":[]}"#.to_string(),
            r#"{"pks":1,"license":"cc-by-4.0","sounds":[]}"#.to_string(),
            r#"{"pks":1,"license":1,"sounds":[]}"#.to_string(),
            r#"{"pks":1,"author":"Ada","x":"echo","sounds":[]}"#.to_string(),
            // Both `pks` and `sounds` are required, whatever else is there.
            r#"{"pks":1,"author":"Ada"}"#.to_string(),
            r#"{"author":"Ada","sounds":[]}"#.to_string(),
        ] {
            assert_eq!(
                check_sound_pack(&bad),
                Err(msg::SOUND_PACK_NOT_VALID.to_string()),
                "{bad:.80}"
            );
        }
    }

    #[test]
    fn exports_go_only_into_a_json_file_whatever_form_the_location_takes() {
        let ok = |path: &str, content: bool| json_target(path, content).is_some();
        for good in [
            r"C:\Users\ada\micio.pkc.json",
            "/home/ada/miagolii.pks.JSON",
        ] {
            assert!(ok(good, false), "{good}");
        }
        for bad in [
            r"C:\Users\ada\avvio.bat",
            "/home/ada/.bashrc",
            "",
            "https://example.com/x.json",
            "content://com.android.providers.downloads.documents/document/42",
        ] {
            assert!(!ok(bad, false), "{bad}");
        }
        // A `file://` URL is opened as its path: its name is what is checked.
        let (good_url, bad_urls) = if cfg!(windows) {
            (
                "file:///C:/Users/ada/miagolii.pks.json",
                [
                    "file:///C:/Users/ada/AppData/Roaming/Microsoft/Windows/Start%20Menu/Programs/Startup/x.bat",
                    "file:///C:/Users/ada/x.bat?.json",
                    "file:///C:/Users/ada/x.bat#.json",
                ],
            )
        } else {
            (
                "file:///private/var/mobile/Containers/Shared/miagolii.pks.json",
                [
                    "file:///home/ada/.config/autostart/x.desktop",
                    "file:///home/ada/x.sh?.json",
                    "file:///home/ada/x.sh#.json",
                ],
            )
        };
        assert!(ok(good_url, false), "{good_url}");
        for bad in bad_urls {
            assert!(!ok(bad, false), "{bad}");
            assert!(!ok(bad, true), "{bad}");
        }
        // Android's save dialog: a document with no name to check, there only.
        assert!(ok(
            "content://com.android.providers.downloads.documents/document/42",
            true
        ));
        assert!(!ok("https://example.com/x.json", true));
        assert_eq!(CONTENT_URIS, cfg!(target_os = "android"));
    }

    #[test]
    fn a_picked_file_is_read_only_from_the_kind_of_location_the_picker_returns() {
        let android = "content://com.android.providers.downloads.documents/document/42";
        let ios = "file:///private/var/mobile/Containers/Shared/miao.m4a";
        assert!(picker_location(android, "content").is_some());
        assert!(picker_location(ios, "file").is_some());
        for (path, scheme) in [
            (ios, "content"),
            (android, "file"),
            (r"C:\Users\ada\Login Data", "file"),
            ("/home/ada/.ssh/id_ed25519", "file"),
            ("/home/ada/.ssh/id_ed25519", "content"),
            ("https://example.com/miao.wav", "file"),
            ("", "file"),
        ] {
            assert!(
                picker_location(path, scheme).is_none(),
                "{path} as {scheme}"
            );
        }
    }

    #[test]
    fn picked_bytes_are_read_up_to_the_limit_only() {
        assert_eq!(read_limited(&b"12345"[..], 5).unwrap(), b"12345");
        assert_eq!(read_limited(&b"123456"[..], 5), Err(ReadError::TooLarge));
        assert_eq!(
            read_limited(std::io::repeat(0), 4_096),
            Err(ReadError::TooLarge)
        );
    }

    #[test]
    fn a_character_goes_only_into_a_json_file() {
        assert!(has_json_extension(std::path::Path::new(
            r"C:\Users\ada\micio.pkc.json"
        )));
        assert!(has_json_extension(std::path::Path::new(
            "/home/ada/micio.JSON"
        )));
        assert!(!has_json_extension(std::path::Path::new(
            "/home/ada/.bashrc"
        )));
        assert!(!has_json_extension(std::path::Path::new(
            r"C:\Users\ada\avvio.bat"
        )));
        assert!(!has_json_extension(std::path::Path::new("/home/ada/micio")));
    }

    #[test]
    fn dialog_results_are_understood_on_every_platform() {
        let path = |text: &str| match location(text).unwrap() {
            FilePath::Path(path) => path,
            FilePath::Url(url) => panic!("{text} was read as the URL {url}"),
        };
        assert_eq!(
            path(r"C:\Users\ada\storico.json"),
            PathBuf::from(r"C:\Users\ada\storico.json")
        );
        assert_eq!(
            path("/home/ada/storico.json"),
            PathBuf::from("/home/ada/storico.json")
        );
        assert_eq!(
            path(r"\\nas\backup\storico.json"),
            PathBuf::from(r"\\nas\backup\storico.json")
        );

        let android = "content://com.android.providers.downloads.documents/document/42";
        assert!(
            matches!(location(android).unwrap(), FilePath::Url(url) if url.scheme() == "content")
        );
        let ios = "file:///private/var/mobile/Containers/Shared/storico.json";
        assert!(matches!(location(ios).unwrap(), FilePath::Url(url) if url.scheme() == "file"));

        assert!(
            location("  ").is_err(),
            "an empty path is an error, not the current directory"
        );
    }
}
