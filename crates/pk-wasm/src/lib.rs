//! WebAssembly binding of pk-core for the browser build.
//!
//! The browser host keeps the whole store in memory, persists the text returned by
//! [`PkEngine::save`] (localStorage) and hands it back to the constructor on the next load.
//! Everything crosses the boundary as JSON text, so the JS side needs no generated types.
//!
//! Saved state is never dropped silently. The constructor throws when the text it is given
//! cannot be read in full, so the host can keep a copy of it and tell the user before
//! anything overwrites it; [`PkEngine::recover`] then loads every row that is still readable.
//! Apart from that nothing here panics or throws on outside input: a bad envelope comes
//! back as an error `Outcome`, and odd numbers are clamped by the casts.

use pk_core::{Engine, MemoryStore};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct PkEngine {
    engine: Engine<MemoryStore>,
    skipped_rows: u32,
}

#[wasm_bindgen]
impl PkEngine {
    /// `saved_state_json` = what [`PkEngine::save`] returned earlier; `undefined` or an
    /// empty string on the first visit starts an empty store. `seed_device_id` is used only
    /// if the state has no device id.
    ///
    /// Throws if `saved_state_json` is there but cannot be read in full (not JSON, cut
    /// short, one row this build does not understand). Starting empty instead would make
    /// the next save erase the user's history: the host must keep the text aside and warn,
    /// then try [`PkEngine::recover`] or start fresh.
    #[wasm_bindgen(constructor)]
    pub fn new(
        saved_state_json: Option<String>,
        seed_device_id: &str,
    ) -> Result<PkEngine, JsError> {
        open(saved_state_json.as_deref(), seed_device_id).map_err(|reason| JsError::new(&reason))
    }

    /// Loads what can still be read of a saved state the constructor refused: every session,
    /// goal and stored value is judged on its own, so one bad row does not cost the rest.
    /// [`PkEngine::skipped_rows`] then says how many entries were left out.
    ///
    /// Throws only if the text is not a JSON object at all. Call it after keeping a copy of
    /// the original text: the next [`PkEngine::save`] no longer contains what was skipped.
    pub fn recover(saved_state_json: &str, seed_device_id: &str) -> Result<PkEngine, JsError> {
        salvage(saved_state_json, seed_device_id).map_err(|reason| JsError::new(&reason))
    }

    /// Entries of the saved state that [`PkEngine::recover`] could not read and left out.
    /// Always 0 for an engine made by the constructor.
    pub fn skipped_rows(&self) -> u32 {
        self.skipped_rows
    }

    /// `envelope_json` = serialized `Envelope`; returns a serialized `Outcome`.
    /// Never throws: an invalid envelope gives an `error` response with no events.
    pub fn call(&mut self, envelope_json: &str, now_ms: f64, new_id: &str) -> String {
        self.engine
            .handle_json(envelope_json, to_ms(now_ms), new_id)
    }

    /// The technical reason behind the last `call` that failed or was only partly done
    /// (English, for `console.error`); `undefined` otherwise. The messages inside the
    /// `Outcome` are the ones for the user and never contain it.
    pub fn last_error_detail(&self) -> Option<String> {
        self.engine.last_error_detail().map(str::to_string)
    }

    /// The whole store as JSON, to be passed to the constructor on the next load.
    pub fn save(&self) -> String {
        serde_json::to_string(self.engine.store()).unwrap_or_else(|_| "{}".to_string())
    }

    /// When the host must send `tick` next (`ends_at_ms` while running), in epoch milliseconds.
    pub fn next_wake_ms(&self) -> Option<f64> {
        self.engine.next_wake_ms().map(|ms| ms as f64)
    }
}

/// The constructor, with a plain error so that it can be tested off the browser.
fn open(saved_state_json: Option<&str>, seed_device_id: &str) -> Result<PkEngine, String> {
    let store = match saved_state_json.filter(|json| !json.trim().is_empty()) {
        None => MemoryStore::new(),
        Some(json) => MemoryStore::from_json(json)
            .map_err(|error| format!("saved state unreadable: {error}"))?,
    };
    Ok(PkEngine {
        engine: engine_over(store, seed_device_id)?,
        skipped_rows: 0,
    })
}

/// [`PkEngine::recover`], with a plain error.
fn salvage(saved_state_json: &str, seed_device_id: &str) -> Result<PkEngine, String> {
    let salvaged = MemoryStore::salvage(saved_state_json)
        .map_err(|error| format!("saved state cannot be recovered: {error}"))?;
    Ok(PkEngine {
        engine: engine_over(salvaged.store, seed_device_id)?,
        skipped_rows: u32::try_from(salvaged.skipped).unwrap_or(u32::MAX),
    })
}

fn engine_over(store: MemoryStore, seed_device_id: &str) -> Result<Engine<MemoryStore>, String> {
    // A memory store cannot fail to read, so this cannot fail; the error is only passed on.
    Engine::new(store, seed_device_id).map_err(|error| error.to_string())
}

/// JS numbers to epoch milliseconds: fractions are dropped, NaN becomes 0, infinities saturate.
fn to_ms(value: f64) -> i64 {
    value as i64
}

#[cfg(test)]
mod tests {
    use super::{open, salvage, to_ms, PkEngine};
    use serde_json::{json, Value};

    const T0: f64 = 1_796_803_200_000.0;
    const FOCUS_MS: f64 = 25.0 * 60_000.0;

    fn call(engine: &mut PkEngine, request: Value, now_ms: f64) -> Value {
        let envelope = json!({ "request": request, "tz_offset_min": 60 }).to_string();
        serde_json::from_str(&engine.call(&envelope, now_ms, "id-new")).unwrap()
    }

    fn sessions(engine: &mut PkEngine) -> Vec<Value> {
        let out = call(
            engine,
            json!({ "type": "list_sessions", "from_ms": 0, "to_ms": 9_007_199_254_740_991_i64 }),
            T0,
        );
        out["response"]["sessions"]
            .as_array()
            .expect("a session list")
            .clone()
    }

    /// A saved state with two completed pomodoros, a goal, settings and prefs.
    fn saved_state() -> String {
        let mut engine = open(None, "device-a").unwrap();
        call(
            &mut engine,
            json!({ "type": "set_settings", "settings": { "focus_min": 25, "cycles_before_long": 3 } }),
            T0,
        );
        call(
            &mut engine,
            json!({ "type": "set_prefs", "prefs": { "theme": "dark" } }),
            T0,
        );
        call(
            &mut engine,
            json!({ "type": "set_goal", "date": "2026-12-09", "target": 6 }),
            T0,
        );
        let mut now = T0;
        for task in ["uno", "due"] {
            call(
                &mut engine,
                json!({ "type": "timer", "command": { "type": "set_task", "task": task } }),
                now,
            );
            call(
                &mut engine,
                json!({ "type": "timer", "command": { "type": "start" } }),
                now,
            );
            now += FOCUS_MS;
            let done = call(
                &mut engine,
                json!({ "type": "timer", "command": { "type": "tick" } }),
                now,
            );
            assert_eq!(done["events"][0]["type"], "phase_completed");
            call(
                &mut engine,
                json!({ "type": "timer", "command": { "type": "skip" } }),
                now,
            );
        }
        assert_eq!(sessions(&mut engine).len(), 2);
        engine.save()
    }

    #[test]
    fn js_numbers_never_wrap() {
        assert_eq!(to_ms(1_700_000_000_123.9), 1_700_000_000_123);
        assert_eq!(to_ms(f64::NAN), 0);
        assert_eq!(to_ms(f64::INFINITY), i64::MAX);
        assert_eq!(to_ms(f64::NEG_INFINITY), i64::MIN);
    }

    #[test]
    fn no_saved_state_starts_empty() {
        for saved in [None, Some(""), Some("  \n")] {
            let mut engine = open(saved, "device-a").unwrap();
            assert_eq!(engine.skipped_rows(), 0);
            assert!(sessions(&mut engine).is_empty());
            let snapshot = call(&mut engine, json!({ "type": "get_snapshot" }), T0);
            assert_eq!(snapshot["response"]["snapshot"]["device_id"], "device-a");
        }
    }

    #[test]
    fn a_good_saved_state_comes_back_whole() {
        let saved = saved_state();
        let mut engine = open(Some(&saved), "device-b").unwrap();
        assert_eq!(sessions(&mut engine).len(), 2);
        assert_eq!(
            engine.save(),
            saved,
            "loading changes nothing, the stored device id included"
        );
    }

    #[test]
    fn an_unreadable_saved_state_is_refused_not_replaced_by_an_empty_one() {
        let saved = saved_state();
        let one_bad_phase = saved.replacen("\"phase\":\"focus\"", "\"phase\":\"nap\"", 1);
        // The first `,"device_id":…}` closes a session row (in `kv` the key comes first).
        let one_missing_field = saved.replacen(",\"device_id\":\"device-a\"}", "}", 1);
        assert_ne!(one_bad_phase, saved);
        assert_ne!(one_missing_field, saved);
        let truncated_a_little = &saved[..saved.len() - 7];
        let truncated_a_lot = &saved[..saved.len() - 20];
        for bad in [
            truncated_a_little,
            truncated_a_lot,
            "not json at all",
            "null",
            "[1,2]",
            "[]",
            "42",
            "{\"sessions\":42}",
            &one_bad_phase,
            &one_missing_field,
        ] {
            match open(Some(bad), "device-a") {
                Ok(_) => panic!(
                    "{bad}: loaded as if nothing were wrong; the next save would erase the history"
                ),
                Err(reason) => assert!(reason.starts_with("saved state unreadable: "), "{reason}"),
            }
        }
    }

    #[test]
    fn recover_keeps_the_rows_that_can_still_be_read() {
        let saved = saved_state();
        // One session of the two has a phase this build does not know.
        let damaged = saved.replacen("\"phase\":\"focus\"", "\"phase\":\"nap\"", 1);
        assert!(open(Some(&damaged), "device-b").is_err());

        let mut engine = salvage(&damaged, "device-b").unwrap();
        assert_eq!(engine.skipped_rows(), 1);
        let kept = sessions(&mut engine);
        assert_eq!(kept.len(), 1, "the readable session survives");
        let snapshot = call(&mut engine, json!({ "type": "get_snapshot" }), T0);
        let snapshot = &snapshot["response"]["snapshot"];
        assert_eq!(
            snapshot["device_id"], "device-a",
            "the device keeps its identity"
        );
        assert_eq!(
            snapshot["settings"]["cycles_before_long"], 3,
            "settings survive"
        );
        assert_eq!(snapshot["prefs"]["theme"], "dark", "prefs survive");
        assert_eq!(snapshot["today"]["goal"], 6, "goals survive");
        // What it saves from now on is a state the constructor accepts again.
        let healed = engine.save();
        let mut reopened = open(Some(&healed), "device-c").unwrap();
        assert_eq!(sessions(&mut reopened), kept);

        // A healthy state recovers whole; text that is not a state cannot be recovered.
        let mut whole = salvage(&saved, "device-b").unwrap();
        assert_eq!((whole.skipped_rows(), sessions(&mut whole).len()), (0, 2));
        assert_eq!(whole.save(), saved);
        for hopeless in [
            "",
            "not json at all",
            "null",
            "[1,2]",
            &saved[..saved.len() - 7],
        ] {
            match salvage(hopeless, "device-a") {
                Ok(_) => panic!("{hopeless}: nothing to recover"),
                Err(reason) => assert!(
                    reason.starts_with("saved state cannot be recovered: "),
                    "{reason}"
                ),
            }
        }
    }

    #[test]
    fn the_reason_of_a_failed_call_is_kept_for_the_log_only() {
        let mut engine = open(None, "device-a").unwrap();
        assert_eq!(engine.last_error_detail(), None);

        let out = call(
            &mut engine,
            json!({ "type": "import", "data": "{\"format\":\"pomodoro-paws\",\"version\":1,\"exported_at_ms\":1.5}" }),
            T0,
        );
        let errors = out["response"]["report"]["errors"].as_array().unwrap();
        assert_eq!(errors.len(), 1);
        let shown = errors[0].as_str().unwrap();
        assert!(
            !shown.contains("invalid type") && !shown.contains("expected"),
            "{shown}"
        );
        assert!(engine
            .last_error_detail()
            .is_some_and(|detail| detail.contains("1.5")));

        let out: Value = serde_json::from_str(&engine.call("{{{", T0, "id")).unwrap();
        assert_eq!(out["response"]["type"], "error");
        assert!(engine.last_error_detail().is_some());

        call(&mut engine, json!({ "type": "get_snapshot" }), T0);
        assert_eq!(engine.last_error_detail(), None);
    }
}
