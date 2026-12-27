// SPDX-License-Identifier: AGPL-3.0-or-later
use crate::db::{Library, now};
use crate::{Error, Result};
use rusqlite::{OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const KINDS: [&str; 3] = ["bookmark", "highlight", "thought"];
const COLORS: [&str; 4] = ["yellow", "green", "blue", "pink"];
const MAX_TEXT: usize = 5000;

/// In JSON it is the same as the answer of the server.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub kind: String,
    #[serde(rename = "ebookId")]
    pub book_id: Option<String>,
    pub book_title: Option<String>,
    pub book_author: Option<String>,
    pub position: Option<String>,
    pub chapter: Option<String>,
    pub quote: Option<String>,
    pub text: Option<String>,
    pub color: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NewNote {
    pub kind: String,
    #[serde(rename = "ebookId")]
    pub book_id: Option<String>,
    pub position: Option<String>,
    pub page: Option<u32>,
    pub chapter: Option<String>,
    pub quote: Option<String>,
    /// A few letters before and after the quote.
    pub prefix: Option<String>,
    pub suffix: Option<String>,
    pub text: Option<String>,
    pub color: Option<String>,
}

const SELECT_NOTE: &str = "
  SELECT n.id, n.kind, n.book_id, b.title AS book_title, b.author AS book_author, n.position, n.chapter, n.quote,
         n.text, n.color, strftime('%Y-%m-%dT%H:%M:%fZ', n.created_at / 1000.0, 'unixepoch') AS created_at
  FROM notes n
  LEFT JOIN books b ON b.id = n.book_id
  WHERE n.deleted_at IS NULL";

fn to_note(row: &Row) -> rusqlite::Result<Note> {
    Ok(Note {
        id: row.get("id")?,
        kind: row.get("kind")?,
        book_id: row.get("book_id")?,
        book_title: row.get("book_title")?,
        book_author: row.get("book_author")?,
        position: row.get("position")?,
        chapter: row.get("chapter")?,
        quote: row.get("quote")?,
        text: row.get("text")?,
        color: row.get("color")?,
        created_at: row.get("created_at")?,
    })
}

fn trimmed(text: Option<&str>) -> Option<String> {
    text.map(str::trim).filter(|text| !text.is_empty()).map(Into::into)
}

fn cut(text: String, max: usize) -> String {
    text.chars().take(max).collect()
}

fn longer(text: &Option<String>, max: usize) -> bool {
    text.as_ref().is_some_and(|text| text.chars().count() > max)
}

fn check_text(kind: &str, text: &Option<String>) -> Option<(&'static str, String)> {
    if kind == "thought" && text.is_none() {
        Some(("text", "write something first".into()))
    } else if longer(text, MAX_TEXT) {
        Some(("text", format!("text too long (max {MAX_TEXT})")))
    } else {
        None
    }
}

fn check_color(color: &str) -> Option<(&'static str, String)> {
    (!COLORS.contains(&color)).then(|| ("color", format!("color must be one of {}", COLORS.join(", "))))
}

impl Library {
    /// Newest first. With a book only its notes.
    pub fn notes(&self, book_id: Option<&str>) -> Result<Vec<Note>> {
        let sql = format!("{SELECT_NOTE} AND (?1 IS NULL OR n.book_id = ?1) ORDER BY n.created_at DESC, n.rowid DESC");
        let mut notes = self.db.prepare_cached(&sql)?;
        Ok(notes.query_map([book_id], to_note)?.collect::<rusqlite::Result<_>>()?)
    }

    fn note(&self, id: &str) -> Result<Note> {
        let mut note = self.db.prepare_cached(&format!("{SELECT_NOTE} AND n.id = ?1"))?;
        note.query_row([id], to_note).optional()?.ok_or_else(|| Error::new(404, "note not found"))
    }

    pub fn add_note(&mut self, new: NewNote) -> Result<Note> {
        let kind = new.kind.as_str();
        let position = trimmed(new.position.as_deref());
        let quote = trimmed(new.quote.as_deref());
        let text = trimmed(new.text.as_deref());
        let color = new.color.as_deref().unwrap_or("yellow");

        let mut wrong = Vec::new();
        if !KINDS.contains(&kind) {
            wrong.push(("kind", "kind must be bookmark, highlight or thought".into()));
        }
        if kind != "thought" && (new.book_id.is_none() || position.is_none()) {
            wrong.push(("position", "ebookId and position required".into()));
        } else if longer(&position, 2000) {
            wrong.push(("position", "position too long".into()));
        }
        if kind == "highlight" && quote.is_none() {
            wrong.push(("quote", "quote required".into()));
        } else if longer(&quote, MAX_TEXT) {
            wrong.push(("quote", format!("quote too long (max {MAX_TEXT})")));
        }
        wrong.extend(check_color(color));
        wrong.extend(check_text(kind, &text));
        Error::check(&wrong)?;
        if let Some(book) = &new.book_id {
            self.book(book)?;
        }

        let id = Uuid::new_v4().to_string();
        self.db.execute(
            "INSERT INTO notes (id, book_id, kind, position, page, chapter, quote, prefix, suffix, text, color,
               anki_guid, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)",
            params![
                id,
                new.book_id,
                kind,
                position,
                new.page,
                trimmed(new.chapter.as_deref()).map(|text| cut(text, 300)),
                quote,
                new.prefix.map(|text| cut(text, 100)),
                new.suffix.map(|text| cut(text, 100)),
                text,
                color,
                format!("maqros-{id}"),
                now()
            ],
        )?;
        self.note(&id)
    }

    /// The quote and the place never change. None = leave it, an empty text = delete the comment.
    pub fn edit_note(&mut self, id: &str, text: Option<&str>, color: Option<&str>) -> Result<Note> {
        let old = self.note(id)?;
        if text.is_none() && color.is_none() {
            return Err(Error::field("text", "send text or color"));
        }
        let text = if text.is_some() { trimmed(text) } else { old.text };
        let color = color.unwrap_or(&old.color);
        let wrong: Vec<_> = check_color(color).into_iter().chain(check_text(&old.kind, &text)).collect();
        Error::check(&wrong)?;
        self.db.execute(
            "UPDATE notes SET text = ?2, color = ?3, updated_at = MAX(?4, updated_at + 1) WHERE id = ?1",
            params![id, text, color, now()],
        )?;
        self.note(id)
    }

    pub fn delete_note(&mut self, id: &str) -> Result<()> {
        self.note(id)?;
        self.db.execute(
            "UPDATE notes SET deleted_at = ?2, updated_at = MAX(?2, updated_at + 1) WHERE id = ?1",
            params![id, now()],
        )?;
        Ok(())
    }
}
