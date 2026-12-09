//! Persistence boundary. CONTRACT: the trait below is implemented by `MemoryStore`
//! (here; used by tests and the WebAssembly build) and by `SqliteStore` (src-tauri).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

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
    fn sessions_between(
        &self,
        from_ms: i64,
        to_ms: i64,
        include_deleted: bool,
    ) -> StoreResult<Vec<Session>>;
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
///
/// Ordered maps make the serialized form deterministic: the same content always produces
/// the same JSON, whatever the order of the writes.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct MemoryStore {
    kv: BTreeMap<String, String>,
    /// By session id.
    sessions: BTreeMap<String, Session>,
    /// By local date.
    goals: BTreeMap<String, Goal>,
}

/// What [`MemoryStore::salvage`] could read of a damaged saved state.
#[derive(Debug, Clone, PartialEq)]
pub struct Salvaged {
    pub store: MemoryStore,
    /// Entries (sessions, goals, kv values, or a whole section) that could not be read
    /// and are not in `store`.
    pub skipped: usize,
}

impl MemoryStore {
    pub fn new() -> Self {
        Self::default()
    }

    /// Reads back what serializing a store produced. Strict: one unreadable row is an
    /// error, because loading "what could be read" without saying so would make the next
    /// save destroy the rest. The error text is technical (for the host log).
    pub fn from_json(json: &str) -> StoreResult<Self> {
        // The derived reader would also take a positional array; a saved state never is one.
        if !json.trim_start().starts_with('{') {
            return Err(StoreError("the saved state is not a JSON object".into()));
        }
        serde_json::from_str(json).map_err(|error| StoreError(error.to_string()))
    }

    /// Reads whatever can still be read of a saved state that [`MemoryStore::from_json`]
    /// refuses: every session, goal and kv value is judged on its own, so one bad row (a
    /// truncated write, a field from a newer build) does not cost the whole history.
    /// `Err` only if the text is not a JSON object at all, i.e. nothing can be saved.
    ///
    /// The caller is expected to keep a copy of the original text and to tell the user
    /// when `skipped` is not zero.
    pub fn salvage(json: &str) -> StoreResult<Salvaged> {
        let value: Value =
            serde_json::from_str(json).map_err(|error| StoreError(error.to_string()))?;
        let Value::Object(mut root) = value else {
            return Err(StoreError("the saved state is not a JSON object".into()));
        };
        let mut store = MemoryStore::new();
        let mut skipped = 0;
        // Each section is a map; a section of another shape is lost as a whole.
        let mut section = |name: &str, skipped: &mut usize| match root.remove(name) {
            None | Some(Value::Null) => serde_json::Map::new(),
            Some(Value::Object(entries)) => entries,
            Some(_) => {
                *skipped += 1;
                serde_json::Map::new()
            }
        };
        for (key, value) in section("kv", &mut skipped) {
            match value {
                Value::String(text) => {
                    store.kv.insert(key, text);
                }
                _ => skipped += 1,
            }
        }
        for (_, row) in section("sessions", &mut skipped) {
            match serde_json::from_value::<Session>(row) {
                Ok(session) if !session.id.trim().is_empty() => {
                    store.sessions.insert(session.id.clone(), session);
                }
                _ => skipped += 1,
            }
        }
        for (_, row) in section("goals", &mut skipped) {
            match serde_json::from_value::<Goal>(row) {
                Ok(goal) if !goal.date.is_empty() => {
                    store.goals.insert(goal.date.clone(), goal);
                }
                _ => skipped += 1,
            }
        }
        Ok(Salvaged { store, skipped })
    }
}

impl Store for MemoryStore {
    fn kv_get(&self, key: &str) -> StoreResult<Option<String>> {
        Ok(self.kv.get(key).cloned())
    }

    fn kv_set(&mut self, key: &str, value: &str) -> StoreResult<()> {
        self.kv.insert(key.to_string(), value.to_string());
        Ok(())
    }

    fn upsert_session(&mut self, session: &Session) -> StoreResult<()> {
        self.sessions.insert(session.id.clone(), session.clone());
        Ok(())
    }

    fn get_session(&self, id: &str) -> StoreResult<Option<Session>> {
        Ok(self.sessions.get(id).cloned())
    }

    fn sessions_between(
        &self,
        from_ms: i64,
        to_ms: i64,
        include_deleted: bool,
    ) -> StoreResult<Vec<Session>> {
        let mut found: Vec<Session> = self
            .sessions
            .values()
            .filter(|s| s.started_at_ms >= from_ms && s.started_at_ms < to_ms)
            .filter(|s| include_deleted || !s.deleted)
            .cloned()
            .collect();
        // The map is already ordered by id, and the sort is stable: ties stay in id order.
        found.sort_by_key(|s| s.started_at_ms);
        Ok(found)
    }

    /// Every session, whatever its start: unlike a range ending at `i64::MAX` (exclusive)
    /// this cannot leave a row behind, so exports and merges always see all of them.
    fn all_sessions(&self, include_deleted: bool) -> StoreResult<Vec<Session>> {
        let mut found: Vec<Session> = self
            .sessions
            .values()
            .filter(|s| include_deleted || !s.deleted)
            .cloned()
            .collect();
        found.sort_by_key(|s| s.started_at_ms);
        Ok(found)
    }

    fn upsert_goal(&mut self, goal: &Goal) -> StoreResult<()> {
        self.goals.insert(goal.date.clone(), goal.clone());
        Ok(())
    }

    fn get_goal(&self, date: &str) -> StoreResult<Option<Goal>> {
        Ok(self.goals.get(date).cloned())
    }

    fn all_goals(&self) -> StoreResult<Vec<Goal>> {
        Ok(self.goals.values().cloned().collect())
    }

    fn apply_batch(&mut self, sessions: &[Session], goals: &[Goal]) -> StoreResult<()> {
        // Nothing here can fail, so the batch is trivially all-or-nothing.
        for session in sessions {
            self.sessions.insert(session.id.clone(), session.clone());
        }
        for goal in goals {
            self.goals.insert(goal.date.clone(), goal.clone());
        }
        Ok(())
    }

    fn clear_history(&mut self) -> StoreResult<()> {
        self.sessions.clear();
        self.goals.clear();
        Ok(())
    }
}

/// The behaviour every [`Store`] must have, as one reusable test-suite.
///
/// `MemoryStore` runs it in this crate's tests; other implementations (the SQLite store of
/// the desktop app) enable the `test-util` feature and call [`contract_tests::run`] too.
#[cfg(any(test, feature = "test-util"))]
pub mod contract_tests {
    use super::Store;
    use crate::model::{Goal, Phase, Session};

    fn session(id: &str, started_at_ms: i64) -> Session {
        Session {
            id: id.to_string(),
            phase: Phase::Focus,
            task: String::new(),
            planned_ms: 1_500_000,
            actual_ms: 1_500_000,
            started_at_ms,
            ended_at_ms: started_at_ms + 1_500_000,
            completed: true,
            tz_offset_min: 0,
            updated_at_ms: started_at_ms + 1_500_000,
            deleted: false,
            device_id: "device-a".to_string(),
        }
    }

    fn goal(date: &str, target: Option<u32>, updated_at_ms: i64) -> Goal {
        Goal {
            date: date.to_string(),
            target,
            updated_at_ms,
        }
    }

    fn ids(sessions: &[Session]) -> Vec<&str> {
        sessions.iter().map(|s| s.id.as_str()).collect()
    }

    /// Runs every check. `make` must return a new, empty store each time it is called.
    /// Panics (with a message naming the broken rule) on the first violation.
    pub fn run<S: Store>(make: impl Fn() -> S) {
        starts_empty(make());
        kv_round_trip(make());
        session_upsert_inserts_then_replaces(make());
        session_fields_survive_storage(make());
        sessions_are_ordered_by_start_then_id(make());
        range_is_inclusive_from_exclusive_to(make());
        tombstones_only_when_asked(make());
        goals_upsert_and_order(make());
        batch_writes_sessions_and_goals(make());
        clear_history_keeps_kv(make());
    }

    fn starts_empty<S: Store>(store: S) {
        assert_eq!(
            store.kv_get("missing").unwrap(),
            None,
            "kv: a missing key reads as None"
        );
        assert_eq!(
            store.get_session("missing").unwrap(),
            None,
            "a missing session reads as None"
        );
        assert_eq!(
            store.get_goal("2026-01-01").unwrap(),
            None,
            "a missing goal reads as None"
        );
        assert!(
            store.all_sessions(true).unwrap().is_empty(),
            "a new store has no sessions"
        );
        assert!(store.sessions_between(0, 10, false).unwrap().is_empty());
        assert!(
            store.all_goals().unwrap().is_empty(),
            "a new store has no goals"
        );
    }

    fn kv_round_trip<S: Store>(mut store: S) {
        store.kv_set("a", "1").unwrap();
        store.kv_set("b", "").unwrap();
        let tricky = "{\"text\":\"perché 🐱 'quote' \\\"double\\\"\\nnew line\"}";
        store.kv_set("json", tricky).unwrap();
        assert_eq!(store.kv_get("a").unwrap().as_deref(), Some("1"));
        assert_eq!(
            store.kv_get("b").unwrap().as_deref(),
            Some(""),
            "kv: an empty value is not a missing one"
        );
        assert_eq!(
            store.kv_get("json").unwrap().as_deref(),
            Some(tricky),
            "kv: values are stored verbatim"
        );
        assert_eq!(
            store.kv_get("A").unwrap(),
            None,
            "kv: keys are case-sensitive"
        );

        store.kv_set("a", "2").unwrap();
        assert_eq!(
            store.kv_get("a").unwrap().as_deref(),
            Some("2"),
            "kv: set replaces"
        );
        assert_eq!(
            store.kv_get("b").unwrap().as_deref(),
            Some(""),
            "kv: other keys are untouched"
        );
    }

    fn session_upsert_inserts_then_replaces<S: Store>(mut store: S) {
        let first = session("s1", 1_000);
        store.upsert_session(&first).unwrap();
        assert_eq!(store.get_session("s1").unwrap(), Some(first.clone()));

        let mut changed = first.clone();
        changed.task = "scrivere".to_string();
        changed.started_at_ms = 5_000;
        changed.ended_at_ms = 9_000;
        changed.updated_at_ms = 10_000;
        store.upsert_session(&changed).unwrap();
        assert_eq!(
            store.get_session("s1").unwrap(),
            Some(changed.clone()),
            "upsert replaces by id"
        );
        assert_eq!(
            store.all_sessions(true).unwrap(),
            vec![changed],
            "replacing must not duplicate"
        );
        assert!(
            store.sessions_between(0, 2_000, true).unwrap().is_empty(),
            "a replaced session is found only at its new start time"
        );
    }

    fn session_fields_survive_storage<S: Store>(mut store: S) {
        let rich = Session {
            id: "0b9f6c1e-7d42-4b7a-9d0c-3a1f5e2c8b77".to_string(),
            phase: Phase::LongBreak,
            task: "Città & <b>tè</b> 'x' \"y\" 🐱\nriga".to_string(),
            planned_ms: 10_800_000,
            actual_ms: 7,
            started_at_ms: 1_796_812_345_678,
            ended_at_ms: 1_796_812_999_999,
            completed: false,
            tz_offset_min: -570,
            updated_at_ms: 4_102_444_800_123,
            deleted: true,
            device_id: "dispositivo-β".to_string(),
        };
        let before_epoch = Session {
            id: "old".to_string(),
            phase: Phase::ShortBreak,
            started_at_ms: -86_400_001,
            ended_at_ms: -86_400_000,
            tz_offset_min: 840,
            ..session("old", 0)
        };
        store.upsert_session(&rich).unwrap();
        store.upsert_session(&before_epoch).unwrap();
        assert_eq!(
            store.get_session(&rich.id).unwrap(),
            Some(rich.clone()),
            "every field round-trips"
        );
        assert_eq!(
            store.get_session("old").unwrap(),
            Some(before_epoch.clone())
        );
        assert_eq!(store.all_sessions(true).unwrap(), vec![before_epoch, rich]);
    }

    fn sessions_are_ordered_by_start_then_id<S: Store>(mut store: S) {
        for (id, start) in [
            ("m", 300),
            ("z", 100),
            ("b", 200),
            ("a", 200),
            ("c", 200),
            ("k", -50),
        ] {
            store.upsert_session(&session(id, start)).unwrap();
        }
        let all = store.all_sessions(false).unwrap();
        assert_eq!(
            ids(&all),
            ["k", "z", "a", "b", "c", "m"],
            "order: started_at_ms, then id"
        );
        let some = store.sessions_between(100, 300, false).unwrap();
        assert_eq!(ids(&some), ["z", "a", "b", "c"]);
    }

    fn range_is_inclusive_from_exclusive_to<S: Store>(mut store: S) {
        for (id, start) in [("a", 99), ("b", 100), ("c", 150), ("d", 199), ("e", 200)] {
            store.upsert_session(&session(id, start)).unwrap();
        }
        let found = store.sessions_between(100, 200, false).unwrap();
        assert_eq!(
            ids(&found),
            ["b", "c", "d"],
            "range: from_ms inclusive, to_ms exclusive"
        );
        assert!(
            store.sessions_between(150, 150, false).unwrap().is_empty(),
            "an empty range finds nothing"
        );
        assert!(
            store.sessions_between(200, 100, false).unwrap().is_empty(),
            "a reversed range finds nothing"
        );
        assert_eq!(
            ids(&store.sessions_between(150, 151, false).unwrap()),
            ["c"]
        );
        assert_eq!(
            ids(&store.sessions_between(i64::MIN, 100, false).unwrap()),
            ["a"]
        );
        assert_eq!(
            ids(&store.sessions_between(200, i64::MAX, false).unwrap()),
            ["e"]
        );
        assert_eq!(
            store.all_sessions(false).unwrap().len(),
            5,
            "all_sessions covers everything"
        );
    }

    fn tombstones_only_when_asked<S: Store>(mut store: S) {
        let live = session("live", 100);
        let mut dead = session("dead", 200);
        dead.deleted = true;
        store.upsert_session(&live).unwrap();
        store.upsert_session(&dead).unwrap();

        assert_eq!(
            ids(&store.all_sessions(false).unwrap()),
            ["live"],
            "tombstones are hidden by default"
        );
        assert_eq!(ids(&store.all_sessions(true).unwrap()), ["live", "dead"]);
        assert_eq!(
            ids(&store.sessions_between(0, 1_000, false).unwrap()),
            ["live"]
        );
        assert_eq!(
            ids(&store.sessions_between(150, 1_000, true).unwrap()),
            ["dead"]
        );
        assert_eq!(
            store.get_session("dead").unwrap(),
            Some(dead),
            "get_session returns tombstones too: import needs them"
        );

        let mut buried = live.clone();
        buried.deleted = true;
        store.upsert_session(&buried).unwrap();
        assert!(
            store.all_sessions(false).unwrap().is_empty(),
            "a tombstoned session disappears from lists"
        );
        assert_eq!(
            store.all_sessions(true).unwrap().len(),
            2,
            "but it is still stored"
        );
    }

    fn goals_upsert_and_order<S: Store>(mut store: S) {
        store.upsert_goal(&goal("2026-12-09", Some(8), 10)).unwrap();
        store.upsert_goal(&goal("2025-01-31", Some(4), 20)).unwrap();
        store.upsert_goal(&goal("2026-02-01", None, 30)).unwrap();
        assert_eq!(
            store.get_goal("2026-12-09").unwrap(),
            Some(goal("2026-12-09", Some(8), 10))
        );
        assert_eq!(
            store.get_goal("2026-02-01").unwrap(),
            Some(goal("2026-02-01", None, 30)),
            "a cleared goal (target None) is stored, not dropped"
        );
        assert_eq!(store.get_goal("2026-12-10").unwrap(), None);

        store.upsert_goal(&goal("2026-12-09", Some(6), 40)).unwrap();
        assert_eq!(
            store.all_goals().unwrap(),
            vec![
                goal("2025-01-31", Some(4), 20),
                goal("2026-02-01", None, 30),
                goal("2026-12-09", Some(6), 40)
            ],
            "goals: replaced by date, listed in date order"
        );
    }

    fn batch_writes_sessions_and_goals<S: Store>(mut store: S) {
        store.upsert_session(&session("keep", 10)).unwrap();
        store.upsert_session(&session("change", 20)).unwrap();
        store.upsert_goal(&goal("2026-01-01", Some(2), 1)).unwrap();
        store.kv_set("k", "v").unwrap();

        store.apply_batch(&[], &[]).unwrap();
        assert_eq!(
            store.all_sessions(true).unwrap().len(),
            2,
            "an empty batch changes nothing"
        );

        let mut changed = session("change", 20);
        changed.deleted = true;
        changed.updated_at_ms = 99;
        // The same id twice in one batch: the last one wins.
        let mut twice_first = session("twice", 40);
        twice_first.task = "prima".to_string();
        let mut twice_last = session("twice", 40);
        twice_last.task = "dopo".to_string();
        store
            .apply_batch(
                &[
                    session("new", 30),
                    changed.clone(),
                    twice_first,
                    twice_last.clone(),
                ],
                &[goal("2026-01-01", Some(5), 2), goal("2026-01-02", None, 3)],
            )
            .unwrap();

        assert_eq!(
            ids(&store.all_sessions(true).unwrap()),
            ["keep", "change", "new", "twice"]
        );
        assert_eq!(
            ids(&store.all_sessions(false).unwrap()),
            ["keep", "new", "twice"]
        );
        assert_eq!(
            store.get_session("change").unwrap(),
            Some(changed),
            "batch replaces by id"
        );
        assert_eq!(store.get_session("twice").unwrap(), Some(twice_last));
        assert_eq!(
            store.all_goals().unwrap(),
            vec![goal("2026-01-01", Some(5), 2), goal("2026-01-02", None, 3)],
            "batch upserts goals by date"
        );
        assert_eq!(
            store.kv_get("k").unwrap().as_deref(),
            Some("v"),
            "batch leaves kv alone"
        );
    }

    fn clear_history_keeps_kv<S: Store>(mut store: S) {
        let mut dead = session("dead", 2);
        dead.deleted = true;
        store.upsert_session(&session("a", 1)).unwrap();
        store.upsert_session(&dead).unwrap();
        store.upsert_goal(&goal("2026-12-09", Some(8), 1)).unwrap();
        store.kv_set("settings", "{}").unwrap();

        store.clear_history().unwrap();
        assert!(
            store.all_sessions(true).unwrap().is_empty(),
            "clear removes tombstones too"
        );
        assert_eq!(store.get_session("a").unwrap(), None);
        assert!(store.all_goals().unwrap().is_empty(), "clear removes goals");
        assert_eq!(store.get_goal("2026-12-09").unwrap(), None);
        assert_eq!(
            store.kv_get("settings").unwrap().as_deref(),
            Some("{}"),
            "clear keeps kv"
        );

        store.clear_history().unwrap();
        store.upsert_session(&session("again", 5)).unwrap();
        assert_eq!(
            store.all_sessions(false).unwrap().len(),
            1,
            "the store is usable after a clear"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Phase;

    fn session(id: &str, started_at_ms: i64) -> Session {
        Session {
            id: id.to_string(),
            phase: Phase::Focus,
            task: "tè & <b>".to_string(),
            planned_ms: 60_000,
            actual_ms: 60_000,
            started_at_ms,
            ended_at_ms: started_at_ms + 60_000,
            completed: true,
            tz_offset_min: 60,
            updated_at_ms: started_at_ms + 60_000,
            deleted: false,
            device_id: "d".to_string(),
        }
    }

    #[test]
    fn memory_store_honours_the_store_contract() {
        contract_tests::run(MemoryStore::new);
    }

    #[test]
    fn memory_store_round_trips_through_json() {
        let mut store = MemoryStore::new();
        store.kv_set("settings", "{\"focus_min\":25}").unwrap();
        store.upsert_session(&session("b", 2)).unwrap();
        store.upsert_session(&session("a", 1)).unwrap();
        store
            .upsert_goal(&Goal {
                date: "2026-12-09".into(),
                target: None,
                updated_at_ms: 3,
            })
            .unwrap();

        let json = serde_json::to_string(&store).unwrap();
        let back: MemoryStore = serde_json::from_str(&json).unwrap();
        assert_eq!(back, store);
        assert_eq!(serde_json::to_string(&back).unwrap(), json);
    }

    #[test]
    fn memory_store_serializes_deterministically() {
        let mut one = MemoryStore::new();
        let mut two = MemoryStore::new();
        let items = [session("c", 3), session("a", 1), session("b", 2)];
        for s in &items {
            one.upsert_session(s).unwrap();
        }
        for s in items.iter().rev() {
            two.upsert_session(s).unwrap();
        }
        one.kv_set("x", "1").unwrap();
        one.kv_set("y", "2").unwrap();
        two.kv_set("y", "2").unwrap();
        two.kv_set("x", "1").unwrap();
        assert_eq!(
            serde_json::to_string(&one).unwrap(),
            serde_json::to_string(&two).unwrap()
        );
    }

    #[test]
    fn all_sessions_misses_no_row_however_extreme_its_start() {
        let mut store = MemoryStore::new();
        for (id, start) in [("last", i64::MAX), ("first", i64::MIN), ("mid", 5)] {
            store.upsert_session(&session(id, 0)).unwrap();
            store
                .upsert_session(&Session {
                    started_at_ms: start,
                    ..session(id, 0)
                })
                .unwrap();
        }
        let mut dead = Session {
            started_at_ms: i64::MAX,
            ..session("dead", 0)
        };
        dead.deleted = true;
        store.upsert_session(&dead).unwrap();
        let ids = |sessions: Vec<Session>| sessions.into_iter().map(|s| s.id).collect::<Vec<_>>();
        assert_eq!(
            ids(store.all_sessions(false).unwrap()),
            ["first", "mid", "last"]
        );
        assert_eq!(
            ids(store.all_sessions(true).unwrap()),
            ["first", "mid", "dead", "last"]
        );
    }

    #[test]
    fn from_json_is_strict() {
        let mut store = MemoryStore::new();
        store.kv_set("settings", "{}").unwrap();
        store.upsert_session(&session("a", 1)).unwrap();
        store
            .upsert_goal(&Goal {
                date: "2026-12-09".into(),
                target: Some(4),
                updated_at_ms: 3,
            })
            .unwrap();
        let json = serde_json::to_string(&store).unwrap();
        assert_eq!(MemoryStore::from_json(&json), Ok(store));
        assert_eq!(MemoryStore::from_json("{}"), Ok(MemoryStore::new()));
        assert_eq!(
            MemoryStore::from_json("  {\"kv\":{}}\n"),
            Ok(MemoryStore::new())
        );

        let truncated = &json[..json.len() - 7];
        let bad_phase = json.replace("\"focus\"", "\"nap\"");
        let missing_field = json.replace("\"device_id\":\"d\"", "\"device\":\"d\"");
        assert_ne!(bad_phase, json);
        assert_ne!(missing_field, json);
        for bad in [
            "",
            "   ",
            "null",
            "42",
            "\"x\"",
            "not json at all",
            "[]",
            "[1,2]",
            "{\"sessions\":42}",
            truncated,
            &bad_phase,
            &missing_field,
        ] {
            let error = MemoryStore::from_json(bad).expect_err(bad);
            assert!(!error.0.is_empty(), "{bad}: the log gets a reason");
        }
    }

    #[test]
    fn salvage_keeps_every_row_that_can_be_read() {
        let mut store = MemoryStore::new();
        store.kv_set("settings", "{\"focus_min\":50}").unwrap();
        store.kv_set("device_id", "dev").unwrap();
        for (id, start) in [("a", 1), ("b", 2), ("c", 3)] {
            store.upsert_session(&session(id, start)).unwrap();
        }
        store
            .upsert_goal(&Goal {
                date: "2026-12-08".into(),
                target: Some(4),
                updated_at_ms: 3,
            })
            .unwrap();
        store
            .upsert_goal(&Goal {
                date: "2026-12-09".into(),
                target: None,
                updated_at_ms: 4,
            })
            .unwrap();
        let json = serde_json::to_string(&store).unwrap();

        // A healthy state comes back whole.
        assert_eq!(
            MemoryStore::salvage(&json),
            Ok(Salvaged {
                store: store.clone(),
                skipped: 0
            })
        );
        assert_eq!(
            MemoryStore::salvage("{}"),
            Ok(Salvaged {
                store: MemoryStore::new(),
                skipped: 0
            })
        );

        // One session with a phase this build does not know, one goal without its date, one
        // kv value that is not text: each is lost alone.
        let mut damaged: Value = serde_json::from_str(&json).unwrap();
        damaged["sessions"]["b"]["phase"] = "nap".into();
        damaged["goals"]["2026-12-08"]
            .as_object_mut()
            .unwrap()
            .remove("date");
        damaged["kv"]["settings"] = serde_json::json!({ "focus_min": 50 });
        damaged["something_newer"] = serde_json::json!([1, 2, 3]);
        let text = damaged.to_string();
        assert!(
            MemoryStore::from_json(&text).is_err(),
            "the strict reader refuses it"
        );
        let salvaged = MemoryStore::salvage(&text).unwrap();
        assert_eq!(salvaged.skipped, 3);
        let ids: Vec<String> = salvaged
            .store
            .all_sessions(true)
            .unwrap()
            .into_iter()
            .map(|s| s.id)
            .collect();
        assert_eq!(ids, ["a", "c"]);
        assert_eq!(
            salvaged.store.get_session("a").unwrap(),
            Some(session("a", 1))
        );
        assert_eq!(
            salvaged.store.all_goals().unwrap(),
            vec![Goal {
                date: "2026-12-09".into(),
                target: None,
                updated_at_ms: 4
            }]
        );
        assert_eq!(
            salvaged.store.kv_get("device_id").unwrap().as_deref(),
            Some("dev")
        );
        assert_eq!(salvaged.store.kv_get("settings").unwrap(), None);
        // What was salvaged is a healthy state again.
        let again = serde_json::to_string(&salvaged.store).unwrap();
        assert_eq!(MemoryStore::from_json(&again), Ok(salvaged.store));

        // A whole section of the wrong shape is lost as one; the others survive.
        let mut no_sessions: Value = serde_json::from_str(&json).unwrap();
        no_sessions["sessions"] = 42.into();
        let salvaged = MemoryStore::salvage(&no_sessions.to_string()).unwrap();
        assert_eq!(salvaged.skipped, 1);
        assert!(salvaged.store.all_sessions(true).unwrap().is_empty());
        assert_eq!(salvaged.store.all_goals().unwrap().len(), 2);
        assert_eq!(
            salvaged.store.kv_get("device_id").unwrap().as_deref(),
            Some("dev")
        );

        // Text that is not a JSON object has nothing to salvage.
        let truncated = &json[..json.len() - 7];
        for hopeless in ["", "null", "42", "[1,2]", "not json at all", truncated] {
            assert!(MemoryStore::salvage(hopeless).is_err(), "{hopeless}");
        }
    }

    #[test]
    fn memory_store_loads_partial_or_empty_json() {
        let empty: MemoryStore = serde_json::from_str("{}").unwrap();
        assert_eq!(empty, MemoryStore::new());
        let only_kv: MemoryStore = serde_json::from_str("{\"kv\":{\"a\":\"b\"}}").unwrap();
        assert_eq!(only_kv.kv_get("a").unwrap().as_deref(), Some("b"));
        assert!(only_kv.all_sessions(true).unwrap().is_empty());
    }
}
