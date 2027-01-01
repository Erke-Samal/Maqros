// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Several devices with one folder of books, which Syncthing or a cloud carries between them. Next to the books, in
//! `maqros-sync`, every device writes everything it knows, and only into its own files, so two devices never write the
//! same one. Reading a file twice or in another order changes nothing: of two versions of a row the newer one stays.
//! The files can be under a password, see lock.rs. The books themselves are not.
use crate::audio::good_parts;
use crate::books::{BOOK_IDS, hex};
use crate::db::{Library, now, remove_file, write_file};
use crate::folder::is_book;
use crate::lock::{Key, Lock, Opened, SHORTEST, new_salt};
use crate::pictures::is_whole;
use crate::trash::forget_rows;
use crate::{Error, Result};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;
use uuid::Uuid;

pub(crate) const SYNC_DIR: &str = "maqros-sync";
pub(crate) const SETTING: &str = "local.sync";
/// Which files are read already, so that a start does not read all of them again.
pub(crate) const SEEN: &str = "local.sync-seen";
/// The keys of the password. A copy of the library has them too, and it has the notes as well.
pub(crate) const KEYS: &str = "local.sync-key";
/// Every new salt costs time, and a stranger could fill the folder with them.
const MAX_SALTS: usize = 16;
/// The first line of every file. A program that writes something else gets the next number.
const VERSION: u64 = 1;
const MAX_COVER: u64 = 5 << 20;
/// The year 2100. A later time is a mistake, and nothing could ever be newer.
const LAST_TIME: i64 = 4_102_444_800_000;

struct Table {
    name: &'static str,
    key: &'static [&'static str],
    columns: &'static [&'static str],
}

/// What a file says about its book, every device can find it out itself.
const ASKED: [&str; 5] = ["language", "year", "publisher", "about", "genres"];

// a row needs the rows of the tables above it
const TABLES: [Table; 12] = [
    Table {
        name: "books",
        key: &["id"],
        columns: &[
            "sha256",
            "file_name",
            "title",
            "author",
            "format",
            "favorite",
            "anki_deck",
            "created_at",
            "updated_at",
            "deleted_at",
            "size_bytes",
            "file",
            "series",
            "series_number",
            "shelves",
            "language",
            "year",
            "publisher",
            "about",
            "genres",
            "finished_at",
        ],
    },
    Table {
        name: "words",
        key: &["id"],
        columns: &[
            "book_id",
            "word",
            "word_key",
            "lang",
            "translation",
            "sentence",
            "position",
            "anki_guid",
            "created_at",
            "updated_at",
            "deleted_at",
        ],
    },
    Table {
        name: "notes",
        key: &["id"],
        columns: &[
            "book_id",
            "kind",
            "position",
            "page",
            "chapter",
            "quote",
            "prefix",
            "suffix",
            "text",
            "color",
            "anki_guid",
            "created_at",
            "updated_at",
            "deleted_at",
            "question",
            "has_picture",
            "style",
            "shade",
            "paper_page",
        ],
    },
    Table {
        name: "reading_state",
        key: &["book_id", "device_id"],
        columns: &["position", "progress", "opened_at", "updated_at"],
    },
    Table { name: "reading_days", key: &["book_id", "day", "device_id"], columns: &["seconds"] },
    Table { name: "reviews", key: &["id"], columns: &["word_id", "day", "rating", "reviewed_at"] },
    Table { name: "note_reviews", key: &["id"], columns: &["note_id", "day", "rating", "reviewed_at"] },
    Table { name: "note_links", key: &["one", "other"], columns: &["updated_at", "deleted_at"] },
    Table {
        name: "ink",
        key: &["id"],
        columns: &["book_id", "page", "color", "width", "points", "created_at", "updated_at", "deleted_at"],
    },
    Table {
        name: "drafts",
        key: &["id"],
        columns: &[
            "kind",
            "title",
            "author",
            "body",
            "start",
            "words",
            "book_id",
            "created_at",
            "updated_at",
            "deleted_at",
        ],
    },
    Table {
        name: "audio",
        key: &["book_id"],
        columns: &["seconds", "narrator", "parts", "chapters", "speed", "updated_at"],
    },
    Table { name: "listening_days", key: &["book_id", "day", "device_id"], columns: &["seconds"] },
];

impl Table {
    fn all(&self) -> impl Iterator<Item = &'static str> {
        self.key.iter().chain(self.columns).copied()
    }

    /// One row in one line.
    fn export(&self) -> String {
        let value = |column| match column {
            "points" => "iif(deleted_at IS NULL, points, '')", // here they can still wait in the trash
            _ => column,
        };
        let row = self.all().map(|column| format!("'{column}', {}", value(column))).collect::<Vec<_>>().join(", ");
        let only = match self.name {
            "reading_state" => "WHERE book_id NOT IN (SELECT id FROM books WHERE deleted_at IS NOT NULL) ",
            _ => "",
        };
        // the answers only grow, so a finished month never has to travel again
        // and a new line of a pen sends only the lines of its book, a new word only its text
        let part = match self.name {
            "reviews" | "note_reviews" => "substr(day, 1, 7)",
            "ink" => "book_id",
            "drafts" => "id",
            _ => "''",
        };
        format!("SELECT {part}, json_object({row}) FROM {} {only}ORDER BY {}", self.name, self.key.join(", "))
    }

    /// Takes one line, but only if it is newer than the row that is here.
    fn import(&self) -> String {
        let name = self.name;
        let list = |make: &dyn Fn(&str) -> String| self.all().map(make).collect::<Vec<_>>().join(", ");
        let mut good = "true".to_owned();
        if self.columns.contains(&"updated_at") {
            good += &format!(" AND ?1 ->> 'updated_at' BETWEEN 0 AND {LAST_TIME}");
        }
        if name == "reading_state" {
            good += " AND NOT EXISTS
              (SELECT 1 FROM books WHERE id = ?1 ->> 'book_id' AND deleted_at IS NOT NULL)";
        }
        // where the file is, and how big, every device knows better itself, until the book comes back from the deleted
        let set = |column: &&str| match *column {
            "file" | "size_bytes" => {
                format!("{column} = CASE WHEN books.deleted_at IS NULL THEN books.{column} ELSE excluded.{column} END")
            }
            // an older program does not write them, and it must not empty the shelves
            "series" | "series_number" | "shelves" | "finished_at" | "question" | "has_picture" | "style" | "shade"
            | "paper_page" => {
                format!(
                    "{column} = CASE WHEN json_type(?1, '$.{column}') IS NULL THEN {name}.{column} ELSE excluded.{column} END"
                )
            }
            // the book is in the trash, and its lines can still come back
            "points" => {
                "points = CASE WHEN excluded.points = '' AND EXISTS (SELECT 1 FROM books b WHERE b.id = ink.book_id
                AND b.trashed_at IS NOT NULL AND b.deleted_at <= excluded.deleted_at)
                THEN ink.points ELSE excluded.points END"
                    .to_owned()
            }
            // empty only on a device that did not ask the file yet
            column if ASKED.contains(&column) => format!("{column} = COALESCE(excluded.{column}, books.{column})"),
            _ => format!("{column} = excluded.{column}"),
        };
        let mut set = self.columns.iter().map(set).collect::<Vec<_>>().join(", ");
        if name == "books" {
            set += ", has_cover = has_cover AND books.deleted_at IS NULL";
        }
        let same = |from: &str| {
            let own = |column: &&&str| ["file", "size_bytes"].contains(*column) || ASKED.contains(*column);
            let columns = self.columns.iter().filter(|column| !own(column));
            columns.map(|column| format!("{from}.{column}")).collect::<Vec<_>>().join(", ")
        };
        let action = match name {
            "reviews" | "note_reviews" => "NOTHING".to_owned(),
            "reading_days" | "listening_days" => format!("UPDATE SET {set} WHERE excluded.seconds > seconds"),
            // the same time on both sides: all devices must still choose the same row
            _ => format!(
                "UPDATE SET {set} WHERE (excluded.updated_at, json_array({})) > ({name}.updated_at, json_array({}))",
                same("excluded"),
                same(name)
            ),
        };
        format!(
            "INSERT INTO {name} ({}) SELECT {} WHERE {good} ON CONFLICT ({}) DO {action}",
            list(&|column| column.to_owned()),
            list(&|column| format!("?1 ->> '{column}'")),
            self.key.join(", ")
        )
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SyncInfo {
    pub on: bool,
    /// Other devices that have written something into the folder.
    pub devices: usize,
    /// When the newest of their files was written, in milliseconds.
    pub last: Option<u64>,
    /// The files are under a password.
    pub locked: bool,
    /// The folder is under a password that this device does not know.
    pub ask: bool,
    /// What did not work just now.
    pub error: Option<String>,
}

/// Size and time: the same = the file was read already.
type Mark = (u64, u64);

fn mark(path: &Path) -> Result<Mark> {
    let info = fs::metadata(path)?;
    let time = info.modified()?.duration_since(SystemTime::UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64);
    Ok((info.len(), time))
}

/// `<device>.<table>.jsonl` or `<device>.reviews.2026-12.jsonl`. A cloud can add its own words about a conflict
/// after the name of the table, such a file is read too.
fn parse_name(name: &str) -> Option<(&str, &'static Table)> {
    let (device, rest) = name.strip_suffix(".jsonl")?.split_once('.')?;
    Uuid::parse_str(device).ok()?;
    let table: &str = rest.split(|c: char| !c.is_ascii_alphabetic() && c != '_').next()?;
    Some((device, TABLES.iter().find(|known| known.name == table)?))
}

/// A path from another device must stay inside the folder and be a book.
pub(crate) fn is_safe(file: &str) -> bool {
    let inside = Path::new(file).components().all(|part| matches!(part, Component::Normal(_)));
    let hidden = file.split('/').any(|part| part.starts_with('.') || part.is_empty());
    inside && !hidden && !file.contains(['\\', ':']) && is_book(file)
}

fn is_book_id(id: &str, sha256: &str) -> bool {
    let bytes = |i| sha256.get(i..i + 2).and_then(|pair| u8::from_str_radix(pair, 16).ok());
    let hash: Option<Vec<u8>> = (0..sha256.len()).step_by(2).map(bytes).collect();
    hash.is_some_and(|hash| {
        hash.len() == 32 && hex(&hash) == sha256 && Uuid::new_v5(&BOOK_IDS, &hash).to_string() == id
    })
}

/// The names of files are made from this row, and the player trusts its numbers.
fn is_good_audio(line: &str) -> bool {
    let row: Value = serde_json::from_str(line).unwrap_or_default();
    let (number, text) = (|name: &str| row[name].as_f64(), |name: &str| row[name].as_str());
    let good = || good_parts(number("seconds")?, text("parts")?, text("chapters")?, number("speed")?);
    good().is_some()
}

enum Taken {
    Yes,
    /// The row it belongs to is in a file that did not come yet.
    Later,
    /// Another live word is the same.
    Double,
}

/// A wrong row is left out, the other ones must not wait for it.
fn take(db: &Connection, sql: &str, line: &str) -> Result<Taken> {
    let Err(error) = db.prepare_cached(sql)?.execute([line]) else { return Ok(Taken::Yes) };
    match error.sqlite_extended_error_code() {
        Some(rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY) => Ok(Taken::Later),
        Some(rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE) => Ok(Taken::Double),
        Some(code) if code & 0xff == rusqlite::ffi::SQLITE_CONSTRAINT => Ok(Taken::Yes),
        _ => Err(error.into()),
    }
}

/// Two devices saved the same word: the older one stays, with a translation if one of them has it.
/// The answers of both are counted together, see review.rs.
fn take_word(db: &Connection, sql: &str, line: &str) -> Result<Taken> {
    let taken = take(db, sql, line)?;
    if !matches!(taken, Taken::Double) {
        return Ok(taken);
    }
    let (other, other_wins): (String, bool) = db.query_row(
        "SELECT id, (created_at, id) < (?1 ->> 'created_at', ?1 ->> 'id') FROM words
         WHERE lang = ?1 ->> 'lang' AND word_key = ?1 ->> 'word_key' AND deleted_at IS NULL",
        [line],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    let fill = "UPDATE words SET translation = ?2, updated_at = updated_at + 1
                WHERE id = ?1 AND translation IS NULL AND ?2 IS NOT NULL";
    let text = |sql: &str, from: &str| db.query_row(sql, [from], |row| row.get::<_, Option<String>>(0));
    if other_wins {
        let deleted: String = db.query_row(
            "SELECT json_set(?1, '$.deleted_at', (?1 ->> 'updated_at') + 1, '$.updated_at', (?1 ->> 'updated_at') + 1)",
            [line],
            |row| row.get(0),
        )?;
        db.execute(fill, params![other, text("SELECT ?1 ->> 'translation'", line)?])?;
        take(db, sql, &deleted)
    } else {
        db.execute(
            "UPDATE words SET deleted_at = updated_at + 1, updated_at = updated_at + 1 WHERE id = ?1",
            [&other],
        )?;
        let taken = take(db, sql, line)?;
        let translation = text("SELECT translation FROM words WHERE id = ?1", &other)?;
        db.execute(fill, params![text("SELECT ?1 ->> 'id'", line)?, translation])?;
        Ok(taken)
    }
}

/// What came from the other devices.
#[derive(Default)]
struct News {
    changed: bool,
    /// A file from a newer program was left out.
    newer: bool,
    /// Files under another password were left out.
    strange: bool,
    /// Files without the password were left out.
    plain: bool,
}

/// The row of a book before and after a line from another device.
struct State {
    deleted_at: Option<i64>,
    created_at: i64,
    file: Option<String>,
}

impl Library {
    pub fn sync_on(&self) -> Result<bool> {
        let on = self.db.query_row("SELECT 1 FROM settings WHERE key = ?1", [SETTING], |_| Ok(())).optional()?;
        Ok(on.is_some() && self.folder.is_some())
    }

    pub fn set_sync(&mut self, on: bool) -> Result<()> {
        if on {
            self.check_folder()?;
        }
        self.db.execute("DELETE FROM settings WHERE key IN (?1, ?2)", [SETTING, SEEN])?;
        if on {
            self.db.execute("INSERT INTO settings (key, value, updated_at) VALUES (?1, '1', 0)", [SETTING])?;
        } else {
            self.set_audio_sync(false)?;
        }
        self.exported = None;
        Ok(())
    }

    /// Syncs and tells about it, also when something did not work.
    pub fn sync_now(&mut self) -> Result<SyncInfo> {
        let error = self.sync().err();
        let mut info = SyncInfo {
            on: self.sync_on()?,
            devices: 0,
            last: None,
            locked: self.lock().map_or(true, |lock| !lock.0.is_empty()),
            ask: error.as_ref().is_some_and(|error| error.status == 423),
            error: error.map(|error| error.message),
        };
        if info.on {
            let files = sync_files(&self.check_folder()?.join(SYNC_DIR))?;
            let others = files.iter().filter(|file| file.device != self.device_id);
            info.last = others.clone().map(|file| file.mark.1).max();
            info.devices = others.map(|file| &file.device).collect::<HashSet<_>>().len();
        }
        Ok(info)
    }

    fn lock(&self) -> Result<Lock> {
        let keys: Option<String> =
            self.db.query_row("SELECT value FROM settings WHERE key = ?1", [KEYS], |row| row.get(0)).optional()?;
        // without its keys the device must stop, or it would write everything as ordinary text
        let broken = |_| Error::new(500, "the keys of the sync folder are broken, set the password again");
        keys.map_or_else(|| Ok(Lock::default()), |keys| serde_json::from_str(&keys).map_err(broken))
    }

    /// A new password, the password of the other devices, or None = no password any more. This device writes
    /// everything again. What other devices wrote in the old way is taken and deleted, they write it again too.
    pub fn set_sync_password(&mut self, password: Option<&str>) -> Result<()> {
        if !self.sync_on()? {
            return Err(Error::new(400, "turn the sync on first"));
        }
        if password.is_some_and(|password| password.chars().count() < SHORTEST) {
            return Err(Error::new(400, "the password must have at least 8 letters"));
        }
        let dir = self.check_folder()?.join(SYNC_DIR);
        drop(self.sync()); // files that could not be read are not deleted below
        let old = self.lock().unwrap_or_default();
        let files = sync_files(&dir)?;
        let lock = match password {
            Some(password) => new_lock(password, &old, &dir, &files)?,
            None => Lock::default(),
        };
        let seen = self.seen()?;
        for file in files.iter().filter(|file| seen.get(&file.name) == Some(&file.mark)) {
            let path = dir.join(&file.name);
            if fs::read(&path).is_ok_and(|data| !matches!(lock.read(&file.kind(), data), Opened::Text(_))) {
                remove_file(&path)?;
            }
        }
        let change = self.db.transaction()?;
        change.execute("DELETE FROM settings WHERE key IN (?1, ?2)", [KEYS, SEEN])?;
        if password.is_some() {
            let keys = serde_json::to_string(&lock).map_err(|error| Error::new(500, error.to_string()))?;
            change.execute("INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, 0)", [KEYS, &keys])?;
        }
        change.commit()?;
        self.exported = None;
        for kind in ["covers", "pictures"] {
            lock_again(&dir, kind, &old, &lock)?;
        }
        Ok(())
    }

    /// Takes what the other devices wrote and writes what is new here. true = something in the library changed.
    pub fn sync(&mut self) -> Result<bool> {
        if !self.sync_on()? {
            return Ok(false);
        }
        let lock = self.lock()?;
        let dir = self.check_folder()?.join(SYNC_DIR);
        fs::create_dir_all(dir.join("covers"))?;
        fs::create_dir_all(dir.join("pictures"))?;
        let mut away = Vec::new();
        let result = self.read_devices(&dir, &lock, &mut away);
        if result.is_err() {
            for (from, to) in away {
                drop(fs::rename(to, from)); // the first error is the important one
            }
        }
        let news = result?;
        // the others have a password, so nothing goes there as ordinary text
        let stranger = Err(Error::new(423, "the sync folder is under a password that this device does not know"));
        if news.strange && lock.0.is_empty() {
            return stranger;
        }
        let covers = self.sync_covers(&dir.join("covers"), &lock)?;
        let pictures = self.sync_pictures(&dir.join("pictures"), &lock)?;
        self.put_deleted_audio_away()?;
        self.write_device(&dir, &lock)?;
        if news.strange {
            return stranger;
        }
        if news.plain {
            return Err(Error::new(409, "another device writes without the password, set it there too"));
        }
        if news.newer {
            return Err(Error::new(409, "another device has a newer Maqros, update the program here too"));
        }
        Ok(news.changed || covers || pictures)
    }

    /// Everything or nothing.
    fn read_devices(&self, dir: &Path, lock: &Lock, away: &mut Vec<(PathBuf, PathBuf)>) -> Result<News> {
        let mut files = sync_files(dir)?;
        let mut seen = self.seen()?;
        files.retain(|file| seen.get(&file.name) != Some(&file.mark));
        if files.is_empty() {
            return Ok(News::default());
        }
        files.sort_by_key(|file| TABLES.iter().position(|table| table.name == file.table.name));

        let change = self.db.unchecked_transaction()?;
        let before = self.db.total_changes();
        let mut news = News::default();
        let mut read_all = false;
        for file in files {
            let Ok(data) = fs::read(dir.join(&file.name)) else { continue }; // gone again
            let text = match lock.read(&file.kind(), data) {
                Opened::Text(text) => String::from_utf8(text),
                Opened::Plain(text) => {
                    news.plain |= text.starts_with(b"{\"maqros\":");
                    continue;
                }
                Opened::Strange(_) => {
                    news.strange = true;
                    continue;
                }
                Opened::Broken => continue,
            };
            let Ok(text) = text else { continue }; // not complete
            let mut lines = text.lines();
            let version = lines.next().and_then(|line| serde_json::from_str::<Value>(line).ok()?["maqros"].as_u64());
            if version.is_some_and(|version| version > VERSION) {
                news.newer = true;
                continue;
            }
            let lines: Vec<&str> = lines.collect();
            // a cloud can show a file before all of it is here
            if version.is_none() || lines.iter().any(|line| !is_object(line)) {
                continue;
            }
            let sql = file.table.import();
            let mut complete = true;
            for line in lines {
                let taken = match file.table.name {
                    "books" => self.take_book(&sql, line, away)?,
                    "audio" if !is_good_audio(line) => Taken::Yes,
                    "words" => take_word(&change, &sql, line)?,
                    _ => take(&change, &sql, line)?,
                };
                complete &= !matches!(taken, Taken::Later);
            }
            if complete {
                seen.insert(file.name, file.mark);
                read_all = true;
            }
        }
        // a note that was written while the other device deleted the book. the same time on all devices
        for (table, set) in [("notes", ""), ("ink", "points = iif(b.trashed_at IS NULL, '', points), ")] {
            change.execute(
                &format!(
                    "UPDATE {table} SET {set}deleted_at = MAX({table}.updated_at + 1, b.deleted_at),
                       updated_at = MAX({table}.updated_at + 1, b.deleted_at)
                     FROM books b
                     WHERE b.id = {table}.book_id AND b.deleted_at IS NOT NULL AND {table}.deleted_at IS NULL"
                ),
                [],
            )?;
        }
        news.changed = self.db.total_changes() != before;
        if read_all {
            self.save_seen(&seen)?;
        }
        change.commit()?;
        Ok(news)
    }

    fn take_book(&self, sql: &str, line: &str, away: &mut Vec<(PathBuf, PathBuf)>) -> Result<Taken> {
        let mut row: Value = serde_json::from_str(line).unwrap_or_default();
        let text = |name: &str| row[name].as_str().unwrap_or_default().to_owned();
        let (id, file) = (text("id"), text("file"));
        // the names of files are made from the id, so it must be a real one
        if !is_book_id(&id, &text("sha256")) {
            return Ok(Taken::Yes);
        }
        let state = || -> Result<Option<State>> {
            let mut book = self.db.prepare_cached("SELECT deleted_at, created_at, file FROM books WHERE id = ?1")?;
            let state =
                |row: &rusqlite::Row| Ok(State { deleted_at: row.get(0)?, created_at: row.get(1)?, file: row.get(2)? });
            Ok(book.query_row([&id], state).optional()?)
        };
        let before = state()?;
        let taken = "SELECT 1 FROM books WHERE file = ?1 AND id <> ?2 AND deleted_at IS NULL";
        // two books can have the same name on two devices. the file is then found by its content
        if !is_safe(&file) || self.db.prepare_cached(taken)?.exists([&file, &id])? {
            row["file"] = Value::Null;
        }
        let result = take(&self.db, sql, &row.to_string())?;
        let (Some(before), Some(after)) = (before, state()?) else { return Ok(result) };
        match (before.deleted_at, after.deleted_at) {
            (None, Some(_)) => {
                // if the file stayed in the folder, it would become a new book again
                let moved = before.file.map(|file| self.put_away(&file)).transpose()?.flatten();
                let file = moved.as_ref().and_then(|(_, to)| to.to_str()).map(str::to_owned);
                away.extend(moved);
                self.db.execute(
                    "UPDATE books SET trashed_at = ?2, trash_file = ?3 WHERE id = ?1",
                    params![id, now(), file],
                )?;
            }
            // taken out of the trash there, so what waits in the trash here comes back too
            (Some(deleted_at), None) if before.created_at == after.created_at => {
                for (table, only) in [("notes", ""), ("ink", " AND points <> ''")] {
                    self.db.execute(
                        &format!(
                            "UPDATE {table} SET deleted_at = NULL, updated_at = updated_at + 1
                             WHERE book_id = ?1 AND deleted_at >= ?2{only}"
                        ),
                        params![id, deleted_at],
                    )?;
                }
                self.db.execute(
                    "UPDATE books SET trashed_at = NULL, trash_file = NULL, has_cover = ?2 WHERE id = ?1",
                    params![id, self.cover_path(&id).is_file()],
                )?;
            }
            // deleted there forever and added again: a new book without the old notes
            (Some(_), None) => forget_rows(&self.db, &id)?,
            _ => {}
        }
        Ok(result)
    }

    fn seen(&self) -> Result<HashMap<String, Mark>> {
        let seen: Option<String> =
            self.db.query_row("SELECT value FROM settings WHERE key = ?1", [SEEN], |row| row.get(0)).optional()?;
        Ok(seen.and_then(|seen| serde_json::from_str(&seen).ok()).unwrap_or_default())
    }

    fn save_seen(&self, seen: &HashMap<String, Mark>) -> Result<()> {
        self.db.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, 0)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            [SEEN, &serde_json::to_string(seen).map_err(|error| Error::new(500, error.to_string()))?],
        )?;
        Ok(())
    }

    /// Everything this device knows. A file with the same text is not written again.
    fn write_device(&mut self, dir: &Path, lock: &Lock) -> Result<()> {
        if self.exported == Some(self.db.total_changes()) {
            return Ok(());
        }
        let mut seen = self.seen()?;
        let mut wrote = false;
        for table in &TABLES {
            let mut parts: HashMap<String, String> = HashMap::new();
            let mut rows = self.db.prepare_cached(&table.export())?;
            let mut rows = rows.query([])?;
            while let Some(row) = rows.next()? {
                let part: String = row.get(0)?;
                let text = parts.entry(part).or_insert_with(|| format!("{{\"maqros\":{VERSION}}}\n"));
                *text += row.get_ref(1)?.as_str().map_err(rusqlite::Error::from)?;
                text.push('\n');
            }
            for (part, text) in parts {
                let dot = if part.is_empty() { "" } else { "." };
                let name = format!("{}.{}{dot}{part}.jsonl", self.device_id, table.name);
                let path = dir.join(&name);
                let kind = format!("{}.{}", self.device_id, table.name);
                let old = fs::read(&path).ok().and_then(|old| lock.text(&kind, old));
                if old.is_some_and(|old| old == text.as_bytes()) {
                    continue;
                }
                write_file(&path, &lock.write(&kind, text.as_bytes())?)?;
                seen.insert(name, mark(&path)?);
                wrote = true;
            }
        }
        if wrote {
            self.save_seen(&seen)?;
        }
        self.exported = Some(self.db.total_changes());
        Ok(())
    }

    /// A cover is made from the book once, so there are no newer and older ones.
    fn sync_covers(&mut self, dir: &Path, lock: &Lock) -> Result<bool> {
        let there: HashSet<String> =
            fs::read_dir(dir)?.flatten().filter_map(|entry| entry.file_name().into_string().ok()).collect();
        let books: Vec<(String, bool, bool)> = {
            let mut books = self.db.prepare_cached("SELECT id, has_cover, deleted_at IS NOT NULL FROM books")?;
            let books = books.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
            books.collect::<rusqlite::Result<_>>()?
        };
        let mut changed = false;
        for (id, has_cover, deleted) in books {
            let (name, kind) = (format!("{id}.jpg"), format!("covers/{id}"));
            let (path, is_there) = (dir.join(&name), there.contains(&name));
            if deleted {
                if is_there {
                    remove_file(&path)?;
                }
            } else if has_cover && !is_there {
                write_file(&path, &lock.write(&kind, &self.cover(&id)?)?)?;
            } else if !has_cover
                && is_there
                && fs::metadata(&path).is_ok_and(|info| info.len() < MAX_COVER)
                && let Some(jpeg) = lock.text(&kind, fs::read(&path)?)
                && is_whole(&jpeg)
            {
                self.set_cover(&id, &jpeg)?;
                changed = true;
            }
        }
        Ok(changed)
    }
}

/// The keys that this password gives for the files in the folder.
fn new_lock(password: &str, old: &Lock, dir: &Path, files: &[SyncFile]) -> Result<Lock> {
    let mut tried: Vec<Key> = Vec::new();
    let mut good = Lock::default();
    for key in &old.0 {
        if Key::new(password, key.salt)? == *key {
            good.0.push(key.clone());
        }
    }
    let mut strange = false;
    for file in files {
        let Ok(data) = fs::read(dir.join(&file.name)) else { continue };
        let Opened::Strange(salt) = old.read(&file.kind(), data.clone()) else { continue };
        strange = true;
        if good.0.iter().any(|key| key.salt == salt) {
            continue;
        }
        if !tried.iter().any(|key| key.salt == salt) {
            if tried.len() == MAX_SALTS {
                continue;
            }
            tried.push(Key::new(password, salt)?);
        }
        let key = tried.iter().find(|key| key.salt == salt).cloned();
        let lock = Lock(key.into_iter().collect());
        if lock.text(&file.kind(), data).is_some() {
            good.0.extend(lock.0);
        }
    }
    if good.0.is_empty() {
        if strange {
            return Err(Error::new(403, "wrong password"));
        }
        good.0.push(Key::new(password, new_salt()?)?);
    }
    Ok(good)
}

/// Covers and pictures belong to no device, so the one that changes the password writes them again.
fn lock_again(dir: &Path, folder: &str, old: &Lock, new: &Lock) -> Result<()> {
    for entry in fs::read_dir(dir.join(folder))?.flatten() {
        let Ok(name) = entry.file_name().into_string() else { continue };
        let Some(id) = name.get(..36).filter(|id| name.ends_with(".jpg") && Uuid::parse_str(id).is_ok()) else {
            continue;
        };
        let kind = format!("{folder}/{id}");
        let data = fs::read(entry.path())?;
        let jpeg = match new.read(&kind, data.clone()) {
            Opened::Text(_) => continue,
            Opened::Plain(jpeg) => Some(jpeg),
            _ => old.text(&kind, data),
        };
        if let Some(jpeg) = jpeg.filter(|jpeg| is_whole(jpeg)) {
            write_file(&entry.path(), &new.write(&kind, &jpeg)?)?;
        }
    }
    Ok(())
}

fn is_object(line: &str) -> bool {
    line.starts_with('{') && serde_json::from_str::<serde::de::IgnoredAny>(line).is_ok()
}

struct SyncFile {
    name: String,
    device: String,
    table: &'static Table,
    mark: Mark,
}

impl SyncFile {
    /// The same for a copy that a cloud made of it.
    fn kind(&self) -> String {
        format!("{}.{}", self.device, self.table.name)
    }
}

fn sync_files(dir: &Path) -> Result<Vec<SyncFile>> {
    let mut files = Vec::new();
    if !dir.is_dir() {
        return Ok(files);
    }
    for entry in fs::read_dir(dir)?.flatten() {
        let Ok(name) = entry.file_name().into_string() else { continue };
        let Some((device, table)) = parse_name(&name) else { continue };
        let Ok(mark) = mark(&entry.path()) else { continue }; // it was replaced just now
        files.push(SyncFile { device: device.to_owned(), table, mark, name });
    }
    files.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::is_safe;

    #[test]
    fn a_path_from_another_device_stays_in_the_folder() {
        for file in ["a.epub", "Physics/Абай жолы.pdf", "a..b.fb2.zip"] {
            assert!(is_safe(file), "{file}");
        }
        for file in ["", "/a.pdf", "../a.pdf", "a/../../b.pdf", ".deleted/a.pdf", "a//b.pdf", "C:\\a.pdf", "a.sh"] {
            assert!(!is_safe(file), "{file}");
        }
    }
}
