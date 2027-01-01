// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! What is known about a book besides its title and author: language, year, genres...
use crate::books::{Book, clean};
use crate::db::now;
use crate::dictionary::without_tags;
use crate::{Library, Result};
use rusqlite::params;
use serde::Deserialize;

const MAX_GENRES: usize = 20;
const MAX_ABOUT: usize = 10_000;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Details {
    pub language: Option<String>,
    pub year: Option<i64>,
    pub publisher: Option<String>,
    /// Can be HTML, only its words are kept.
    pub about: Option<String>,
    pub genres: Vec<String>,
}

impl Details {
    /// None and an empty list = nothing is known.
    fn tidy(&self) -> Self {
        let mut genres: Vec<String> = Vec::new();
        for name in self.genres.iter().filter_map(|name| clean(name)) {
            if !genres.contains(&name) && genres.len() < MAX_GENRES {
                genres.push(name);
            }
        }
        let about = self.about.as_deref().map(without_tags).unwrap_or_default();
        Details {
            language: self.language.as_deref().and_then(clean).map(|language| language.to_lowercase()),
            year: self.year.filter(|year| (1..=9999).contains(year)),
            publisher: self.publisher.as_deref().and_then(clean),
            about: (!about.is_empty()).then(|| about.chars().take(MAX_ABOUT).collect()),
            genres,
        }
    }
}

fn list(genres: &[String]) -> String {
    serde_json::to_string(genres).unwrap_or_default()
}

impl Library {
    /// What the reader wrote. It stays also when the file says something else.
    pub fn describe_book(&mut self, id: &str, details: &Details) -> Result<Book> {
        self.book(id)?;
        let new = details.tidy();
        self.db.execute(
            "UPDATE books SET language = ?2, year = ?3, publisher = ?4, about = ?5, genres = ?6,
               updated_at = MAX(?7, updated_at + 1) WHERE id = ?1",
            params![
                id,
                new.language.unwrap_or_default(),
                new.year.unwrap_or_default(),
                new.publisher.unwrap_or_default(),
                new.about.unwrap_or_default(),
                list(&new.genres),
                now()
            ],
        )?;
        self.book(id)
    }

    /// What the file says. It fills only empty places, and on another device it does not win over a new title.
    pub fn suggest_details(&mut self, id: &str, details: &Details) -> Result<Book> {
        self.book(id)?;
        self.fill_details(id, details, true)?;
        self.book(id)
    }

    pub(crate) fn fill_details(&mut self, id: &str, details: &Details, asked: bool) -> Result<()> {
        let new = details.tidy();
        self.db.execute(
            "UPDATE books SET language = COALESCE(language, ?2), year = COALESCE(year, ?3),
               publisher = COALESCE(publisher, ?4), about = COALESCE(about, ?5), genres = COALESCE(genres, ?6),
               asked = asked OR ?7
             WHERE id = ?1",
            params![
                id,
                new.language,
                new.year,
                new.publisher,
                new.about,
                (!new.genres.is_empty()).then(|| list(&new.genres)),
                asked
            ],
        )?;
        Ok(())
    }

    /// Books whose files were not asked yet. A recording has no text to ask.
    pub fn books_to_ask(&self) -> Result<Vec<String>> {
        let mut books = self.db.prepare_cached("SELECT id FROM books WHERE asked = 0 AND deleted_at IS NULL AND id NOT IN (SELECT book_id FROM audio)")?;
        Ok(books.query_map([], |row| row.get(0))?.collect::<rusqlite::Result<_>>()?)
    }

    /// The description is long, so the list of the books goes without it.
    pub fn about_book(&self, id: &str) -> Result<Option<String>> {
        self.book(id)?;
        let about: Option<String> =
            self.db.query_row("SELECT about FROM books WHERE id = ?1", [id], |row| row.get(0))?;
        Ok(about.filter(|about| !about.is_empty()))
    }
}
