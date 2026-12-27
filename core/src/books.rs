// SPDX-License-Identifier: AGPL-3.0-or-later
use crate::db::{Library, now, remove_file, write_file};
use crate::{Error, Result};
use rusqlite::{OptionalExtension, Row, params};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use uuid::{Uuid, uuid};

/// Never change it: ids of all books are made from it.
pub(crate) const BOOK_IDS: Uuid = uuid!("b2eef7c9-2252-4e4c-b796-0c7d62323637");

/// In JSON it is the same as the answer of the server.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    pub size_bytes: u64,
    pub position: Option<String>,
    pub progress: f64,
    pub favorite: bool,
    pub created_at: String,
    pub has_cover: bool,
}

pub struct NewBook {
    pub file_name: String,
    pub title: String,
    pub author: Option<String>,
}

const SELECT_BOOK: &str = "
  SELECT b.id, b.title, b.author, b.format, b.size_bytes, s.position, COALESCE(s.progress, 0) AS progress, b.favorite,
         strftime('%Y-%m-%dT%H:%M:%fZ', b.created_at / 1000.0, 'unixepoch') AS created_at, b.has_cover
  FROM books b
  LEFT JOIN reading_state s ON s.book_id = b.id AND s.device_id =
    (SELECT device_id FROM reading_state WHERE book_id = b.id ORDER BY updated_at DESC, device_id LIMIT 1)
  WHERE b.deleted_at IS NULL";

fn to_book(row: &Row) -> rusqlite::Result<Book> {
    Ok(Book {
        id: row.get("id")?,
        title: row.get("title")?,
        author: row.get("author")?,
        format: row.get("format")?,
        size_bytes: row.get("size_bytes")?,
        position: row.get("position")?,
        progress: row.get("progress")?,
        favorite: row.get("favorite")?,
        created_at: row.get("created_at")?,
        has_cover: row.get("has_cover")?,
    })
}

/// The first bytes say what the file really is. epub, cbz and fb2.zip are all zip inside,
/// only there the name decides.
pub(crate) fn detect_format(data: &[u8], name: &str) -> Option<&'static str> {
    let name = name.to_lowercase();
    if data.starts_with(b"%PDF-") {
        Some("pdf")
    } else if data.starts_with(b"AT&TFORM") {
        Some("djvu")
    } else if data.get(60..68) == Some(b"BOOKMOBI") {
        Some("mobi") // .mobi and .azw3
    } else if data.starts_with(b"PK\x03\x04") {
        if name.ends_with(".cbz") {
            Some("cbz")
        } else if name.ends_with(".fb2.zip") || name.ends_with(".fbz") {
            Some("fbz")
        } else {
            Some("epub")
        }
    } else if data[..data.len().min(2000)].windows(12).any(|part| part == b"<FictionBook") {
        Some("fb2")
    } else {
        None
    }
}

fn clean(text: &str) -> Option<String> {
    let text = text.trim_end_matches(|c: char| c.is_whitespace() || c == ';' || c == ',').trim_start();
    let text: String = text.chars().take(300).collect();
    (!text.is_empty()).then_some(text)
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

impl Library {
    /// First the file, then the row, so there is never a book without a file.
    pub fn add_book(&mut self, new: NewBook, data: &[u8]) -> Result<Book> {
        let format = detect_format(data, &new.file_name)
            .ok_or_else(|| Error::new(400, "supported: EPUB, PDF, DjVu, FB2, MOBI, AZW3, CBZ"))?;
        let sha256 = Sha256::digest(data);
        let id = Uuid::new_v5(&BOOK_IDS, &sha256).to_string();
        if self.find_book(&id)?.is_some() {
            return Err(Error::new(409, "this book is already in your library"));
        }

        let path = self.book_path(&id, format);
        write_file(&path, data)?;
        // the row of a deleted book comes back to life as a new book
        let added = self.db.execute(
            "INSERT INTO books (id, sha256, file_name, title, author, format, size_bytes, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
             ON CONFLICT (id) DO UPDATE SET file_name = excluded.file_name, title = excluded.title,
               author = excluded.author, format = excluded.format, favorite = 0, has_cover = 0,
               created_at = excluded.created_at, updated_at = excluded.updated_at, deleted_at = NULL",
            params![
                id,
                hex(&sha256),
                new.file_name,
                clean(&new.title).unwrap_or_else(|| "Untitled".into()),
                new.author.as_deref().and_then(clean),
                format,
                data.len() as u64,
                now()
            ],
        );
        if let Err(error) = added {
            drop(remove_file(&path)); // the first error is the important one
            return Err(error.into());
        }
        self.book(&id)
    }

    /// Last opened first.
    pub fn books(&self) -> Result<Vec<Book>> {
        let sql = format!("{SELECT_BOOK} ORDER BY COALESCE(s.opened_at, b.created_at) DESC, b.id");
        let mut books = self.db.prepare_cached(&sql)?;
        Ok(books.query_map([], to_book)?.collect::<rusqlite::Result<_>>()?)
    }

    pub fn book(&self, id: &str) -> Result<Book> {
        self.find_book(id)?.ok_or_else(|| Error::new(404, "book not found"))
    }

    fn find_book(&self, id: &str) -> Result<Option<Book>> {
        let mut book = self.db.prepare_cached(&format!("{SELECT_BOOK} AND b.id = ?1"))?;
        Ok(book.query_row([id], to_book).optional()?)
    }

    pub fn edit_book(&mut self, id: &str, title: &str, author: Option<&str>) -> Result<Book> {
        let title = clean(title).ok_or_else(|| Error::field("title", "write a title"))?;
        self.book(id)?;
        self.db.execute(
            "UPDATE books SET title = ?2, author = ?3, updated_at = ?4 WHERE id = ?1",
            params![id, title, author.and_then(clean), now()],
        )?;
        self.book(id)
    }

    pub fn set_favorite(&mut self, id: &str, on: bool) -> Result<Book> {
        self.book(id)?;
        self.db.execute("UPDATE books SET favorite = ?2, updated_at = ?3 WHERE id = ?1", params![id, on, now()])?;
        self.book(id)
    }

    pub fn save_progress(&mut self, id: &str, position: &str, progress: f64) -> Result<()> {
        if position.is_empty() || position.chars().count() > 2000 {
            return Err(Error::new(400, "position must be a text"));
        }
        if !(0.0..=1.0).contains(&progress) {
            return Err(Error::new(400, "progress must be a number 0..1"));
        }
        self.book(id)?;
        self.db.execute(
            "INSERT INTO reading_state (book_id, device_id, position, progress, opened_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)
             ON CONFLICT (book_id, device_id) DO UPDATE SET position = excluded.position,
               progress = excluded.progress, opened_at = excluded.opened_at, updated_at = excluded.updated_at",
            params![id, self.device_id, position, progress, now()],
        )?;
        Ok(())
    }

    /// The notes go with the book, the words and the reading time stay.
    pub fn delete_book(&mut self, id: &str) -> Result<()> {
        let book = self.book(id)?;
        let time = now();
        let change = self.db.transaction()?;
        change.execute("UPDATE books SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1", params![id, time])?;
        change.execute(
            "UPDATE notes SET deleted_at = ?2, updated_at = ?2 WHERE book_id = ?1 AND deleted_at IS NULL",
            params![id, time],
        )?;
        change.execute("DELETE FROM reading_state WHERE book_id = ?1", [id])?;
        change.commit()?;
        self.remove_files(id, &book.format)
    }

    /// Bytes from..to, `to` is not included. Big PDF files are read this way.
    pub fn read_part(&self, id: &str, from: u64, to: u64) -> Result<Vec<u8>> {
        let book = self.book(id)?;
        let to = to.min(book.size_bytes);
        if from >= to {
            return Err(Error::new(416, "this file has no such bytes"));
        }
        let mut file = File::open(self.book_path(id, &book.format))?;
        file.seek(SeekFrom::Start(from))?;
        let mut data = vec![0; (to - from) as usize];
        file.read_exact(&mut data)?;
        Ok(data)
    }

    pub fn cover(&self, id: &str) -> Result<Vec<u8>> {
        if !self.book(id)?.has_cover {
            return Err(Error::new(404, "no cover"));
        }
        Ok(fs::read(self.cover_path(id))?)
    }

    pub fn set_cover(&mut self, id: &str, jpeg: &[u8]) -> Result<()> {
        if !jpeg.starts_with(b"\xff\xd8") {
            return Err(Error::new(400, "cover must be a jpeg"));
        }
        self.book(id)?;
        write_file(&self.cover_path(id), jpeg)?;
        self.db.execute("UPDATE books SET has_cover = 1, updated_at = ?2 WHERE id = ?1", params![id, now()])?;
        Ok(())
    }

    // only for ids from the database: an id from the window could be "../../something"
    fn book_path(&self, id: &str, format: &str) -> PathBuf {
        self.dir.join("books").join(format!("{id}.{format}"))
    }

    fn cover_path(&self, id: &str) -> PathBuf {
        self.dir.join("covers").join(format!("{id}.jpg"))
    }

    pub(crate) fn remove_files(&self, id: &str, format: &str) -> Result<()> {
        remove_file(&self.book_path(id, format))?;
        remove_file(&self.cover_path(id))
    }
}
