// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! What the reader draws on the pages with a pen.
use crate::db::{Library, now};
use crate::{Error, Result};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// The ones with "marker" are wide and let the text through.
const COLORS: [&str; 13] = [
    "black",
    "white",
    "red",
    "orange",
    "green",
    "blue",
    "purple",
    "marker",
    "marker-orange",
    "marker-pink",
    "marker-green",
    "marker-blue",
    "marker-purple",
];
const WIDEST: u32 = 1000;
const MAX_POINTS: usize = 100_000; // bytes, a very long line

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Stroke {
    /// Made by the window, so it can draw and delete without waiting for an answer.
    pub id: String,
    pub page: u32,
    pub color: String,
    pub width: u32,
    /// "x y x y", 10000 is the width of the page.
    pub points: String,
}

/// A known name, or an own color of the reader: "#1e90ff" for a pen and "marker#1e90ff" for a marker.
fn is_color(color: &str) -> bool {
    let own = color.strip_prefix("marker").unwrap_or(color).strip_prefix('#');
    COLORS.contains(&color) || own.is_some_and(|hex| hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
}

impl Stroke {
    fn check(&self) -> Result<()> {
        let numbers = self.points.split(' ');
        let good = Uuid::parse_str(&self.id).is_ok_and(|id| id.to_string() == self.id)
            && self.page < 1_000_000
            && is_color(&self.color)
            && (1..=WIDEST).contains(&self.width)
            && self.points.len() <= MAX_POINTS
            && numbers.clone().all(|number| number.parse::<u32>().is_ok())
            && numbers.count().is_multiple_of(2);
        if good { Ok(()) } else { Err(Error::new(400, "wrong pen mark")) }
    }
}

impl Library {
    /// In the order they were drawn.
    pub fn ink(&self, book_id: &str) -> Result<Vec<Stroke>> {
        let mut strokes = self.db.prepare_cached(
            "SELECT id, page, color, width, points FROM ink
             WHERE book_id = ?1 AND deleted_at IS NULL ORDER BY created_at, id",
        )?;
        let strokes = strokes.query_map([book_id], |row| {
            Ok(Stroke {
                id: row.get(0)?,
                page: row.get(1)?,
                color: row.get(2)?,
                width: row.get(3)?,
                points: row.get(4)?,
            })
        })?;
        Ok(strokes.collect::<rusqlite::Result<_>>()?)
    }

    pub fn add_stroke(&mut self, book_id: &str, stroke: &Stroke) -> Result<()> {
        stroke.check()?;
        self.book(book_id)?;
        self.db.execute(
            "INSERT INTO ink (id, book_id, page, color, width, points, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            params![stroke.id, book_id, stroke.page, stroke.color, stroke.width, stroke.points, now()],
        )?;
        Ok(())
    }

    /// Deleting it twice is not an error: the rubber goes over a line many times.
    pub fn delete_stroke(&mut self, id: &str) -> Result<()> {
        self.db.execute(
            "UPDATE ink SET points = '', deleted_at = ?2, updated_at = MAX(?2, updated_at + 1)
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id, now()],
        )?;
        Ok(())
    }
}
