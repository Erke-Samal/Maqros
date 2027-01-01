// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! What was deleted: books, notes, words and texts. For two weeks, or as long as the reader wants, a book keeps
//! everything it had and can come back, after that only a mark stays for the other devices. Its file in the folder of the reader is never destroyed, it stays in `.deleted`.
use crate::books::{BOOK_IDS, Book};
use crate::db::{Library, now, remove_file};
use crate::folder::{DELETED, ending, free_name, move_file, readable_name, sha256};
use crate::{Error, Result};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const DAY: i64 = 24 * 60 * 60 * 1000;
const KEEP_DAYS: i64 = 14;
const SETTING: &str = "local.trash_days";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedBook {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    pub size_bytes: u64,
    /// After so many days it is deleted forever. None = the trash keeps everything.
    pub days_left: Option<i64>,
}

/// A note, a word or a text of the reader.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedThing {
    /// note, word or draft
    pub kind: String,
    pub id: String,
    /// The first words. Empty for a picture and for a text without a title.
    pub text: String,
    pub book: Option<String>,
    pub has_picture: bool,
    pub days_left: Option<i64>,
}

/// Before the row gets its mark: a deleted text is empty.
pub(crate) fn put_in_trash(db: &Connection, kind: &str, id: &str) -> Result<()> {
    db.execute("INSERT OR REPLACE INTO trash (kind, id, trashed_at) VALUES (?1, ?2, ?3)", params![kind, id, now()])?;
    if kind == "draft" {
        db.execute(
            "UPDATE trash SET (body, start) = (SELECT body, start FROM drafts WHERE id = ?1)
             WHERE kind = 'draft' AND id = ?1",
            [id],
        )?;
    }
    Ok(())
}

fn days_left(keep: i64, trashed_at: i64) -> Option<i64> {
    (keep > 0).then(|| (keep - (now() - trashed_at).div_euclid(DAY)).max(1))
}

/// What is needed to bring a book back.
struct Trashed {
    title: String,
    author: Option<String>,
    format: String,
    size: u64,
    file: Option<String>,
    trash_file: Option<String>,
}

fn is_book(path: &Path, id: &str) -> bool {
    path.is_file() && sha256(path).is_ok_and(|hash| Uuid::new_v5(&BOOK_IDS, &hash).to_string() == id)
}

/// Only the mark for the other devices stays. The files go after that.
pub(crate) fn forget_rows(db: &Connection, id: &str) -> Result<()> {
    db.execute("UPDATE books SET trashed_at = NULL, trash_file = NULL WHERE id = ?1", [id])?;
    db.execute("UPDATE ink SET points = '' WHERE book_id = ?1 AND deleted_at IS NOT NULL AND points <> ''", [id])?;
    db.execute("DELETE FROM trash WHERE kind = 'note' AND id IN (SELECT id FROM notes WHERE book_id = ?1)", [id])?;
    db.execute("DELETE FROM reading_state WHERE book_id = ?1", [id])?;
    db.execute("DELETE FROM recognized WHERE book_id = ?1", [id])?;
    Ok(())
}

impl Library {
    /// Last deleted first.
    pub fn trash(&mut self) -> Result<Vec<TrashedBook>> {
        self.forget_old()?;
        let keep = self.trash_days()?;
        let mut books = self.db.prepare_cached(
            "SELECT id, title, author, format, size_bytes, trashed_at FROM books
             WHERE deleted_at IS NOT NULL AND trashed_at IS NOT NULL ORDER BY trashed_at DESC, id",
        )?;
        let books = books.query_map([], |row| {
            Ok(TrashedBook {
                id: row.get(0)?,
                title: row.get(1)?,
                author: row.get(2)?,
                format: row.get(3)?,
                size_bytes: row.get(4)?,
                days_left: days_left(keep, row.get(5)?),
            })
        })?;
        Ok(books.collect::<rusqlite::Result<_>>()?)
    }

    fn trashed(&self, id: &str) -> Result<Option<Trashed>> {
        let mut book = self.db.prepare_cached(
            "SELECT title, author, format, size_bytes, file, trash_file FROM books
             WHERE id = ?1 AND deleted_at IS NOT NULL AND trashed_at IS NOT NULL",
        )?;
        let book = book.query_row([id], |row| {
            Ok(Trashed {
                title: row.get(0)?,
                author: row.get(1)?,
                format: row.get(2)?,
                size: row.get(3)?,
                file: row.get(4)?,
                trash_file: row.get(5)?,
            })
        });
        Ok(book.optional()?)
    }

    /// The id, the format and the file of every book that can come back.
    pub(crate) fn trashed_files(&self) -> Result<Vec<(String, String, PathBuf)>> {
        let mut ids =
            self.db.prepare("SELECT id FROM books WHERE deleted_at IS NOT NULL AND trashed_at IS NOT NULL")?;
        let ids = ids.query_map([], |row| row.get(0))?.collect::<rusqlite::Result<Vec<String>>>()?;
        let mut files = Vec::new();
        for id in ids {
            if self.parts(&id)?.is_some() {
                continue; // it has its own folder
            }
            if let Some(book) = self.trashed(&id)?
                && let Some(path) = self.trashed_file(&id, &book)?
            {
                files.push((id, book.format, path));
            }
        }
        Ok(files)
    }

    pub(crate) fn is_trashed(&self, id: &str) -> Result<bool> {
        Ok(self.trashed(id)?.is_some())
    }

    /// The book as it was: the file, the place, the notes that went with it.
    pub fn restore_book(&mut self, id: &str) -> Result<Book> {
        let book = self.trashed(id)?.ok_or_else(|| Error::new(404, "this book is not in the trash"))?;
        if self.folder.is_some() {
            self.check_folder()?;
        }
        if let Some(parts) = self.parts(id)? {
            if self.find_audio(id, &parts).is_none() {
                return Err(Error::new(410, "the files of this book are gone, add them again and the notes come back"));
            }
            return self.restore_rows(id, None, book.size);
        }
        let from = self.trashed_file(id, &book)?.ok_or_else(|| {
            Error::new(410, "the file of this book is gone, add the file again and the notes come back")
        })?;
        let (to, file) = self.place_again(id, &book, &from);
        if from != to {
            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent)?;
            }
            move_file(&from, &to)?;
        }
        let size = fs::metadata(&to).map(|info| info.len()).map_err(Error::from);
        size.and_then(|size| self.restore_rows(id, file.as_deref(), size)).inspect_err(|_| {
            if from != to {
                drop(move_file(&to, &from)); // the first error is the important one
            }
        })
    }

    fn trashed_file(&self, id: &str, book: &Trashed) -> Result<Option<PathBuf>> {
        let own = self.own_path(id, &book.format);
        if own.is_file() {
            return Ok(Some(own));
        }
        // the reader or a cloud took it back already
        if let (Some(folder), Some(file)) = (&self.folder, &book.file)
            && is_book(&folder.join(file), id)
        {
            return Ok(Some(folder.join(file)));
        }
        let same_size = |path: &Path| fs::metadata(path).is_ok_and(|info| info.is_file() && info.len() == book.size);
        if let Some(path) = book.trash_file.as_deref().map(PathBuf::from)
            && (same_size(&path) || is_book(&path, id))
        {
            return Ok(Some(path));
        }
        // another device put it away and a cloud brought it here
        let deleted = self.folder.iter().filter_map(|folder| fs::read_dir(folder.join(DELETED)).ok()).flatten();
        let mut paths = deleted.flatten().map(|entry| entry.path());
        Ok(paths.find(|path| same_size(path) && is_book(path, id)))
    }

    /// The old name if nobody took it.
    fn place_again(&self, id: &str, book: &Trashed, from: &Path) -> (PathBuf, Option<String>) {
        let Some(folder) = &self.folder else { return (self.own_path(id, &book.format), None) };
        if let Some(file) = &book.file {
            let to = folder.join(file);
            if to == from || fs::symlink_metadata(&to).is_err() {
                return (to, Some(file.clone()));
            }
        }
        let name = free_name(folder, &readable_name(&book.title, book.author.as_deref()), ending(&book.format));
        (folder.join(&name), Some(name))
    }

    /// The file is in its place already.
    pub(crate) fn restore_rows(&mut self, id: &str, file: Option<&str>, size: u64) -> Result<Book> {
        let time = now();
        let has_cover = self.cover_path(id).is_file();
        let change = self.db.transaction()?;
        // what the reader had deleted before the book stays deleted
        for (table, only) in [("notes", ""), ("ink", " AND points <> ''")] {
            change.execute(
                &format!(
                    "UPDATE {table} SET deleted_at = NULL, updated_at = MAX(?2, updated_at + 1)
                     WHERE book_id = ?1 AND deleted_at >= (SELECT deleted_at FROM books WHERE id = ?1){only}"
                ),
                params![id, time],
            )?;
        }
        change.execute(
            "UPDATE books SET deleted_at = NULL, trashed_at = NULL, trash_file = NULL, file = ?2, size_bytes = ?3,
               has_cover = ?4, updated_at = MAX(?5, updated_at + 1) WHERE id = ?1",
            params![id, file, size, has_cover, time],
        )?;
        change.commit()?;
        let book = self.book(id)?;
        if file.is_some() {
            // it was deleted before the reader chose a folder
            remove_file(&self.own_path(id, &book.format))?;
        }
        Ok(book)
    }

    /// Deletes a book from the trash forever.
    pub fn forget_book(&mut self, id: &str) -> Result<()> {
        self.forget(id)?;
        self.put_audio_away(id)
    }

    fn forget(&mut self, id: &str) -> Result<()> {
        let book = self.trashed(id)?.ok_or_else(|| Error::new(404, "this book is not in the trash"))?;
        let change = self.db.transaction()?;
        forget_rows(&change, id)?;
        change.commit()?;
        self.remove_files(id, &book.format)?;
        self.clean_pictures()
    }

    /// 0 = nothing goes away by itself.
    pub fn trash_days(&self) -> Result<i64> {
        let days: Option<String> =
            self.db.query_row("SELECT value FROM settings WHERE key = ?1", [SETTING], |row| row.get(0)).optional()?;
        Ok(days.and_then(|days| days.parse().ok()).unwrap_or(KEEP_DAYS))
    }

    pub fn set_trash_days(&mut self, days: i64) -> Result<()> {
        if !(0..=3650).contains(&days) {
            return Err(Error::new(400, "wrong number of days"));
        }
        self.db.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, 0)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            params![SETTING, days.to_string()],
        )?;
        Ok(())
    }

    /// Notes, words and texts, last deleted first. What came back on another device is not here any more.
    pub fn trashed_things(&mut self) -> Result<Vec<TrashedThing>> {
        self.forget_old()?;
        let keep = self.trash_days()?;
        let mut things = self.db.prepare_cached(
            "SELECT t.kind, t.id, substr(COALESCE(NULLIF(n.text, ''), NULLIF(n.quote, ''), NULLIF(n.question, ''), ''), 1, 300)
               AS text, b.title AS book, COALESCE(n.has_picture, 0) AS has_picture, t.trashed_at AS time
             FROM trash t JOIN notes n ON n.id = t.id LEFT JOIN books b ON b.id = n.book_id
             WHERE t.kind = 'note' AND n.deleted_at IS NOT NULL
             UNION ALL
             SELECT t.kind, t.id, w.word, b.title, 0, t.trashed_at
             FROM trash t JOIN words w ON w.id = t.id LEFT JOIN books b ON b.id = w.book_id
             WHERE t.kind = 'word' AND w.deleted_at IS NOT NULL
             UNION ALL
             SELECT t.kind, t.id, d.title, NULL, 0, t.trashed_at
             FROM trash t JOIN drafts d ON d.id = t.id WHERE t.kind = 'draft' AND d.deleted_at IS NOT NULL
             ORDER BY time DESC, 2",
        )?;
        let things = things.query_map([], |row| {
            Ok(TrashedThing {
                kind: row.get(0)?,
                id: row.get(1)?,
                text: row.get(2)?,
                book: row.get(3)?,
                has_picture: row.get(4)?,
                days_left: days_left(keep, row.get(5)?),
            })
        })?;
        Ok(things.collect::<rusqlite::Result<_>>()?)
    }

    /// Is it in the trash, and not alive again? The kind is then one of the three.
    fn check_thing(&self, kind: &str, id: &str) -> Result<()> {
        let table = match kind {
            "note" => "notes",
            "word" => "words",
            "draft" => "drafts",
            _ => return Err(Error::new(404, "this is not in the trash")),
        };
        let here = format!(
            "SELECT 1 FROM trash t JOIN {table} x ON x.id = t.id WHERE t.kind = ?1 AND t.id = ?2 AND x.deleted_at IS NOT NULL"
        );
        if self.db.prepare_cached(&here)?.exists([kind, id])? {
            Ok(())
        } else {
            Err(Error::new(404, "this is not in the trash"))
        }
    }

    pub fn restore_thing(&mut self, kind: &str, id: &str) -> Result<()> {
        self.check_thing(kind, id)?;
        let time = now();
        let change = self.db.transaction()?;
        match kind {
            "note" => {
                let lost = "SELECT 1 FROM notes n JOIN books b ON b.id = n.book_id WHERE n.id = ?1 AND b.deleted_at IS NOT NULL";
                if change.prepare(lost)?.exists([id])? {
                    return Err(Error::new(409, "the book of this note is deleted too, return the book first"));
                }
                change.execute(
                    "UPDATE notes SET deleted_at = NULL, updated_at = MAX(?2, updated_at + 1) WHERE id = ?1",
                    params![id, time],
                )?;
            }
            "word" => {
                let again =
                    "SELECT 1 FROM words old JOIN words new ON new.lang = old.lang AND new.word_key = old.word_key
                             WHERE old.id = ?1 AND new.deleted_at IS NULL";
                if change.prepare(again)?.exists([id])? {
                    return Err(Error::new(409, "this word is already in your list"));
                }
                change.execute(
                    "UPDATE words SET deleted_at = NULL, updated_at = MAX(?2, updated_at + 1) WHERE id = ?1",
                    params![id, time],
                )?;
            }
            _ => {
                change.execute(
                    "UPDATE drafts SET (body, start) = (SELECT body, start FROM trash WHERE kind = 'draft' AND id = ?1),
                       deleted_at = NULL, updated_at = MAX(?2, updated_at + 1) WHERE id = ?1",
                    params![id, time],
                )?;
            }
        }
        change.execute("DELETE FROM trash WHERE kind = ?1 AND id = ?2", [kind, id])?;
        Ok(change.commit()?)
    }

    pub fn forget_thing(&mut self, kind: &str, id: &str) -> Result<()> {
        self.check_thing(kind, id)?;
        self.db.execute("DELETE FROM trash WHERE kind = ?1 AND id = ?2", [kind, id])?;
        self.clean_pictures()
    }

    /// Everything in the trash is deleted forever.
    pub fn empty_trash(&mut self) -> Result<()> {
        for book in self.trash()? {
            self.forget_book(&book.id)?;
        }
        self.db.execute("DELETE FROM trash", [])?;
        self.clean_pictures()
    }

    /// How many things were deleted forever because their time was over, since the last question.
    pub fn take_gone(&mut self) -> usize {
        std::mem::take(&mut self.gone)
    }

    pub(crate) fn forget_old(&mut self) -> Result<()> {
        let keep = self.trash_days()?;
        if keep == 0 {
            return Ok(());
        }
        let time = now() - keep * DAY;
        let old: Vec<String> = {
            let mut old =
                self.db.prepare_cached("SELECT id FROM books WHERE trashed_at < ?1 AND deleted_at IS NOT NULL")?;
            let old = old.query_map([time], |row| row.get(0))?;
            old.collect::<rusqlite::Result<_>>()?
        };
        for id in old {
            self.forget(&id)?; // the common folder waits for the next sync
            self.gone += 1;
        }
        let things = self.db.execute("DELETE FROM trash WHERE trashed_at < ?1", [time])?;
        if things > 0 {
            self.gone += things;
            self.clean_pictures()?;
        }
        Ok(())
    }
}
