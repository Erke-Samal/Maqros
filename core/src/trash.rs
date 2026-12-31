// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Deleted books. For 30 days a book keeps everything it had and can come back, after that only a mark stays for the
//! other devices. Its file in the folder of the reader is never destroyed, it stays in `.deleted`.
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
const KEEP_DAYS: i64 = 30;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedBook {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    pub size_bytes: u64,
    /// After so many days it is deleted forever.
    pub days_left: i64,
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
    db.execute("DELETE FROM reading_state WHERE book_id = ?1", [id])?;
    db.execute("DELETE FROM recognized WHERE book_id = ?1", [id])?;
    Ok(())
}

impl Library {
    /// Last deleted first.
    pub fn trash(&mut self) -> Result<Vec<TrashedBook>> {
        self.forget_old_books()?;
        let mut books = self.db.prepare_cached(
            "SELECT id, title, author, format, size_bytes, trashed_at FROM books
             WHERE deleted_at IS NOT NULL AND trashed_at IS NOT NULL ORDER BY trashed_at DESC, id",
        )?;
        let time = now();
        let books = books.query_map([], |row| {
            let passed = (time - row.get::<_, i64>(5)?).max(0) / DAY;
            Ok(TrashedBook {
                id: row.get(0)?,
                title: row.get(1)?,
                author: row.get(2)?,
                format: row.get(3)?,
                size_bytes: row.get(4)?,
                days_left: (KEEP_DAYS - passed).max(1),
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
        let book = self.trashed(id)?.ok_or_else(|| Error::new(404, "this book is not in the trash"))?;
        let change = self.db.transaction()?;
        forget_rows(&change, id)?;
        change.commit()?;
        self.remove_files(id, &book.format)?;
        self.clean_pictures()
    }

    pub(crate) fn forget_old_books(&mut self) -> Result<()> {
        let old: Vec<String> = {
            let mut old =
                self.db.prepare_cached("SELECT id FROM books WHERE trashed_at < ?1 AND deleted_at IS NOT NULL")?;
            let old = old.query_map([now() - KEEP_DAYS * DAY], |row| row.get(0))?;
            old.collect::<rusqlite::Result<_>>()?
        };
        old.iter().try_for_each(|id| self.forget_book(id))
    }
}
