// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! The books from the old Maqros with a server. server/scripts/export.js makes the folder.
use crate::anki::QUOTE_MODEL;
use crate::books::{BOOK_IDS, FORMATS, detect_format, hex};
use crate::db::{Library, write_file};
use crate::{Error, Result};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::Path;
use uuid::Uuid;

/// The place and the time from the server are kept like from one more device, so a second import adds nothing.
const OLD_SERVER: &str = "old-server";

/// How many new ones.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct ImportReport {
    pub books: usize,
    pub notes: usize,
    pub words: usize,
    pub days: usize,
}

#[derive(Deserialize)]
struct Data {
    version: u32,
    books: Vec<OldBook>,
    notes: Vec<OldNote>,
    words: Vec<OldWord>,
    days: Vec<OldDay>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldBook {
    id: u32,
    title: String,
    author: Option<String>,
    format: String,
    position: Option<String>,
    progress: f64,
    favorite: bool,
    finished: Option<bool>, // an older server does not have it
    has_cover: bool,
    created_at: i64,
    opened_at: i64,
    sha256: String,
}

impl OldBook {
    fn finished_at(&self) -> Option<i64> {
        self.finished.unwrap_or(self.progress >= 0.99).then_some(self.opened_at)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldNote {
    id: u32,
    ebook_id: Option<u32>,
    kind: String,
    position: Option<String>,
    chapter: Option<String>,
    quote: Option<String>,
    text: Option<String>,
    color: String,
    created_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldWord {
    id: u32,
    ebook_id: Option<u32>,
    word: String,
    lang: String,
    translation: Option<String>,
    sentence: Option<String>,
    position: Option<String>,
    created_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldDay {
    ebook_id: u32,
    day: String,
    seconds: u32,
}

/// The new id of every old book. Two old books with the same file have the same new id.
type Ids = HashMap<u32, String>;

fn new_id(ids: &Ids, old: u32) -> Result<&str> {
    ids.get(&old).map(String::as_str).ok_or_else(|| Error::new(400, format!("there is no book {old} in the export")))
}

/// The guid has the old id and the date, so the same row gets the same id every time.
fn made_from(guid: &str) -> String {
    Uuid::new_v5(&BOOK_IDS, guid.as_bytes()).to_string()
}

fn read_book(dir: &Path, book: &OldBook) -> Result<(Vec<u8>, &'static str)> {
    let wrong = |what: &str| Error::new(400, format!("{what}: {}", book.title));
    // the format becomes a part of the path, so it must be one of ours
    let known = FORMATS.into_iter().find(|known| *known == book.format);
    let format = known.ok_or_else(|| wrong("unknown format"))?;
    let data = fs::read(dir.join("books").join(format!("{}.{format}", book.id)))?;
    if hex(&Sha256::digest(&data)) != book.sha256 {
        return Err(wrong("the file is damaged"));
    }
    match detect_format(&data, &format!("x.{format}")) {
        Some(found) if found == format => Ok((data, format)),
        _ => Err(wrong("the file has another format")),
    }
}

impl Library {
    /// All or nothing. What is already here is not changed, what was deleted here does not come back.
    pub fn import(&mut self, dir: &Path) -> Result<ImportReport> {
        if self.books_folder().is_some() {
            return Err(Error::new(400, "keep the books inside Maqros first, then import"));
        }
        let data: Data = serde_json::from_slice(&fs::read(dir.join("data.json"))?)
            .map_err(|error| Error::new(400, format!("data.json: {error}")))?;
        if data.version != 1 {
            return Err(Error::new(400, "this export is from another version"));
        }

        let mut files = Vec::new();
        let result = self.import_rows(dir, &data, &mut files);
        if result.is_err() {
            for (id, format) in files {
                drop(self.remove_files(&id, format)); // the first error is the important one
            }
        }
        result
    }

    /// `files` = the new books on the disk, to take them back after an error.
    fn import_rows(
        &mut self,
        dir: &Path,
        data: &Data,
        files: &mut Vec<(String, &'static str)>,
    ) -> Result<ImportReport> {
        let mut report = ImportReport::default();
        let mut ids = Ids::new();
        let mut deleted = HashSet::new();
        let change = self.db.transaction()?;

        for book in &data.books {
            let (file, format) = read_book(dir, book)?;
            let id = Uuid::new_v5(&BOOK_IDS, &Sha256::digest(&file)).to_string();
            let sql = "SELECT deleted_at IS NOT NULL FROM books WHERE id = ?1";
            let here: Option<bool> = change.query_row(sql, [&id], |row| row.get(0)).optional()?;
            if here.is_none() {
                files.push((id.clone(), format));
                write_file(&self.dir.join(format!("books/{id}.{format}")), &file)?;
                if book.has_cover {
                    let cover = fs::read(dir.join(format!("covers/{}.jpg", book.id)))?;
                    write_file(&self.dir.join(format!("covers/{id}.jpg")), &cover)?;
                }
                let twins = data.books.iter().filter(|twin| twin.sha256 == book.sha256);
                add_book(&change, &id, book, file.len(), twins.filter_map(OldBook::finished_at).max())?;
                report.books += 1;
            }
            if here == Some(true) {
                deleted.insert(book.id);
            } else {
                add_place(&change, &id, book)?;
            }
            ids.insert(book.id, id);
        }

        for note in &data.notes {
            let book = note.ebook_id.map(|old| new_id(&ids, old)).transpose()?;
            if !note.ebook_id.is_some_and(|old| deleted.contains(&old)) {
                report.notes += add_note(&change, book, note)?;
            }
        }
        for word in &data.words {
            let book = word.ebook_id.map(|old| new_id(&ids, old)).transpose()?;
            report.words += add_word(&change, book, word)?;
        }
        // two old books can be one now, then their time is added up
        let mut days = BTreeMap::new();
        for day in &data.days {
            *days.entry((new_id(&ids, day.ebook_id)?, day.day.as_str())).or_insert(0) += day.seconds;
        }
        for ((book, day), seconds) in days {
            report.days += change.execute(
                "INSERT INTO reading_days (book_id, day, device_id, seconds) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT DO NOTHING",
                params![book, day, OLD_SERVER, seconds],
            )?;
        }
        change.commit()?;
        Ok(report)
    }
}

fn add_book(change: &Transaction, id: &str, book: &OldBook, size: usize, finished_at: Option<i64>) -> Result<()> {
    change.execute(
        "INSERT INTO books (id, sha256, file_name, title, author, format, size_bytes, favorite, has_cover, anki_deck,
           created_at, updated_at, finished_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?12)",
        params![
            id,
            book.sha256,
            format!("{}.{}", book.title, book.format),
            book.title,
            book.author,
            book.format,
            size as u64,
            book.favorite,
            book.has_cover,
            QUOTE_MODEL + i64::from(book.id),
            book.created_at,
            finished_at
        ],
    )?;
    Ok(())
}

/// Of two old books with one file the last opened wins. A book that was never read has no place.
fn add_place(change: &Transaction, id: &str, book: &OldBook) -> Result<()> {
    if book.position.is_none() {
        return Ok(());
    }
    change.execute(
        "INSERT INTO reading_state (book_id, device_id, position, progress, opened_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)
         ON CONFLICT (book_id, device_id) DO UPDATE SET position = excluded.position, progress = excluded.progress,
           opened_at = excluded.opened_at, updated_at = excluded.updated_at
         WHERE excluded.opened_at > opened_at",
        params![id, OLD_SERVER, book.position, book.progress, book.opened_at],
    )?;
    Ok(())
}

// the guids are from server/src/ankiDeck.js: Anki finds its old cards and keeps the learning progress.
// not INSERT OR IGNORE: it would also hide a wrong color or kind
fn add_note(change: &Transaction, book: Option<&str>, note: &OldNote) -> Result<usize> {
    let guid = format!("maqros-{}-{}", note.id, note.created_at);
    Ok(change.execute(
        "INSERT INTO notes (id, book_id, kind, position, chapter, quote, text, color, anki_guid, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
         ON CONFLICT DO NOTHING",
        params![
            made_from(&guid),
            book,
            note.kind,
            note.position,
            note.chapter,
            note.quote,
            note.text,
            note.color,
            guid,
            note.created_at
        ],
    )?)
}

fn add_word(change: &Transaction, book: Option<&str>, word: &OldWord) -> Result<usize> {
    let guid = format!("maqros-word-{}-{}", word.id, word.created_at);
    Ok(change.execute(
        "INSERT INTO words (id, book_id, word, word_key, lang, translation, sentence, position, anki_guid, created_at,
           updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
         ON CONFLICT DO NOTHING",
        params![
            made_from(&guid),
            book,
            word.word,
            word.word.to_lowercase(),
            word.lang,
            word.translation,
            word.sentence,
            word.position,
            guid,
            word.created_at
        ],
    )?)
}
