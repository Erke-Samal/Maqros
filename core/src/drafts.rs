// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! What the reader writes: stories, articles, poems. The window makes the document, here it is only kept.
use crate::db::{Library, now};
use crate::trash::put_in_trash;
use crate::{Error, Result};
use rusqlite::{OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const KINDS: [&str; 5] = ["story", "article", "science", "poem", "note"];
const LONGEST: usize = 300; // letters of a title or a name
const START: usize = 300;
/// Bytes. The pictures are inside the text.
const MAX_BODY: usize = 60 << 20;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    /// Made by the window, so it can save the same text again and again.
    pub id: String,
    pub kind: String,
    pub title: String,
    pub author: String,
    /// Empty in a list.
    #[serde(default)]
    pub body: String,
    pub start: String,
    pub words: u32,
    pub book_id: Option<String>,
    /// Milliseconds. The window does not send it.
    #[serde(default)]
    pub updated_at: i64,
}

impl Draft {
    fn check(&self) -> Result<()> {
        let short = |text: &str, max| text.chars().count() <= max;
        let good = Uuid::parse_str(&self.id).is_ok_and(|id| id.to_string() == self.id)
            && KINDS.contains(&self.kind.as_str())
            && short(&self.title, LONGEST)
            && short(&self.author, LONGEST)
            && short(&self.start, START)
            && self.book_id.as_ref().is_none_or(|id| Uuid::parse_str(id).is_ok());
        if !good {
            return Err(Error::new(400, "wrong text"));
        }
        if self.body.len() > MAX_BODY {
            return Err(Error::new(413, "the text is too big, some pictures must go"));
        }
        if !serde_json::from_str::<serde_json::Value>(&self.body).is_ok_and(|body| body.is_object()) {
            return Err(Error::new(400, "wrong text"));
        }
        Ok(())
    }
}

fn to_draft(row: &Row) -> rusqlite::Result<Draft> {
    Ok(Draft {
        id: row.get("id")?,
        kind: row.get("kind")?,
        title: row.get("title")?,
        author: row.get("author")?,
        body: row.get("body")?,
        start: row.get("start")?,
        words: row.get("words")?,
        book_id: row.get("book_id")?,
        updated_at: row.get("updated_at")?,
    })
}

impl Library {
    /// The last changed one is the first. Without the bodies.
    pub fn drafts(&self) -> Result<Vec<Draft>> {
        let mut drafts = self.db.prepare_cached(
            "SELECT id, kind, title, author, '' AS body, start, words, book_id, updated_at FROM drafts
             WHERE deleted_at IS NULL ORDER BY updated_at DESC, id",
        )?;
        let drafts = drafts.query_map([], to_draft)?;
        Ok(drafts.collect::<rusqlite::Result<_>>()?)
    }

    pub fn draft(&self, id: &str) -> Result<Draft> {
        self.db
            .query_row("SELECT * FROM drafts WHERE id = ?1 AND deleted_at IS NULL", [id], to_draft)
            .optional()?
            .ok_or_else(|| Error::new(404, "there is no such text"))
    }

    /// The first time it makes the row. A text that was deleted, here or on another device, does not come back.
    pub fn save_draft(&mut self, draft: &Draft) -> Result<()> {
        draft.check()?;
        let saved = self.db.execute(
            "INSERT INTO drafts (id, kind, title, author, body, start, words, book_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
             ON CONFLICT (id) DO UPDATE SET kind = ?2, title = ?3, author = ?4, body = ?5, start = ?6, words = ?7,
               book_id = ?8, updated_at = MAX(?9, updated_at + 1)
             WHERE deleted_at IS NULL",
            params![
                draft.id,
                draft.kind,
                draft.title,
                draft.author,
                draft.body,
                draft.start,
                draft.words,
                draft.book_id,
                now()
            ],
        )?;
        if saved == 0 { Err(Error::new(404, "there is no such text")) } else { Ok(()) }
    }

    /// Into the trash, see trash.rs. The other devices get only the mark, without the text.
    pub fn delete_draft(&mut self, id: &str) -> Result<()> {
        let change = self.db.transaction()?;
        if change.prepare("SELECT 1 FROM drafts WHERE id = ?1 AND deleted_at IS NULL")?.exists([id])? {
            put_in_trash(&change, "draft", id)?;
        }
        change.execute(
            "UPDATE drafts SET body = '', start = '', deleted_at = ?2, updated_at = MAX(?2, updated_at + 1)
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id, now()],
        )?;
        Ok(change.commit()?)
    }
}
