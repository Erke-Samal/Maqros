// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use crate::db::{Library, now};
use crate::trash::put_in_trash;
use crate::{Error, Result};
use rusqlite::{ErrorCode, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// In JSON it is the same as the answer of the server.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    pub id: String,
    pub word: String,
    pub lang: String,
    pub translation: Option<String>,
    pub sentence: Option<String>,
    pub position: Option<String>,
    #[serde(rename = "ebookId")]
    pub book_id: Option<String>,
    pub book_title: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NewWord {
    pub word: String,
    /// "en", empty = unknown.
    pub lang: String,
    pub translation: Option<String>,
    pub sentence: Option<String>,
    pub position: Option<String>,
    #[serde(rename = "ebookId")]
    pub book_id: Option<String>,
}

// the word stays when its book is deleted, only the link to the book goes
const SELECT_WORD: &str = "
  SELECT w.id, w.word, w.lang, w.translation, w.sentence, w.position, b.id AS book_id, b.title AS book_title,
         strftime('%Y-%m-%dT%H:%M:%fZ', w.created_at / 1000.0, 'unixepoch') AS created_at
  FROM words w
  LEFT JOIN books b ON b.id = w.book_id AND b.deleted_at IS NULL
  WHERE w.deleted_at IS NULL";

fn to_word(row: &Row) -> rusqlite::Result<Word> {
    Ok(Word {
        id: row.get("id")?,
        word: row.get("word")?,
        lang: row.get("lang")?,
        translation: row.get("translation")?,
        sentence: row.get("sentence")?,
        position: row.get("position")?,
        book_id: row.get("book_id")?,
        book_title: row.get("book_title")?,
        created_at: row.get("created_at")?,
    })
}

type Wrong = Vec<(&'static str, String)>;

/// One line without extra spaces. Too long goes to `wrong`.
fn line(name: &'static str, text: Option<&str>, max: usize, wrong: &mut Wrong) -> Option<String> {
    let text = text?.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.chars().count() > max {
        wrong.push((name, format!("too long (max {max})")));
    }
    (!text.is_empty()).then_some(text)
}

fn is_lang(lang: &str) -> bool {
    matches!(lang.len(), 0 | 2 | 3) && lang.bytes().all(|letter| letter.is_ascii_lowercase())
}

impl Library {
    /// Newest first. With a book only its words.
    pub fn words(&self, book_id: Option<&str>) -> Result<Vec<Word>> {
        if let Some(id) = book_id {
            self.book(id)?;
        }
        let sql = format!("{SELECT_WORD} AND (?1 IS NULL OR w.book_id = ?1) ORDER BY w.created_at DESC, w.rowid DESC");
        let mut words = self.db.prepare_cached(&sql)?;
        Ok(words.query_map([book_id], to_word)?.collect::<rusqlite::Result<_>>()?)
    }

    pub(crate) fn word(&self, id: &str) -> Result<Word> {
        let mut word = self.db.prepare_cached(&format!("{SELECT_WORD} AND w.id = ?1"))?;
        word.query_row([id], to_word).optional()?.ok_or_else(|| Error::new(404, "word not found"))
    }

    pub fn add_word(&mut self, new: NewWord) -> Result<Word> {
        let mut wrong = Wrong::new();
        let word = line("word", Some(&new.word), 100, &mut wrong).unwrap_or_default();
        let translation = line("translation", new.translation.as_deref(), 500, &mut wrong);
        let sentence = line("sentence", new.sentence.as_deref(), 1000, &mut wrong);
        let position = line("position", new.position.as_deref(), 2000, &mut wrong);
        if word.is_empty() {
            wrong.push(("word", "word required".into()));
        }
        if !is_lang(&new.lang) {
            wrong.push(("lang", "language as two letters, like en".into()));
        }
        Error::check(&wrong)?;
        if let Some(book) = &new.book_id {
            self.book(book)?;
        }

        let id = Uuid::new_v4().to_string();
        let added = self.db.execute(
            "INSERT INTO words (id, book_id, word, word_key, lang, translation, sentence, position,
               anki_guid, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
            params![
                id,
                new.book_id,
                word,
                word.to_lowercase(),
                new.lang,
                translation,
                sentence,
                position,
                format!("maqros-{id}"),
                now()
            ],
        );
        match added {
            // everything else is checked above, only the index words_once is left
            Err(error) if error.sqlite_error_code() == Some(ErrorCode::ConstraintViolation) => {
                Err(Error::new(409, "this word is already in your list"))
            }
            added => {
                added?;
                self.word(&id)
            }
        }
    }

    pub fn edit_word(&mut self, id: &str, translation: &str) -> Result<Word> {
        self.word(id)?;
        let mut wrong = Wrong::new();
        let translation = line("translation", Some(translation), 500, &mut wrong);
        Error::check(&wrong)?;
        self.db.execute(
            "UPDATE words SET translation = ?2, updated_at = MAX(?3, updated_at + 1) WHERE id = ?1",
            params![id, translation, now()],
        )?;
        self.word(id)
    }

    /// Into the trash, see trash.rs.
    pub fn delete_word(&mut self, id: &str) -> Result<()> {
        self.word(id)?;
        let change = self.db.transaction()?;
        put_in_trash(&change, "word", id)?;
        change.execute(
            "UPDATE words SET deleted_at = ?2, updated_at = MAX(?2, updated_at + 1) WHERE id = ?1",
            params![id, now()],
        )?;
        Ok(change.commit()?)
    }
}
