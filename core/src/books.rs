// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use crate::db::{Library, now, remove_file, write_file};
use crate::folder::{first_bytes, read_bytes, sha256, take};
use crate::{Error, Result};
use rusqlite::{OptionalExtension, Row, params};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::{Uuid, uuid};

const MAX_SHELVES: usize = 50;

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
    pub finished: bool,
    pub created_at: String,
    pub has_cover: bool,
    pub series: Option<String>,
    pub series_number: Option<f64>,
    pub shelves: Vec<String>,
    pub language: Option<String>,
    pub year: Option<i64>,
    pub publisher: Option<String>,
    pub genres: Vec<String>,
    /// Only a book to listen to has it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_seconds: Option<f64>,
    #[serde(skip)] // the page does not need to know where the files are
    pub(crate) file: Option<String>,
}

pub struct NewBook {
    pub file_name: String,
    pub title: String,
    pub author: Option<String>,
}

const SELECT_BOOK: &str = "
  SELECT b.id, b.title, b.author, b.format, b.size_bytes, s.position, COALESCE(s.progress, 0) AS progress, b.favorite,
         b.finished_at IS NOT NULL AS finished,
         strftime('%Y-%m-%dT%H:%M:%fZ', b.created_at / 1000.0, 'unixepoch') AS created_at, b.has_cover, b.file,
         b.series, b.series_number, b.shelves, NULLIF(b.language, '') AS language, NULLIF(b.year, 0) AS year,
         NULLIF(b.publisher, '') AS publisher, b.genres, a.seconds AS audio_seconds
  FROM books b
  LEFT JOIN audio a ON a.book_id = b.id
  LEFT JOIN reading_state s ON s.book_id = b.id AND s.device_id =
    (SELECT device_id FROM reading_state WHERE book_id = b.id ORDER BY updated_at DESC, device_id LIMIT 1)
  WHERE b.deleted_at IS NULL";

fn names(row: &Row, column: &str) -> rusqlite::Result<Vec<String>> {
    let names: Option<String> = row.get(column)?;
    Ok(names.and_then(|names| serde_json::from_str(&names).ok()).unwrap_or_default())
}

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
        finished: row.get("finished")?,
        created_at: row.get("created_at")?,
        has_cover: row.get("has_cover")?,
        series: row.get("series")?,
        series_number: row.get("series_number")?,
        shelves: names(row, "shelves")?,
        language: row.get("language")?,
        year: row.get("year")?,
        publisher: row.get("publisher")?,
        genres: names(row, "genres")?,
        audio_seconds: row.get("audio_seconds")?,
        file: row.get("file")?,
    })
}

/// Everything that a file in the library can be. The format is a part of the path, so there is nothing else.
pub(crate) const FORMATS: [&str; 18] = [
    "epub", "pdf", "djvu", "fb2", "fbz", "mobi", "cbz", "cbr", "cb7", "cbt", "docx", "odt", "rtf", "chm", "pdb", "txt",
    "md", "html",
];

/// Many .cbr are a zip with another name, and the other way round.
fn is_comic(name: &str) -> bool {
    [".cbz", ".cbr", ".cb7", ".cbt"].iter().any(|ending| name.ends_with(ending))
}

/// The first bytes say what the file really is. epub, cbz and fb2.zip are all zip inside, and a text has no sign
/// at all, only there the name decides.
pub(crate) fn detect_format(data: &[u8], name: &str) -> Option<&'static str> {
    let name = name.to_lowercase();
    if data.starts_with(b"%PDF-") {
        Some("pdf")
    } else if data.starts_with(b"AT&TFORM") {
        Some("djvu")
    } else if data.get(60..68) == Some(b"BOOKMOBI") {
        Some("mobi") // .mobi and .azw3
    } else if data.get(60..68) == Some(b"TEXtREAd") {
        Some("pdb")
    } else if data.starts_with(b"ITSF") {
        Some("chm")
    } else if data.starts_with(b"PK\x03\x04") {
        if is_comic(&name) {
            Some("cbz")
        } else if name.ends_with(".docx") {
            Some("docx")
        } else if name.ends_with(".odt") {
            Some("odt")
        } else if name.ends_with(".fb2.zip") || name.ends_with(".fbz") {
            Some("fbz")
        } else {
            Some("epub")
        }
    } else if data.starts_with(b"Rar!\x1a\x07") {
        is_comic(&name).then_some("cbr")
    } else if data.starts_with(b"7z\xbc\xaf\x27\x1c") {
        is_comic(&name).then_some("cb7")
    } else if data.get(257..262) == Some(b"ustar") {
        is_comic(&name).then_some("cbt")
    } else if data.starts_with(b"{\\rtf") {
        Some("rtf")
    } else if data[..data.len().min(2000)].windows(12).any(|part| part == b"<FictionBook") {
        Some("fb2")
    } else {
        text_format(data, &name)
    }
}

fn text_format(data: &[u8], name: &str) -> Option<&'static str> {
    // two bytes for a letter, a program begins with other ones
    let utf16 = data.starts_with(b"\xff\xfe") || data.starts_with(b"\xfe\xff");
    if data.is_empty() || (!utf16 && data[..data.len().min(4096)].contains(&0)) {
        return None;
    }
    match name.rsplit_once('.')?.1 {
        "txt" => Some("txt"),
        "md" | "markdown" => Some("md"),
        "html" | "htm" | "xhtml" => Some("html"),
        _ => None,
    }
}

pub(crate) fn clean(text: &str) -> Option<String> {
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
        self.add(new, data, data.len() as u64, &Sha256::digest(data), |path| write_file(path, data))
    }

    /// The same for a file on the disk, it is never in memory as a whole. The file moves into the library.
    pub fn add_book_from(&mut self, new: NewBook, from: &Path) -> Result<Book> {
        let size = fs::metadata(from)?.len();
        self.add(new, &first_bytes(from)?, size, &sha256(from)?, |path| take(from, path))
    }

    pub(crate) fn add(
        &mut self,
        new: NewBook,
        start: &[u8],
        size: u64,
        sha256: &[u8],
        put: impl FnOnce(&Path) -> Result<()>,
    ) -> Result<Book> {
        let format = detect_format(start, &new.file_name).ok_or_else(|| {
            Error::new(
                400,
                "supported: EPUB, PDF, DjVu, FB2, MOBI, AZW3, CBZ, CBR, CB7, CBT, DOCX, ODT, RTF, CHM, PDB, TXT, MD, HTML",
            )
        })?;
        let id = Uuid::new_v5(&BOOK_IDS, sha256).to_string();
        if let Some(book) = self.find_book(&id)? {
            if self.is_here(&book) {
                return Err(Error::new(409, "this book is already in your library"));
            }
            // its file was lost, after a backup without books for example
            let (path, file) = self.new_place(&id, &book.format, &book.title, book.author.as_deref())?;
            put(&path)?;
            self.db.execute("UPDATE books SET file = ?2 WHERE id = ?1", params![id, file])?;
            return self.book(&id);
        }
        if self.is_trashed(&id)? {
            match self.restore_book(&id) {
                Err(error) if error.status == 410 => {} // its file is gone, here is a new one
                result => return result,
            }
        }

        let (title, author) = (clean(&new.title), new.author.as_deref().and_then(clean));
        let title = title.as_deref().unwrap_or("Untitled");
        let (path, file) = self.new_place(&id, format, title, author.as_deref())?;
        put(&path)?;
        self.add_row(&new.file_name, title, author.as_deref(), format, size, sha256, file.as_deref(), false)
            .inspect_err(|_| drop(remove_file(&path))) // the first error is the important one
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

    pub(crate) fn find_book(&self, id: &str) -> Result<Option<Book>> {
        let mut book = self.db.prepare_cached(&format!("{SELECT_BOOK} AND b.id = ?1"))?;
        Ok(book.query_row([id], to_book).optional()?)
    }

    /// Is its file in its place? A folder that is away, on another disk for example, is not a loss.
    pub(crate) fn is_here(&self, book: &Book) -> bool {
        if book.audio_seconds.is_some() {
            return self.audio(&book.id).is_ok_and(|audio| audio.here);
        }
        (book.file.is_some() && self.check_folder().is_err()) || self.book_path(book).is_file()
    }

    pub(crate) fn book_of(&self, sha256: &[u8]) -> Result<Option<Book>> {
        self.find_book(&Uuid::new_v5(&BOOK_IDS, sha256).to_string())
    }

    /// Did the reader say something about the shelves of this book?
    pub(crate) fn is_arranged(&self, id: &str) -> Result<bool> {
        Ok(self.db.query_row("SELECT shelves IS NOT NULL FROM books WHERE id = ?1", [id], |row| row.get(0))?)
    }

    pub fn edit_book(&mut self, id: &str, title: &str, author: Option<&str>) -> Result<Book> {
        let title = clean(title).ok_or_else(|| Error::field("title", "write a title"))?;
        self.book(id)?;
        self.db.execute(
            "UPDATE books SET title = ?2, author = ?3, updated_at = MAX(?4, updated_at + 1) WHERE id = ?1",
            params![id, title, author.and_then(clean), now()],
        )?;
        self.book(id)
    }

    /// Own shelves and the place in a series. A shelf is only a name, it lives while a book stands on it.
    pub fn arrange_book(
        &mut self,
        id: &str,
        series: Option<&str>,
        number: Option<f64>,
        shelves: &[String],
    ) -> Result<Book> {
        self.book(id)?;
        let series = series.and_then(clean);
        let number = number.filter(|number| number.is_finite() && series.is_some());
        let mut names: Vec<String> = Vec::new();
        for name in shelves.iter().filter_map(|name| clean(name)) {
            if !names.contains(&name) && names.len() < MAX_SHELVES {
                names.push(name);
            }
        }
        self.db.execute(
            "UPDATE books SET series = ?2, series_number = ?3, shelves = ?4, updated_at = MAX(?5, updated_at + 1)
             WHERE id = ?1",
            params![id, series, number, serde_json::to_string(&names).unwrap_or_default(), now()],
        )?;
        self.book(id)
    }

    /// The series that the file itself names. What the reader wrote is more important, so it changes nothing in a book
    /// that was arranged already, and on another device it does not win over a new title. true = it was taken.
    pub fn suggest_series(&mut self, id: &str, series: &str, number: Option<f64>) -> Result<bool> {
        let Some(series) = clean(series) else { return Ok(false) };
        let changed = self.db.execute(
            "UPDATE books SET series = ?2, series_number = ?3 WHERE id = ?1 AND series IS NULL AND shelves IS NULL",
            params![id, series, number.filter(|number| number.is_finite())],
        )?;
        Ok(changed > 0)
    }

    pub fn set_favorite(&mut self, id: &str, on: bool) -> Result<Book> {
        self.book(id)?;
        self.db.execute(
            "UPDATE books SET favorite = ?2, updated_at = MAX(?3, updated_at + 1) WHERE id = ?1",
            params![id, on, now()],
        )?;
        self.book(id)
    }

    /// Only the reader knows it: a book can end long before its last page. The first day stays.
    pub fn set_finished(&mut self, id: &str, on: bool) -> Result<Book> {
        self.book(id)?;
        self.db.execute(
            "UPDATE books SET finished_at = CASE WHEN ?2 THEN COALESCE(finished_at, ?3) END,
               updated_at = MAX(?3, updated_at + 1)
             WHERE id = ?1",
            params![id, on, now()],
        )?;
        self.book(id)
    }

    /// The last place wins, also when the clock of another device is ahead.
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
             VALUES (?1, ?2, ?3, ?4, ?5, MAX(?5, COALESCE(
               (SELECT MAX(updated_at) + 1 FROM reading_state WHERE book_id = ?1 AND device_id <> ?2), 0)))
             ON CONFLICT (book_id, device_id) DO UPDATE SET position = excluded.position,
               progress = excluded.progress, opened_at = excluded.opened_at, updated_at = excluded.updated_at",
            params![id, self.device_id, position, progress, now()],
        )?;
        Ok(())
    }

    /// Into the trash, see trash.rs. The notes go with the book, the words and the reading time stay.
    pub fn delete_book(&mut self, id: &str) -> Result<()> {
        let book = self.book(id)?;
        // first the file: if it stayed in the folder, it would become a new book again
        let away = match (&self.folder, &book.file) {
            (Some(_), Some(file)) => self.put_away(file)?,
            _ => None,
        };
        let file = away.as_ref().and_then(|(_, to)| to.to_str());
        self.delete_rows(id, file).inspect_err(|_| {
            if let Some((from, to)) = &away {
                drop(fs::rename(to, from)); // the first error is the important one
            }
        })
    }

    fn delete_rows(&mut self, id: &str, trash_file: Option<&str>) -> Result<()> {
        let now = now();
        let change = self.db.transaction()?;
        // later than everything that was deleted before the book: only what goes with it comes back with it
        let time: i64 = change.query_row(
            "SELECT MAX(?2, COALESCE(MAX(deleted_at) + 1, 0)) FROM
               (SELECT deleted_at FROM notes WHERE book_id = ?1 UNION ALL SELECT deleted_at FROM ink WHERE book_id = ?1)",
            params![id, now],
            |row| row.get(0),
        )?;
        change.execute(
            "UPDATE books SET deleted_at = ?2, updated_at = MAX(?2, updated_at + 1), trashed_at = ?3, trash_file = ?4
             WHERE id = ?1",
            params![id, time, now, trash_file],
        )?;
        change.execute(
            "UPDATE notes SET deleted_at = ?2, updated_at = MAX(?2, updated_at + 1) WHERE book_id = ?1 AND deleted_at IS NULL",
            params![id, time],
        )?;
        change.execute(
            "UPDATE ink SET deleted_at = ?2, updated_at = MAX(?2, updated_at + 1)
             WHERE book_id = ?1 AND deleted_at IS NULL",
            params![id, time],
        )?;
        Ok(change.commit()?)
    }

    /// Bytes from..to, `to` is not included. Big PDF files are read this way.
    pub fn read_part(&self, id: &str, from: u64, to: u64) -> Result<Vec<u8>> {
        let book = self.book(id)?;
        read_bytes(&self.book_path(&book), from, to.min(book.size_bytes))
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
        // not a change of the reader, so on another device it must not win over a new title
        self.db.execute("UPDATE books SET has_cover = 1 WHERE id = ?1", [id])?;
        Ok(())
    }

    // only for ids from the database: an id from the window could be "../../something"
    pub(crate) fn own_path(&self, id: &str, format: &str) -> PathBuf {
        self.dir.join("books").join(format!("{id}.{format}"))
    }

    pub(crate) fn book_path(&self, book: &Book) -> PathBuf {
        match (&self.folder, &book.file) {
            (Some(folder), Some(file)) => folder.join(file),
            _ => self.own_path(&book.id, &book.format),
        }
    }

    /// For a program of the system that opens the picture itself. None = the book has no cover.
    pub fn cover_file(&self, id: &str) -> Result<Option<PathBuf>> {
        Ok(self.book(id)?.has_cover.then(|| self.cover_path(id)))
    }

    pub(crate) fn cover_path(&self, id: &str) -> PathBuf {
        self.dir.join("covers").join(format!("{id}.jpg"))
    }

    /// Only what is inside the folder of the app.
    pub(crate) fn remove_files(&self, id: &str, format: &str) -> Result<()> {
        remove_file(&self.own_path(id, format))?;
        self.remove_audio(id)?;
        remove_file(&self.cover_path(id))
    }
}
