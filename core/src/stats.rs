// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use crate::db::Library;
use crate::{Error, Result};
use rusqlite::params;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::HashMap;

/// In JSON it is the same as the answer of the server.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub today_seconds: u64,
    /// Days in a row.
    pub streak: u32,
    pub finished: usize,
    /// The last 14 days, today is the last one.
    pub days: Vec<Day>,
    pub books: Vec<BookTime>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Day {
    pub day: String,
    pub seconds: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BookTime {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub progress: f64,
    pub seconds: u64,
}

pub(crate) const BAD_DAY: &str = "today as YYYY-MM-DD";

impl Library {
    /// The reader's own date. SQLite counts in UTC, so one day of difference is fine.
    pub(crate) fn is_today(&self, day: &str) -> Result<bool> {
        // date() makes 2026-03-03 from 2026-02-31, and "now" is a date for it too
        let sql = "SELECT COALESCE(date(?1) = ?1 AND abs(julianday(?1) - julianday(date('now'))) <= 1, 0)";
        Ok(self.db.prepare_cached(sql)?.query_row([day], |row| row.get(0))?)
    }

    /// The reader page calls it about every 30 seconds.
    pub fn add_time(&mut self, book_id: &str, day: &str, seconds: u32) -> Result<()> {
        let mut wrong = Vec::new();
        if !(1..=120).contains(&seconds) {
            wrong.push(("seconds", "a whole number from 1 to 120".into()));
        }
        if !self.is_today(day)? {
            wrong.push(("day", BAD_DAY.into()));
        }
        Error::check(&wrong)?;
        self.book(book_id)?;
        self.db.execute(
            "INSERT INTO reading_days (book_id, day, device_id, seconds) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (book_id, day, device_id) DO UPDATE SET seconds = seconds + excluded.seconds",
            params![book_id, day, self.device_id, seconds],
        )?;
        Ok(())
    }

    /// The time of all devices together. A deleted book is not in the list, but its days are still counted.
    pub fn stats(&self, today: &str) -> Result<Stats> {
        if !self.is_today(today)? {
            return Err(Error::field("today", BAD_DAY));
        }
        let mut days = self.db.prepare_cached(
            "WITH RECURSIVE last(day, n) AS (
               SELECT date(?1, '-13 days'), 1 UNION ALL SELECT date(day, '+1 day'), n + 1 FROM last WHERE n < 14
             )
             SELECT last.day, COALESCE(SUM(r.seconds), 0)
             FROM last LEFT JOIN reading_days r ON r.day = last.day
             GROUP BY last.day ORDER BY last.day",
        )?;
        let days = days.query_map([today], |row| Ok(Day { day: row.get(0)?, seconds: row.get(1)? }))?;
        let days = days.collect::<rusqlite::Result<Vec<_>>>()?;

        // the newest day + 1, the one before + 2 ... is the same date while there are no gaps.
        // a streak is alive if I read today or yesterday
        let mut streak = self.db.prepare_cached(
            "WITH days AS (SELECT DISTINCT julianday(day) AS day FROM reading_days WHERE day <= ?1),
                  numbered AS (SELECT day + ROW_NUMBER() OVER (ORDER BY day DESC) AS same FROM days)
             SELECT COUNT(*) FROM numbered
             WHERE same = (SELECT MAX(day) + 1 FROM days) AND (SELECT MAX(day) FROM days) >= julianday(?1) - 1",
        )?;
        let streak = streak.query_row([today], |row| row.get(0))?;

        let mut times = self.db.prepare_cached("SELECT book_id, SUM(seconds) FROM reading_days GROUP BY book_id")?;
        let times = times.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        let times = times.collect::<rusqlite::Result<HashMap<String, u64>>>()?;
        let all = self.books()?;
        let finished = all.iter().filter(|book| book.progress >= 0.99).count(); // the same rule as the "Finished" shelf
        let mut books: Vec<_> = all
            .into_iter()
            .filter_map(|book| {
                let seconds = *times.get(&book.id)?;
                Some(BookTime { id: book.id, title: book.title, author: book.author, progress: book.progress, seconds })
            })
            .collect();
        books.sort_by_key(|book| Reverse(book.seconds));

        Ok(Stats { today_seconds: days.last().map_or(0, |day| day.seconds), streak, finished, days, books })
    }
}
