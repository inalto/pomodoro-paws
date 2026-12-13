//! The user's own meows (docs/custom-sounds-plan.md, §3): cleaned WAVs in
//! `<data dir>/sounds/<id>.wav` plus `index.json` with their names and gains.
//!
//! The webview decodes and cleans the file the user picked; what reaches this module is a
//! 16-bit mono 24 kHz WAV of at most 5 s, and that is all it accepts. The window never names
//! a path: a sound is addressed by its id, the first 16 hex characters of the SHA-256 of its
//! WAV, which this module computes itself. The bytes travel raw where the platform allows it
//! (`sound_add` takes the request body, `sound_read` answers with a raw response); on Android,
//! and wherever Tauri falls back to `postMessage`, the body arrives as a JSON array of bytes,
//! which `sound_add` accepts too.
//!
//! Robustness: every write is a temporary file renamed into place. An index that does not
//! parse is set aside (`index.json.bad-<ms>`) and rebuilt from the WAVs that are there; one
//! that cannot be read (an I/O error) or that a newer version wrote is left alone, and the
//! call fails with `io`. A bad line drops only that line. A valid WAV that the index does not
//! name (a crash between the two writes) is taken back in. A file is deleted only when the
//! user removes a sound the index names.
//!
//! Errors reach the UI as `sound:<code>` (`limit`, `space`, `invalid`, `missing`, `io`,
//! `unavailable`, `large`); the UI owns the words.
//!
//! Phase 2: `sound_update` renames a sound, switches it on or off and changes its gain (the
//! name cleaned here as the UI cleans it, `clean_name`); `sound_pick_read` (phones only) reads a
//! file the system picker returned there, where the webview's file input is not used.

use std::borrow::Cow;
use std::collections::HashSet;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

/// At most this many sounds of the user's own.
pub const MAX_SOUNDS: usize = 20;
pub const SAMPLE_RATE: u32 = 24_000;
pub const HEADER_BYTES: usize = 44;
pub const MIN_SAMPLES: usize = (SAMPLE_RATE as usize) * 150 / 1000;
pub const MAX_SAMPLES: usize = (SAMPLE_RATE as usize) * 5;
/// 5 s of 16-bit mono at 24 kHz, plus the header: 240 044 bytes.
pub const MAX_WAV_BYTES: usize = HEADER_BYTES + MAX_SAMPLES * 2;
pub const MAX_NAME_CHARS: usize = 40;
pub const MIN_GAIN: f64 = 0.1;
pub const MAX_GAIN: f64 = 4.0;
/// The header with the name and gain of `sound_add`: percent-encoded JSON.
pub const META_HEADER: &str = "x-pk-sound";
const MAX_META_BYTES: usize = 2048;
const INDEX_FILE: &str = "index.json";
const INDEX_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    pub id: String,
    pub name: String,
    pub duration_ms: u64,
    pub gain: f64,
    pub added_at: u64,
    pub enabled: bool,
}

/// A line of the list the UI shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listed {
    #[serde(flatten)]
    pub sound: Sound,
    /// The index names it but the file is gone: the row offers only "Elimina".
    pub missing: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Added {
    pub sound: Sound,
    pub duplicate: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct Index {
    version: u32,
    sounds: Vec<Sound>,
}

#[derive(Debug, Deserialize)]
struct Meta {
    name: String,
    gain: f64,
}

/// What `sound_update` may change; any other key is refused.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Patch {
    pub name: Option<String>,
    pub enabled: Option<bool>,
    pub gain: Option<f64>,
}

/// Larger picked files are refused before they are read (the UI's `MAX_FILE_BYTES`).
#[cfg_attr(not(mobile), allow(dead_code))]
pub const MAX_PICKED_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fault {
    Limit,
    Space,
    Invalid,
    Missing,
    Io,
    Unavailable,
    /// A picked file over `MAX_PICKED_BYTES` (phones only).
    #[cfg_attr(not(mobile), allow(dead_code))]
    Large,
}

impl Fault {
    fn code(self) -> &'static str {
        match self {
            Fault::Limit => "sound:limit",
            Fault::Space => "sound:space",
            Fault::Invalid => "sound:invalid",
            Fault::Missing => "sound:missing",
            Fault::Io => "sound:io",
            Fault::Unavailable => "sound:unavailable",
            Fault::Large => "sound:large",
        }
    }
}

fn io_fault(error: &std::io::Error) -> Fault {
    match error.kind() {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => Fault::Space,
        _ => Fault::Io,
    }
}

/// True for an id this module could have made: exactly 16 lowercase hex characters.
pub fn is_valid_id(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn id_of(wav: &[u8]) -> String {
    Sha256::digest(wav)
        .iter()
        .take(8)
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// The same characters the UI refuses in names (`FORBIDDEN_TEXT_RE`).
fn is_forbidden_char(c: char) -> bool {
    matches!(c, '\u{0}'..='\u{1f}' | '\u{7f}'..='\u{9f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

pub fn is_valid_name(name: &str) -> bool {
    let count = name.chars().count();
    (1..=MAX_NAME_CHARS).contains(&count)
        && name.trim() == name
        && !name.chars().any(is_forbidden_char)
}

/// A name as the library keeps it, exactly as the UI's `cleanName` (process.ts) makes it:
/// control and direction characters become spaces, every run of white space (U+FEFF too, as in
/// JavaScript's `\s`) one space, none at the ends, at most 40 characters. Empty when nothing is left.
pub fn clean_name(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut space = false;
    for c in text.chars() {
        if is_forbidden_char(c) || c.is_whitespace() || c == '\u{feff}' {
            space = true;
        } else {
            if space && !out.is_empty() {
                out.push(' ');
            }
            space = false;
            out.push(c);
        }
    }
    let cut: String = out.chars().take(MAX_NAME_CHARS).collect();
    cut.trim_end().to_string()
}

fn is_valid_gain(gain: f64) -> bool {
    gain.is_finite() && (MIN_GAIN..=MAX_GAIN).contains(&gain)
}

/// The number of samples of a WAV in exactly the layout the UI writes (`encodeWav`):
/// RIFF/WAVE, a 16-byte PCM `fmt ` chunk, mono, 24 kHz, 16 bit, then `data` to the end.
/// Between 0.15 s and 5 s. Anything else is `None`.
pub fn wav_samples(wav: &[u8]) -> Option<usize> {
    if wav.len() < HEADER_BYTES || wav.len() > MAX_WAV_BYTES {
        return None;
    }
    let u16_at = |at: usize| u16::from_le_bytes([wav[at], wav[at + 1]]);
    let u32_at = |at: usize| u32::from_le_bytes([wav[at], wav[at + 1], wav[at + 2], wav[at + 3]]);
    let data = wav.len() - HEADER_BYTES;
    let ok = &wav[0..4] == b"RIFF"
        && u32_at(4) as usize == 36 + data
        && &wav[8..12] == b"WAVE"
        && &wav[12..16] == b"fmt "
        && u32_at(16) == 16
        && u16_at(20) == 1
        && u16_at(22) == 1
        && u32_at(24) == SAMPLE_RATE
        && u32_at(28) == SAMPLE_RATE * 2
        && u16_at(32) == 2
        && u16_at(34) == 16
        && &wav[36..40] == b"data"
        && u32_at(40) as usize == data
        && data.is_multiple_of(2);
    let samples = data / 2;
    (ok && (MIN_SAMPLES..=MAX_SAMPLES).contains(&samples)).then_some(samples)
}

fn duration_ms(samples: usize) -> u64 {
    (samples as u64 * 1000 + u64::from(SAMPLE_RATE) / 2) / u64::from(SAMPLE_RATE)
}

/// `decodeURIComponent` for the meta header: `%XX` escapes, then UTF-8.
fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = text.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn parse_meta(header: Option<&str>) -> Result<Meta, Fault> {
    let header = header.ok_or(Fault::Invalid)?;
    if header.len() > MAX_META_BYTES {
        return Err(Fault::Invalid);
    }
    let json = percent_decode(header).ok_or(Fault::Invalid)?;
    let meta: Meta = serde_json::from_str(&json).map_err(|_| Fault::Invalid)?;
    if !is_valid_name(&meta.name) || !is_valid_gain(meta.gain) {
        return Err(Fault::Invalid);
    }
    Ok(meta)
}

/// The WAV of a `sound_add` call. Raw bytes from the custom protocol; a JSON array of bytes
/// (what `invoke` makes of a `Uint8Array`) on Android, where Tauri has no raw bodies, and after
/// a fallback to `postMessage`. The array is refused unread past the size cap.
pub fn body_bytes(body: &InvokeBody) -> Result<Cow<'_, [u8]>, Fault> {
    match body {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes.as_slice())),
        InvokeBody::Json(Value::Array(items)) => {
            if items.len() > MAX_WAV_BYTES {
                return Err(Fault::Invalid);
            }
            items
                .iter()
                .map(|v| {
                    v.as_u64()
                        .and_then(|n| u8::try_from(n).ok())
                        .ok_or(Fault::Invalid)
                })
                .collect::<Result<Vec<u8>, Fault>>()
                .map(Cow::Owned)
        }
        InvokeBody::Json(_) => Err(Fault::Invalid),
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Writes `bytes` next to `path` and renames it into place.
fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    let result = (|| {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// The sound library of one data directory. One lock: the commands run one at a time.
pub struct Library {
    dir: PathBuf,
    lock: Mutex<()>,
}

impl Library {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            lock: Mutex::new(()),
        }
    }

    fn wav_path(&self, id: &str) -> PathBuf {
        debug_assert!(is_valid_id(id));
        self.dir.join(format!("{id}.wav"))
    }

    fn index_path(&self) -> PathBuf {
        self.dir.join(INDEX_FILE)
    }

    fn guard(&self) -> std::sync::MutexGuard<'_, ()> {
        self.lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// The valid WAVs in the folder that `known` does not name, oldest file first. Files the
    /// index already names are not read; nothing larger than a valid WAV is read either.
    fn wavs_on_disk(&self, known: &HashSet<String>) -> Vec<(String, Sound)> {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return Vec::new();
        };
        let mut found: Vec<(u64, String, Sound)> = entries
            .filter_map(Result::ok)
            .filter_map(|entry| {
                let name = entry.file_name().into_string().ok()?;
                let id = name.strip_suffix(".wav")?;
                if !is_valid_id(id) || known.contains(id) {
                    return None;
                }
                let size = entry.metadata().ok()?.len();
                if size > MAX_WAV_BYTES as u64 {
                    return None;
                }
                let bytes = fs::read(entry.path()).ok()?;
                let samples = wav_samples(&bytes)?;
                if id_of(&bytes) != id {
                    return None;
                }
                let modified = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_millis() as u64);
                let sound = Sound {
                    id: id.to_string(),
                    name: String::new(),
                    duration_ms: duration_ms(samples),
                    gain: 1.0,
                    added_at: modified,
                    enabled: true,
                };
                Some((modified, id.to_string(), sound))
            })
            .collect();
        found.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
        found
            .into_iter()
            .map(|(_, id, sound)| (id, sound))
            .collect()
    }

    /// The index as stored, checked line by line: a bad line is dropped, the others kept.
    fn read_index(&self) -> Result<Vec<Sound>, IndexError> {
        let bytes = match fs::read(self.index_path()) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            // Busy, denied, a disk error: not corruption. Nothing is rewritten.
            Err(error) => return Err(IndexError::Io(io_fault(&error))),
        };
        let index: Value = serde_json::from_slice(&bytes).map_err(|_| IndexError::Corrupt)?;
        let version = index.get("version").and_then(Value::as_u64);
        match version {
            Some(v) if v == u64::from(INDEX_VERSION) => {}
            // Written by a newer app (a downgrade): not ours to rewrite.
            Some(v) if v > u64::from(INDEX_VERSION) => return Err(IndexError::Io(Fault::Io)),
            _ => return Err(IndexError::Corrupt),
        }
        let Some(lines) = index.get("sounds").and_then(Value::as_array) else {
            return Err(IndexError::Corrupt);
        };
        let mut seen = HashSet::new();
        Ok(lines
            .iter()
            .filter_map(|line| serde_json::from_value::<Sound>(line.clone()).ok())
            .filter(|s| {
                is_valid_id(&s.id)
                    && is_valid_name(&s.name)
                    && is_valid_gain(s.gain)
                    && seen.insert(s.id.clone())
            })
            .collect())
    }

    /// Moves a corrupt index out of the way under a name no earlier one has.
    fn set_index_aside(&self) -> Result<(), Fault> {
        let stamp = now_ms();
        for n in 0..100u32 {
            let suffix = if n == 0 {
                format!(".bad-{stamp}")
            } else {
                format!(".bad-{stamp}-{n}")
            };
            let mut aside = self.index_path().into_os_string();
            aside.push(suffix);
            let aside = PathBuf::from(aside);
            if aside.exists() {
                continue;
            }
            return fs::rename(self.index_path(), aside).map_err(|e| io_fault(&e));
        }
        Err(Fault::Io)
    }

    fn write_index(&self, sounds: &[Sound]) -> Result<(), Fault> {
        let index = Index {
            version: INDEX_VERSION,
            sounds: sounds.to_vec(),
        };
        let json = serde_json::to_vec_pretty(&index).map_err(|_| Fault::Io)?;
        write_atomic(&self.index_path(), &json).map_err(|e| io_fault(&e))
    }

    /// The index, repaired. One that does not parse is set aside and rebuilt from the WAVs (and
    /// only once it is out of the way: if it cannot be moved, nothing is written and the call
    /// fails). With `adopt`, the valid WAVs it does not name are taken back in. Written back
    /// when it changed (if it can be). An index that cannot be read is an error, untouched.
    fn load(&self, adopt: bool) -> Result<Vec<Sound>, Fault> {
        let (mut sounds, mut dirty) = match self.read_index() {
            Ok(sounds) => (sounds, false),
            Err(IndexError::Io(fault)) => return Err(fault),
            Err(IndexError::Corrupt) => {
                self.set_index_aside()?;
                (Vec::new(), true)
            }
        };
        if adopt || dirty {
            let known: HashSet<String> = sounds.iter().map(|s| s.id.clone()).collect();
            let mut number = sounds.len();
            for (_, mut sound) in self.wavs_on_disk(&known) {
                number += 1;
                sound.name = format!("Suono {number}");
                sounds.push(sound);
                dirty = true;
            }
        }
        if dirty && self.dir.is_dir() {
            if let Err(fault) = self.write_index(&sounds) {
                eprintln!("[pk] could not repair the sound index: {fault:?}");
            }
        }
        Ok(sounds)
    }

    pub fn list(&self) -> Result<Vec<Listed>, Fault> {
        let _guard = self.guard();
        Ok(self
            .load(true)?
            .into_iter()
            .map(|sound| {
                let missing = !self.wav_path(&sound.id).is_file();
                Listed { sound, missing }
            })
            .collect())
    }

    pub fn read(&self, id: &str) -> Result<Vec<u8>, Fault> {
        if !is_valid_id(id) {
            return Err(Fault::Invalid);
        }
        let _guard = self.guard();
        // The index alone: the folder was already looked through by the list that named it.
        if !self.load(false)?.iter().any(|s| s.id == id) {
            return Err(Fault::Missing);
        }
        let path = self.wav_path(id);
        let size = match fs::metadata(&path) {
            Ok(meta) => meta.len(),
            Err(error) if error.kind() == ErrorKind::NotFound => return Err(Fault::Missing),
            Err(error) => return Err(io_fault(&error)),
        };
        if size > MAX_WAV_BYTES as u64 {
            return Err(Fault::Invalid);
        }
        fs::read(&path).map_err(|error| match error.kind() {
            ErrorKind::NotFound => Fault::Missing,
            _ => io_fault(&error),
        })
    }

    /// Adds a cleaned WAV. `meta` is the percent-encoded `{ "name", "gain" }` of the header.
    pub fn add(&self, wav: &[u8], meta: Option<&str>) -> Result<Added, Fault> {
        let samples = wav_samples(wav).ok_or(Fault::Invalid)?;
        let meta = parse_meta(meta)?;
        let id = id_of(wav);
        let _guard = self.guard();
        let mut sounds = self.load(true)?;
        let path = self.wav_path(&id);
        if let Some(existing) = sounds.iter().find(|s| s.id == id).cloned() {
            if !path.is_file() {
                // The index still names it: put the file back.
                fs::create_dir_all(&self.dir).map_err(|e| io_fault(&e))?;
                write_atomic(&path, wav).map_err(|e| io_fault(&e))?;
            }
            return Ok(Added {
                sound: existing,
                duplicate: true,
            });
        }
        if sounds.len() >= MAX_SOUNDS {
            return Err(Fault::Limit);
        }
        fs::create_dir_all(&self.dir).map_err(|e| io_fault(&e))?;
        write_atomic(&path, wav).map_err(|e| io_fault(&e))?;
        let sound = Sound {
            id,
            name: meta.name,
            duration_ms: duration_ms(samples),
            gain: meta.gain,
            added_at: now_ms(),
            enabled: true,
        };
        sounds.push(sound.clone());
        if let Err(fault) = self.write_index(&sounds) {
            // Written just now and named by nothing: take it away again.
            let _ = fs::remove_file(&path);
            return Err(fault);
        }
        Ok(Added {
            sound,
            duplicate: false,
        })
    }

    /// Renames, switches on or off, changes the gain of a sound the index names. The index is
    /// written atomically (temporary file + rename); the WAV is not touched.
    pub fn update(&self, id: &str, patch: &Patch) -> Result<Sound, Fault> {
        if !is_valid_id(id) {
            return Err(Fault::Invalid);
        }
        let name = match &patch.name {
            Some(name) => {
                let clean = clean_name(name);
                if clean.is_empty() {
                    return Err(Fault::Invalid);
                }
                Some(clean)
            }
            None => None,
        };
        if patch.gain.is_some_and(|gain| !is_valid_gain(gain)) {
            return Err(Fault::Invalid);
        }
        let _guard = self.guard();
        let mut sounds = self.load(false)?;
        let sound = sounds
            .iter_mut()
            .find(|s| s.id == id)
            .ok_or(Fault::Invalid)?;
        if let Some(name) = name {
            sound.name = name;
        }
        if let Some(enabled) = patch.enabled {
            sound.enabled = enabled;
        }
        if let Some(gain) = patch.gain {
            sound.gain = gain;
        }
        let updated = sound.clone();
        self.write_index(&sounds)?;
        Ok(updated)
    }

    pub fn remove(&self, id: &str) -> Result<(), Fault> {
        if !is_valid_id(id) {
            return Err(Fault::Invalid);
        }
        let _guard = self.guard();
        let mut sounds = self.load(false)?;
        let before = sounds.len();
        sounds.retain(|s| s.id != id);
        if sounds.len() == before {
            // Not a sound of the index: whatever file has that name is not ours to delete.
            return Ok(());
        }
        // The file first: if the index cannot be written afterwards, the row says
        // "File mancante" and can be removed again, instead of the sound coming back.
        match fs::remove_file(self.wav_path(id)) {
            Ok(()) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(io_fault(&error)),
        }
        self.write_index(&sounds)
    }
}

enum IndexError {
    /// Does not parse, or not an index of any version: set aside and rebuilt.
    Corrupt,
    /// Could not be read, or a newer version wrote it: left alone.
    Io(Fault),
}

fn library(app: &AppHandle) -> Result<tauri::State<'_, Library>, String> {
    app.try_state::<Library>()
        .ok_or_else(|| Fault::Unavailable.code().to_string())
}

#[tauri::command(async)]
pub fn sound_list(app: AppHandle) -> Result<Vec<Listed>, String> {
    library(&app)?
        .list()
        .map_err(|fault| fault.code().to_string())
}

#[tauri::command(async)]
pub fn sound_read(app: AppHandle, id: String) -> Result<Response, String> {
    library(&app)?
        .read(&id)
        .map(Response::new)
        .map_err(|fault| fault.code().to_string())
}

/// `async`: off the main thread, like the others (hashing and two synced writes).
#[tauri::command(async)]
pub fn sound_add(app: AppHandle, request: Request<'_>) -> Result<Added, String> {
    let wav = body_bytes(request.body()).map_err(|fault| fault.code().to_string())?;
    let meta = request
        .headers()
        .get(META_HEADER)
        .and_then(|value| value.to_str().ok());
    library(&app)?
        .add(&wav, meta)
        .map_err(|fault| fault.code().to_string())
}

#[tauri::command(async)]
pub fn sound_update(app: AppHandle, id: String, patch: Patch) -> Result<Sound, String> {
    library(&app)?
        .update(&id, &patch)
        .map_err(|fault| fault.code().to_string())
}

/// The bytes of an audio file the system picker returned, refused unread past 10 MB. Phones only
/// (registered and granted there only: lib.rs, capabilities/sounds-mobile.json), and only a
/// location of the kind the picker returns there (`content://` on Android, `file://` on iOS),
/// never a plain path. Only reading: what the file holds is decoded by the webview and checked
/// again before anything is stored.
#[cfg(mobile)]
#[tauri::command(async)]
pub fn sound_pick_read(app: AppHandle, path: String) -> Result<Response, String> {
    crate::files::read_picked(&app, &path, MAX_PICKED_BYTES)
        .map(Response::new)
        .map_err(|error| match error {
            crate::files::ReadError::TooLarge => Fault::Large.code().to_string(),
            crate::files::ReadError::Io => Fault::Io.code().to_string(),
        })
}

#[tauri::command(async)]
pub fn sound_remove(app: AppHandle, id: String) -> Result<(), String> {
    library(&app)?
        .remove(&id)
        .map_err(|fault| fault.code().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    /// The WAV the UI's `encodeWav` writes for `samples` samples of a quiet sine.
    fn wav(samples: usize, seed: u32) -> Vec<u8> {
        let data = samples * 2;
        let mut out = Vec::with_capacity(HEADER_BYTES + data);
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + data as u32).to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
        out.extend_from_slice(&(SAMPLE_RATE * 2).to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&(data as u32).to_le_bytes());
        for i in 0..samples {
            let v = ((i as f64 * (0.05 + f64::from(seed) * 0.01)).sin() * 8000.0) as i16;
            out.extend_from_slice(&v.to_le_bytes());
        }
        out
    }

    fn meta(name: &str, gain: f64) -> String {
        let json = serde_json::json!({ "name": name, "gain": gain }).to_string();
        // What encodeURIComponent does to it, enough for these tests.
        json.bytes()
            .map(|b| {
                if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
                    (b as char).to_string()
                } else {
                    format!("%{b:02X}")
                }
            })
            .collect()
    }

    fn library() -> (tempfile::TempDir, Library) {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::new(dir.path().join("sounds"));
        (dir, lib)
    }

    #[test]
    fn ids_are_hashes_and_nothing_else_is_accepted() {
        assert!(is_valid_id("0123456789abcdef"));
        for bad in [
            "",
            "0123456789ABCDEF",
            "0123456789abcde",
            "0123456789abcdef0",
            "../../etc/passwd",
            "..\\..\\x.wav....",
            "0123456789abcde/",
            "0123456789abcdeg",
        ] {
            assert!(!is_valid_id(bad), "{bad}");
        }
        let (_dir, lib) = library();
        assert_eq!(lib.read("../index.json"), Err(Fault::Invalid));
        assert_eq!(lib.remove("..\\..\\x"), Err(Fault::Invalid));
        assert_eq!(id_of(b"abc"), "ba7816bf8f01cfea");
    }

    #[test]
    fn only_the_cleaned_wav_format_is_accepted() {
        assert_eq!(wav_samples(&wav(12_000, 1)), Some(12_000));
        assert_eq!(wav_samples(&wav(MAX_SAMPLES, 1)), Some(MAX_SAMPLES));
        // Over 5 s (and so over the size cap), under 0.15 s.
        assert_eq!(wav_samples(&wav(MAX_SAMPLES + 1, 1)), None);
        assert_eq!(wav_samples(&wav(MIN_SAMPLES - 1, 1)), None);
        let good = wav(12_000, 1);
        let patch = |at: usize, bytes: &[u8]| {
            let mut w = good.clone();
            w[at..at + bytes.len()].copy_from_slice(bytes);
            w
        };
        for (label, bad) in [
            ("not RIFF", patch(0, b"RIFX")),
            ("not WAVE", patch(8, b"AVI ")),
            ("stereo", patch(22, &2u16.to_le_bytes())),
            ("44.1 kHz", patch(24, &44_100u32.to_le_bytes())),
            ("8 bit", patch(34, &8u16.to_le_bytes())),
            ("float", patch(20, &3u16.to_le_bytes())),
            ("wrong data size", patch(40, &10u32.to_le_bytes())),
            ("wrong riff size", patch(4, &10u32.to_le_bytes())),
        ] {
            assert_eq!(wav_samples(&bad), None, "{label}");
        }
        let mut truncated = good.clone();
        truncated.pop();
        assert_eq!(wav_samples(&truncated), None);
        assert_eq!(wav_samples(b"ID3\x04 an mp3"), None);

        let (_dir, lib) = library();
        assert_eq!(
            lib.add(b"ID3 not a wav", Some(&meta("a", 1.0))),
            Err(Fault::Invalid)
        );
        assert!(lib.list().unwrap().is_empty());
    }

    #[test]
    fn the_meta_header_is_checked() {
        let (_dir, lib) = library();
        let w = wav(12_000, 1);
        assert_eq!(lib.add(&w, None), Err(Fault::Invalid));
        assert_eq!(lib.add(&w, Some("not json")), Err(Fault::Invalid));
        assert_eq!(lib.add(&w, Some(&meta("", 1.0))), Err(Fault::Invalid));
        assert_eq!(
            lib.add(&w, Some(&meta(&"x".repeat(41), 1.0))),
            Err(Fault::Invalid)
        );
        assert_eq!(
            lib.add(&w, Some(&meta("a\u{202e}b", 1.0))),
            Err(Fault::Invalid)
        );
        assert_eq!(lib.add(&w, Some(&meta("a", 9.0))), Err(Fault::Invalid));
        assert_eq!(lib.add(&w, Some(&meta("a", 0.0))), Err(Fault::Invalid));
        assert_eq!(lib.add(&w, Some("%E0%A4")), Err(Fault::Invalid));
        let added = lib.add(&w, Some(&meta("Micio è qui", 1.5))).unwrap();
        assert_eq!(added.sound.name, "Micio è qui");
        assert_eq!(added.sound.duration_ms, 500);
        assert_eq!(added.sound.gain, 1.5);
        assert!(!added.duplicate);
    }

    #[test]
    fn add_read_list_remove_and_duplicates() {
        let (_dir, lib) = library();
        let w = wav(12_000, 1);
        let added = lib.add(&w, Some(&meta("Uno", 1.0))).unwrap();
        assert_eq!(added.sound.id, id_of(&w));
        assert_eq!(lib.read(&added.sound.id).unwrap(), w);
        let again = lib.add(&w, Some(&meta("Altro nome", 2.0))).unwrap();
        assert!(again.duplicate);
        assert_eq!(again.sound.name, "Uno");
        let list = lib.list().unwrap();
        assert_eq!(list.len(), 1);
        assert!(!list[0].missing);
        let json: Value = serde_json::to_value(&list[0]).unwrap();
        for key in [
            "id",
            "name",
            "durationMs",
            "gain",
            "addedAt",
            "enabled",
            "missing",
        ] {
            assert!(json.get(key).is_some(), "{key} in {json}");
        }
        lib.remove(&added.sound.id).unwrap();
        assert!(lib.list().unwrap().is_empty());
        assert_eq!(lib.read(&added.sound.id), Err(Fault::Missing));
        // Removing what is not there is not an error.
        lib.remove(&added.sound.id).unwrap();
    }

    #[test]
    fn at_most_twenty() {
        let (_dir, lib) = library();
        for i in 0..MAX_SOUNDS {
            lib.add(&wav(4_000 + i, 1), Some(&meta("s", 1.0))).unwrap();
        }
        assert_eq!(
            lib.add(&wav(9_999, 1), Some(&meta("s", 1.0))),
            Err(Fault::Limit)
        );
        // A duplicate is still answered at the limit.
        assert!(
            lib.add(&wav(4_000, 1), Some(&meta("s", 1.0)))
                .unwrap()
                .duplicate
        );
        assert_eq!(lib.list().unwrap().len(), MAX_SOUNDS);
        assert_eq!(fs::read_dir(&lib.dir).unwrap().count(), MAX_SOUNDS + 1);
    }

    #[test]
    fn a_missing_file_is_listed_as_missing_and_can_be_removed() {
        let (_dir, lib) = library();
        let added = lib.add(&wav(12_000, 1), Some(&meta("Uno", 1.0))).unwrap();
        fs::remove_file(lib.wav_path(&added.sound.id)).unwrap();
        let list = lib.list().unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].missing);
        assert_eq!(lib.read(&added.sound.id), Err(Fault::Missing));
        lib.remove(&added.sound.id).unwrap();
        assert!(lib.list().unwrap().is_empty());
    }

    #[test]
    fn a_broken_index_is_set_aside_and_rebuilt_without_losing_files() {
        let (_dir, lib) = library();
        let a = lib
            .add(&wav(12_000, 1), Some(&meta("Uno", 1.0)))
            .unwrap()
            .sound;
        let b = lib
            .add(&wav(13_000, 2), Some(&meta("Due", 1.0)))
            .unwrap()
            .sound;
        fs::write(lib.index_path(), b"{ this is not json").unwrap();
        let list = lib.list().unwrap();
        let ids: HashSet<_> = list.iter().map(|l| l.sound.id.clone()).collect();
        assert_eq!(ids, HashSet::from([a.id.clone(), b.id.clone()]));
        assert!(list.iter().all(|l| l.sound.name.starts_with("Suono ")));
        assert_eq!(backups(&lib).len(), 1);
        assert!(lib.wav_path(&a.id).is_file() && lib.wav_path(&b.id).is_file());
        // The rebuilt index was written: a second look gives the same thing.
        assert_eq!(lib.list().unwrap(), list);
        // A second corruption keeps the first backup.
        fs::write(lib.index_path(), b"[still not an index").unwrap();
        lib.list().unwrap();
        let kept = backups(&lib);
        assert_eq!(kept.len(), 2);
        assert!(kept
            .iter()
            .any(|p| fs::read(p).unwrap() == b"{ this is not json"));
    }

    fn backups(lib: &Library) -> Vec<PathBuf> {
        fs::read_dir(&lib.dir)
            .unwrap()
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("index.json.bad-"))
            })
            .collect()
    }

    #[test]
    fn an_index_that_cannot_be_read_is_an_error_and_is_not_touched() {
        let (_dir, lib) = library();
        let w = wav(12_000, 1);
        lib.add(&w, Some(&meta("Uno", 1.0))).unwrap();
        // A directory where the index should be: reading it fails, but it is not corrupt.
        let index = lib.index_path();
        let saved = fs::read(&index).unwrap();
        fs::remove_file(&index).unwrap();
        fs::create_dir(&index).unwrap();
        assert_eq!(lib.list(), Err(Fault::Io));
        assert_eq!(lib.read(&id_of(&w)), Err(Fault::Io));
        assert_eq!(lib.remove(&id_of(&w)), Err(Fault::Io));
        assert_eq!(
            lib.add(&wav(13_000, 2), Some(&meta("Due", 1.0))),
            Err(Fault::Io)
        );
        assert!(index.is_dir());
        assert!(backups(&lib).is_empty());
        assert!(lib.wav_path(&id_of(&w)).is_file());
        fs::remove_dir(&index).unwrap();
        fs::write(&index, saved).unwrap();
        assert_eq!(lib.list().unwrap()[0].sound.name, "Uno");
    }

    #[test]
    fn an_index_from_a_newer_version_is_left_alone() {
        let (_dir, lib) = library();
        fs::create_dir_all(&lib.dir).unwrap();
        let text = r#"{"version":2,"sounds":[],"future":true}"#;
        fs::write(lib.index_path(), text).unwrap();
        fs::write(lib.dir.join("x.wav"), b"").unwrap();
        assert_eq!(lib.list(), Err(Fault::Io));
        assert_eq!(fs::read_to_string(lib.index_path()).unwrap(), text);
        assert!(backups(&lib).is_empty());
    }

    #[test]
    fn one_bad_line_keeps_the_names_of_the_others() {
        let (_dir, lib) = library();
        let a = lib
            .add(&wav(12_000, 1), Some(&meta("Uno", 1.5)))
            .unwrap()
            .sound;
        let mut index: Value =
            serde_json::from_slice(&fs::read(lib.index_path()).unwrap()).unwrap();
        index["sounds"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({ "id": "dddddddddddddddd", "name": 7 }));
        fs::write(lib.index_path(), index.to_string()).unwrap();
        let list = lib.list().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].sound, a);
        assert!(backups(&lib).is_empty());
    }

    #[test]
    fn the_body_may_be_raw_or_a_json_array_of_bytes() {
        let w = wav(12_000, 1);
        assert_eq!(
            body_bytes(&InvokeBody::Raw(w.clone())).unwrap().as_ref(),
            &w[..]
        );
        // What Android sends: `invoke` turns the Uint8Array into an array of numbers.
        let json = InvokeBody::Json(serde_json::json!(w));
        let bytes = body_bytes(&json).unwrap();
        assert_eq!(bytes.as_ref(), &w[..]);
        let (_dir, lib) = library();
        let added = lib.add(&bytes, Some(&meta("Android", 1.0))).unwrap();
        assert_eq!(added.sound.id, id_of(&w));
        for bad in [
            serde_json::json!([1, 256]),
            serde_json::json!([1, -1]),
            serde_json::json!([1, 2.5]),
            serde_json::json!(["1"]),
            serde_json::json!({ "0": 1 }),
            serde_json::json!("UklGRg=="),
            Value::Array(vec![Value::from(0); MAX_WAV_BYTES + 1]),
        ] {
            assert_eq!(
                body_bytes(&InvokeBody::Json(bad.clone())).err(),
                Some(Fault::Invalid),
                "{bad:.40}"
            );
        }
    }

    #[test]
    fn bad_lines_and_foreign_files_are_left_alone() {
        let (_dir, lib) = library();
        fs::create_dir_all(&lib.dir).unwrap();
        // An index with a path for an id, a bad gain and a valid line whose file is gone.
        fs::write(
            lib.index_path(),
            r#"{"version":1,"sounds":[
              {"id":"../../evil","name":"x","durationMs":1,"gain":1,"addedAt":1,"enabled":true},
              {"id":"aaaaaaaaaaaaaaaa","name":"x","durationMs":1,"gain":99,"addedAt":1,"enabled":true},
              {"id":"bbbbbbbbbbbbbbbb","name":"Ok","durationMs":500,"gain":1,"addedAt":1,"enabled":true}
            ]}"#,
        )
        .unwrap();
        // A WAV whose name is not its hash, and another file: neither adopted nor deleted.
        fs::write(lib.dir.join("cccccccccccccccc.wav"), wav(12_000, 3)).unwrap();
        fs::write(lib.dir.join("notes.txt"), b"mine").unwrap();
        let list = lib.list().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].sound.id, "bbbbbbbbbbbbbbbb");
        assert!(list[0].missing);
        assert!(lib.dir.join("cccccccccccccccc.wav").is_file());
        assert!(lib.dir.join("notes.txt").is_file());
        // Removing it by name does not delete it either: the index does not name it.
        lib.remove("cccccccccccccccc").unwrap();
        assert!(lib.dir.join("cccccccccccccccc.wav").is_file());
        // Nor does it disturb the index.
        assert_eq!(lib.list().unwrap().len(), 1);
    }

    #[test]
    fn a_wav_the_index_does_not_name_is_taken_back() {
        let (_dir, lib) = library();
        fs::create_dir_all(&lib.dir).unwrap();
        let w = wav(12_000, 4);
        let id = id_of(&w);
        fs::write(lib.wav_path(&id), &w).unwrap();
        let list = lib.list().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].sound.id, id);
        assert_eq!(list[0].sound.name, "Suono 1");
        assert_eq!(list[0].sound.duration_ms, 500);
    }

    #[test]
    fn no_directory_yet_is_an_empty_list() {
        let (_dir, lib) = library();
        assert!(lib.list().unwrap().is_empty());
        assert!(!lib.dir.exists());
    }

    #[test]
    fn names_are_cleaned_as_the_ui_cleans_them() {
        assert_eq!(clean_name("  Micio   felice  "), "Micio felice");
        assert_eq!(clean_name("a\u{202e}b\tc\u{0}d"), "a b c d");
        assert_eq!(clean_name("\u{feff}x\u{feff}"), "x");
        assert_eq!(clean_name("\u{85}\u{a0}"), "");
        assert_eq!(clean_name(""), "");
        let long = "è".repeat(45);
        assert_eq!(clean_name(&long).chars().count(), MAX_NAME_CHARS);
        // A space left at the cut goes too.
        assert_eq!(clean_name(&format!("{} b", "a".repeat(39))), "a".repeat(39));
        for name in ["Uno", "Micio è qui", "a b"] {
            assert!(is_valid_name(&clean_name(name)));
        }
    }

    #[test]
    fn update_renames_switches_and_changes_the_gain() {
        let (_dir, lib) = library();
        let w = wav(12_000, 1);
        let id = lib.add(&w, Some(&meta("Uno", 1.0))).unwrap().sound.id;
        let renamed = lib
            .update(
                &id,
                &Patch {
                    name: Some("  Nuovo\u{202e}  nome ".into()),
                    ..Patch::default()
                },
            )
            .unwrap();
        assert_eq!(renamed.name, "Nuovo nome");
        assert!(renamed.enabled);
        let off = lib
            .update(
                &id,
                &Patch {
                    enabled: Some(false),
                    gain: Some(2.5),
                    ..Patch::default()
                },
            )
            .unwrap();
        assert!(!off.enabled);
        assert_eq!(off.gain, 2.5);
        assert_eq!(off.name, "Nuovo nome");
        // Kept on disk (atomic write: no temporary file left behind).
        let listed = lib.list().unwrap();
        assert_eq!(listed[0].sound, off);
        assert!(!lib.dir.join("index.json.tmp").exists());
        assert_eq!(lib.read(&id).unwrap(), w);
    }

    #[test]
    fn update_refuses_bad_input_and_changes_nothing() {
        let (_dir, lib) = library();
        let id = lib
            .add(&wav(12_000, 1), Some(&meta("Uno", 1.0)))
            .unwrap()
            .sound
            .id;
        let before = fs::read(lib.index_path()).unwrap();
        let name = |n: &str| Patch {
            name: Some(n.into()),
            ..Patch::default()
        };
        let gain = |g: f64| Patch {
            gain: Some(g),
            ..Patch::default()
        };
        for (label, target, patch) in [
            ("empty name", id.as_str(), name("")),
            ("only spaces", id.as_str(), name(" \u{202e}\t ")),
            ("gain too high", id.as_str(), gain(9.0)),
            ("gain zero", id.as_str(), gain(0.0)),
            ("gain NaN", id.as_str(), gain(f64::NAN)),
            ("a path", "../index.json", name("x")),
            ("unknown id", "dddddddddddddddd", name("x")),
        ] {
            assert_eq!(lib.update(target, &patch), Err(Fault::Invalid), "{label}");
        }
        assert_eq!(fs::read(lib.index_path()).unwrap(), before);
        // Keys other than the three are refused by the command's argument itself.
        assert!(serde_json::from_value::<Patch>(serde_json::json!({ "id": "x" })).is_err());
        assert!(serde_json::from_value::<Patch>(serde_json::json!({ "name": 5 })).is_err());
        assert!(serde_json::from_value::<Patch>(serde_json::json!({ "enabled": true })).is_ok());
    }

    #[test]
    fn files_dropped_on_the_main_window_reach_the_page() {
        // With Tauri's own drop handler on, WebView2 never fires the page's `drop` event: the
        // sound section takes files dropped on it as HTML5 drops, so the handler is off there.
        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let windows = config["app"]["windows"].as_array().unwrap();
        let main = windows.iter().find(|w| w["label"] == "main").unwrap();
        assert_eq!(main["dragDropEnabled"], Value::Bool(false));
    }

    fn permissions(capability: &str) -> Vec<String> {
        let capability: Value = serde_json::from_str(capability).unwrap();
        capability["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|p| p.as_str().map(str::to_string))
            .filter(|p| p.starts_with("allow-sound-"))
            .collect()
    }

    #[test]
    fn only_the_main_window_reaches_the_sounds() {
        assert_eq!(
            permissions(include_str!("../capabilities/main.json")),
            [
                "allow-sound-list",
                "allow-sound-read",
                "allow-sound-add",
                "allow-sound-update",
                "allow-sound-remove",
                "allow-sound-pack-read-file"
            ]
        );
        // Reading a file the system picker returned: phones only, main only.
        let mobile: Value =
            serde_json::from_str(include_str!("../capabilities/sounds-mobile.json")).unwrap();
        assert_eq!(mobile["windows"], serde_json::json!(["main"]));
        assert_eq!(mobile["platforms"], serde_json::json!(["android", "iOS"]));
        assert_eq!(
            permissions(include_str!("../capabilities/sounds-mobile.json")),
            ["allow-sound-pick-read"]
        );
        let lib = include_str!("lib.rs");
        assert!(lib.contains("#[cfg(mobile)]\n            sounds::sound_pick_read,"));
        for other in [
            include_str!("../capabilities/mini.json"),
            include_str!("../capabilities/updates.json"),
            include_str!("../capabilities/translucency.json"),
        ] {
            assert!(permissions(other).is_empty());
        }
        let build = include_str!("../build.rs");
        for command in [
            "sound_list",
            "sound_read",
            "sound_add",
            "sound_update",
            "sound_remove",
            "sound_pick_read",
            "sound_pack_read_file",
        ] {
            assert!(build.contains(&format!("\"{command}\"")), "{command}");
        }
    }
}
