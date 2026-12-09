//! Persistence boundary. CONTRACT: the trait below is implemented by `MemoryStore`
//! (here; used by tests and the WebAssembly build) and by `SqliteStore` (src-tauri).

use serde::{Deserialize, Serialize};

use crate::model::{Goal, Session};

#[derive(Debug, Clone, PartialEq)]
pub struct StoreError(pub String);

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for StoreError {}

pub type StoreResult<T> = Result<T, StoreError>;

pub trait Store {
    fn kv_get(&self, key: &str) -> StoreResult<Option<String>>;
    fn kv_set(&mut self, key: &str, value: &str) -> StoreResult<()>;

    /// Insert or replace by `id`.
    fn upsert_session(&mut self, session: &Session) -> StoreResult<()>;
    fn get_session(&self, id: &str) -> StoreResult<Option<Session>>;
    /// Sessions with `from_ms <= started_at_ms < to_ms`, ordered by `started_at_ms` then `id`.
    /// Tombstones are returned only when `include_deleted`.
    fn sessions_between(&self, from_ms: i64, to_ms: i64, include_deleted: bool) -> StoreResult<Vec<Session>>;
    fn all_sessions(&self, include_deleted: bool) -> StoreResult<Vec<Session>> {
        self.sessions_between(i64::MIN, i64::MAX, include_deleted)
    }

    /// Insert or replace by `date`.
    fn upsert_goal(&mut self, goal: &Goal) -> StoreResult<()>;
    fn get_goal(&self, date: &str) -> StoreResult<Option<Goal>>;
    /// Ordered by date.
    fn all_goals(&self) -> StoreResult<Vec<Goal>>;

    /// Apply many writes atomically (all or nothing). Used by import.
    fn apply_batch(&mut self, sessions: &[Session], goals: &[Goal]) -> StoreResult<()>;

    /// Physically remove every session and goal. kv is kept.
    fn clear_history(&mut self) -> StoreResult<()>;
}

/// In-memory store; its serde form is what the browser build keeps in localStorage.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MemoryStore {
    // TODO(Task 1): fields + `impl Store for MemoryStore`.
}
