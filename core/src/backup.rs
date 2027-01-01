// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! One file with the whole library, and the way back from it. The file is an ordinary zip: `maqros-backup.json`,
//! `maqros.db`, `covers/`, `pictures/`, `page-settings.json` and, when the reader wants, `books/` and `audio/`. Passwords and keys
//! are never in it. After a restore the library that was here waits in `before-restore` for 30 days.
use crate::audio::{self, Part, good_parts, has_all, is_audio, part_name};
use crate::books::FORMATS;
use crate::db::{DB, Library, PART, is_old, migrate, now, remove_file, write_file};
use crate::folder::{self, copy};
use crate::{Error, Result, sync, translations};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const DAY: i64 = 24 * 60 * 60 * 1000;
const KEEP_DAYS: i64 = 30;

const MANIFEST: &str = "maqros-backup.json";
const VERSION: u32 = 1;
/// What the page keeps by itself: the look, the keys, own fonts. The core does not look inside.
const PAGE: &str = "page-settings.json";
const MAX_PAGE: u64 = 200 * 1024 * 1024;

/// Everything that changes places in a restore. The search index and the dictionaries stay.
const ITEMS: [&str; 8] = [DB, "maqros.db-wal", "maqros.db-shm", "books", "audio", "covers", "pictures", PAGE];
/// The library that comes, and the one that was here.
const STAGE: &str = "restore";
const BEFORE: &str = "before-restore";
/// In STAGE. READY = it is complete, MOVED = the old library is out of the way already.
const READY: &str = "ready";
const MOVED: &str = "moved";
/// In BEFORE: when it was put there.
const SINCE: &str = "since";

/// Copies the program makes by itself, `maqros-<time>.zip`.
const COPIES: &str = "backups";
const EVERY_DAYS: i64 = 7;
const KEEP_COPIES: usize = 3;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    app: String,
    version: u32,
    created_at: i64,
    with_books: bool,
}

/// A copy that the program has made by itself.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnCopy {
    pub created_at: i64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Restored {
    /// Books whose files are neither in the copy nor on this device. Add such a file and the book is whole again.
    pub missing: usize,
    /// The folder with the books is not on this device, so the books are inside the app.
    pub folder_gone: bool,
    /// The other devices are not told about the old library until the reader turns the sync on again.
    pub sync_off: bool,
}

/// What goes into the file. The database is copied already, so it is written without the library.
pub struct Backup {
    snapshot: PathBuf,
    files: Vec<(String, PathBuf)>,
    with_books: bool,
    missing: usize,
}

impl Drop for Backup {
    fn drop(&mut self) {
        drop(remove_file(&self.snapshot));
    }
}

fn not_a_backup() -> Error {
    Error::new(400, "this file is not a backup of Maqros")
}

fn damaged() -> Error {
    Error::new(400, "this backup is damaged")
}

fn remove_dir(path: &Path) -> Result<()> {
    match fs::remove_dir_all(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}

fn is_there(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok()
}

impl Backup {
    /// The file is there completely or not at all. Gives the number of books whose files were not found.
    pub fn write(mut self, to: &Path, page: &[u8]) -> Result<usize> {
        let name = to.file_name().ok_or_else(|| Error::new(400, "no name for the file"))?.to_string_lossy();
        let part = to.with_file_name(format!("{PART}{name}.part"));
        self.write_zip(&part, page)
            .and_then(|()| Ok(fs::rename(&part, to)?))
            .inspect_err(|_| drop(remove_file(&part)))?; // the first error is the important one
        Ok(self.missing)
    }

    fn write_zip(&mut self, to: &Path, page: &[u8]) -> Result<()> {
        let broken = |error: zip::result::ZipError| Error::new(500, format!("backup: {error}"));
        let options = |size: u64| {
            SimpleFileOptions::DEFAULT.compression_method(CompressionMethod::Stored).large_file(size >= u32::MAX as u64)
        };
        let mut zip = ZipWriter::new(BufWriter::with_capacity(1 << 20, File::create(to)?));
        let manifest =
            Manifest { app: "maqros".into(), version: VERSION, created_at: now(), with_books: self.with_books };
        let manifest = serde_json::to_vec(&manifest).map_err(|error| Error::new(500, error.to_string()))?;
        for (name, data) in [(MANIFEST, manifest.as_slice()), (PAGE, page)] {
            zip.start_file(name, options(data.len() as u64)).map_err(broken)?;
            zip.write_all(data)?;
        }
        let snapshot = (DB.to_owned(), self.snapshot.clone());
        let mut gone = HashSet::new();
        for (name, path) in std::iter::once(&snapshot).chain(&self.files) {
            let mut file = match File::open(path) {
                Ok(file) => file,
                // deleted or moved a moment ago
                Err(error) if error.kind() == ErrorKind::NotFound && name != DB => {
                    if name.starts_with("books/") || name.starts_with("audio/") {
                        gone.insert(name.split('/').nth(1)); // a recording has many files
                    }
                    continue;
                }
                Err(error) => return Err(error.into()),
            };
            zip.start_file(name.as_str(), options(file.metadata()?.len())).map_err(broken)?;
            io::copy(&mut file, &mut zip)?;
        }
        self.missing += gone.len();
        let file = zip.finish().map_err(broken)?.into_inner().map_err(|error| Error::from(error.into_error()))?;
        Ok(file.sync_all()?)
    }
}

/// What the database of a copy says about its files.
struct Fit {
    /// Books that need a file inside the app, with their formats.
    books: BTreeMap<String, String>,
    recordings: BTreeMap<String, Vec<Part>>,
    /// The folder with the books, if it is on this device.
    folder: Option<PathBuf>,
}

/// `covers/<id>.jpg`, `pictures/<id>.jpg`, `books/<id>.<format>`, `audio/<id>/001.mp3`: the only names that are taken
/// out of a zip.
fn place_of<'a>(name: &str, fit: &'a Fit) -> Option<(&'static str, String, Option<&'a str>)> {
    let (folder, file) = name.split_once('/')?;
    if folder == "audio" {
        let (id, file) = file.split_once('/')?;
        let (id, parts) = fit.recordings.get_key_value(id)?;
        let known = parts.iter().enumerate().any(|(i, part)| part_name(i, &part.ending) == file);
        return known.then(|| ("audio", format!("{id}/{file}"), None));
    }
    let (id, ending) = file.split_once('.')?;
    let id = Uuid::parse_str(id).ok()?.to_string();
    match folder {
        "covers" if ending == "jpg" => Some(("covers", format!("{id}.jpg"), None)),
        "pictures" if ending == "jpg" => Some(("pictures", format!("{id}.jpg"), None)),
        "books" => {
            let (id, format) = fit.books.get_key_value(&id).filter(|(_, format)| *format == ending)?;
            Some(("books", format!("{id}.{format}"), Some(id)))
        }
        _ => None,
    }
}

type Zip = ZipArchive<BufReader<File>>;

fn take_out(zip: &mut Zip, number: usize, to: &Path) -> Result<()> {
    let mut entry = zip.by_index(number).map_err(|_| damaged())?;
    let mut file = File::create(to)?;
    let mut data = vec![0; 1 << 16];
    loop {
        // a wrong checksum is an error of reading
        let size = entry.read(&mut data).map_err(|_| damaged())?;
        if size == 0 {
            return Ok(file.sync_all()?);
        }
        file.write_all(&data[..size])?;
    }
}

fn read_small(zip: &mut Zip, name: &str, most: u64) -> Result<Option<Vec<u8>>> {
    let Some(number) = zip.index_for_name(name) else { return Ok(None) };
    let entry = zip.by_index(number).map_err(|_| damaged())?;
    let mut data = Vec::new();
    entry.take(most + 1).read_to_end(&mut data).map_err(|_| damaged())?;
    if data.len() as u64 > most { Err(damaged()) } else { Ok(Some(data)) }
}

/// A database from a file of anybody: only our tables, nothing that runs by itself, and the newest version.
fn check_database(db: &mut Connection) -> Result<()> {
    let bad = |_: rusqlite::Error| damaged();
    db.pragma_update(None, "trusted_schema", false).map_err(bad)?;
    let strange =
        "SELECT COUNT(*) FROM sqlite_master WHERE type NOT IN ('table', 'index') OR sql LIKE 'create virtual%'";
    if db.query_row(strange, [], |row| row.get::<_, i64>(0)).map_err(bad)? > 0 {
        return Err(damaged());
    }
    let answer: String = db.query_row("PRAGMA integrity_check(1)", [], |row| row.get(0)).map_err(bad)?;
    if answer != "ok" {
        return Err(damaged());
    }
    migrate(db).map_err(|error| if error.message.starts_with("database:") { damaged() } else { error })?;

    let columns = |db: &Connection| -> rusqlite::Result<HashSet<(String, String)>> {
        let sql = "SELECT t.name, c.name FROM sqlite_master t JOIN pragma_table_info(t.name) c WHERE t.type = 'table'";
        db.prepare(sql)?.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?.collect()
    };
    let mut ours = Connection::open_in_memory()?;
    migrate(&mut ours)?;
    if !columns(&ours)?.is_subset(&columns(db).map_err(bad)?) {
        return Err(damaged());
    }
    if db.prepare("PRAGMA foreign_key_check").and_then(|mut check| check.exists([])).map_err(bad)? {
        return Err(damaged());
    }
    Ok(())
}

/// Two libraries change places: `restore` becomes the library, and the library becomes `before-restore`. It can stop
/// anywhere, the next start goes on from the same place.
pub(crate) fn finish_restore(dir: &Path) -> Result<()> {
    let (stage, before) = (dir.join(STAGE), dir.join(BEFORE));
    if stage.join(READY).exists() {
        fs::create_dir_all(&before)?;
        write_file(&before.join(SINCE), now().to_string().as_bytes())?;
        for item in ITEMS.iter().filter(|item| is_there(&dir.join(item))) {
            fs::rename(dir.join(item), before.join(item))?;
        }
        fs::rename(stage.join(READY), stage.join(MOVED))?;
    }
    if stage.join(MOVED).exists() {
        for item in ITEMS.iter().filter(|item| is_there(&stage.join(item))) {
            fs::rename(stage.join(item), dir.join(item))?;
        }
    }
    remove_dir(&stage)?; // or it was never complete
    if before_restore(dir).is_some_and(|since| now() - since > KEEP_DAYS * DAY) {
        remove_dir(&before)?;
    }
    Ok(())
}

fn before_restore(dir: &Path) -> Option<i64> {
    let before = dir.join(BEFORE);
    let since = fs::read_to_string(before.join(SINCE)).ok()?.parse().ok()?;
    before.join(DB).is_file().then_some(since)
}

fn without_books(db: &Connection, dir: &Path) -> Result<Backup> {
    let snapshot = dir.join(format!("{PART}{}.part", Uuid::new_v4()));
    let mut backup = Backup { snapshot: snapshot.clone(), files: Vec::new(), with_books: false, missing: 0 };
    let place = snapshot.to_str().ok_or_else(|| Error::new(500, "the name of the folder is not unicode"))?;
    db.execute("VACUUM INTO ?1", [place])?;
    let copy = Connection::open(&snapshot)?;
    copy.pragma_update(None, "journal_mode", "DELETE")?;
    copy.pragma_update(None, "secure_delete", true)?;
    // an old library may not have these tables yet
    let has = |table: &str| copy.table_exists(None, table);
    if has("settings")? {
        copy.execute("DELETE FROM settings WHERE key IN (?1, ?2, ?3)", [translations::KEY, sync::KEYS, sync::SEEN])?;
    }
    if has("catalogs")? {
        copy.execute("UPDATE catalogs SET password = NULL", [])?;
    }
    copy.close().map_err(|(_, error)| error)?;

    for folder in ["covers", "pictures"] {
        for entry in fs::read_dir(dir.join(folder))? {
            let entry = entry?;
            if let Some(name) = entry.file_name().to_str().filter(|name| name.ends_with(".jpg")) {
                backup.files.push((format!("{folder}/{name}"), entry.path()));
            }
        }
    }
    Ok(backup)
}

/// A new version of the program changes the tables, so the library goes into a copy before that. Every change happens
/// completely or not at all, so a copy that did not work (a full disk) does not stop the start.
pub(crate) fn copy_before_update(db: &Connection, dir: &Path) -> Option<PathBuf> {
    let copy = || {
        if !is_old(db)? {
            return Ok(None);
        }
        let path = new_own_copy(dir)?;
        without_books(db, dir)?.write(&path, b"")?;
        Ok::<_, Error>(Some(path))
    };
    copy().ok().flatten()
}

/// Newest first.
pub(crate) fn own_copies(dir: &Path) -> Result<Vec<OwnCopy>> {
    let folder = match fs::read_dir(dir.join(COPIES)) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        folder => folder?,
    };
    let mut copies: Vec<OwnCopy> = folder
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let created_at: i64 = name.strip_prefix("maqros-")?.strip_suffix(".zip")?.parse().ok()?;
            Some(OwnCopy { created_at, size_bytes: entry.metadata().ok()?.len() })
        })
        .collect();
    copies.sort_by_key(|copy| -copy.created_at);
    Ok(copies)
}

fn own_copy_path(dir: &Path, created_at: i64) -> PathBuf {
    dir.join(COPIES).join(format!("maqros-{created_at}.zip"))
}

fn new_own_copy(dir: &Path) -> Result<PathBuf> {
    fs::create_dir_all(dir.join(COPIES))?;
    Ok(own_copy_path(dir, now()))
}

impl Library {
    /// Takes a moment, the long part is `Backup::write`.
    /// Recordings are asked about apart from the books, they can be a hundred times bigger.
    pub fn backup(&self, with_books: bool, with_audio: bool) -> Result<Backup> {
        let mut backup = without_books(&self.db, &self.dir)?;
        backup.with_books = with_books;
        if with_books {
            for book in self.books()?.into_iter().filter(|book| !is_audio(&book.format)) {
                let own = self.own_path(&book.id, &book.format);
                let path = if own.is_file() { own } else { self.book_path(&book) };
                backup.files.push((format!("books/{}.{}", book.id, book.format), path));
            }
            for (id, format, path) in self.trashed_files()? {
                backup.files.push((format!("books/{id}.{format}"), path));
            }
        }
        if with_audio {
            for (id, parts) in self.recordings()? {
                match self.audio_files(&id, &parts) {
                    Some(files) => backup.files.extend(files),
                    None => backup.missing += 1,
                }
            }
        }
        Ok(backup)
    }

    /// The library becomes what it was in the file. `page` = the settings of the page now, for the way back.
    /// Until everything is checked nothing changes.
    pub fn restore(&mut self, from: &Path, page: &[u8]) -> Result<Restored> {
        let stage = self.dir.join(STAGE);
        remove_dir(&stage)?;
        let restored = self.stage(from, &stage).inspect_err(|_| drop(remove_dir(&stage)))?;
        remove_dir(&self.dir.join(BEFORE))?;
        write_file(&self.dir.join(PAGE), page)?;
        write_file(&stage.join(READY), b"")?;
        self.open_again()?;
        self.forget_damage()?;
        Ok(restored)
    }

    /// When the library before the last restore was put away, None = there is no such one.
    pub fn before_restore(&self) -> Option<i64> {
        before_restore(&self.dir)
    }

    /// The library before the last restore comes back, and this one waits in its place.
    pub fn undo_restore(&mut self, page: &[u8]) -> Result<()> {
        if self.before_restore().is_none() {
            return Err(Error::new(404, "there is nothing to go back to"));
        }
        let stage = self.dir.join(STAGE);
        remove_dir(&stage)?;
        // it is marked while it is still in its place: a stage without a mark is thrown away at the next start
        write_file(&self.dir.join(PAGE), page)?;
        write_file(&self.dir.join(BEFORE).join(READY), b"")?;
        fs::rename(self.dir.join(BEFORE), &stage)?;
        self.open_again()
    }

    /// The settings of the page that came with a restore. They wait until the page says that it has them.
    pub fn restored_page(&self) -> Result<Option<Vec<u8>>> {
        match fs::read(self.dir.join(PAGE)) {
            Ok(page) => Ok(Some(page).filter(|page| !page.is_empty())),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    pub fn forget_restored_page(&self) -> Result<()> {
        remove_file(&self.dir.join(PAGE))
    }

    fn open_again(&mut self) -> Result<()> {
        let dir = self.dir.clone();
        // the files can't be moved while the database is open
        drop(std::mem::replace(&mut self.db, Connection::open_in_memory()?));
        *self = Library::open(&dir)?;
        Ok(())
    }

    fn stage(&self, from: &Path, stage: &Path) -> Result<Restored> {
        for folder in ["books", "audio", "covers", "pictures"] {
            fs::create_dir_all(stage.join(folder))?;
        }
        let file = File::open(from)?;
        let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|_| not_a_backup())?;
        let manifest = read_small(&mut zip, MANIFEST, 64 * 1024)?.ok_or_else(not_a_backup)?;
        let manifest: Manifest = serde_json::from_slice(&manifest).map_err(|_| not_a_backup())?;
        if manifest.app != "maqros" {
            return Err(not_a_backup());
        }
        if manifest.version > VERSION {
            return Err(Error::new(400, "this backup was made in a newer Maqros, update the program"));
        }
        let number = zip.index_for_name(DB).ok_or_else(damaged)?;
        take_out(&mut zip, number, &stage.join(DB))?;
        if let Some(page) = read_small(&mut zip, PAGE, MAX_PAGE)? {
            write_file(&stage.join(PAGE), &page)?;
        }

        let mut db = Connection::open(stage.join(DB))?;
        db.pragma_update(None, "journal_mode", "DELETE").map_err(|_| damaged())?;
        check_database(&mut db)?;
        let (fit, restored) = self.fit_in(&mut db)?;
        db.close().map_err(|(_, error)| error)?;

        let mut lost: BTreeMap<&str, &str> =
            fit.books.iter().map(|(id, format)| (id.as_str(), format.as_str())).collect();
        for number in 0..zip.len() {
            let name = zip.name_for_index(number).and_then(|name| Some(name.ok()?.into_owned()));
            let Some((folder, file, book)) = name.and_then(|name| place_of(&name, &fit)) else { continue };
            let to = stage.join(folder).join(file);
            if let Some(parent) = to.parent().filter(|_| folder == "audio") {
                fs::create_dir_all(parent)?;
            }
            take_out(&mut zip, number, &to)?;
            if let Some(id) = book {
                lost.remove(id);
            }
        }
        // the copy is without books, or without this one, but it can be here
        let trashed = self.trashed_files()?;
        let mut missing = 0;
        for (id, format) in lost {
            let to = stage.join("books").join(format!("{id}.{format}"));
            let own = self.own_path(id, format);
            if own.is_file() {
                // the same file under two names takes no place
                fs::hard_link(&own, &to).map_err(Error::from).or_else(|_| copy(&own, &to))?;
            } else if let Some(path) = self
                .find_book(id)?
                .map(|book| self.book_path(&book))
                .filter(|path| path.is_file())
                .or_else(|| trashed.iter().find(|book| book.0 == id).map(|book| book.2.clone()))
            {
                copy(&path, &to)?;
            } else {
                missing += 1;
            }
        }
        for (id, parts) in &fit.recordings {
            missing += usize::from(!self.stage_audio(id, parts, stage, fit.folder.as_deref())?);
        }
        Ok(Restored { missing, ..restored })
    }

    /// A recording that did not come with the copy can be here. false = it is not.
    fn stage_audio(&self, id: &str, parts: &[Part], stage: &Path, folder: Option<&Path>) -> Result<bool> {
        let to = stage.join("audio").join(id);
        if has_all(&to, parts) {
            return Ok(true);
        }
        remove_dir(&to)?;
        if folder.is_some_and(|folder| has_all(&folder.join(sync::SYNC_DIR).join("audio").join(id), parts)) {
            return Ok(true); // the restored library looks there too
        }
        let Some(files) = self.audio_files(id, parts) else { return Ok(false) };
        fs::create_dir_all(&to)?;
        for (name, from) in files {
            let to = stage.join(name);
            fs::hard_link(&from, &to).map_err(Error::from).or_else(|_| copy(&from, &to))?;
        }
        Ok(true)
    }

    /// The database of the copy gets used to this device.
    fn fit_in(&self, db: &mut Connection) -> Result<(Fit, Restored)> {
        let change = db.transaction()?;
        let setting = |key: &str| -> rusqlite::Result<Option<String>> {
            change.query_row("SELECT value FROM settings WHERE key = ?1", [key], |row| row.get(0)).optional()
        };
        let sync_off = setting(sync::SETTING)?.is_some();
        let folder = setting(folder::SETTING)?.map(PathBuf::from);
        let there = folder.as_ref().filter(|folder| folder.is_absolute() && folder.is_dir());

        let rows: Vec<(String, String, Option<String>, bool, bool)> = change
            .prepare("SELECT id, format, file, deleted_at IS NOT NULL, trashed_at IS NOT NULL FROM books")?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)))?
            .collect::<rusqlite::Result<_>>()
            .map_err(|_| damaged())?;
        let mut recordings = BTreeMap::new();
        {
            let mut rows = change.prepare(
                "SELECT book_id, seconds, parts, chapters, speed, format, deleted_at IS NULL OR trashed_at IS NOT NULL
                 FROM audio JOIN books ON books.id = book_id",
            )?;
            let mut rows = rows.query([])?;
            while let Some(row) = rows.next().map_err(|_| damaged())? {
                let (parts, chapters): (String, String) = (row.get(2)?, row.get(3)?);
                let parts = good_parts(row.get(1)?, &parts, &chapters, row.get(4)?).ok_or_else(damaged)?;
                if !is_audio(&row.get::<_, String>(5)?) {
                    return Err(damaged());
                }
                if row.get(6)? {
                    recordings.insert(row.get(0)?, parts);
                }
            }
        }
        let mut books = BTreeMap::new();
        for (id, format, file, deleted, trashed) in rows {
            let known = Uuid::parse_str(&id).is_ok_and(|uuid| uuid.to_string() == id);
            if !known || !(FORMATS.contains(&format.as_str()) || is_audio(&format)) {
                return Err(damaged());
            }
            let in_folder = !deleted
                && file
                    .as_deref()
                    .is_some_and(|file| sync::is_safe(file) && there.is_some_and(|folder| folder.join(file).is_file()));
            if !in_folder {
                // a place on another computer. what is in `.deleted` is found again by its size and hash
                change.execute("UPDATE books SET file = NULL, trash_file = NULL WHERE id = ?1", [&id])?;
                if (!deleted || trashed) && !is_audio(&format) {
                    books.insert(id, format);
                }
            }
        }

        let ours = [sync::SETTING, sync::KEYS, sync::SEEN, audio::SETTING, translations::KEY];
        for key in ours.into_iter().chain(there.is_none().then_some(folder::SETTING)) {
            change.execute("DELETE FROM settings WHERE key = ?1", [key])?;
        }
        // keys and passwords are not in the copy, so the ones of this device stay
        if let Some(key) = self.translator_key()? {
            change.execute(
                "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, 0)",
                [translations::KEY, &key],
            )?;
        }
        change.execute("UPDATE catalogs SET password = NULL", [])?;
        let mut passwords = self.db.prepare("SELECT url, user, password FROM catalogs WHERE password IS NOT NULL")?;
        let mut passwords = passwords.query([])?;
        while let Some(row) = passwords.next()? {
            let (url, user, password): (String, Option<String>, String) = (row.get(0)?, row.get(1)?, row.get(2)?);
            change.execute(
                "UPDATE catalogs SET password = ?3 WHERE url = ?1 AND user IS ?2",
                params![url, user, password],
            )?;
        }
        change.commit()?;
        let folder_gone = folder.is_some() && there.is_none();
        let fit = Fit { books, recordings, folder: there.cloned() };
        Ok((fit, Restored { missing: 0, folder_gone, sync_off }))
    }

    /// Newest first.
    pub fn own_copies(&self) -> Result<Vec<OwnCopy>> {
        own_copies(&self.dir)
    }

    pub fn own_copy_path(&self, created_at: i64) -> PathBuf {
        own_copy_path(&self.dir, created_at)
    }

    /// Once a week, without the books. An empty library must not push out the copies of a full one.
    pub fn own_copy_is_due(&self) -> Result<bool> {
        let newest = self.own_copies()?.first().map(|copy| copy.created_at);
        // a clock that was wrong once must not stop the copies
        let is_fresh = newest.is_some_and(|time| (now() - time).abs() < EVERY_DAYS * DAY);
        Ok(!is_fresh && !self.was_damaged() && !self.books()?.is_empty())
    }

    /// Where the next one goes.
    pub fn new_own_copy(&self) -> Result<PathBuf> {
        new_own_copy(&self.dir)
    }

    pub fn forget_old_copies(&self) -> Result<()> {
        for copy in self.own_copies()?.iter().skip(KEEP_COPIES) {
            remove_file(&self.own_copy_path(copy.created_at))?;
        }
        Ok(())
    }
}
