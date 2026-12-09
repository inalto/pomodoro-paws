//! Statistics, computed from a plain list of sessions.
//!
//! Rules shared by everything here:
//! - a session belongs to the *local* day on which it **started**, using the offset stored
//!   in the session itself (so a session that crosses midnight, or was recorded in another
//!   time zone, stays on its day);
//! - a *pomodoro* is a non-deleted focus session whose countdown reached zero;
//! - focus time is the time actually spent in **every** non-deleted focus session,
//!   interrupted ones included;
//! - breaks are never counted.

use std::collections::{BTreeMap, BTreeSet};

use crate::model::{
    BestDay, DayCell, DayDetail, PeriodStats, Phase, Session, Stats, TaskTotal, TodaySummary,
};
use crate::time::{day_key, local_day, local_hour, parse_day_key, week_start, weekday};

pub const HEATMAP_WEEKS: i64 = 53;
pub const HEATMAP_CELLS: usize = 53 * 7;
pub const RECENT_DAYS: i64 = 30;
pub const TOP_TASKS: usize = 10;

/// Local day number on which the session started.
pub fn session_day(session: &Session) -> i64 {
    local_day(session.started_at_ms, session.tz_offset_min)
}

fn is_focus(session: &Session) -> bool {
    !session.deleted && session.phase == Phase::Focus
}

fn is_pomodoro(session: &Session) -> bool {
    is_focus(session) && session.completed
}

/// Heatmap intensity: 0 = nothing, 1 = 1–2, 2 = 3–4, 3 = 5–7, 4 = 8 or more pomodoros.
pub fn level_for(pomodoros: u32) -> u8 {
    match pomodoros {
        0 => 0,
        1..=2 => 1,
        3..=4 => 2,
        5..=7 => 3,
        _ => 4,
    }
}

fn add(period: &mut PeriodStats, session: &Session) {
    if session.completed {
        period.pomodoros += 1;
    }
    period.focus_ms = period.focus_ms.saturating_add(session.actual_ms.max(0));
}

fn cell(day: i64, today: i64, days: &BTreeMap<i64, PeriodStats>) -> DayCell {
    let totals = days.get(&day).cloned().unwrap_or_default();
    DayCell {
        date: day_key(day),
        pomodoros: totals.pomodoros,
        focus_ms: totals.focus_ms,
        level: level_for(totals.pomodoros),
        future: day > today,
    }
}

/// What makes two task texts the same task: letter case does not ("Tesi" typed on a phone
/// and "tesi" typed on a keyboard are one task).
fn task_key(task: &str) -> String {
    task.to_lowercase()
}

/// Focus time per task, largest first (then most pomodoros, then by name).
///
/// Tasks are grouped ignoring letter case; each group is named with the spelling of its
/// most recent session.
pub fn task_totals<'a>(sessions: impl IntoIterator<Item = &'a Session>) -> Vec<TaskTotal> {
    struct Group<'a> {
        /// The session whose spelling names the group.
        latest: &'a Session,
        totals: PeriodStats,
    }
    let mut by_task: BTreeMap<String, Group<'a>> = BTreeMap::new();
    for session in sessions.into_iter().filter(|s| is_focus(s)) {
        let group = by_task
            .entry(task_key(&session.task))
            .or_insert_with(|| Group {
                latest: session,
                totals: PeriodStats::default(),
            });
        let newer = (session.started_at_ms, session.id.as_str())
            > (group.latest.started_at_ms, group.latest.id.as_str());
        if newer {
            group.latest = session;
        }
        add(&mut group.totals, session);
    }
    let mut totals: Vec<TaskTotal> = by_task
        .into_values()
        .map(|group| TaskTotal {
            task: group.latest.task.clone(),
            pomodoros: group.totals.pomodoros,
            focus_ms: group.totals.focus_ms,
        })
        .collect();
    // Stable sort over a name-ordered list: equal totals stay in name order.
    totals.sort_by(|a, b| {
        b.focus_ms
            .cmp(&a.focus_ms)
            .then(b.pomodoros.cmp(&a.pomodoros))
    });
    totals
}

/// Pomodoros and focus time of the sessions that started on local day `day`.
pub fn day_totals(day: i64, sessions: &[Session]) -> PeriodStats {
    let mut totals = PeriodStats::default();
    for session in sessions
        .iter()
        .filter(|s| is_focus(s) && session_day(s) == day)
    {
        add(&mut totals, session);
    }
    totals
}

pub fn today_summary(day: i64, goal: Option<u32>, sessions: &[Session]) -> TodaySummary {
    let totals = day_totals(day, sessions);
    TodaySummary {
        date: day_key(day),
        goal,
        pomodoros: totals.pomodoros,
        focus_ms: totals.focus_ms,
    }
}

/// Everything about one local day. `sessions` may contain other days and tombstones: they
/// are filtered out here.
pub fn day_detail(day: i64, goal: Option<u32>, sessions: Vec<Session>) -> DayDetail {
    let mut sessions: Vec<Session> = sessions
        .into_iter()
        .filter(|s| !s.deleted && session_day(s) == day)
        .collect();
    sessions.sort_by(|a, b| {
        a.started_at_ms
            .cmp(&b.started_at_ms)
            .then_with(|| a.id.cmp(&b.id))
    });
    let totals = day_totals(day, &sessions);
    let by_task = task_totals(&sessions);
    DayDetail {
        date: day_key(day),
        goal,
        pomodoros: totals.pomodoros,
        focus_ms: totals.focus_ms,
        sessions,
        by_task,
    }
}

/// Distinct non-empty tasks of focus sessions, most recently used first. Tasks that differ
/// only by letter case are one task, offered in its latest spelling.
pub fn recent_tasks(sessions: &[Session], limit: usize) -> Vec<String> {
    let mut focus: Vec<&Session> = sessions
        .iter()
        .filter(|s| is_focus(s) && !s.task.is_empty())
        .collect();
    focus.sort_by(|a, b| {
        b.started_at_ms
            .cmp(&a.started_at_ms)
            .then_with(|| b.id.cmp(&a.id))
    });
    let mut seen = BTreeSet::new();
    let mut tasks = Vec::new();
    for session in focus {
        if tasks.len() >= limit {
            break;
        }
        if seen.insert(task_key(&session.task)) {
            tasks.push(session.task.clone());
        }
    }
    tasks
}

/// The whole statistics page. "Today" is the local day of `now_ms` at `tz_offset_min`.
pub fn compute(sessions: &[Session], now_ms: i64, tz_offset_min: i32) -> Stats {
    let today = local_day(now_ms, tz_offset_min);
    let this_week = week_start(today);

    let mut days: BTreeMap<i64, PeriodStats> = BTreeMap::new();
    let mut all_time = PeriodStats::default();
    let mut week = PeriodStats::default();
    let mut by_hour = vec![0u32; 24];
    let mut by_weekday = vec![0u32; 7];
    let mut started = 0u32;

    for session in sessions.iter().filter(|s| is_focus(s)) {
        let day = session_day(session);
        started += 1;
        add(&mut all_time, session);
        add(days.entry(day).or_default(), session);
        if day >= this_week && day - this_week < 7 {
            add(&mut week, session);
        }
        if is_pomodoro(session) {
            by_hour[local_hour(session.started_at_ms, session.tz_offset_min) as usize % 24] += 1;
            by_weekday[weekday(day) as usize % 7] += 1;
        }
    }

    // Days that count for streaks, averages and records: at least one pomodoro.
    let active: Vec<(i64, u32)> = days
        .iter()
        .filter(|(_, totals)| totals.pomodoros > 0)
        .map(|(day, totals)| (*day, totals.pomodoros))
        .collect();
    let is_active = |day: i64| days.get(&day).is_some_and(|totals| totals.pomodoros > 0);

    // Today not done yet must not break a streak that reached yesterday.
    let mut current_streak = 0u32;
    let mut cursor = if is_active(today) {
        today
    } else {
        today.saturating_sub(1)
    };
    while is_active(cursor) {
        current_streak += 1;
        cursor -= 1;
    }

    let mut best_streak = 0u32;
    let mut run = 0u32;
    let mut previous: Option<i64> = None;
    for (day, _) in &active {
        run = if previous == Some(day - 1) {
            run + 1
        } else {
            1
        };
        best_streak = best_streak.max(run);
        previous = Some(*day);
    }

    // Ties go to the earliest day: the record belongs to whoever set it first.
    // Only a day with a real `YYYY-MM-DD` key can be shown as the record: a row far outside
    // the calendar (stored before imports checked their timestamps) must not put a date no
    // UI can parse in front of the user.
    let mut best_day: Option<BestDay> = None;
    for (day, pomodoros) in &active {
        let date = day_key(*day);
        if parse_day_key(&date) != Some(*day) {
            continue;
        }
        if best_day
            .as_ref()
            .is_none_or(|best| *pomodoros > best.pomodoros)
        {
            best_day = Some(BestDay {
                date,
                pomodoros: *pomodoros,
            });
        }
    }

    let active_days = active.len() as u32;
    let daily_avg = if active_days == 0 {
        0.0
    } else {
        f64::from(all_time.pomodoros) / f64::from(active_days)
    };
    let completion_rate = if started == 0 {
        0.0
    } else {
        f64::from(all_time.pomodoros) / f64::from(started)
    };

    let heatmap_start = this_week.saturating_sub((HEATMAP_WEEKS - 1) * 7);
    let heatmap = (0..HEATMAP_WEEKS * 7)
        .map(|i| cell(heatmap_start.saturating_add(i), today, &days))
        .collect();
    let last_30_days = (0..RECENT_DAYS)
        .map(|i| cell(today.saturating_sub(RECENT_DAYS - 1 - i), today, &days))
        .collect();

    let mut top_tasks = task_totals(sessions);
    top_tasks.truncate(TOP_TASKS);

    Stats {
        today: days.get(&today).cloned().unwrap_or_default(),
        week,
        all_time,
        current_streak,
        best_streak,
        heatmap,
        by_hour,
        by_weekday,
        top_tasks,
        last_30_days,
        daily_avg,
        best_day,
        completion_rate,
        active_days,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::time::{day_start_ms, parse_day_key, MS_PER_HOUR, MS_PER_MINUTE};

    const MIN: i64 = MS_PER_MINUTE;
    const HOUR: i64 = MS_PER_HOUR;

    /// UTC timestamp of local `date` at `hour:minute`, for `offset` minutes east of UTC.
    fn at(date: &str, hour: i64, minute: i64, offset: i32) -> i64 {
        day_start_ms(parse_day_key(date).unwrap(), offset) + hour * HOUR + minute * MIN
    }

    fn focus(id: &str, started_at_ms: i64, offset: i32) -> Session {
        Session {
            id: id.to_string(),
            phase: Phase::Focus,
            task: String::new(),
            planned_ms: 25 * MIN,
            actual_ms: 25 * MIN,
            started_at_ms,
            ended_at_ms: started_at_ms + 25 * MIN,
            completed: true,
            tz_offset_min: offset,
            updated_at_ms: started_at_ms + 25 * MIN,
            deleted: false,
            device_id: "d".to_string(),
        }
    }

    fn with_task(mut session: Session, task: &str) -> Session {
        session.task = task.to_string();
        session
    }

    fn incomplete(mut session: Session, actual_ms: i64) -> Session {
        session.completed = false;
        session.actual_ms = actual_ms;
        session.ended_at_ms = session.started_at_ms + actual_ms;
        session
    }

    fn of_phase(mut session: Session, phase: Phase) -> Session {
        session.phase = phase;
        session
    }

    fn deleted(mut session: Session) -> Session {
        session.deleted = true;
        session
    }

    /// One pomodoro at 10:00 UTC on each date.
    fn one_per_day(dates: &[&str]) -> Vec<Session> {
        dates.iter().map(|d| focus(d, at(d, 10, 0, 0), 0)).collect()
    }

    #[test]
    fn day_key_uses_local_offset() {
        // 23:30 UTC on the 9th is already the 10th in Rome (+60) …
        let rome = focus("a", at("2026-12-09", 23, 30, 0), 60);
        assert_eq!(day_key(session_day(&rome)), "2026-12-10");
        // … and 03:00 UTC on the 9th is still the 8th in New York (-300).
        let new_york = focus("b", at("2026-12-09", 3, 0, 0), -300);
        assert_eq!(day_key(session_day(&new_york)), "2026-12-08");

        // The session's own offset decides its day, not the offset of whoever is looking.
        let sessions = vec![rome, new_york];
        for viewer_offset in [-300, 0, 60] {
            let stats = compute(
                &sessions,
                at("2026-12-10", 12, 0, viewer_offset),
                viewer_offset,
            );
            let find = |date: &str| {
                stats
                    .heatmap
                    .iter()
                    .find(|c| c.date == date)
                    .unwrap()
                    .pomodoros
            };
            assert_eq!(find("2026-12-10"), 1);
            assert_eq!(find("2026-12-08"), 1);
            assert_eq!(find("2026-12-09"), 0);
            assert_eq!(stats.today.pomodoros, 1);
        }

        // "Today" itself follows the viewer's offset: 23:30 UTC is tomorrow in Rome.
        let late = at("2026-12-09", 23, 30, 0);
        assert_eq!(
            compute(&[], late, 60).last_30_days.last().unwrap().date,
            "2026-12-10"
        );
        assert_eq!(
            compute(&[], late, 0).last_30_days.last().unwrap().date,
            "2026-12-09"
        );
        assert_eq!(
            compute(&[], late, -300).last_30_days.last().unwrap().date,
            "2026-12-09"
        );

        // The hour of the day is local too.
        let stats = compute(&sessions, late, 0);
        assert_eq!(stats.by_hour[0], 1, "23:30 UTC is 00:30 in Rome");
        assert_eq!(stats.by_hour[22], 1, "03:00 UTC is 22:00 in New York");
        assert_eq!(stats.by_hour.iter().sum::<u32>(), 2);
    }

    #[test]
    fn streak_survives_midnight_session() {
        let offset = 120;
        // Mon 7: a morning session. Tue 8: one that starts at 23:50 and ends on Wed at 00:15.
        let sessions = vec![
            focus("mon", at("2026-12-07", 9, 0, offset), offset),
            focus("tue", at("2026-12-08", 23, 50, offset), offset),
        ];
        assert_eq!(
            day_key(local_day(sessions[1].ended_at_ms, offset)),
            "2026-12-09"
        );
        assert_eq!(
            day_key(session_day(&sessions[1])),
            "2026-12-08",
            "it counts where it started"
        );

        // Just after it ends (Wed 00:20, nothing done yet today): the streak still stands.
        let stats = compute(&sessions, at("2026-12-09", 0, 20, offset), offset);
        assert_eq!(stats.current_streak, 2);
        assert_eq!(stats.today.pomodoros, 0);

        // A session later on Wednesday extends it: no day was skipped.
        let mut more = sessions.clone();
        more.push(focus("wed", at("2026-12-09", 15, 0, offset), offset));
        let stats = compute(&more, at("2026-12-09", 18, 0, offset), offset);
        assert_eq!(stats.current_streak, 3);
        assert_eq!(stats.best_streak, 3);
        assert_eq!(stats.active_days, 3);

        // Seen in UTC all three would fall on different UTC days than the local ones
        // (23:50+02:00 is 21:50 UTC), yet the result is the same for a negative offset too.
        let west = -480;
        let sessions = vec![
            focus("a", at("2026-12-07", 9, 0, west), west),
            focus("b", at("2026-12-08", 23, 50, west), west),
            focus("c", at("2026-12-09", 0, 30, west), west),
        ];
        let stats = compute(&sessions, at("2026-12-09", 1, 0, west), west);
        assert_eq!(stats.current_streak, 3);
    }

    #[test]
    fn streak_counts_consecutive_days() {
        let now = at("2026-12-09", 20, 0, 0);
        assert_eq!(compute(&[], now, 0).current_streak, 0);
        assert_eq!(compute(&[], now, 0).best_streak, 0);

        // Five in a row long ago, a gap, then three ending today.
        let sessions = one_per_day(&[
            "2026-11-01",
            "2026-11-02",
            "2026-11-03",
            "2026-11-04",
            "2026-11-05",
            "2026-12-07",
            "2026-12-08",
            "2026-12-09",
        ]);
        let stats = compute(&sessions, now, 0);
        assert_eq!(stats.current_streak, 3);
        assert_eq!(stats.best_streak, 5);
        assert_eq!(stats.active_days, 8);

        // Today still empty: the streak that reached yesterday is kept …
        let until_yesterday = one_per_day(&["2026-12-07", "2026-12-08"]);
        assert_eq!(compute(&until_yesterday, now, 0).current_streak, 2);
        // … but a missed day ends it.
        let stale = one_per_day(&["2026-12-06", "2026-12-07"]);
        let stats = compute(&stale, now, 0);
        assert_eq!(stats.current_streak, 0);
        assert_eq!(stats.best_streak, 2);

        // Several pomodoros on one day are still one day.
        let mut busy = one_per_day(&["2026-12-09"]);
        busy.push(focus("again", at("2026-12-09", 11, 0, 0), 0));
        assert_eq!(compute(&busy, now, 0).current_streak, 1);

        // Interrupted focus, breaks and deleted sessions do not keep a streak alive.
        let not_pomodoros = vec![
            focus("ok", at("2026-12-07", 10, 0, 0), 0),
            incomplete(focus("half", at("2026-12-08", 10, 0, 0), 0), 10 * MIN),
            of_phase(
                focus("break", at("2026-12-08", 11, 0, 0), 0),
                Phase::ShortBreak,
            ),
            deleted(focus("gone", at("2026-12-08", 12, 0, 0), 0)),
            focus("today", at("2026-12-09", 10, 0, 0), 0),
        ];
        let stats = compute(&not_pomodoros, now, 0);
        assert_eq!(stats.current_streak, 1);
        assert_eq!(stats.best_streak, 1);

        // Streaks cross month and year boundaries.
        let new_year = one_per_day(&["2026-12-30", "2026-12-31", "2027-01-01"]);
        assert_eq!(
            compute(&new_year, at("2027-01-01", 23, 0, 0), 0).current_streak,
            3
        );
    }

    #[test]
    fn heatmap_has_53_weeks_aligned_to_monday() {
        // Check every weekday as "today", including a Monday and a Sunday.
        for date in [
            "2026-12-07",
            "2026-12-08",
            "2026-12-09",
            "2026-12-10",
            "2026-12-11",
            "2026-12-12",
            "2026-12-13",
            "2024-02-29",
        ] {
            let today = parse_day_key(date).unwrap();
            let stats = compute(&[], at(date, 12, 0, 0), 0);
            let cells = &stats.heatmap;
            assert_eq!(cells.len(), HEATMAP_CELLS);
            assert_eq!(cells.len(), 371);

            let first = parse_day_key(&cells[0].date).unwrap();
            assert_eq!(weekday(first), 0, "the grid starts on a Monday");
            for (i, cell) in cells.iter().enumerate() {
                let day = parse_day_key(&cell.date).expect("valid date");
                assert_eq!(day, first + i as i64, "cells are consecutive days");
                assert_eq!(
                    weekday(day) as usize,
                    i % 7,
                    "each column runs Monday to Sunday"
                );
                assert_eq!(cell.future, day > today);
                assert_eq!(cell.level, 0);
            }
            let position = cells
                .iter()
                .position(|c| c.date == date)
                .expect("today is in the grid");
            assert!(position >= 52 * 7, "today is in the last week");
            assert_eq!(cells.iter().filter(|c| c.future).count(), 370 - position);
            assert_eq!(
                cells.iter().filter(|c| c.future).count(),
                6 - weekday(today) as usize
            );
        }
    }

    #[test]
    fn heatmap_levels_follow_the_thresholds() {
        assert_eq!(
            (0..=10).map(level_for).collect::<Vec<_>>(),
            [0, 1, 1, 2, 2, 3, 3, 3, 4, 4, 4]
        );
        assert_eq!(level_for(u32::MAX), 4);

        let mut sessions = Vec::new();
        for i in 0..5 {
            sessions.push(focus(&format!("p{i}"), at("2026-12-01", 8 + i, 0, 0), 0));
        }
        sessions.push(incomplete(
            focus("half", at("2026-12-01", 20, 0, 0), 0),
            7 * MIN,
        ));
        sessions.push(incomplete(
            focus("only-half", at("2026-12-02", 20, 0, 0), 0),
            7 * MIN,
        ));
        // Outside the grid (older than 53 weeks): counted all-time, not drawn.
        sessions.push(focus("old", at("2020-01-01", 9, 0, 0), 0));

        let stats = compute(&sessions, at("2026-12-09", 12, 0, 0), 0);
        let find = |date: &str| {
            stats
                .heatmap
                .iter()
                .find(|c| c.date == date)
                .unwrap()
                .clone()
        };
        let full = find("2026-12-01");
        assert_eq!((full.pomodoros, full.level), (5, 3));
        assert_eq!(full.focus_ms, 5 * 25 * MIN + 7 * MIN);
        let half = find("2026-12-02");
        assert_eq!((half.pomodoros, half.level, half.focus_ms), (0, 0, 7 * MIN));
        assert_eq!(stats.heatmap.iter().map(|c| c.pomodoros).sum::<u32>(), 5);
        assert_eq!(stats.all_time.pomodoros, 6);
    }

    #[test]
    fn periods_count_today_week_and_all_time() {
        // Today is Wednesday 2026-12-09; the week is Mon 7 … Sun 13.
        let sessions = vec![
            focus("sun-before", at("2026-12-06", 10, 0, 0), 0),
            focus("mon", at("2026-12-07", 0, 0, 0), 0),
            focus("today-1", at("2026-12-09", 9, 0, 0), 0),
            incomplete(focus("today-2", at("2026-12-09", 10, 0, 0), 0), 10 * MIN),
            of_phase(
                focus("today-break", at("2026-12-09", 11, 0, 0), 0),
                Phase::LongBreak,
            ),
            deleted(focus("today-deleted", at("2026-12-09", 12, 0, 0), 0)),
            focus("sun", at("2026-12-13", 23, 59, 0), 0),
            focus("next-mon", at("2026-12-14", 0, 0, 0), 0),
        ];
        let stats = compute(&sessions, at("2026-12-09", 13, 0, 0), 0);
        assert_eq!(
            stats.today,
            PeriodStats {
                pomodoros: 1,
                focus_ms: 35 * MIN
            }
        );
        assert_eq!(
            stats.week,
            PeriodStats {
                pomodoros: 3,
                focus_ms: 85 * MIN
            }
        );
        assert_eq!(
            stats.all_time,
            PeriodStats {
                pomodoros: 5,
                focus_ms: 135 * MIN
            }
        );
        assert_eq!(stats.completion_rate, 5.0 / 6.0);
        assert_eq!(stats.active_days, 5);
        assert_eq!(stats.daily_avg, 1.0);
        // Mon first: Mon 2 (7th and 14th), Wed 1, Sun 2 (6th and 13th).
        assert_eq!(stats.by_weekday, [2, 0, 1, 0, 0, 0, 2]);
        assert_eq!(stats.by_hour.len(), 24);
        assert_eq!(stats.by_hour[9], 1);
        assert_eq!(
            stats.by_hour[10], 1,
            "only completed pomodoros: the 10:00 one is `sun-before`"
        );
        assert_eq!(stats.by_hour[0], 2);
        assert_eq!(stats.by_hour[23], 1);
    }

    #[test]
    fn empty_history_gives_zeroes_not_nan() {
        let stats = compute(&[], at("2026-12-09", 13, 0, 0), 0);
        assert_eq!(stats.all_time, PeriodStats::default());
        assert_eq!(stats.daily_avg, 0.0);
        assert_eq!(stats.completion_rate, 0.0);
        assert_eq!(stats.best_day, None);
        assert_eq!(stats.active_days, 0);
        assert!(stats.top_tasks.is_empty());
        assert_eq!(stats.by_hour, vec![0; 24]);
        assert_eq!(stats.by_weekday, vec![0; 7]);
        assert_eq!(stats.last_30_days.len(), 30);
        // Only breaks, or only interrupted focus: still no division by zero.
        let only_break = [of_phase(
            focus("b", at("2026-12-09", 9, 0, 0), 0),
            Phase::ShortBreak,
        )];
        let stats = compute(&only_break, at("2026-12-09", 13, 0, 0), 0);
        assert_eq!((stats.completion_rate, stats.daily_avg), (0.0, 0.0));
        let only_half = [incomplete(focus("h", at("2026-12-09", 9, 0, 0), 0), MIN)];
        let stats = compute(&only_half, at("2026-12-09", 13, 0, 0), 0);
        assert_eq!(
            (stats.completion_rate, stats.daily_avg, stats.active_days),
            (0.0, 0.0, 0)
        );
        assert_eq!(stats.all_time.focus_ms, MIN);
    }

    #[test]
    fn best_day_average_and_last_30_days() {
        let mut sessions = one_per_day(&["2026-11-10", "2026-12-08"]);
        for i in 0..3 {
            sessions.push(focus(&format!("x{i}"), at("2026-11-20", 9 + i, 0, 0), 0));
            sessions.push(focus(&format!("y{i}"), at("2026-12-01", 9 + i, 0, 0), 0));
        }
        let stats = compute(&sessions, at("2026-12-09", 13, 0, 0), 0);
        assert_eq!(
            stats.best_day,
            Some(BestDay {
                date: "2026-11-20".into(),
                pomodoros: 3
            }),
            "on a tie the first day to reach the record keeps it"
        );
        assert_eq!(stats.active_days, 4);
        assert_eq!(stats.daily_avg, 2.0);

        let recent = &stats.last_30_days;
        assert_eq!(recent.len(), 30);
        assert_eq!(recent[0].date, "2026-11-10");
        assert_eq!(recent[29].date, "2026-12-09");
        assert!(recent.iter().all(|c| !c.future));
        assert_eq!(recent[0].pomodoros, 1);
        assert_eq!(recent[10].pomodoros, 3);
        assert_eq!(recent[10].level, 2);
        assert_eq!(recent.iter().map(|c| c.pomodoros).sum::<u32>(), 8);
    }

    #[test]
    fn by_task_totals_for_day() {
        let day = parse_day_key("2026-12-09").unwrap();
        let sessions = vec![
            with_task(focus("t1", at("2026-12-09", 9, 0, 60), 60), "tesi"),
            with_task(focus("t2", at("2026-12-09", 10, 0, 60), 60), "tesi"),
            with_task(
                incomplete(focus("t3", at("2026-12-09", 11, 0, 60), 60), 10 * MIN),
                "tesi",
            ),
            with_task(focus("m1", at("2026-12-09", 12, 0, 60), 60), "mail"),
            focus("none", at("2026-12-09", 13, 0, 60), 60),
            with_task(
                incomplete(focus("z1", at("2026-12-09", 14, 0, 60), 60), 25 * MIN),
                "zeta",
            ),
            // Not counted: a break, a deleted session, another day.
            with_task(
                of_phase(
                    focus("br", at("2026-12-09", 15, 0, 60), 60),
                    Phase::ShortBreak,
                ),
                "tesi",
            ),
            deleted(with_task(
                focus("del", at("2026-12-09", 16, 0, 60), 60),
                "tesi",
            )),
            with_task(focus("other", at("2026-12-10", 0, 0, 60), 60), "tesi"),
            with_task(focus("before", at("2026-12-08", 23, 59, 60), 60), "tesi"),
        ];
        let detail = day_detail(day, Some(6), sessions.clone());

        assert_eq!(detail.date, "2026-12-09");
        assert_eq!(detail.goal, Some(6));
        assert_eq!(detail.pomodoros, 4);
        assert_eq!(detail.focus_ms, (4 * 25 + 10 + 25) * MIN);
        assert_eq!(
            detail
                .sessions
                .iter()
                .map(|s| s.id.as_str())
                .collect::<Vec<_>>(),
            ["t1", "t2", "t3", "m1", "none", "z1", "br"],
            "all live sessions of the day, breaks included, oldest first"
        );
        assert_eq!(
            detail.by_task,
            vec![
                TaskTotal {
                    task: "tesi".into(),
                    pomodoros: 2,
                    focus_ms: 60 * MIN
                },
                // Same focus time: more pomodoros first, then by name ("" before "mail").
                TaskTotal {
                    task: String::new(),
                    pomodoros: 1,
                    focus_ms: 25 * MIN
                },
                TaskTotal {
                    task: "mail".into(),
                    pomodoros: 1,
                    focus_ms: 25 * MIN
                },
                TaskTotal {
                    task: "zeta".into(),
                    pomodoros: 0,
                    focus_ms: 25 * MIN
                },
            ]
        );
        assert_eq!(
            detail.by_task.iter().map(|t| t.focus_ms).sum::<i64>(),
            detail.focus_ms
        );

        let summary = today_summary(day, None, &sessions);
        assert_eq!(summary.date, "2026-12-09");
        assert_eq!(
            (summary.pomodoros, summary.focus_ms, summary.goal),
            (4, detail.focus_ms, None)
        );

        let empty = day_detail(parse_day_key("2026-01-01").unwrap(), None, sessions);
        assert!(empty.sessions.is_empty() && empty.by_task.is_empty());
        assert_eq!((empty.pomodoros, empty.focus_ms), (0, 0));
    }

    #[test]
    fn top_tasks_are_the_ten_largest() {
        let mut sessions = Vec::new();
        for task in 0..12_i64 {
            for n in 0..=task {
                let id = format!("{task}-{n}");
                let start = at("2026-12-01", 0, 0, 0) + (task * 20 + n) * 30 * MIN;
                sessions.push(with_task(focus(&id, start, 0), &format!("task {task:02}")));
            }
        }
        let stats = compute(&sessions, at("2026-12-09", 13, 0, 0), 0);
        assert_eq!(stats.top_tasks.len(), TOP_TASKS);
        assert_eq!(stats.top_tasks[0].task, "task 11");
        assert_eq!(stats.top_tasks[0].pomodoros, 12);
        assert_eq!(stats.top_tasks[9].task, "task 02");
        assert!(stats
            .top_tasks
            .windows(2)
            .all(|w| w[0].focus_ms >= w[1].focus_ms));
    }

    #[test]
    fn recent_tasks_are_distinct_and_newest_first() {
        let sessions = vec![
            with_task(focus("1", at("2026-12-01", 9, 0, 0), 0), "tesi"),
            with_task(focus("2", at("2026-12-02", 9, 0, 0), 0), "mail"),
            with_task(
                incomplete(focus("3", at("2026-12-03", 9, 0, 0), 0), MIN),
                "tesi",
            ),
            focus("4", at("2026-12-04", 9, 0, 0), 0),
            with_task(
                of_phase(focus("5", at("2026-12-05", 9, 0, 0), 0), Phase::ShortBreak),
                "pausa",
            ),
            deleted(with_task(
                focus("6", at("2026-12-06", 9, 0, 0), 0),
                "cancellata",
            )),
            with_task(focus("7", at("2026-11-01", 9, 0, 0), 0), "vecchia"),
        ];
        assert_eq!(recent_tasks(&sessions, 10), ["tesi", "mail", "vecchia"]);
        assert_eq!(recent_tasks(&sessions, 2), ["tesi", "mail"]);
        assert!(recent_tasks(&sessions, 0).is_empty());
        assert!(recent_tasks(&[], 5).is_empty());
    }

    #[test]
    fn the_same_task_in_another_letter_case_is_one_task() {
        let day = parse_day_key("2026-12-09").unwrap();
        let sessions = vec![
            with_task(focus("a", at("2026-12-09", 9, 0, 60), 60), "Tesi"),
            with_task(
                incomplete(focus("b", at("2026-12-09", 10, 0, 60), 60), 10 * MIN),
                "tesi",
            ),
            with_task(focus("c", at("2026-12-09", 11, 0, 60), 60), "TESI"),
            with_task(focus("d", at("2026-12-09", 12, 0, 60), 60), "Città"),
            with_task(focus("e", at("2026-12-09", 13, 0, 60), 60), "CITTÀ"),
            with_task(focus("f", at("2026-12-09", 14, 0, 60), 60), "mail"),
            // A different text stays a different task.
            with_task(focus("g", at("2026-12-09", 15, 0, 60), 60), "tesi 2"),
        ];
        let detail = day_detail(day, None, sessions.clone());
        assert_eq!(
            detail.by_task,
            vec![
                // One row, named the way it was typed last.
                TaskTotal {
                    task: "TESI".into(),
                    pomodoros: 2,
                    focus_ms: 60 * MIN
                },
                TaskTotal {
                    task: "CITTÀ".into(),
                    pomodoros: 2,
                    focus_ms: 50 * MIN
                },
                // Equal totals stay in name order, whatever the case.
                TaskTotal {
                    task: "mail".into(),
                    pomodoros: 1,
                    focus_ms: 25 * MIN
                },
                TaskTotal {
                    task: "tesi 2".into(),
                    pomodoros: 1,
                    focus_ms: 25 * MIN
                },
            ]
        );
        assert_eq!(
            detail.by_task.iter().map(|t| t.focus_ms).sum::<i64>(),
            detail.focus_ms
        );

        // The label does not depend on the order the sessions are handed over.
        let mut reversed = sessions.clone();
        reversed.reverse();
        assert_eq!(task_totals(&reversed), task_totals(&sessions));
        // Same start time: the higher id decides, so the result is still deterministic.
        let tie = vec![
            with_task(focus("2", at("2026-12-09", 9, 0, 60), 60), "Beta"),
            with_task(focus("1", at("2026-12-09", 9, 0, 60), 60), "beta"),
        ];
        assert_eq!(task_totals(&tie)[0].task, "Beta");

        let stats = compute(&sessions, at("2026-12-09", 18, 0, 60), 60);
        assert_eq!(
            stats.top_tasks[0],
            TaskTotal {
                task: "TESI".into(),
                pomodoros: 2,
                focus_ms: 60 * MIN
            }
        );
        assert_eq!(stats.top_tasks.len(), 4);

        // Suggestions offer each task once, in its latest spelling.
        assert_eq!(
            recent_tasks(&sessions, 10),
            ["tesi 2", "mail", "CITTÀ", "TESI"]
        );
        assert_eq!(recent_tasks(&sessions, 3), ["tesi 2", "mail", "CITTÀ"]);
    }

    #[test]
    fn best_day_is_always_a_date_the_ui_can_show() {
        // A row far outside the calendar (stored before imports checked their timestamps)
        // has more pomodoros than any real day, but its "date" is not a date.
        let beyond = 9_000_000_000_000_000;
        let mut sessions: Vec<Session> = (0..3)
            .map(|i| focus(&format!("x{i}"), beyond + i * HOUR, 0))
            .collect();
        sessions.push(focus("before", i64::MIN + 1, 0));
        let now = at("2026-12-09", 12, 0, 0);
        assert_eq!(
            compute(&sessions, now, 0).best_day,
            None,
            "no real day has a pomodoro yet"
        );

        sessions.push(focus("real", at("2026-12-08", 9, 0, 0), 0));
        let stats = compute(&sessions, now, 0);
        assert_eq!(
            stats.best_day,
            Some(BestDay {
                date: "2026-12-08".into(),
                pomodoros: 1
            })
        );
        // The totals still count everything that is stored.
        assert_eq!(stats.all_time.pomodoros, 5);
    }

    #[test]
    fn extreme_values_do_not_panic() {
        let mut wild = focus("wild", 0, i32::MAX);
        wild.started_at_ms = i64::MAX;
        wild.actual_ms = i64::MAX;
        let mut wilder = focus("wilder", 0, i32::MIN);
        wilder.started_at_ms = i64::MIN;
        wilder.actual_ms = i64::MAX;
        let mut negative = focus("negative", 0, 0);
        negative.actual_ms = -5;
        let sessions = [wild, wilder, negative];
        for now in [i64::MIN, 0, i64::MAX] {
            for offset in [i32::MIN, 0, i32::MAX] {
                let stats = compute(&sessions, now, offset);
                assert_eq!(stats.heatmap.len(), HEATMAP_CELLS);
                assert_eq!(stats.all_time.focus_ms, i64::MAX);
                assert!(stats.daily_avg.is_finite() && stats.completion_rate.is_finite());
                let _ = day_detail(local_day(now, offset), None, sessions.to_vec());
            }
        }
    }
}
