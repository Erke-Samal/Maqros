// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Books out of a calibre library. Its folder is only read: the books are copied, calibre keeps its own.
use crate::books::{Book, NewBook, clean};
use crate::details::Details;
use crate::folder::{copy, first_bytes, sha256};
use crate::{Error, Library, Result};
use rusqlite::{Connection, OpenFlags, params};
use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

/// calibre keeps one book in several formats. The first one that is there is taken: text that fits any screen, then pages.
const BEST: [&str; 22] = [
    "epub", "kepub", "fb2", "fbz", "azw3", "mobi", "azw", "prc", "docx", "odt", "rtf", "pdb", "chm", "pdf", "djvu",
    "cbz", "cbr", "cb7", "cbt", "md", "txt", "html",
];
const MAX_COVER: u64 = 30 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct CalibreBook {
    /// The place in the list, the page names a book only by it.
    pub number: usize,
    pub name: String,
    pub size: u64,
    #[serde(skip)]
    author: Option<String>,
    #[serde(skip)]
    series: Option<String>,
    #[serde(skip)]
    series_number: Option<f64>,
    #[serde(skip)]
    shelves: Vec<String>,
    #[serde(skip)]
    details: Details,
    #[serde(skip)]
    file: Option<PathBuf>,
    #[serde(skip)]
    cover: Option<PathBuf>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FromCalibre {
    pub book: Book,
    /// false = it was in the library before
    pub added: bool,
}

/// A path from the database of calibre must stay inside its folder.
fn inside(folder: &Path, path: &str) -> Option<PathBuf> {
    let path = Path::new(path);
    if !path.components().all(|part| matches!(part, Component::Normal(_))) {
        return None;
    }
    let path = folder.join(path).canonicalize().ok()?;
    (path.starts_with(folder) && path.is_file()).then_some(path)
}

fn names(db: &Connection, sql: &str, book: i64) -> Result<Vec<String>> {
    let mut found = db.prepare_cached(sql)?;
    Ok(found.query_map([book], |row| row.get(0))?.collect::<rusqlite::Result<_>>()?)
}

/// All books of the library, by author and title as calibre sorts them.
pub fn calibre_books(folder: &Path) -> Result<Vec<CalibreBook>> {
    let nothing = || Error::new(400, "this is not a calibre library, choose the folder with the file metadata.db");
    let folder = folder.canonicalize()?;
    let file = folder.join("metadata.db");
    if !file.is_file() {
        return Err(nothing());
    }
    let db = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    let mut all = db
        .prepare(
            "SELECT b.id, b.title, b.path, b.series_index, (SELECT s.name FROM books_series_link l JOIN series s
               ON s.id = l.series WHERE l.book = b.id LIMIT 1) FROM books b ORDER BY b.author_sort, b.sort, b.id",
        )
        .map_err(|_| nothing())?;
    let rows = all.query_map(params![], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, Option<f64>>(3)?,
            row.get::<_, Option<String>>(4)?,
        ))
    })?;

    let mut books = Vec::new();
    for row in rows {
        let (id, title, path, index, series) = row?;
        let authors =
            "SELECT a.name FROM books_authors_link l JOIN authors a ON a.id = l.author WHERE l.book = ?1 ORDER BY l.id";
        // calibre writes a comma inside a name as |
        let authors = names(&db, authors, id)?.join(", ").replace('|', ",");
        let tags = "SELECT t.name FROM books_tags_link l JOIN tags t ON t.id = l.tag WHERE l.book = ?1 ORDER BY t.name";
        let shelves = names(&db, tags, id)?;
        let files = names(&db, "SELECT lower(format) || '/' || name FROM data WHERE book = ?1", id)?;
        let file = BEST.iter().find_map(|format| {
            let name = files.iter().find_map(|file| file.strip_prefix(format)?.strip_prefix('/'))?;
            inside(&folder, &format!("{path}/{name}.{format}"))
        });
        // not every calibre has these tables, and a book is fine without them
        let first = |sql| names(&db, sql, id).unwrap_or_default().into_iter().next();
        let year = first("SELECT strftime('%Y', pubdate) FROM books WHERE id = ?1 AND pubdate IS NOT NULL");
        let details = Details {
            language: first(
                "SELECT l.lang_code FROM books_languages_link b JOIN languages l ON l.id = b.lang_code
                 WHERE b.book = ?1 ORDER BY b.item_order",
            ),
            // calibre writes the year 101 when it does not know
            year: year.and_then(|year| year.parse().ok()).filter(|year| *year > 101),
            publisher: first(
                "SELECT p.name FROM books_publishers_link b JOIN publishers p ON p.id = b.publisher WHERE b.book = ?1",
            ),
            about: first("SELECT text FROM comments WHERE book = ?1"),
            genres: shelves.clone(),
        };
        books.push(CalibreBook {
            number: books.len(),
            name: title,
            size: file.as_ref().and_then(|file| fs::metadata(file).ok()).map_or(0, |data| data.len()),
            author: clean(&authors),
            series_number: index.filter(|_| series.is_some()),
            series,
            shelves,
            details,
            file,
            cover: inside(&folder, &format!("{path}/cover.jpg")),
        });
    }
    Ok(books)
}

impl CalibreBook {
    /// As big as calibre has it.
    pub fn cover(&self) -> Result<Vec<u8>> {
        match &self.cover {
            Some(path) if fs::metadata(path)?.len() <= MAX_COVER => Ok(fs::read(path)?),
            _ => Err(Error::new(404, "no cover")),
        }
    }
}

impl Library {
    /// A copy of the book with its title, author, series and tags. A book that is here already only gets what the reader
    /// did not write yet, so the same library can be imported again.
    pub fn add_from_calibre(&mut self, from: &CalibreBook) -> Result<FromCalibre> {
        let file = from.file.as_deref().ok_or_else(|| {
            Error::new(
                400,
                "supported: EPUB, PDF, DjVu, FB2, MOBI, AZW3, CBZ, CBR, CB7, CBT, DOCX, ODT, RTF, CHM, PDB, TXT, MD, HTML",
            )
        })?;
        let file_name = file.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let start = first_bytes(file)?;
        let new = NewBook { file_name, title: from.name.clone(), author: from.author.clone() };
        let hash = sha256(file)?;
        let (book, added) = match self.book_of(&hash)? {
            Some(book) => (book, false),
            None => (self.add(new, &start, fs::metadata(file)?.len(), &hash, |path| copy(file, path))?, true),
        };
        let has_more = from.series.is_some() || !from.shelves.is_empty();
        let book = if has_more && !self.is_arranged(&book.id)? {
            self.arrange_book(&book.id, from.series.as_deref(), from.series_number, &from.shelves)?
        } else {
            book
        };
        self.fill_details(&book.id, &from.details, false)?; // the file itself can know more
        let book = self.book(&book.id)?;
        Ok(FromCalibre { book, added })
    }
}
