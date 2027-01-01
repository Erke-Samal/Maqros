// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! The books as ordinary files in a folder that the reader has chosen. A new file there becomes a book.
use crate::audio::{self, copy_audio_home};
use crate::books::{BOOK_IDS, Book, NewBook, detect_format, hex};
use crate::db::{Library, PART, now, remove_file};
use crate::sync::{self, SYNC_DIR};
use crate::{Error, Result};
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use uuid::Uuid;

pub(crate) const SETTING: &str = "local.books-folder";
/// Deleted books wait here, a file of the reader is never destroyed.
pub(crate) const DELETED: &str = ".deleted";
/// More is not a folder with books, it is a whole disk.
pub(crate) const MAX_ENTRIES: usize = 50_000;
/// A file that is still being copied changes all the time.
const COPIED_AFTER: Duration = Duration::from_secs(3);
const ENDINGS: [&str; 14] = [
    ".epub", ".pdf", ".djvu", ".djv", ".fb2", ".fb2.zip", ".fbz", ".mobi", ".azw3", ".azw", ".cbz", ".cbr", ".cb7",
    ".cbt",
];
/// Such a file can be a note, a letter, a license or the help of a program, so in the folder it does not become a book by itself.
/// The reader adds it by hand, after that it is a book like the others.
const TEXTS: [&str; 11] =
    [".docx", ".odt", ".rtf", ".chm", ".pdb", ".txt", ".md", ".markdown", ".html", ".htm", ".xhtml"];

/// A file in the folder that is not in the library.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize)]
pub struct NewFile {
    pub name: String,
    pub size: u64,
}

struct Entry {
    file: NewFile,
    changed: SystemTime,
}

fn is_text(name: &str) -> bool {
    let name = name.to_lowercase();
    TEXTS.iter().any(|ending| name.ends_with(ending))
}

pub(crate) fn is_book(name: &str) -> bool {
    let lower = name.to_lowercase();
    ENDINGS.iter().any(|ending| lower.ends_with(ending)) || is_text(name)
}

/// All book files, also in the folders inside. Hidden ones belong to other programs, links could lead in a circle.
fn scan(folder: &Path) -> Result<Vec<Entry>> {
    let mut files = Vec::new();
    let mut waiting = vec![(folder.to_path_buf(), String::new())];
    let mut seen = 0;
    while let Some((dir, before)) = waiting.pop() {
        let entries = match fs::read_dir(&dir) {
            Err(error) if !before.is_empty() && error.kind() != ErrorKind::Interrupted => continue, // a closed folder inside
            entries => entries?,
        };
        for entry in entries {
            seen += 1;
            if seen > MAX_ENTRIES {
                return Err(Error::new(400, "there are too many files in this folder, choose one only for books"));
            }
            let entry = entry?;
            let Ok(name) = entry.file_name().into_string() else { continue };
            let Ok(info) = entry.metadata() else { continue }; // it was deleted just now
            if name.starts_with('.') || (before.is_empty() && name == SYNC_DIR) {
                continue;
            }
            let name = format!("{before}{name}");
            if info.is_dir() {
                waiting.push((entry.path(), format!("{name}/")));
            } else if info.is_file() && is_book(&name) {
                files.push(Entry { file: NewFile { name, size: info.len() }, changed: info.modified()? });
            }
        }
    }
    files.sort_by(|a, b| a.file.name.cmp(&b.file.name));
    Ok(files)
}

pub(crate) fn sha256(path: &Path) -> Result<Vec<u8>> {
    write_and_hash(path, &mut std::io::sink())
}

/// The bytes are read once for both.
fn write_and_hash(from: &Path, to: &mut impl Write) -> Result<Vec<u8>> {
    let mut hash = Sha256::new();
    let mut file = File::open(from)?;
    let mut part = vec![0; 1 << 20];
    loop {
        match file.read(&mut part)? {
            0 => return Ok(hash.finalize().to_vec()),
            size => {
                hash.update(&part[..size]);
                to.write_all(&part[..size])?;
            }
        }
    }
}

/// Enough to know the format.
pub(crate) fn first_bytes(path: &Path) -> Result<Vec<u8>> {
    let mut start = Vec::new();
    File::open(path)?.take(4096).read_to_end(&mut start)?;
    Ok(start)
}

/// "Author - Title", with nothing that Windows, Android or a cloud would not take.
pub(crate) fn readable_name(title: &str, author: Option<&str>) -> String {
    let full = match author {
        Some(author) => format!("{author} - {title}"),
        None => title.to_owned(),
    };
    let clean: String =
        full.chars().map(|c| if c.is_control() || r#"/\:*?"<>|"#.contains(c) { ' ' } else { c }).collect();
    let mut name = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    // a name has at most 255 bytes, and a letter can take up to 4 of them
    while name.len() > 180 {
        name.pop();
    }
    let name = name.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let first = name.split('.').next().unwrap_or_default().trim_end().to_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&first.as_str())
        || (first.len() == 4 && (first.starts_with("COM") || first.starts_with("LPT")));
    if name.is_empty() || reserved { format!("Book {name}").trim_end().to_owned() } else { name.to_owned() }
}

/// "Title.epub", or "Title (2).epub" when there is such a file already.
pub(crate) fn free_name(folder: &Path, name: &str, ending: &str) -> String {
    (1..)
        .map(|n| if n == 1 { format!("{name}.{ending}") } else { format!("{name} ({n}).{ending}") })
        .find(|file| fs::symlink_metadata(folder.join(file)).is_err())
        .expect("one of the numbers is free")
}

pub(crate) fn ending(format: &str) -> &str {
    if format == "fbz" { "fb2.zip" } else { format }
}

/// Copies and reads the copy again: after that the first file can be deleted.
pub(crate) fn copy(from: &Path, to: &Path) -> Result<()> {
    let name = to.file_name().unwrap_or_default().to_string_lossy();
    let part = to.with_file_name(format!("{PART}{name}.part"));
    let write = || {
        let mut file = File::create(&part)?;
        let hash = write_and_hash(from, &mut file)?;
        file.sync_all()?;
        if hash != sha256(&part)? {
            return Err(Error::new(500, format!("the copy of {name} is damaged")));
        }
        fs::rename(&part, to)?;
        name_to_disk(to)
    };
    write().inspect_err(|_| drop(fs::remove_file(&part)))
}

/// The new name must be on the disk too, not only the bytes.
#[cfg_attr(not(unix), allow(unused_variables))]
fn name_to_disk(path: &Path) -> Result<()> {
    #[cfg(unix)]
    File::open(path.parent().unwrap_or(path))?.sync_all()?;
    Ok(())
}

/// A big file on the same disk moves at once, to another disk it must be copied.
pub(crate) fn take(from: &Path, to: &Path) -> Result<()> {
    File::options().write(true).open(from)?.sync_all()?;
    move_file(from, to)
}

pub(crate) fn move_file(from: &Path, to: &Path) -> Result<()> {
    match fs::rename(from, to) {
        Ok(()) => name_to_disk(to),
        Err(error) if error.kind() == ErrorKind::CrossesDevices => {
            copy(from, to)?;
            Ok(fs::remove_file(from)?)
        }
        Err(error) => Err(error.into()),
    }
}

/// A book in any folder that the reader has chosen, its file stays there.
#[derive(Debug, Clone, Serialize)]
pub struct BookFile {
    /// The place in the list, the page names a file only by it.
    pub number: usize,
    pub name: String,
    pub size: u64,
    #[serde(skip)]
    path: PathBuf,
}

/// All books of a folder and of the folders inside it, without the texts: they are rarely books.
pub fn books_in(folder: &Path) -> Result<Vec<BookFile>> {
    let files = scan(folder)?.into_iter().map(|entry| entry.file).filter(|file| !is_text(&file.name));
    let book = |(number, file): (usize, NewFile)| BookFile {
        number,
        path: folder.join(&file.name),
        name: file.name,
        size: file.size,
    };
    Ok(files.enumerate().map(book).collect())
}

impl BookFile {
    /// One file from anywhere. Without a name it has the name of the file.
    pub fn new(number: usize, name: Option<String>, path: PathBuf) -> Result<Self> {
        let size = fs::metadata(&path)?.len();
        let name = name.unwrap_or_else(|| path.file_name().unwrap_or_default().to_string_lossy().into_owned());
        Ok(BookFile { number, name, size, path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Bytes from..to, `to` is not included.
    pub fn read(&self, from: u64, to: u64) -> Result<Vec<u8>> {
        read_bytes(&self.path, from, to.min(self.size))
    }
}

impl Library {
    pub fn has_copy(&self, found: &BookFile) -> Result<bool> {
        Ok(self.book_of(&sha256(&found.path)?)?.is_some())
    }

    /// The same book in the library. None = there is no such book, or its file was lost and `add_found` brings it back.
    pub fn copy_of(&self, found: &BookFile) -> Result<Option<Book>> {
        Ok(self.book_of(&sha256(&found.path)?)?.filter(|book| self.is_here(book)))
    }

    /// Copies the book into the library.
    pub fn add_found(&mut self, found: &BookFile, title: &str, author: Option<&str>) -> Result<Book> {
        let file_name = found.name.rsplit('/').next().unwrap_or(&found.name).to_owned();
        let new = NewBook { file_name, title: title.into(), author: author.map(Into::into) };
        let from = &found.path;
        self.add(new, &first_bytes(from)?, fs::metadata(from)?.len(), &sha256(from)?, |path| copy(from, path))
    }

    /// None = the books are inside the folder of the app.
    pub fn books_folder(&self) -> Option<&Path> {
        self.folder.as_deref()
    }

    /// Where a new book is written, and its name for the database.
    pub(crate) fn new_place(
        &self,
        id: &str,
        format: &str,
        title: &str,
        author: Option<&str>,
    ) -> Result<(PathBuf, Option<String>)> {
        let Some(folder) = &self.folder else { return Ok((self.own_path(id, format), None)) };
        self.check_folder()?;
        let name = free_name(folder, &readable_name(title, author), ending(format));
        Ok((folder.join(&name), Some(name)))
    }

    /// The disk with the folder can be taken away.
    pub(crate) fn check_folder(&self) -> Result<&Path> {
        let folder = self.folder.as_deref().ok_or_else(|| Error::new(400, "no folder is chosen"))?;
        if !folder.is_dir() {
            return Err(Error::new(410, format!("the folder with the books is not there: {}", folder.display())));
        }
        Ok(folder)
    }

    /// All books go to the new folder, None = back into the app. A folder of the reader is never emptied,
    /// so the files stay in the old one. Everything or nothing. Who has recordings copies them before, see
    /// `audio_to_take_home`, here it would stop the whole library.
    pub fn set_books_folder(&mut self, folder: Option<&Path>) -> Result<()> {
        let folder = folder.map(|folder| self.good_folder(folder)).transpose()?;
        if folder == self.folder {
            return Ok(());
        }
        let books = self.books()?;
        let recordings = copy_audio_home(&self.audio_to_take_home(folder.as_deref())?)?;
        let mut copies = Vec::new();
        let result = self.copy_books(&books, folder.as_deref(), &mut copies).and_then(|names| {
            let change = self.db.transaction()?;
            for (book, name) in books.iter().zip(&names) {
                change.execute("UPDATE books SET file = ?2 WHERE id = ?1", params![book.id, name])?;
            }
            match &folder {
                Some(folder) => change.execute(
                    "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
                     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                    params![SETTING, folder.to_str(), now()],
                )?,
                None => change.execute(
                    "DELETE FROM settings WHERE key IN (?1, ?2, ?3)",
                    [SETTING, sync::SETTING, audio::SETTING],
                )?,
            };
            Ok(change.commit()?)
        });
        if let Err(error) = result {
            for file in copies {
                drop(fs::remove_file(file)); // the first error is the important one
            }
            for recording in recordings {
                drop(fs::remove_dir_all(recording));
            }
            return Err(error);
        }
        let was_inside = self.folder.is_none();
        self.folder = folder;
        self.ignored.clear();
        if self.sync_on()? {
            self.set_sync(true)?; // everything in the new folder is new
        }
        if was_inside {
            for book in &books {
                // a book that could not be copied is still only here
                if self.book_path(&self.book(&book.id)?).is_file() {
                    remove_file(&self.own_path(&book.id, &book.format))?;
                }
            }
        }
        Ok(())
    }

    pub(crate) fn good_folder(&self, folder: &Path) -> Result<PathBuf> {
        let folder = folder.canonicalize()?;
        let own = self.dir.canonicalize()?;
        if folder.starts_with(&own) || own.starts_with(&folder) {
            return Err(Error::new(400, "choose a folder only for books"));
        }
        if folder.to_str().is_none() {
            return Err(Error::new(400, "the name of this folder can't be read"));
        }
        // people see this path, and Windows answers with \\?\C:\Books
        Ok(dunce::simplified(&folder).to_path_buf())
    }

    /// The new names. A file that is already in the folder is taken as it is, without a second copy.
    fn copy_books(
        &self,
        books: &[Book],
        folder: Option<&Path>,
        copies: &mut Vec<PathBuf>,
    ) -> Result<Vec<Option<String>>> {
        let here = folder.map(scan).transpose()?.unwrap_or_default();
        let mut taken = HashSet::new();
        let mut names = Vec::new();
        for book in books {
            let from = self.book_path(book);
            if !from.is_file() {
                names.push(None); // it is lost already, the other books must not wait for it
                continue;
            }
            let Some(folder) = folder else {
                let to = self.own_path(&book.id, &book.format);
                copy(&from, &to)?;
                copies.push(to);
                names.push(None);
                continue;
            };
            let size = fs::metadata(&from)?.len();
            let mut same = None;
            for entry in here.iter().filter(|entry| entry.file.size == size && !taken.contains(&entry.file.name)) {
                if sha256(&folder.join(&entry.file.name))? == sha256(&from)? {
                    same = Some(entry.file.name.clone());
                    break;
                }
            }
            let name = match same {
                Some(name) => name,
                None => {
                    let name =
                        free_name(folder, &readable_name(&book.title, book.author.as_deref()), ending(&book.format));
                    let to = folder.join(&name);
                    copy(&from, &to)?;
                    copies.push(to);
                    name
                }
            };
            taken.insert(name.clone());
            names.push(Some(name));
        }
        Ok(names)
    }

    /// Files that are not in the library yet. They are not read here, so it is fast.
    pub fn new_files(&mut self) -> Result<Vec<NewFile>> {
        if self.folder.is_none() {
            return Ok(Vec::new());
        }
        let entries = scan(self.check_folder()?)?;
        self.find_texts(&entries)?;
        let mut known = std::collections::HashMap::new();
        {
            let mut books = self.db.prepare_cached(
                "SELECT file, id, size_bytes FROM books WHERE deleted_at IS NULL AND file IS NOT NULL",
            )?;
            let rows = books.query_map([], |row| Ok((row.get::<_, String>(0)?, (row.get(1)?, row.get(2)?))))?;
            for row in rows {
                let (file, book): (String, (String, u64)) = row?;
                known.insert(file, book);
            }
        }
        let mut new = Vec::new();
        for Entry { file, changed } in entries {
            // a time in the future is a wrong clock, not a file that is being copied
            if changed.elapsed().is_ok_and(|time| time < COPIED_AFTER) {
                continue;
            }
            match known.get(&file.name) {
                Some((_, size)) if *size == file.size => {}
                // another program changed the file, for example its title. it is still the same book with its notes
                Some((id, _)) => {
                    // or two devices gave the same name to two books, and this is the other one
                    let real = Uuid::new_v5(&BOOK_IDS, &sha256(&self.check_folder()?.join(&file.name))?).to_string();
                    if real != *id && self.book(&real).is_ok() {
                        self.db.execute("UPDATE books SET file = NULL WHERE id = ?1", [id])?;
                        self.db.execute(
                            "UPDATE books SET file = ?2, size_bytes = ?3 WHERE id = ?1",
                            params![real, file.name, file.size],
                        )?;
                        continue;
                    }
                    self.db.execute("UPDATE books SET size_bytes = ?2 WHERE id = ?1", params![id, file.size])?;
                }
                None if self.ignored.contains(&file) || is_text(&file.name) => {}
                None => new.push(file),
            }
        }
        self.found = new.iter().cloned().collect();
        Ok(new)
    }

    /// A book that is a text got a new name, or its file came from another device.
    fn find_texts(&self, entries: &[Entry]) -> Result<()> {
        let here: HashSet<&str> = entries.iter().map(|entry| entry.file.name.as_str()).collect();
        let mut lost: Vec<(String, u64)> = {
            let mut books = self.db.prepare_cached(
                "SELECT id, size_bytes, file FROM books WHERE deleted_at IS NULL AND format IN ('txt', 'md', 'html')",
            )?;
            let rows = books.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get::<_, Option<String>>(2)?)))?;
            let rows: Vec<_> = rows.collect::<rusqlite::Result<_>>()?;
            let is_lost = |file: &Option<String>| file.as_deref().is_none_or(|file| !here.contains(file));
            rows.into_iter().filter(|(.., file)| is_lost(file)).map(|(id, size, _)| (id, size)).collect()
        };
        for file in entries.iter().map(|entry| &entry.file).filter(|file| is_text(&file.name)) {
            if !lost.iter().any(|(_, size)| *size == file.size) {
                continue; // most files are not even opened
            }
            let id = Uuid::new_v5(&BOOK_IDS, &sha256(&self.check_folder()?.join(&file.name))?).to_string();
            if let Some(i) = lost.iter().position(|(book, _)| *book == id) {
                self.db.execute("UPDATE books SET file = ?2 WHERE id = ?1", [&id, &file.name])?;
                lost.swap_remove(i);
            }
        }
        Ok(())
    }

    /// The window can ask only for a file from the last answer of `new_files`.
    fn found_file(&self, name: &str) -> Result<(PathBuf, NewFile)> {
        let file =
            self.found.iter().find(|file| file.name == name).ok_or_else(|| Error::new(404, "no such new file"))?;
        Ok((self.check_folder()?.join(name), file.clone()))
    }

    /// false = it is a book from the library: it got a new name, or it is a second copy.
    pub fn is_new(&mut self, name: &str) -> Result<bool> {
        let (path, file) = self.found_file(name)?;
        let id = Uuid::new_v5(&BOOK_IDS, &sha256(&path)?).to_string();
        let Ok(book) = self.book(&id) else { return Ok(true) };
        if self.book_path(&book).is_file() {
            self.ignored.insert(file);
        } else {
            self.db
                .execute("UPDATE books SET file = ?2, size_bytes = ?3 WHERE id = ?1", params![id, name, file.size])?;
        }
        Ok(false)
    }

    /// Bytes from..to, `to` is not included.
    pub fn read_new_file(&self, name: &str, from: u64, to: u64) -> Result<Vec<u8>> {
        let (path, file) = self.found_file(name)?;
        read_bytes(&path, from, to.min(file.size))
    }

    /// The file stays where it is, only the library learns about it.
    pub fn add_file(&mut self, name: &str, title: &str, author: Option<&str>) -> Result<Book> {
        let (path, _) = self.found_file(name)?;
        let format = detect_format(&first_bytes(&path)?, name).ok_or_else(|| Error::new(400, "this is not a book"))?;
        let size = fs::metadata(&path)?.len();
        let sha256 = sha256(&path)?;
        let base = name.rsplit('/').next().unwrap_or(name);
        self.add_row(base, title, author, format, size, &sha256, Some(name), true)
    }

    /// Out of the way, but not destroyed. Gives the new place, to take it back after an error.
    pub(crate) fn put_away(&self, file: &str) -> Result<Option<(PathBuf, PathBuf)>> {
        let folder = self.check_folder()?;
        let from = folder.join(file);
        if !from.is_file() {
            return Ok(None);
        }
        let deleted = folder.join(DELETED);
        fs::create_dir_all(&deleted)?;
        let base = file.rsplit('/').next().unwrap_or(file);
        let (name, ending) = base.rsplit_once('.').unwrap_or((base, ""));
        let to = deleted.join(free_name(&deleted, name, ending));
        fs::rename(&from, &to)?;
        Ok(Some((from, to)))
    }

    /// Only for one's own rows: the hash as it is written in the database.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn add_row(
        &mut self,
        file_name: &str,
        title: &str,
        author: Option<&str>,
        format: &str,
        size: u64,
        sha256: &[u8],
        file: Option<&str>,
        found: bool,
    ) -> Result<Book> {
        let id = Uuid::new_v5(&BOOK_IDS, sha256).to_string();
        let here: Option<bool> = self
            .db
            .query_row("SELECT deleted_at IS NULL FROM books WHERE id = ?1", [&id], |row| row.get(0))
            .optional()?;
        if here == Some(true) {
            return Err(Error::new(409, "this book is already in your library"));
        }
        if self.is_trashed(&id)? {
            return self.restore_rows(&id, file, size);
        }
        let time = now();
        // the row of a book that was deleted forever comes back to life as a new book
        self.db.execute(
            "INSERT INTO books (id, sha256, file_name, title, author, format, size_bytes, file, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT (id) DO UPDATE SET file_name = excluded.file_name, title = excluded.title,
               author = excluded.author, format = excluded.format, size_bytes = excluded.size_bytes, favorite = 0,
               finished_at = NULL, series = NULL, series_number = NULL, shelves = NULL, language = NULL, year = NULL, publisher = NULL,
               about = NULL, genres = NULL, asked = 0, has_cover = 0, file = excluded.file, created_at = excluded.created_at,
               updated_at = MAX(excluded.created_at, books.updated_at + 1), deleted_at = NULL",
            params![
                id,
                hex(sha256),
                file_name,
                crate::books::clean(title).unwrap_or_else(|| "Untitled".into()),
                author.and_then(crate::books::clean),
                format,
                size,
                file,
                time,
                // the title of a file that was found is only a guess, the title from another device is better
                if found { 1 } else { time }
            ],
        )?;
        self.book(&id)
    }
}

/// Bytes from..to of a file, `to` is not included.
pub fn read_bytes(path: &Path, from: u64, to: u64) -> Result<Vec<u8>> {
    if from >= to {
        return Err(Error::new(416, "this file has no such bytes"));
    }
    let mut file = File::open(path).map_err(|error| match error.kind() {
        ErrorKind::NotFound => Error::new(410, format!("the file of this book is not there: {}", path.display())),
        _ => error.into(),
    })?;
    file.seek(SeekFrom::Start(from))?;
    let mut data = vec![0; (to - from) as usize];
    file.read_exact(&mut data)?;
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::readable_name;

    #[test]
    fn a_name_that_every_system_takes() {
        for (title, author, name) in [
            ("Абай жолы", Some("Мұхтар Әуезов"), "Мұхтар Әуезов - Абай жолы"),
            ("What? A/B: \"C\"", None, "What A B C"),
            ("../../etc/passwd", None, "etc passwd"),
            ("...", None, "Book"),
            ("con", None, "Book con"),
            ("The end.", None, "The end"),
        ] {
            assert_eq!(readable_name(title, author), name);
        }
        let long = readable_name(&"ң".repeat(300), None);
        assert!(long.len() <= 180 && long.starts_with('ң'));
    }
}
