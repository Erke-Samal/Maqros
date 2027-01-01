// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use crate::db::{Library, now};
use crate::trash::put_in_trash;
use crate::{Error, Result};
use rusqlite::{OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

const KINDS: [&str; 3] = ["bookmark", "highlight", "thought"];
const COLORS: [&str; 10] = ["yellow", "green", "blue", "pink", "orange", "purple", "red", "teal", "brown", "gray"];
const STYLES: [&str; 3] = ["line", "wave", "strike"];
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
    /// Of the printed book, as it is written there: "45" or "xii".
    pub page: Option<String>,
    pub quote: Option<String>,
    pub text: Option<String>,
    pub color: String,
    /// None = a marker.
    pub style: Option<String>,
    pub created_at: String,
    /// With a question the note comes again in the review, the quote and the text are the answer.
    pub question: Option<String>,
    pub links: Vec<Linked>,
    /// A picture cut out of the page, see pictures.rs. Then the quote is empty.
    pub has_picture: bool,
}

/// Another note that belongs to this one, with as much as a link to it shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Linked {
    pub id: String,
    #[serde(rename = "ebookId")]
    pub book_id: Option<String>,
    pub book_title: Option<String>,
    pub position: Option<String>,
    /// The beginning of its text.
    pub text: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NewNote {
    pub kind: String,
    #[serde(rename = "ebookId")]
    pub book_id: Option<String>,
    pub position: Option<String>,
    pub chapter: Option<String>,
    pub page: Option<String>,
    pub quote: Option<String>,
    /// A few letters before and after the quote.
    pub prefix: Option<String>,
    pub suffix: Option<String>,
    pub text: Option<String>,
    pub color: Option<String>,
    pub style: Option<String>,
}

const SELECT_NOTE: &str = "
  SELECT n.id, n.kind, n.book_id, b.title AS book_title, b.author AS book_author, n.position, n.chapter,
         n.paper_page, n.quote, n.text, n.color, n.style, n.shade, strftime('%Y-%m-%dT%H:%M:%fZ', n.created_at / 1000.0, 'unixepoch') AS created_at,
         n.question, n.has_picture = 1 AS has_picture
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
        page: row.get("paper_page")?,
        quote: row.get("quote")?,
        text: row.get("text")?,
        color: shown_color(row.get("color")?, row.get("shade")?),
        style: row.get("style")?,
        created_at: row.get("created_at")?,
        question: row.get("question")?,
        links: Vec::new(),
        has_picture: row.get::<_, Option<bool>>("has_picture")?.unwrap_or_default(),
    })
}

/// The table takes only the first four colors: (what it keeps, the real one if it is newer).
fn kept_color(color: &str) -> (&str, Option<&str>) {
    match color {
        "orange" | "brown" => ("yellow", Some(color)),
        "purple" | "gray" => ("blue", Some(color)),
        "red" => ("pink", Some(color)),
        "teal" => ("green", Some(color)),
        _ => (color, None),
    }
}

/// An older program changes only the first one, then the other is not true any more.
fn shown_color(color: String, shade: Option<String>) -> String {
    shade.filter(|shade| kept_color(shade) == (color.as_str(), Some(shade))).unwrap_or(color)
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

fn check_style(style: &str) -> Option<(&'static str, String)> {
    (!style.is_empty() && !STYLES.contains(&style))
        .then(|| ("style", format!("style must be one of {}", STYLES.join(", "))))
}

impl Library {
    /// Newest first. With a book only its notes.
    pub fn notes(&self, book_id: Option<&str>) -> Result<Vec<Note>> {
        let sql = format!("{SELECT_NOTE} AND (?1 IS NULL OR n.book_id = ?1) ORDER BY n.created_at DESC, n.rowid DESC");
        let mut notes = self.db.prepare_cached(&sql)?;
        let mut notes = notes.query_map([book_id], to_note)?.collect::<rusqlite::Result<Vec<_>>>()?;
        self.add_links(&mut notes)?;
        Ok(notes)
    }

    fn add_links(&self, notes: &mut [Note]) -> Result<()> {
        let mut links: HashMap<String, Vec<Linked>> = HashMap::new();
        let only = if let [note] = &notes { Some(note.id.as_str()) } else { None };
        let mut rows = self.db.prepare_cached(
            "SELECT l.here, n.id, n.book_id, b.title, n.position,
               substr(COALESCE(n.question, n.text, NULLIF(n.quote, ''), n.chapter, ''), 1, 120)
             FROM (SELECT one AS here, other AS there, updated_at FROM note_links WHERE deleted_at IS NULL
                   UNION ALL SELECT other, one, updated_at FROM note_links WHERE deleted_at IS NULL) l
             JOIN notes n ON n.id = l.there AND n.deleted_at IS NULL
             LEFT JOIN books b ON b.id = n.book_id
             WHERE ?1 IS NULL OR l.here = ?1 ORDER BY l.updated_at, n.id",
        )?;
        let mut rows = rows.query([only])?;
        while let Some(row) = rows.next()? {
            links.entry(row.get(0)?).or_default().push(Linked {
                id: row.get(1)?,
                book_id: row.get(2)?,
                book_title: row.get(3)?,
                position: row.get(4)?,
                text: row.get(5)?,
            });
        }
        for note in notes {
            note.links = links.remove(&note.id).unwrap_or_default();
        }
        Ok(())
    }

    pub(crate) fn note(&self, id: &str) -> Result<Note> {
        let mut note = self.db.prepare_cached(&format!("{SELECT_NOTE} AND n.id = ?1"))?;
        let note = note.query_row([id], to_note).optional()?;
        let mut note = note.ok_or_else(|| Error::new(404, "note not found"))?;
        self.add_links(std::slice::from_mut(&mut note))?;
        Ok(note)
    }

    pub fn add_note(&mut self, new: NewNote) -> Result<Note> {
        self.insert_note(&Uuid::new_v4().to_string(), new, false)
    }

    pub(crate) fn insert_note(&mut self, id: &str, new: NewNote, has_picture: bool) -> Result<Note> {
        let kind = new.kind.as_str();
        let position = trimmed(new.position.as_deref());
        // the table wants a quote in every highlight
        let quote = if has_picture { Some(String::new()) } else { trimmed(new.quote.as_deref()) };
        let text = trimmed(new.text.as_deref());
        let color = new.color.as_deref().unwrap_or("yellow");
        let style = new.style.as_deref().unwrap_or_default();

        let mut wrong = Vec::new();
        if !KINDS.contains(&kind) || (has_picture && kind != "highlight") {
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
        wrong.extend(check_style(style));
        wrong.extend(check_text(kind, &text));
        Error::check(&wrong)?;
        if let Some(book) = &new.book_id {
            self.book(book)?;
        }

        let (color, shade) = kept_color(color);
        self.db.execute(
            "INSERT INTO notes (id, book_id, kind, position, paper_page, chapter, quote, prefix, suffix, text, color,
               anki_guid, created_at, updated_at, has_picture, style, shade)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13, ?14, NULLIF(?15, ''), ?16)",
            params![
                id,
                new.book_id,
                kind,
                position,
                trimmed(new.page.as_deref()).map(|text| cut(text, 20)),
                trimmed(new.chapter.as_deref()).map(|text| cut(text, 300)),
                quote,
                new.prefix.map(|text| cut(text, 100)),
                new.suffix.map(|text| cut(text, 100)),
                text,
                color,
                format!("maqros-{id}"),
                now(),
                has_picture.then_some(1),
                style,
                shade
            ],
        )?;
        self.note(id)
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
        let (color, shade) = kept_color(color);
        self.db.execute(
            "UPDATE notes SET text = ?2, color = ?3, shade = ?5, updated_at = MAX(?4, updated_at + 1) WHERE id = ?1",
            params![id, text, color, now(), shade],
        )?;
        self.note(id)
    }

    /// A line under the words instead of a marker. An empty style = the marker again.
    pub fn style_note(&mut self, id: &str, style: &str) -> Result<Note> {
        self.note(id)?;
        Error::check(&check_style(style).into_iter().collect::<Vec<_>>())?;
        self.db.execute(
            "UPDATE notes SET style = NULLIF(?2, ''), updated_at = MAX(?3, updated_at + 1) WHERE id = ?1",
            params![id, style, now()],
        )?;
        self.note(id)
    }

    /// Makes a card from the note. An empty question takes it out of the review, its answers stay.
    pub fn ask_note(&mut self, id: &str, question: &str) -> Result<Note> {
        let old = self.note(id)?;
        let question = trimmed(Some(question));
        let mut wrong = Vec::new();
        if question.is_some() && old.kind == "bookmark" && old.text.is_none() {
            wrong.push(("question", "a bookmark has no answer, write a comment first".into()));
        } else if longer(&question, 1000) {
            wrong.push(("question", "question too long (max 1000)".into()));
        }
        Error::check(&wrong)?;
        self.db.execute(
            "UPDATE notes SET question = ?2, updated_at = MAX(?3, updated_at + 1) WHERE id = ?1",
            params![id, question, now()],
        )?;
        self.note(id)
    }

    /// Two notes that belong together. The link is seen from both of them.
    pub fn link_notes(&mut self, id: &str, other: &str, on: bool) -> Result<Note> {
        self.note(id)?;
        self.note(other)?;
        if id == other {
            return Err(Error::field("other", "a note can not be linked to itself"));
        }
        let time = now();
        self.db.execute(
            "INSERT INTO note_links (one, other, updated_at, deleted_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (one, other) DO UPDATE SET deleted_at = excluded.deleted_at,
               updated_at = MAX(excluded.updated_at, note_links.updated_at + 1)",
            params![id.min(other), id.max(other), time, (!on).then_some(time)],
        )?;
        self.note(id)
    }

    /// Into the trash, see trash.rs. A picture waits there too.
    pub fn delete_note(&mut self, id: &str) -> Result<()> {
        let note = self.note(id)?;
        let change = self.db.transaction()?;
        // a bookmark without words is made again with one tap
        if note.kind != "bookmark" || note.text.is_some() {
            put_in_trash(&change, "note", id)?;
        }
        change.execute(
            "UPDATE notes SET deleted_at = ?2, updated_at = MAX(?2, updated_at + 1) WHERE id = ?1",
            params![id, now()],
        )?;
        Ok(change.commit()?)
    }
}
