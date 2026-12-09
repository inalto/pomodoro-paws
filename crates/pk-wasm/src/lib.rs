//! WebAssembly binding of pk-core for the browser build.
//!
//! The browser host keeps the whole store in memory, persists the text returned by
//! [`PkEngine::save`] (localStorage) and hands it back to the constructor on the next load.
//! Everything crosses the boundary as JSON text, so the JS side needs no generated types.
//!
//! Nothing here panics on outside input: bad saved state starts an empty store, a bad
//! envelope comes back as an error `Outcome`, and odd numbers are clamped by the casts.

use pk_core::{Engine, MemoryStore};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct PkEngine {
    engine: Engine<MemoryStore>,
}

#[wasm_bindgen]
impl PkEngine {
    /// `saved_state_json` = what [`PkEngine::save`] returned earlier. Missing or unreadable
    /// state starts an empty store. `seed_device_id` is used only if the state has no device id.
    #[wasm_bindgen(constructor)]
    pub fn new(saved_state_json: Option<String>, seed_device_id: &str) -> Result<PkEngine, JsError> {
        let store = saved_state_json
            .as_deref()
            .and_then(|json| serde_json::from_str::<MemoryStore>(json).ok())
            .unwrap_or_default();
        // A memory store cannot fail to read; if it ever did, an empty one is the fallback.
        let engine = Engine::new(store, seed_device_id)
            .or_else(|_| Engine::new(MemoryStore::new(), seed_device_id))
            .map_err(|error| JsError::new(&error.to_string()))?;
        Ok(PkEngine { engine })
    }

    /// `envelope_json` = serialized `Envelope`; returns a serialized `Outcome`.
    /// Never throws: an invalid envelope gives an `error` response with no events.
    pub fn call(&mut self, envelope_json: &str, now_ms: f64, new_id: &str) -> String {
        self.engine.handle_json(envelope_json, to_ms(now_ms), new_id)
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

/// JS numbers to epoch milliseconds: fractions are dropped, NaN becomes 0, infinities saturate.
fn to_ms(value: f64) -> i64 {
    value as i64
}

#[cfg(test)]
mod tests {
    use super::to_ms;

    #[test]
    fn js_numbers_never_wrap() {
        assert_eq!(to_ms(1_700_000_000_123.9), 1_700_000_000_123);
        assert_eq!(to_ms(f64::NAN), 0);
        assert_eq!(to_ms(f64::INFINITY), i64::MAX);
        assert_eq!(to_ms(f64::NEG_INFINITY), i64::MIN);
    }
}
