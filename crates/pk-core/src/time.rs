//! Calendar math with no dependencies.
//!
//! Everything works on "day numbers": whole days since 1970-01-01 in the proleptic
//! Gregorian calendar. A *local* day number is obtained by shifting a UTC timestamp by an
//! offset in minutes east of UTC before flooring, so no time-zone database is needed: each
//! session carries the offset that was in force when it started.
//!
//! All functions are total: extreme inputs saturate instead of overflowing.

pub const MS_PER_SECOND: i64 = 1_000;
pub const MS_PER_MINUTE: i64 = 60_000;
pub const MS_PER_HOUR: i64 = 3_600_000;
pub const MS_PER_DAY: i64 = 86_400_000;

/// Largest offset (minutes, either direction) accepted from outside. Real offsets span
/// -12:00..=+14:00; one full day leaves room and keeps range queries bounded.
pub const MAX_TZ_OFFSET_MIN: i32 = 24 * 60;

/// Earliest timestamp accepted from outside (an imported file): 1970-01-01T00:00:00Z.
pub const MIN_TIMESTAMP_MS: i64 = 0;

/// Latest timestamp accepted from outside: 9999-12-30T23:59:59.999Z. Whatever the offset
/// (at most one day), the local day is then a real four-digit-year date, so every day key
/// derived from an accepted timestamp can be parsed back, here and by the UI.
pub const MAX_TIMESTAMP_MS: i64 = 253_402_214_399_999;

/// `true` if a timestamp coming from outside is one the calendar code can represent.
pub fn timestamp_in_range(utc_ms: i64) -> bool {
    (MIN_TIMESTAMP_MS..=MAX_TIMESTAMP_MS).contains(&utc_ms)
}

/// Day number of a civil date. `month` is 1..=12, `day` is 1..=31.
pub fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let year_of_era = y.rem_euclid(400);
    let m = i64::from(month);
    // March-based month index, so the leap day is the last day of the "year".
    let shifted_month = if m > 2 { m - 3 } else { m + 9 };
    let day_of_year = (153 * shifted_month + 2) / 5 + i64::from(day) - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

/// Civil date `(year, month 1..=12, day 1..=31)` of a day number.
pub fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days.saturating_add(719_468);
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let day = (day_of_year - (153 * shifted_month + 2) / 5 + 1) as u32;
    let month = (if shifted_month < 10 {
        shifted_month + 3
    } else {
        shifted_month - 9
    }) as u32;
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// Weekday of a day number: 0 = Monday … 6 = Sunday.
pub fn weekday(days: i64) -> u32 {
    // 1970-01-01 was a Thursday (index 3).
    (days.rem_euclid(7) + 3).rem_euclid(7) as u32
}

/// Day number of the Monday that starts the week containing `days`.
pub fn week_start(days: i64) -> i64 {
    days.saturating_sub(i64::from(weekday(days)))
}

fn shift(utc_ms: i64, tz_offset_min: i32) -> i64 {
    utc_ms.saturating_add(i64::from(tz_offset_min) * MS_PER_MINUTE)
}

/// Local day number of a UTC timestamp, for an offset in minutes east of UTC.
pub fn local_day(utc_ms: i64, tz_offset_min: i32) -> i64 {
    shift(utc_ms, tz_offset_min).div_euclid(MS_PER_DAY)
}

/// Local hour (0..=23) of a UTC timestamp.
pub fn local_hour(utc_ms: i64, tz_offset_min: i32) -> u32 {
    (shift(utc_ms, tz_offset_min).rem_euclid(MS_PER_DAY) / MS_PER_HOUR) as u32
}

/// UTC timestamp at which the local day `days` begins.
pub fn day_start_ms(days: i64, tz_offset_min: i32) -> i64 {
    days.saturating_mul(MS_PER_DAY)
        .saturating_sub(i64::from(tz_offset_min) * MS_PER_MINUTE)
}

/// `YYYY-MM-DD` for a day number.
pub fn day_key(days: i64) -> String {
    let (year, month, day) = civil_from_days(days);
    format!("{year:04}-{month:02}-{day:02}")
}

/// `YYYY-MM-DD` of the local day a UTC timestamp falls on.
pub fn local_day_key(utc_ms: i64, tz_offset_min: i32) -> String {
    day_key(local_day(utc_ms, tz_offset_min))
}

fn is_leap(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ if is_leap(year) => 29,
        _ => 28,
    }
}

/// Parses a strict `YYYY-MM-DD` key (ASCII digits, real calendar date) into a day number.
pub fn parse_day_key(key: &str) -> Option<i64> {
    let bytes = key.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let number = |range: std::ops::Range<usize>| -> Option<u32> {
        bytes[range].iter().try_fold(0u32, |acc, b| {
            b.is_ascii_digit().then(|| acc * 10 + u32::from(b - b'0'))
        })
    };
    let year = i64::from(number(0..4)?);
    let month = number(5..7)?;
    let day = number(8..10)?;
    if !(1..=12).contains(&month) || day < 1 || day > days_in_month(year, month) {
        return None;
    }
    Some(days_from_civil(year, month, day))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_dates() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(days_from_civil(2000, 3, 1), 11_017);
        assert_eq!(days_from_civil(1969, 12, 31), -1);
        assert_eq!(civil_from_days(-1), (1969, 12, 31));
        assert_eq!(day_key(days_from_civil(2024, 2, 29)), "2024-02-29");
    }

    #[test]
    fn civil_round_trip_over_many_days() {
        // ~1833..2107, every single day: consecutive, valid and reversible.
        let mut previous = civil_from_days(-50_001);
        for days in -50_000..=50_000_i64 {
            let (y, m, d) = civil_from_days(days);
            assert!((1..=12).contains(&m), "month out of range at {days}");
            assert!(
                d >= 1 && d <= days_in_month(y, m),
                "day out of range at {days}"
            );
            assert_eq!(days_from_civil(y, m, d), days, "round trip at {days}");
            let (py, pm, pd) = previous;
            let consecutive = if d > 1 {
                (py, pm, pd) == (y, m, d - 1)
            } else if m > 1 {
                (py, pm, pd) == (y, m - 1, days_in_month(y, m - 1))
            } else {
                (py, pm, pd) == (y - 1, 12, 31)
            };
            assert!(
                consecutive,
                "{previous:?} is not the day before {:?}",
                (y, m, d)
            );
            assert_eq!(parse_day_key(&day_key(days)), Some(days));
            previous = (y, m, d);
        }
    }

    #[test]
    fn weekday_is_monday_based() {
        assert_eq!(weekday(0), 3, "1970-01-01 was a Thursday");
        assert_eq!(weekday(-1), 2);
        assert_eq!(
            weekday(parse_day_key("2026-12-09").unwrap()),
            2,
            "a Wednesday"
        );
        assert_eq!(weekday(parse_day_key("2026-12-07").unwrap()), 0);
        assert_eq!(weekday(parse_day_key("2026-12-13").unwrap()), 6);
        for days in -1_000..1_000_i64 {
            let start = week_start(days);
            assert_eq!(weekday(start), 0);
            assert!(start <= days && days - start < 7);
        }
    }

    #[test]
    fn local_day_key_applies_offset() {
        let day = days_from_civil(2026, 12, 9);
        let at =
            |hour: i64, minute: i64| day * MS_PER_DAY + hour * MS_PER_HOUR + minute * MS_PER_MINUTE;
        assert_eq!(local_day_key(at(23, 30), 0), "2026-12-09");
        assert_eq!(local_day_key(at(23, 30), 60), "2026-12-10");
        assert_eq!(local_day_key(at(3, 0), -300), "2026-12-08");
        assert_eq!(local_day_key(at(10, 15), 14 * 60), "2026-12-10");
        assert_eq!(local_hour(at(23, 30), 60), 0);
        assert_eq!(local_hour(at(3, 0), -300), 22);
        assert_eq!(local_hour(at(9, 59), 0), 9);
        // Before the epoch the day still floors downwards.
        assert_eq!(local_day_key(-1, 0), "1969-12-31");
        assert_eq!(local_hour(-1, 0), 23);
    }

    #[test]
    fn day_start_is_inverse_of_local_day() {
        for offset in [-720, -300, 0, 60, 330, 840] {
            for day in [-3_i64, 0, 1, 20_796] {
                let start = day_start_ms(day, offset);
                assert_eq!(local_day(start, offset), day);
                assert_eq!(local_day(start - 1, offset), day - 1);
                assert_eq!(local_day(start + MS_PER_DAY - 1, offset), day);
            }
        }
    }

    #[test]
    fn parse_day_key_is_strict() {
        assert_eq!(
            parse_day_key("2026-12-09"),
            Some(days_from_civil(2026, 12, 9))
        );
        assert_eq!(
            parse_day_key("2024-02-29"),
            Some(days_from_civil(2024, 2, 29))
        );
        for bad in [
            "",
            "2026-12-9",
            "2026/12/09",
            "2026-13-01",
            "2026-00-10",
            "2026-02-30",
            "2025-02-29",
            "2026-12-00",
            "2026-12-32",
            "20261209",
            "2026-12-09 ",
            " 2026-12-09",
            "+026-12-09",
            "2026-1२-09",
            "abcd-ef-gh",
            "2026-12-09T00:00",
        ] {
            assert_eq!(parse_day_key(bad), None, "{bad:?} must be rejected");
        }
    }

    #[test]
    fn accepted_timestamps_always_give_a_real_day_key() {
        assert_eq!(MIN_TIMESTAMP_MS, days_from_civil(1970, 1, 1) * MS_PER_DAY);
        assert_eq!(
            MAX_TIMESTAMP_MS,
            days_from_civil(9999, 12, 31) * MS_PER_DAY - 1
        );
        assert!(timestamp_in_range(MIN_TIMESTAMP_MS) && timestamp_in_range(MAX_TIMESTAMP_MS));
        assert!(timestamp_in_range(1_796_812_345_678));
        for outside in [
            i64::MIN,
            -1,
            MAX_TIMESTAMP_MS + 1,
            9_000_000_000_000_000,
            i64::MAX,
        ] {
            assert!(!timestamp_in_range(outside), "{outside}");
        }
        // At the edges, with the largest offsets accepted, the day key is still one that
        // parses back (and that a JavaScript `Date` can hold).
        for ms in [MIN_TIMESTAMP_MS, MAX_TIMESTAMP_MS] {
            for offset in [-MAX_TZ_OFFSET_MIN, 0, MAX_TZ_OFFSET_MIN] {
                let key = local_day_key(ms, offset);
                assert_eq!(key.len(), 10, "{key}");
                assert_eq!(parse_day_key(&key), Some(local_day(ms, offset)), "{key}");
            }
        }
        assert_eq!(
            local_day_key(MIN_TIMESTAMP_MS, -MAX_TZ_OFFSET_MIN),
            "1969-12-31"
        );
        assert_eq!(
            local_day_key(MAX_TIMESTAMP_MS, MAX_TZ_OFFSET_MIN),
            "9999-12-31"
        );
    }

    #[test]
    fn extreme_inputs_do_not_panic() {
        for ms in [i64::MIN, i64::MIN + 1, -1, 0, 1, i64::MAX - 1, i64::MAX] {
            for offset in [i32::MIN, -1, 0, 1, i32::MAX] {
                let day = local_day(ms, offset);
                let _ = local_hour(ms, offset);
                let _ = day_key(day);
                let _ = week_start(day);
                let _ = day_start_ms(day, offset);
            }
        }
        for days in [i64::MIN, i64::MAX] {
            let _ = civil_from_days(days);
            let _ = weekday(days);
            let _ = week_start(days);
            let _ = day_key(days);
            let _ = day_start_ms(days, 0);
        }
    }
}
