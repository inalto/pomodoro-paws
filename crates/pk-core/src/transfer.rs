//! Export files and the merge that imports them. Pure: reads lists, returns the writes.
//!
//! Merge rules (the same a future sync would use):
//! - sessions are matched by `id`; the copy with the newer `updated_at_ms` wins, a tie
//!   leaves the local copy alone;
//! - a newer imported tombstone deletes the local session;
//! - an imported live session with an unknown id but the same phase and start time as a
//!   live local session is the same pomodoro exported twice: it is ignored;
//! - an imported tombstone for an unknown id is stored (so the deletion keeps travelling)
//!   but counted nowhere;
//! - goals are matched by date with the same newer-wins rule.
//!
//! A file is either accepted whole or rejected whole: any invalid row rejects it.

use std::collections::{BTreeMap, HashMap};

use serde_json::Value;

use crate::messages as msg;
use crate::model::{
    ExportFile, Goal, ImportReport, Phase, Session, Settings, EXPORT_FORMAT, EXPORT_VERSION, MAX_GOAL,
};
use crate::time::{parse_day_key, MAX_TZ_OFFSET_MIN};
use crate::timer::normalize_task;

/// How many row errors are spelled out before the rest are only counted.
const MAX_LISTED_ERRORS: usize = 8;

/// Clamps a goal target the way `SetGoal` does: `None` stays cleared, numbers go to 1..=MAX_GOAL.
pub fn clamp_goal_target(target: Option<u32>) -> Option<u32> {
    target.map(|t| t.clamp(1, MAX_GOAL))
}

pub fn build_export(
    now_ms: i64,
    device_id: &str,
    sessions: Vec<Session>,
    goals: Vec<Goal>,
    settings: Option<Settings>,
    prefs: Option<Value>,
) -> ExportFile {
    ExportFile {
        format: EXPORT_FORMAT.to_string(),
        version: EXPORT_VERSION,
        exported_at_ms: now_ms,
        device_id: device_id.to_string(),
        sessions,
        goals,
        settings,
        prefs: prefs.filter(|p| !p.is_null()),
    }
}

/// Parses and validates the text of an export file. `Err` = the reasons it is rejected.
pub fn parse(text: &str) -> Result<ExportFile, Vec<String>> {
    let reject = |message: &str| Err(vec![message.to_string()]);

    let Ok(value) = serde_json::from_str::<Value>(text) else {
        return reject(msg::IMPORT_NOT_JSON);
    };
    // Identify the file before judging its shape, so a foreign or newer file gets the
    // message that actually helps instead of a generic "malformed".
    if value.get("format").and_then(Value::as_str) != Some(EXPORT_FORMAT) {
        return reject(msg::IMPORT_FOREIGN);
    }
    match value.get("version").and_then(Value::as_u64) {
        Some(version) if version > u64::from(EXPORT_VERSION) => {
            return reject(msg::IMPORT_NEWER_VERSION);
        }
        Some(_) => {}
        None => return reject(msg::IMPORT_MALFORMED),
    }
    let file: ExportFile = match serde_json::from_value(value) {
        Ok(file) => file,
        Err(error) => return Err(vec![format!("{}: {error}", msg::IMPORT_MALFORMED)]),
    };

    let mut problems: Vec<String> = Vec::new();
    for (index, session) in file.sessions.iter().enumerate() {
        if let Some(problem) = session_problem(session) {
            problems.push(format!("{} {}: {problem}", msg::IMPORT_SESSION, index + 1));
        }
    }
    for (index, goal) in file.goals.iter().enumerate() {
        if parse_day_key(&goal.date).is_none() {
            problems.push(format!("{} {}: {}", msg::IMPORT_GOAL, index + 1, msg::IMPORT_BAD_DATE));
        }
    }
    if problems.is_empty() {
        return Ok(file);
    }
    if problems.len() > MAX_LISTED_ERRORS {
        let hidden = problems.len() - MAX_LISTED_ERRORS;
        problems.truncate(MAX_LISTED_ERRORS);
        problems.push(format!("… {hidden} {}", msg::IMPORT_MORE_ERRORS));
    }
    Err(problems)
}

fn session_problem(session: &Session) -> Option<&'static str> {
    if session.id.trim().is_empty() {
        Some(msg::IMPORT_EMPTY_ID)
    } else if session.planned_ms < 0 || session.actual_ms < 0 {
        Some(msg::IMPORT_NEGATIVE_DURATION)
    } else if session.ended_at_ms < session.started_at_ms {
        Some(msg::IMPORT_ENDS_BEFORE_START)
    } else if session.tz_offset_min.unsigned_abs() > MAX_TZ_OFFSET_MIN.unsigned_abs() {
        Some(msg::IMPORT_BAD_OFFSET)
    } else {
        None
    }
}

/// What importing a file would do: the counts, and the rows to write.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct MergePlan {
    /// Counts only; `dry_run`, `settings_applied` and `errors` are left for the caller.
    pub report: ImportReport,
    /// Sessions to upsert (each id at most once).
    pub sessions: Vec<Session>,
    /// Goals to upsert (each date at most once).
    pub goals: Vec<Goal>,
}

/// Plans the merge of a validated `file` into the local data.
/// `local_sessions` must include tombstones.
pub fn plan(file: &ExportFile, local_sessions: &[Session], local_goals: &[Goal]) -> MergePlan {
    let mut report = ImportReport::default();

    // The state the store would have after each row, so that a file with repeated ids or
    // repeated pomodoros is judged row by row exactly like two files in a row would be.
    let mut current: HashMap<&str, &Session> =
        local_sessions.iter().map(|s| (s.id.as_str(), s)).collect();
    let mut live_starts: HashMap<(Phase, i64), u32> = HashMap::new();
    for session in local_sessions.iter().filter(|s| !s.deleted) {
        *live_starts.entry((session.phase, session.started_at_ms)).or_default() += 1;
    }
    let mut session_writes: BTreeMap<&str, &Session> = BTreeMap::new();

    for imported in &file.sessions {
        report.sessions_total += 1;
        let key = (imported.phase, imported.started_at_ms);
        match current.get(imported.id.as_str()).copied() {
            Some(local) => {
                if imported.updated_at_ms <= local.updated_at_ms {
                    report.sessions_unchanged += 1;
                    continue;
                }
                if imported.deleted && !local.deleted {
                    report.sessions_deleted += 1;
                } else {
                    report.sessions_updated += 1;
                }
                if !local.deleted {
                    let local_key = (local.phase, local.started_at_ms);
                    if let Some(count) = live_starts.get_mut(&local_key) {
                        *count = count.saturating_sub(1);
                    }
                }
            }
            None => {
                if !imported.deleted {
                    if live_starts.get(&key).is_some_and(|count| *count > 0) {
                        report.sessions_duplicate += 1;
                        continue;
                    }
                    report.sessions_added += 1;
                }
            }
        }
        if !imported.deleted {
            *live_starts.entry(key).or_default() += 1;
        }
        current.insert(imported.id.as_str(), imported);
        session_writes.insert(imported.id.as_str(), imported);
    }

    let mut current_goals: HashMap<&str, &Goal> =
        local_goals.iter().map(|g| (g.date.as_str(), g)).collect();
    let mut goal_writes: BTreeMap<&str, &Goal> = BTreeMap::new();
    for imported in &file.goals {
        match current_goals.get(imported.date.as_str()).copied() {
            Some(local) if imported.updated_at_ms <= local.updated_at_ms => {
                report.goals_unchanged += 1;
                continue;
            }
            Some(_) => report.goals_updated += 1,
            None => report.goals_added += 1,
        }
        current_goals.insert(imported.date.as_str(), imported);
        goal_writes.insert(imported.date.as_str(), imported);
    }

    MergePlan {
        report,
        sessions: session_writes
            .into_values()
            .map(|session| Session { task: normalize_task(&session.task), ..session.clone() })
            .collect(),
        goals: goal_writes
            .into_values()
            .map(|goal| Goal { target: clamp_goal_target(goal.target), ..goal.clone() })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(id: &str, started_at_ms: i64, updated_at_ms: i64) -> Session {
        Session {
            id: id.to_string(),
            phase: Phase::Focus,
            task: String::new(),
            planned_ms: 1_500_000,
            actual_ms: 1_500_000,
            started_at_ms,
            ended_at_ms: started_at_ms + 1_500_000,
            completed: true,
            tz_offset_min: 60,
            updated_at_ms,
            deleted: false,
            device_id: "other".to_string(),
        }
    }

    fn tombstone(id: &str, started_at_ms: i64, updated_at_ms: i64) -> Session {
        Session { deleted: true, ..session(id, started_at_ms, updated_at_ms) }
    }

    fn goal(date: &str, target: Option<u32>, updated_at_ms: i64) -> Goal {
        Goal { date: date.to_string(), target, updated_at_ms }
    }

    fn file(sessions: Vec<Session>, goals: Vec<Goal>) -> ExportFile {
        build_export(1, "other", sessions, goals, None, None)
    }

    fn text(file: &ExportFile) -> String {
        serde_json::to_string(file).unwrap()
    }

    fn ids(sessions: &[Session]) -> Vec<&str> {
        sessions.iter().map(|s| s.id.as_str()).collect()
    }

    #[test]
    fn parse_accepts_its_own_export() {
        let mut exported = file(
            vec![session("a", 10, 20), tombstone("b", 30, 40)],
            vec![goal("2026-12-09", Some(8), 5), goal("2026-12-10", None, 6)],
        );
        assert_eq!(parse(&text(&exported)), Ok(exported.clone()));
        let json = text(&exported);
        assert!(!json.contains("settings") && !json.contains("prefs"), "absent options are omitted");

        exported.settings = Some(Settings::default());
        exported.prefs = Some(serde_json::json!({ "theme": "dark" }));
        assert_eq!(parse(&text(&exported)), Ok(exported));

        // A file from an older writer without optional parts still loads.
        let minimal = r#"{"format":"pomodoro-kitty","version":1,"exported_at_ms":0,"device_id":"x","sessions":[],"goals":[]}"#;
        assert!(parse(minimal).is_ok());
    }

    #[test]
    fn parse_rejects_what_is_not_an_export() {
        for bad in ["", "   ", "ciao", "{", "[1,2", "\u{0}", "{\"format\":"] {
            assert_eq!(parse(bad), Err(vec![msg::IMPORT_NOT_JSON.to_string()]), "{bad:?}");
        }
        for foreign in [
            "null",
            "42",
            "\"pomodoro-kitty\"",
            "[]",
            "{}",
            r#"{"format":"other-app","version":1,"sessions":[],"goals":[]}"#,
            r#"{"format":1,"version":1}"#,
            r#"{"version":1,"exported_at_ms":0,"device_id":"x","sessions":[],"goals":[]}"#,
        ] {
            assert_eq!(parse(foreign), Err(vec![msg::IMPORT_FOREIGN.to_string()]), "{foreign}");
        }
        let newer = r#"{"format":"pomodoro-kitty","version":2,"exported_at_ms":0,"device_id":"x","sessions":[],"goals":[],"something_new":true}"#;
        assert_eq!(parse(newer), Err(vec![msg::IMPORT_NEWER_VERSION.to_string()]));
        // A newer version is reported as such even when its shape is unknown to us.
        let newer_other_shape = r#"{"format":"pomodoro-kitty","version":99,"data":{}}"#;
        assert_eq!(parse(newer_other_shape), Err(vec![msg::IMPORT_NEWER_VERSION.to_string()]));

        for malformed in [
            r#"{"format":"pomodoro-kitty"}"#,
            r#"{"format":"pomodoro-kitty","version":"1","exported_at_ms":0,"device_id":"x","sessions":[],"goals":[]}"#,
            r#"{"format":"pomodoro-kitty","version":-1,"exported_at_ms":0,"device_id":"x","sessions":[],"goals":[]}"#,
            r#"{"format":"pomodoro-kitty","version":1,"exported_at_ms":0,"device_id":"x","goals":[]}"#,
            r#"{"format":"pomodoro-kitty","version":1,"exported_at_ms":0,"device_id":"x","sessions":{},"goals":[]}"#,
            r#"{"format":"pomodoro-kitty","version":1,"exported_at_ms":0,"device_id":"x","sessions":[{"id":"a"}],"goals":[]}"#,
            r#"{"format":"pomodoro-kitty","version":1,"exported_at_ms":0,"device_id":"x","sessions":[],"goals":[{"date":"2026-12-09","target":-3,"updated_at_ms":1}]}"#,
            r#"{"format":"pomodoro-kitty","version":1,"exported_at_ms":0,"device_id":"x","sessions":[],"goals":[],"settings":{"focus_min":"tanto"}}"#,
        ] {
            let errors = parse(malformed).expect_err(malformed);
            assert_eq!(errors.len(), 1);
            assert!(errors[0].starts_with(msg::IMPORT_MALFORMED), "{malformed} -> {errors:?}");
        }
    }

    #[test]
    fn parse_rejects_invalid_rows_and_names_them() {
        let valid = session("ok", 10, 20);
        let cases: Vec<(Session, &str)> = vec![
            (Session { id: String::new(), ..valid.clone() }, msg::IMPORT_EMPTY_ID),
            (Session { id: "  ".into(), ..valid.clone() }, msg::IMPORT_EMPTY_ID),
            (Session { planned_ms: -1, ..valid.clone() }, msg::IMPORT_NEGATIVE_DURATION),
            (Session { actual_ms: -1, ..valid.clone() }, msg::IMPORT_NEGATIVE_DURATION),
            (Session { ended_at_ms: 9, ..valid.clone() }, msg::IMPORT_ENDS_BEFORE_START),
            (Session { tz_offset_min: 1_441, ..valid.clone() }, msg::IMPORT_BAD_OFFSET),
            (Session { tz_offset_min: i32::MIN, ..valid.clone() }, msg::IMPORT_BAD_OFFSET),
        ];
        for (bad, reason) in cases {
            let errors = parse(&text(&file(vec![valid.clone(), bad], vec![]))).unwrap_err();
            assert_eq!(errors, vec![format!("{} 2: {reason}", msg::IMPORT_SESSION)]);
        }
        // Zero-length and zero-duration rows are odd but not invalid.
        let zero = Session { planned_ms: 0, actual_ms: 0, ended_at_ms: 10, ..valid.clone() };
        assert!(parse(&text(&file(vec![zero], vec![]))).is_ok());

        for date in ["", "2026-13-01", "2026-02-30", "9 dicembre", "2026-12-9"] {
            let errors = parse(&text(&file(vec![], vec![goal("2026-12-09", Some(1), 1), goal(date, Some(1), 1)]))).unwrap_err();
            assert_eq!(errors, vec![format!("{} 2: {}", msg::IMPORT_GOAL, msg::IMPORT_BAD_DATE)]);
        }

        // Many bad rows: a bounded list, with the rest counted.
        let many: Vec<Session> = (0..50).map(|i| Session { id: String::new(), ..session("x", i, i) }).collect();
        let errors = parse(&text(&file(many, vec![]))).unwrap_err();
        assert_eq!(errors.len(), MAX_LISTED_ERRORS + 1);
        assert!(errors.last().unwrap().contains("42"));
    }

    #[test]
    fn new_sessions_and_goals_are_added() {
        let incoming = file(
            vec![session("b", 200, 1), session("a", 100, 1)],
            vec![goal("2026-12-09", Some(8), 1)],
        );
        let planned = plan(&incoming, &[], &[]);
        assert_eq!(planned.report.sessions_total, 2);
        assert_eq!(planned.report.sessions_added, 2);
        assert_eq!(planned.report.goals_added, 1);
        assert_eq!(ids(&planned.sessions), ["a", "b"]);
        assert_eq!(planned.goals, incoming.goals);
    }

    #[test]
    fn newer_wins_ties_keep_local() {
        let local = vec![session("same", 100, 50), session("older", 200, 50), session("newer", 300, 50)];
        let mut renamed = session("newer", 300, 51);
        renamed.task = "rinominata".into();
        let mut ignored = session("older", 200, 49);
        ignored.task = "vecchia".into();
        let mut tie = session("same", 100, 50);
        tie.task = "pari".into();

        let planned = plan(&file(vec![tie, ignored, renamed.clone()], vec![]), &local, &[]);
        assert_eq!(planned.report.sessions_total, 3);
        assert_eq!(planned.report.sessions_updated, 1);
        assert_eq!(planned.report.sessions_unchanged, 2);
        assert_eq!(planned.report.sessions_added, 0);
        assert_eq!(planned.sessions, vec![renamed]);
    }

    #[test]
    fn tombstones_delete_only_when_newer() {
        let local = vec![session("kill", 100, 50), session("keep", 200, 50), tombstone("gone", 300, 50)];
        let incoming = file(
            vec![
                tombstone("kill", 100, 60),
                tombstone("keep", 200, 40),
                tombstone("gone", 300, 60),
                tombstone("never-seen", 400, 60),
            ],
            vec![],
        );
        let planned = plan(&incoming, &local, &[]);
        assert_eq!(planned.report.sessions_total, 4);
        assert_eq!(planned.report.sessions_deleted, 1, "only a live local session can be deleted");
        assert_eq!(planned.report.sessions_unchanged, 1);
        assert_eq!(planned.report.sessions_updated, 1, "a newer tombstone over a tombstone is an update");
        assert_eq!(planned.report.sessions_added, 0, "unknown tombstones are stored but not counted");
        assert_eq!(ids(&planned.sessions), ["gone", "kill", "never-seen"]);
        assert!(planned.sessions.iter().all(|s| s.deleted));
    }

    #[test]
    fn duplicates_need_same_phase_and_start_on_a_live_local_session() {
        let local = vec![session("local", 100, 50), tombstone("local-deleted", 500, 50)];
        let mut other_phase = session("break", 100, 1);
        other_phase.phase = Phase::ShortBreak;
        let incoming = file(
            vec![
                session("dup", 100, 999),          // same phase + start as "local"
                other_phase,                       // same start, other phase: new
                session("near", 101, 1),           // 1 ms later: new
                session("revived", 500, 1),        // matches only a tombstone: new
                tombstone("dead-dup", 100, 1),     // tombstones are never duplicates
            ],
            vec![],
        );
        let planned = plan(&incoming, &local, &[]);
        assert_eq!(planned.report.sessions_duplicate, 1);
        assert_eq!(planned.report.sessions_added, 3);
        assert_eq!(ids(&planned.sessions), ["break", "dead-dup", "near", "revived"]);
    }

    #[test]
    fn rows_inside_one_file_are_judged_in_order() {
        // The same pomodoro twice under two ids, and one id twice with different versions.
        let mut second_version = session("twice", 300, 9);
        second_version.task = "ultima".into();
        let incoming = file(
            vec![
                session("first", 100, 1),
                session("copy-of-first", 100, 1),
                session("twice", 300, 5),
                second_version.clone(),
                session("twice", 300, 7),
            ],
            vec![],
        );
        let planned = plan(&incoming, &[], &[]);
        assert_eq!(planned.report.sessions_total, 5);
        assert_eq!(planned.report.sessions_added, 2);
        assert_eq!(planned.report.sessions_duplicate, 1);
        assert_eq!(planned.report.sessions_updated, 1);
        assert_eq!(planned.report.sessions_unchanged, 1);
        assert_eq!(planned.sessions, vec![session("first", 100, 1), second_version]);

        // Deleting a local session frees its slot for a different id at the same start.
        let local = vec![session("old", 100, 1)];
        let incoming = file(vec![tombstone("old", 100, 2), session("replacement", 100, 3)], vec![]);
        let planned = plan(&incoming, &local, &[]);
        assert_eq!((planned.report.sessions_deleted, planned.report.sessions_added), (1, 1));
        assert_eq!(planned.report.sessions_duplicate, 0);
    }

    #[test]
    fn goals_merge_by_date_newer_wins() {
        let local = vec![goal("2026-12-08", Some(4), 50), goal("2026-12-09", Some(6), 50), goal("2026-12-10", Some(2), 50)];
        let incoming = file(
            vec![],
            vec![
                goal("2026-12-08", Some(9), 50),   // tie: local stays
                goal("2026-12-09", None, 60),      // newer: cleared
                goal("2026-12-10", Some(7), 40),   // older: ignored
                goal("2026-12-11", Some(500), 1),  // new, clamped
                goal("2026-12-12", Some(0), 1),    // new, clamped up
            ],
        );
        let planned = plan(&incoming, &[], &local);
        assert_eq!(planned.report.goals_unchanged, 2);
        assert_eq!(planned.report.goals_updated, 1);
        assert_eq!(planned.report.goals_added, 2);
        assert_eq!(
            planned.goals,
            vec![goal("2026-12-09", None, 60), goal("2026-12-11", Some(MAX_GOAL), 1), goal("2026-12-12", Some(1), 1)]
        );
        assert!(planned.sessions.is_empty());
    }

    #[test]
    fn imported_tasks_are_normalized() {
        let mut messy = session("a", 100, 1);
        messy.task = format!("  <script>alert(1)</script>\n{}  ", "x".repeat(400));
        let planned = plan(&file(vec![messy], vec![]), &[], &[]);
        let task = &planned.sessions[0].task;
        assert!(task.starts_with("<script>alert(1)</script> x"));
        assert_eq!(task.chars().count(), crate::model::MAX_TASK_CHARS);
    }

    #[test]
    fn merging_the_same_file_twice_changes_nothing_the_second_time() {
        let local = vec![session("l1", 100, 5), tombstone("l2", 200, 5)];
        let incoming = file(
            vec![session("l1", 100, 9), session("n1", 300, 1), tombstone("n2", 400, 1), tombstone("l2", 200, 9)],
            vec![goal("2026-12-09", Some(3), 1)],
        );
        let first = plan(&incoming, &local, &[]);
        // Apply the writes to the local copy, the way a store would.
        let mut merged: BTreeMap<String, Session> = local.into_iter().map(|s| (s.id.clone(), s)).collect();
        for s in &first.sessions {
            merged.insert(s.id.clone(), s.clone());
        }
        let merged: Vec<Session> = merged.into_values().collect();
        let second = plan(&incoming, &merged, &first.goals);
        assert!(second.sessions.is_empty() && second.goals.is_empty());
        assert_eq!(second.report.sessions_unchanged, 4);
        assert_eq!(second.report.goals_unchanged, 1);
        assert_eq!(second.report.sessions_added + second.report.sessions_updated + second.report.sessions_deleted, 0);
    }
}
