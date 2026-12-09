//! The app's database: a [`Store`] on SQLite (rusqlite with the bundled SQLite, so the same
//! code runs on Windows, Linux, macOS, Android and iOS).
//!
//! Three tables: `sessions`, `goals` and `kv`. The schema version is kept in
//! `PRAGMA user_version`; a database written by a newer version of the app is refused
//! rather than guessed at.

use std::path::Path;
use std::time::Duration;

use pk_core::{Goal, Phase, Session, Store, StoreError, StoreResult};
use rusqlite::{params, Connection, OptionalExtension, Row};

use crate::messages as msg;

/// File name of the database inside the app data directory.
pub const DB_FILE_NAME: &str = "pomodoro-kitty.sqlite3";

/// One entry per schema version: `MIGRATIONS[n]` takes a database from version `n` to `n + 1`.
/// Never edit an entry that has shipped: add a new one.
const MIGRATIONS: &[&str] = &[
    // 1: first schema.
    "CREATE TABLE sessions (
        id            TEXT    NOT NULL PRIMARY KEY,
        phase         TEXT    NOT NULL,
        task          TEXT    NOT NULL,
        planned_ms    INTEGER NOT NULL,
        actual_ms     INTEGER NOT NULL,
        started_at_ms INTEGER NOT NULL,
        ended_at_ms   INTEGER NOT NULL,
        completed     INTEGER NOT NULL,
        tz_offset_min INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL,
        deleted       INTEGER NOT NULL,
        device_id     TEXT    NOT NULL
    );
    CREATE INDEX sessions_started_at ON sessions (started_at_ms, id);
    CREATE TABLE goals (
        date          TEXT    NOT NULL PRIMARY KEY,
        target        INTEGER,
        updated_at_ms INTEGER NOT NULL
    );
    CREATE TABLE kv (
        key   TEXT NOT NULL PRIMARY KEY,
        value TEXT NOT NULL
    );",
];

const SESSION_COLUMNS: &str = "id, phase, task, planned_ms, actual_ms, started_at_ms, ended_at_ms, \
     completed, tz_offset_min, updated_at_ms, deleted, device_id";

const UPSERT_SESSION: &str = "INSERT OR REPLACE INTO sessions (id, phase, task, planned_ms, actual_ms, \
     started_at_ms, ended_at_ms, completed, tz_offset_min, updated_at_ms, deleted, device_id) \
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)";

const UPSERT_GOAL: &str = "INSERT OR REPLACE INTO goals (date, target, updated_at_ms) VALUES (?1, ?2, ?3)";

pub struct SqliteStore {
    conn: Connection,
}

impl SqliteStore {
    /// Opens the database at `path`, creating the file and the schema if needed.
    pub fn open(path: &Path) -> StoreResult<Self> {
        let mut conn = Connection::open(path).map_err(db_error)?;
        // A second copy of the app may have the file open: wait for it instead of failing.
        conn.busy_timeout(Duration::from_secs(5)).map_err(db_error)?;
        // WAL: a crash in the middle of a write never leaves a half-written database, and
        // readers are not blocked by a writer. NORMAL is the durable setting for WAL.
        conn.pragma_update(None, "journal_mode", "WAL").map_err(db_error)?;
        conn.pragma_update(None, "synchronous", "NORMAL").map_err(db_error)?;
        migrate(&mut conn)?;
        Ok(Self { conn })
    }

    /// Writes one kv entry. Same as [`Store::kv_set`], but callable through a shared
    /// reference: the host uses it for values the engine does not know about.
    pub fn kv_put(&self, key: &str, value: &str) -> StoreResult<()> {
        self.conn
            .prepare_cached("INSERT OR REPLACE INTO kv (key, value) VALUES (?1, ?2)")
            .and_then(|mut statement| statement.execute(params![key, value]))
            .map(drop)
            .map_err(db_error)
    }

    /// Makes every later session write fail, the way a full disk would.
    #[cfg(test)]
    pub(crate) fn refuse_session_writes(&self) {
        self.conn
            .execute_batch(
                "CREATE TRIGGER refuse_sessions BEFORE INSERT ON sessions \
                 BEGIN SELECT RAISE(ABORT, 'session refused'); END;",
            )
            .unwrap();
    }
}

/// Brings the schema up to date, one version per transaction.
fn migrate(conn: &mut Connection) -> StoreResult<()> {
    let found: i64 = conn
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(db_error)?;
    let known = MIGRATIONS.len() as i64;
    if !(0..=known).contains(&found) {
        return Err(StoreError(msg::DB_NEWER_VERSION.to_string()));
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(found as usize) {
        let tx = conn.transaction().map_err(db_error)?;
        tx.execute_batch(sql).map_err(db_error)?;
        tx.pragma_update(None, "user_version", index as i64 + 1).map_err(db_error)?;
        tx.commit().map_err(db_error)?;
    }
    Ok(())
}

fn db_error(error: rusqlite::Error) -> StoreError {
    StoreError(error.to_string())
}

fn phase_to_text(phase: Phase) -> &'static str {
    match phase {
        Phase::Focus => "focus",
        Phase::ShortBreak => "short_break",
        Phase::LongBreak => "long_break",
    }
}

fn phase_from_text(text: &str) -> Option<Phase> {
    match text {
        "focus" => Some(Phase::Focus),
        "short_break" => Some(Phase::ShortBreak),
        "long_break" => Some(Phase::LongBreak),
        _ => None,
    }
}

/// A value read from the database that the model cannot hold (only a damaged or
/// hand-edited file can contain one).
fn bad_value(column: usize, error: impl std::error::Error + Send + Sync + 'static) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(column, rusqlite::types::Type::Integer, Box::new(error))
}

/// Reads a row selected with [`SESSION_COLUMNS`].
fn session_from_row(row: &Row<'_>) -> rusqlite::Result<Session> {
    let phase_text: String = row.get(1)?;
    let phase = phase_from_text(&phase_text).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            1,
            rusqlite::types::Type::Text,
            format!("{}: {phase_text}", msg::DB_UNKNOWN_PHASE).into(),
        )
    })?;
    let tz_offset_min: i64 = row.get(8)?;
    Ok(Session {
        id: row.get(0)?,
        phase,
        task: row.get(2)?,
        planned_ms: row.get(3)?,
        actual_ms: row.get(4)?,
        started_at_ms: row.get(5)?,
        ended_at_ms: row.get(6)?,
        completed: row.get(7)?,
        tz_offset_min: i32::try_from(tz_offset_min).map_err(|error| bad_value(8, error))?,
        updated_at_ms: row.get(9)?,
        deleted: row.get(10)?,
        device_id: row.get(11)?,
    })
}

fn goal_from_row(row: &Row<'_>) -> rusqlite::Result<Goal> {
    let target: Option<i64> = row.get(1)?;
    Ok(Goal {
        date: row.get(0)?,
        target: target
            .map(u32::try_from)
            .transpose()
            .map_err(|error| bad_value(1, error))?,
        updated_at_ms: row.get(2)?,
    })
}

fn write_session(conn: &Connection, session: &Session) -> rusqlite::Result<()> {
    conn.prepare_cached(UPSERT_SESSION)?.execute(params![
        session.id,
        phase_to_text(session.phase),
        session.task,
        session.planned_ms,
        session.actual_ms,
        session.started_at_ms,
        session.ended_at_ms,
        session.completed,
        session.tz_offset_min,
        session.updated_at_ms,
        session.deleted,
        session.device_id,
    ])?;
    Ok(())
}

fn write_goal(conn: &Connection, goal: &Goal) -> rusqlite::Result<()> {
    conn.prepare_cached(UPSERT_GOAL)?
        .execute(params![goal.date, goal.target, goal.updated_at_ms])?;
    Ok(())
}

impl Store for SqliteStore {
    fn kv_get(&self, key: &str) -> StoreResult<Option<String>> {
        self.conn
            .prepare_cached("SELECT value FROM kv WHERE key = ?1")
            .and_then(|mut statement| statement.query_row(params![key], |row| row.get(0)).optional())
            .map_err(db_error)
    }

    fn kv_set(&mut self, key: &str, value: &str) -> StoreResult<()> {
        self.kv_put(key, value)
    }

    fn upsert_session(&mut self, session: &Session) -> StoreResult<()> {
        write_session(&self.conn, session).map_err(db_error)
    }

    fn get_session(&self, id: &str) -> StoreResult<Option<Session>> {
        self.conn
            .prepare_cached(&format!("SELECT {SESSION_COLUMNS} FROM sessions WHERE id = ?1"))
            .and_then(|mut statement| statement.query_row(params![id], session_from_row).optional())
            .map_err(db_error)
    }

    fn sessions_between(&self, from_ms: i64, to_ms: i64, include_deleted: bool) -> StoreResult<Vec<Session>> {
        // `id` is compared byte by byte (SQLite's default BINARY collation), which is the
        // same order as Rust's `String`.
        let sql = format!(
            "SELECT {SESSION_COLUMNS} FROM sessions \
             WHERE started_at_ms >= ?1 AND started_at_ms < ?2 AND (?3 OR deleted = 0) \
             ORDER BY started_at_ms, id"
        );
        self.conn
            .prepare_cached(&sql)
            .and_then(|mut statement| {
                statement
                    .query_map(params![from_ms, to_ms, include_deleted], session_from_row)?
                    .collect()
            })
            .map_err(db_error)
    }

    fn upsert_goal(&mut self, goal: &Goal) -> StoreResult<()> {
        write_goal(&self.conn, goal).map_err(db_error)
    }

    fn get_goal(&self, date: &str) -> StoreResult<Option<Goal>> {
        self.conn
            .prepare_cached("SELECT date, target, updated_at_ms FROM goals WHERE date = ?1")
            .and_then(|mut statement| statement.query_row(params![date], goal_from_row).optional())
            .map_err(db_error)
    }

    fn all_goals(&self) -> StoreResult<Vec<Goal>> {
        self.conn
            .prepare_cached("SELECT date, target, updated_at_ms FROM goals ORDER BY date")
            .and_then(|mut statement| statement.query_map([], goal_from_row)?.collect())
            .map_err(db_error)
    }

    fn apply_batch(&mut self, sessions: &[Session], goals: &[Goal]) -> StoreResult<()> {
        // Dropping the transaction without a commit rolls everything back.
        let tx = self.conn.transaction().map_err(db_error)?;
        for session in sessions {
            write_session(&tx, session).map_err(db_error)?;
        }
        for goal in goals {
            write_goal(&tx, goal).map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }

    fn clear_history(&mut self) -> StoreResult<()> {
        let tx = self.conn.transaction().map_err(db_error)?;
        tx.execute("DELETE FROM sessions", []).map_err(db_error)?;
        tx.execute("DELETE FROM goals", []).map_err(db_error)?;
        tx.commit().map_err(db_error)
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use tempfile::TempDir;

    use super::*;

    fn session(id: &str, started_at_ms: i64) -> Session {
        Session {
            id: id.to_string(),
            phase: Phase::Focus,
            task: "scrivere il capitolo 3".to_string(),
            planned_ms: 1_500_000,
            actual_ms: 1_500_000,
            started_at_ms,
            ended_at_ms: started_at_ms + 1_500_000,
            completed: true,
            tz_offset_min: 60,
            updated_at_ms: started_at_ms + 1_500_000,
            deleted: false,
            device_id: "device-a".to_string(),
        }
    }

    fn user_version(path: &Path) -> i64 {
        let conn = Connection::open(path).unwrap();
        conn.query_row("PRAGMA user_version", [], |row| row.get(0)).unwrap()
    }

    #[test]
    fn sqlite_store_honours_the_store_contract() {
        // Every call gets a new file; the directories live until the suite is over.
        let dirs = RefCell::new(Vec::new());
        pk_core::store::contract_tests::run(|| {
            let dir = TempDir::new().unwrap();
            let store = SqliteStore::open(&dir.path().join(DB_FILE_NAME)).unwrap();
            dirs.borrow_mut().push(dir);
            store
        });
        assert!(dirs.borrow().len() >= 10, "the suite asks for a fresh store per check");
    }

    #[test]
    fn data_persists_after_reopen() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join(DB_FILE_NAME);
        let mut dead = session("dead", 2_000);
        dead.deleted = true;
        let goal = Goal { date: "2026-12-09".to_string(), target: Some(8), updated_at_ms: 5 };
        let cleared = Goal { date: "2026-12-10".to_string(), target: None, updated_at_ms: 6 };
        {
            let mut store = SqliteStore::open(&path).unwrap();
            store.kv_set("settings", "{\"focus_min\":50}").unwrap();
            store.kv_put("mini_pos", "{\"x\":-10,\"y\":20}").unwrap();
            store.upsert_session(&session("live", 1_000)).unwrap();
            store.upsert_session(&dead).unwrap();
            store.upsert_goal(&goal).unwrap();
            store.upsert_goal(&cleared).unwrap();
        }

        let store = SqliteStore::open(&path).unwrap();
        assert_eq!(store.kv_get("settings").unwrap().as_deref(), Some("{\"focus_min\":50}"));
        assert_eq!(store.kv_get("mini_pos").unwrap().as_deref(), Some("{\"x\":-10,\"y\":20}"));
        assert_eq!(store.all_sessions(true).unwrap(), vec![session("live", 1_000), dead]);
        assert_eq!(store.all_sessions(false).unwrap(), vec![session("live", 1_000)]);
        assert_eq!(store.all_goals().unwrap(), vec![goal, cleared]);
    }

    #[test]
    fn schema_is_versioned_indexed_and_in_wal_mode() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join(DB_FILE_NAME);
        let store = SqliteStore::open(&path).unwrap();

        let version: i64 = store.conn.query_row("PRAGMA user_version", [], |row| row.get(0)).unwrap();
        assert_eq!(version, MIGRATIONS.len() as i64);
        let journal: String = store.conn.query_row("PRAGMA journal_mode", [], |row| row.get(0)).unwrap();
        assert_eq!(journal.to_lowercase(), "wal");

        // The range query of the history must use the index on the start time.
        let plan: Vec<String> = store
            .conn
            .prepare(
                "EXPLAIN QUERY PLAN SELECT id FROM sessions \
                 WHERE started_at_ms >= 0 AND started_at_ms < 10 ORDER BY started_at_ms, id",
            )
            .unwrap()
            .query_map([], |row| row.get(3))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert!(plan.iter().any(|step| step.contains("sessions_started_at")), "query plan: {plan:?}");
        assert!(!plan.iter().any(|step| step.contains("TEMP B-TREE")), "no separate sort: {plan:?}");
    }

    #[test]
    fn reopening_does_not_run_migrations_again() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join(DB_FILE_NAME);
        SqliteStore::open(&path).unwrap().upsert_session(&session("a", 1)).unwrap();
        // Would fail with "table sessions already exists" if the schema were created twice.
        let store = SqliteStore::open(&path).unwrap();
        assert_eq!(store.all_sessions(true).unwrap().len(), 1);
        assert_eq!(user_version(&path), MIGRATIONS.len() as i64);
    }

    #[test]
    fn a_database_from_a_newer_version_is_refused_untouched() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join(DB_FILE_NAME);
        SqliteStore::open(&path).unwrap().upsert_session(&session("a", 1)).unwrap();
        let newer = MIGRATIONS.len() as i64 + 1;
        Connection::open(&path)
            .unwrap()
            .pragma_update(None, "user_version", newer)
            .unwrap();

        let error = SqliteStore::open(&path).err().expect("a newer schema must be refused");
        assert_eq!(error.0, msg::DB_NEWER_VERSION);
        assert_eq!(user_version(&path), newer, "the file is left as it was");
        let conn = Connection::open(&path).unwrap();
        let rows: i64 = conn.query_row("SELECT COUNT(*) FROM sessions", [], |row| row.get(0)).unwrap();
        assert_eq!(rows, 1);
    }

    #[test]
    fn a_file_that_is_not_a_database_is_an_error_not_a_panic() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join(DB_FILE_NAME);
        std::fs::write(&path, "questo non è un database SQLite, è solo testo. ".repeat(40)).unwrap();
        assert!(SqliteStore::open(&path).is_err());
        assert!(std::fs::read_to_string(&path).unwrap().starts_with("questo non è"), "the file is not overwritten");
    }

    #[test]
    fn a_failed_batch_writes_nothing() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join(DB_FILE_NAME);
        let mut store = SqliteStore::open(&path).unwrap();
        store.upsert_session(&session("kept", 1)).unwrap();
        // Make the goal half of the batch fail after the session half has been written.
        store
            .conn
            .execute_batch(
                "CREATE TRIGGER refuse_goals BEFORE INSERT ON goals \
                 BEGIN SELECT RAISE(ABORT, 'goal refused'); END;",
            )
            .unwrap();

        let mut changed = session("kept", 1);
        changed.task = "cambiato".to_string();
        let goal = Goal { date: "2026-12-09".to_string(), target: Some(4), updated_at_ms: 1 };
        let result = store.apply_batch(&[session("new", 2), changed], &[goal]);

        assert!(result.is_err());
        assert_eq!(store.all_sessions(true).unwrap(), vec![session("kept", 1)], "all or nothing");
        assert!(store.all_goals().unwrap().is_empty());
    }

    #[test]
    fn an_unknown_phase_in_the_file_is_reported() {
        let dir = TempDir::new().unwrap();
        let mut store = SqliteStore::open(&dir.path().join(DB_FILE_NAME)).unwrap();
        store.upsert_session(&session("a", 1)).unwrap();
        store.conn.execute("UPDATE sessions SET phase = 'nap'", []).unwrap();
        let error = store.get_session("a").expect_err("an unknown phase is an error");
        assert!(error.0.contains(msg::DB_UNKNOWN_PHASE), "{error}");
    }
}
