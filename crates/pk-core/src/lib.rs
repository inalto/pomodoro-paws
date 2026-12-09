//! Pomodoro Kitty core: every rule of the app, with no I/O.
//!
//! Hosts (Tauri, WebAssembly) own a [`Store`] and the clock, and drive an [`Engine`]
//! through [`Engine::handle`]. See `api.rs` for the protocol.

pub mod api;
pub mod engine;
pub mod messages;
pub mod model;
pub mod stats;
pub mod store;
pub mod time;
pub mod timer;
pub mod transfer;

pub use api::{Ctx, Envelope, Event, Outcome, Request, Response, TimerCommand};
pub use engine::Engine;
pub use model::*;
pub use store::{MemoryStore, Salvaged, Store, StoreError, StoreResult};
