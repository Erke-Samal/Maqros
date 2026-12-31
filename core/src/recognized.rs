// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! The words of scans. The page of the reader finds them in the pictures (client/public/ocr), here they are only kept.
use crate::db::{Library, now};
use crate::{Error, Result};
use rusqlite::params;
use serde::{Deserialize, Serialize};

const FULL: u32 = 10_000;
const MAX_WORDS: usize = 20_000;
const LONGEST: usize = 1000; // bytes

/// x, y, width, height and the word. 10000 is the whole side of the page.
pub type PageWord = (u32, u32, u32, u32, String);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecognizedPage {
    pub page: u32,
    /// "rus", "kaz" or "eng". Empty when the page has nothing to read.
    pub lang: String,
    pub lines: Vec<Vec<PageWord>>,
}

impl RecognizedPage {
    fn check(&self) -> Result<()> {
        let words = || self.lines.iter().flatten();
        let good = self.page < 1_000_000
            && self.lang.len() <= 10
            && self.lang.bytes().all(|letter| letter.is_ascii_lowercase())
            && words().count() <= MAX_WORDS
            && words().all(|(x, y, width, height, word)| {
                [x, y, width, height].into_iter().all(|side| *side <= FULL) && word.len() <= LONGEST
            });
        if good { Ok(()) } else { Err(Error::new(400, "wrong words of a page")) }
    }
}

impl Library {
    pub fn recognized(&self, book_id: &str) -> Result<Vec<RecognizedPage>> {
        let mut pages =
            self.db.prepare_cached("SELECT page, lang, lines FROM recognized WHERE book_id = ?1 ORDER BY page")?;
        let mut rows = pages.query([book_id])?;
        let mut found = Vec::new();
        while let Some(row) = rows.next()? {
            // a broken page is read again
            if let Ok(lines) = serde_json::from_str(row.get_ref(2)?.as_str().unwrap_or_default()) {
                found.push(RecognizedPage { page: row.get(0)?, lang: row.get(1)?, lines });
            }
        }
        Ok(found)
    }

    pub fn keep_recognized(&mut self, book_id: &str, page: &RecognizedPage) -> Result<()> {
        page.check()?;
        self.book(book_id)?; // it could be deleted while the page was read
        let lines = serde_json::to_string(&page.lines).map_err(|error| Error::new(500, error.to_string()))?;
        self.db.execute(
            "INSERT OR REPLACE INTO recognized (book_id, page, lang, lines, added_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![book_id, page.page, page.lang, lines, now()],
        )?;
        Ok(())
    }
}
