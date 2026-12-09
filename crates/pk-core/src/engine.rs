//! TODO(Task 1). Required public surface (do not rename):
//!
//! ```ignore
//! pub struct Engine<S: Store> { .. }
//! impl<S: Store> Engine<S> {
//!     /// Loads settings/timer from the store; creates the device id from `seed_device_id` if missing.
//!     pub fn new(store: S, seed_device_id: &str) -> StoreResult<Self>;
//!     pub fn handle(&mut self, request: Request, ctx: &Ctx) -> Outcome;
//!     /// `envelope_json` = serialized `Envelope`; returns serialized `Outcome`
//!     /// (a `Response::Error` outcome if the JSON is invalid).
//!     pub fn handle_json(&mut self, envelope_json: &str, now_ms: i64, new_id: &str) -> String;
//!     /// When the host must send `Tick` next (`ends_at_ms` while running).
//!     pub fn next_wake_ms(&self) -> Option<i64>;
//!     pub fn store(&self) -> &S;
//!     pub fn settings(&self) -> &Settings;
//! }
//! ```

use crate::store::Store;

pub struct Engine<S: Store> {
    #[allow(dead_code)]
    store: S,
}
