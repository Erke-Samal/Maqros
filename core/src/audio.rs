// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Books to listen to. A recording is one or many files, so they have their own folder, and a cloud does not get
//! gigabytes that nobody asked it to keep. A place is the number of a file and a second in it: the length of an mp3
//! is sometimes only a guess, one count for the whole book would move all bookmarks.
//! The files are in `audio/<id>` of the app, or for all devices in `maqros-sync/audio/<id>` of the folder with books.
use crate::audio_find::{AudioCopy, MAX_CHAPTERS, MAX_PARTS, NEW, NewFolder};
use crate::books::{BOOK_IDS, Book};
use crate::db::{Library, now};
use crate::folder::{DELETED, copy, free_name, readable_name, sha256};
use crate::sync::SYNC_DIR;
use crate::{Error, Result};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use uuid::Uuid;

const DAY: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_SECONDS: f64 = 1000.0 * 3600.0;
const SPEEDS: std::ops::RangeInclusive<f64> = 0.5..=3.0;
const ENDINGS: [&str; 3] = ["mp3", "m4a", "m4b"];
/// The reader wants the recordings in the folder that the devices share.
pub(crate) const SETTING: &str = "local.audio-sync";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Audio {
    pub parts: Vec<Part>,
    pub chapters: Vec<Chapter>,
    pub narrator: Option<String>,
    pub speed: f64,
    /// false = the book is known, but its files are on another device.
    pub here: bool,
    /// When the place was saved the last time.
    pub listened_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Part {
    pub seconds: f64,
    pub size: u64,
    pub ending: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Chapter {
    /// Can be empty.
    pub title: String,
    pub part: usize,
    pub start: f64,
}

pub(crate) fn part_name(part: usize, ending: &str) -> String {
    format!("{:03}.{ending}", part + 1)
}

pub(crate) fn is_audio(format: &str) -> bool {
    ENDINGS.contains(&format)
}

/// Every file, and as long as it was.
pub(crate) fn has_all(dir: &Path, parts: &[Part]) -> bool {
    !parts.is_empty() && parts.iter().enumerate().all(|(i, part)| part_file(dir, i, part).is_some())
}

/// Another device could name the same file m4b instead of m4a.
fn part_file(dir: &Path, number: usize, part: &Part) -> Option<PathBuf> {
    let names = std::iter::once(part.ending.as_str()).chain(ENDINGS).map(|ending| dir.join(part_name(number, ending)));
    names.into_iter().find(|path| fs::metadata(path).is_ok_and(|info| info.is_file() && info.len() == part.size))
}

/// The lists from another device or from a copy, None = they are wrong. The names of files are made from them.
pub(crate) fn good_parts(seconds: f64, parts: &str, chapters: &str, speed: f64) -> Option<Vec<Part>> {
    let parts: Vec<Part> = serde_json::from_str(parts).ok()?;
    let chapters: Vec<Chapter> = serde_json::from_str(chapters).ok()?;
    let is_time = |time: f64| (0.0..MAX_SECONDS).contains(&time);
    let good = (1..=MAX_PARTS).contains(&parts.len())
        && chapters.len() <= MAX_CHAPTERS
        && parts.iter().all(|part| is_time(part.seconds) && is_audio(&part.ending))
        && chapters.iter().all(|chapter| chapter.part < parts.len() && is_time(chapter.start))
        && (0.0..MAX_SECONDS * MAX_PARTS as f64).contains(&seconds)
        && SPEEDS.contains(&speed);
    good.then_some(parts)
}

fn remove_dir(path: &Path) -> Result<()> {
    match fs::remove_dir_all(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}

/// Moves one recording, a pair from `audio_to_share`. It takes long, so the library is free meanwhile, and the book can
/// be heard all the time: the old files go only when the new ones are complete. `tell` gets how many bytes are ready.
/// `wanted` is asked just before the files change their place: None = the reader has other plans now, and everything
/// stays as it was. What it gives, the lock of the library, is held until the change is done.
pub fn share_audio<G>(
    from: &Path,
    to: &Path,
    mut tell: impl FnMut(u64),
    mut wanted: impl FnMut() -> Option<G>,
) -> Result<()> {
    let mut names = Vec::new();
    for entry in fs::read_dir(from)? {
        names.push(entry?.file_name());
    }
    names.sort();
    // a cloud shows the right size also when the bytes are not here yet
    let same = |name| Ok::<_, Error>(to.join(name).is_file() && sha256(&from.join(name))? == sha256(&to.join(name))?);
    let mut is_there = to.is_dir();
    for name in &names {
        is_there = is_there && same(name)?;
    }
    let Some(mut lock) = wanted() else { return Ok(()) };
    if !is_there {
        let parent = to.parent().ok_or_else(|| Error::new(500, "no place for the recording"))?;
        let old = NewFolder::create(parent)?;
        if to.exists() {
            fs::rename(to, old.0.join("old"))?;
        }
        // on one disk it is done at once
        if fs::rename(from, to).is_err() {
            drop(lock);
            let new = NewFolder::create(parent)?;
            let mut done = 0;
            for name in &names {
                copy(&from.join(name), &new.0.join(name))?;
                done += fs::metadata(from.join(name))?.len();
                tell(done);
            }
            match wanted() {
                Some(next) => lock = next,
                None => return Ok(()),
            }
            fs::rename(&new.0, to)?;
        }
        #[cfg(unix)] // the new name must be on the disk too
        fs::File::open(parent)?.sync_all()?;
    }
    let result = remove_dir(from);
    drop(lock);
    result
}

/// A recording from the common folder that the app needs itself: its files with their new names, and the new folder.
pub struct ToTakeHome {
    files: Vec<(PathBuf, String)>,
    to: PathBuf,
}

/// Everything or nothing. It takes long, so the library is free meanwhile. Gives the new folders.
pub fn copy_audio_home(recordings: &[ToTakeHome]) -> Result<Vec<PathBuf>> {
    let mut copies: Vec<PathBuf> = Vec::new();
    for recording in recordings {
        if let Err(error) = copy_home(recording) {
            for copy in &copies {
                drop(remove_dir(copy)); // the first error is the important one
            }
            return Err(error);
        }
        copies.push(recording.to.clone());
    }
    Ok(copies)
}

fn copy_home(recording: &ToTakeHome) -> Result<()> {
    let parent = recording.to.parent().ok_or_else(|| Error::new(500, "no place for the recording"))?;
    let new = NewFolder::create(parent)?;
    for (file, name) in &recording.files {
        copy(file, &new.0.join(name))?;
    }
    remove_dir(&recording.to)?; // it was not complete
    Ok(fs::rename(&new.0, &recording.to)?)
}

fn list<T: Serialize>(items: &[T]) -> Result<String> {
    serde_json::to_string(items).map_err(|error| Error::new(500, error.to_string()))
}

impl Library {
    /// A copy is made here, on the same disk, so it becomes a book at once.
    pub fn audio_dir_for_new(&self) -> PathBuf {
        self.dir.join("audio")
    }

    // only for ids from the database: an id from the window could be "../../something"
    pub(crate) fn audio_dir(&self, id: &str) -> PathBuf {
        self.dir.join("audio").join(id)
    }

    fn shared_audio(&self) -> Option<PathBuf> {
        self.folder.as_ref().map(|folder| folder.join(SYNC_DIR).join("audio"))
    }

    /// The folder where all files of a recording are.
    pub(crate) fn find_audio(&self, id: &str, parts: &[Part]) -> Option<PathBuf> {
        let shared = self.shared_audio().map(|dir| dir.join(id));
        std::iter::once(self.audio_dir(id)).chain(shared).find(|dir| has_all(dir, parts))
    }

    /// The books in the library and in the trash that have a recording.
    pub(crate) fn recordings(&self) -> Result<Vec<(String, Vec<Part>)>> {
        let mut rows = self.db.prepare_cached(
            "SELECT book_id, parts FROM audio JOIN books ON books.id = book_id
             WHERE deleted_at IS NULL OR trashed_at IS NOT NULL ORDER BY book_id",
        )?;
        let rows = rows.query_map([], |row| Ok((row.get(0)?, row.get::<_, String>(1)?)))?;
        let parts = |parts: String| serde_json::from_str(&parts).unwrap_or_default();
        Ok(rows.map(|row| row.map(|(id, list)| (id, parts(list)))).collect::<rusqlite::Result<_>>()?)
    }

    /// How many bytes a backup with recordings needs for them.
    pub fn audio_size(&self) -> Result<u64> {
        let here = self.recordings()?.into_iter().filter(|(id, parts)| self.find_audio(id, parts).is_some());
        Ok(here.flat_map(|(_, parts)| parts).map(|part| part.size).sum())
    }

    /// The name inside a backup and the file, None = a part is not here.
    pub(crate) fn audio_files(&self, id: &str, parts: &[Part]) -> Option<Vec<(String, PathBuf)>> {
        let dir = self.find_audio(id, parts)?;
        let file = |(i, part): (usize, &Part)| {
            Some((format!("audio/{id}/{}", part_name(i, &part.ending)), part_file(&dir, i, part)?))
        };
        parts.iter().enumerate().map(file).collect()
    }

    pub fn audio_sync(&self) -> Result<bool> {
        let on = self.db.query_row("SELECT 1 FROM settings WHERE key = ?1", [SETTING], |_| Ok(())).optional()?;
        Ok(on.is_some() && self.sync_on()?)
    }

    /// Off = new recordings stay on this device. What is in the common folder already is not touched.
    pub fn set_audio_sync(&mut self, on: bool) -> Result<()> {
        if on && !self.sync_on()? {
            return Err(Error::new(400, "turn the sync on first"));
        }
        self.db.execute("DELETE FROM settings WHERE key = ?1", [SETTING])?;
        if on {
            self.db.execute("INSERT INTO settings (key, value, updated_at) VALUES (?1, '1', 0)", [SETTING])?;
        }
        Ok(())
    }

    /// Recordings that still have to go to the common folder: from where and to where, for `share_audio`.
    pub fn audio_to_share(&self) -> Result<Vec<(PathBuf, PathBuf)>> {
        let Some(shared) = self.shared_audio().filter(|_| self.audio_sync().unwrap_or(false)) else {
            return Ok(Vec::new());
        };
        self.check_folder()?;
        let mut pairs = Vec::new();
        for (id, parts) in self.recordings()? {
            let own = self.audio_dir(&id);
            if has_all(&own, &parts) && !self.is_trashed(&id)? {
                pairs.push((own, shared.join(id)));
            }
        }
        Ok(pairs)
    }

    /// Before the reader goes to another folder: what is only in the old one is copied into the app. The old folder
    /// is left as it is, other devices can use it. The list is for `copy_audio_home`.
    pub fn audio_to_take_home(&self, new: Option<&Path>) -> Result<Vec<ToTakeHome>> {
        let new = new.map(|folder| self.good_folder(folder)).transpose()?;
        if new == self.folder {
            return Ok(Vec::new());
        }
        let mut list = Vec::new();
        for (id, parts) in self.recordings()? {
            let to = self.audio_dir(&id);
            let there = new.as_ref().is_some_and(|new| has_all(&new.join(SYNC_DIR).join("audio").join(&id), &parts));
            let Some(from) = self.find_audio(&id, &parts).filter(|from| *from != to && !there) else { continue };
            let file = |(i, part): (usize, &Part)| Some((part_file(&from, i, part)?, part_name(i, &part.ending)));
            let files = parts.iter().enumerate().map(file).collect::<Option<_>>();
            list.push(ToTakeHome { files: files.ok_or_else(|| Error::new(410, "a recording is not complete"))?, to });
        }
        Ok(list)
    }

    pub(crate) fn parts(&self, id: &str) -> Result<Option<Vec<Part>>> {
        let parts: Option<String> =
            self.db.query_row("SELECT parts FROM audio WHERE book_id = ?1", [id], |row| row.get(0)).optional()?;
        Ok(parts.map(|parts| serde_json::from_str(&parts).unwrap_or_default()))
    }

    /// First the files, then the rows, so there is never a book without a file.
    pub fn add_audio(&mut self, copy: AudioCopy, title: &str, author: Option<&str>) -> Result<Book> {
        let id = Uuid::new_v5(&BOOK_IDS, &copy.sha256).to_string();
        let old = self.parts(&id)?.filter(|old| old.len() == copy.parts.len());
        let known = self.find_book(&id)?.is_some();
        let trashed = !known && self.is_trashed(&id)?;
        let size = copy.parts.iter().map(|part| part.size).sum();
        if (known || trashed)
            && let Some(old) = &old
        {
            if self.find_audio(&id, old).is_none() {
                self.place(&copy, &id, old)?;
            } else if known {
                return Err(Error::new(409, "this book is already in your library"));
            }
            return if known { self.book(&id) } else { self.restore_rows(&id, None, size) };
        }

        self.place(&copy, &id, &copy.parts)?;
        self.db.execute_batch("BEGIN IMMEDIATE")?;
        let format = &copy.parts[0].ending;
        let book = if known {
            self.book(&id)
        } else {
            self.add_row(&copy.name, title, author, format, size, &copy.sha256, None, false)
        };
        let result =
            book.and_then(|_| self.write_audio(&id, &copy)).and_then(|()| Ok(self.db.execute_batch("COMMIT")?));
        if let Err(error) = result {
            drop(self.db.execute_batch("ROLLBACK")); // the first error is the important one
            if !known {
                drop(fs::remove_dir_all(self.audio_dir(&id)));
            }
            return Err(error);
        }
        self.book(&id)
    }

    /// The names are made from the row: the same file can have come as m4a and as m4b.
    fn place(&self, copy: &AudioCopy, id: &str, parts: &[Part]) -> Result<()> {
        for (i, (now, then)) in copy.parts.iter().zip(parts).enumerate() {
            if now.ending != then.ending {
                let name = |part: &Part| copy.folder.0.join(part_name(i, &part.ending));
                fs::rename(name(now), name(then))?;
            }
        }
        let to = self.audio_dir(id);
        // what is left of the book from before, it goes away together with this folder
        let old = NewFolder::create(&self.audio_dir_for_new())?;
        if to.exists() {
            fs::rename(&to, old.0.join("old"))?;
        }
        fs::rename(&copy.folder.0, &to)?;
        #[cfg(unix)] // the new name must be on the disk too
        fs::File::open(self.audio_dir_for_new())?.sync_all()?;
        Ok(())
    }

    fn write_audio(&self, id: &str, copy: &AudioCopy) -> Result<()> {
        let seconds: f64 = copy.parts.iter().map(|part| part.seconds).sum();
        self.db.execute(
            "INSERT INTO audio (book_id, seconds, narrator, parts, chapters, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT (book_id) DO UPDATE SET seconds = excluded.seconds, narrator = excluded.narrator,
               parts = excluded.parts, chapters = excluded.chapters, speed = 1,
               updated_at = MAX(excluded.updated_at, audio.updated_at + 1)",
            params![id, seconds, copy.narrator, list(&copy.parts)?, list(&copy.chapters)?, now()],
        )?;
        Ok(())
    }

    pub fn audio(&self, id: &str) -> Result<Audio> {
        self.book(id)?;
        let row = self
            .db
            .query_row(
                "SELECT parts, chapters, narrator, speed,
                   (SELECT opened_at FROM reading_state WHERE book_id = ?1 ORDER BY updated_at DESC, device_id LIMIT 1)
                 FROM audio WHERE book_id = ?1",
                [id],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .optional()?;
        let (parts, chapters, narrator, speed, listened_at) =
            row.ok_or_else(|| Error::new(404, "this is not an audiobook"))?;
        let parts: Vec<Part> = serde_json::from_str(&parts).unwrap_or_default();
        let chapters = serde_json::from_str(&chapters).unwrap_or_default();
        Ok(Audio { here: self.find_audio(id, &parts).is_some(), parts, chapters, narrator, speed, listened_at })
    }

    /// `part` begins with 0.
    pub fn audio_part(&self, id: &str, part: usize) -> Result<PathBuf> {
        let book = self.book(id)?;
        let parts = self.parts(&book.id)?.unwrap_or_default();
        let row = parts.get(part).ok_or_else(|| Error::new(404, "no such part of an audiobook"))?;
        let mut dirs = std::iter::once(self.audio_dir(id)).chain(self.shared_audio().map(|dir| dir.join(id)));
        dirs.find_map(|dir| part_file(&dir, part, row))
            .ok_or_else(|| Error::new(410, "the files of this audiobook are not on this device"))
    }

    pub fn set_audio_speed(&mut self, id: &str, speed: f64) -> Result<()> {
        if !SPEEDS.contains(&speed) {
            return Err(Error::new(400, "speed must be a number 0.5..3"));
        }
        self.audio(id)?;
        self.db.execute(
            "UPDATE audio SET speed = ?2, updated_at = MAX(?3, updated_at + 1) WHERE book_id = ?1",
            params![id, speed, now()],
        )?;
        Ok(())
    }

    /// The player knows the real length, the headers of an mp3 can be wrong. It is not a change of the reader, so on
    /// another device it does not win over a new speed.
    pub fn set_part_seconds(&mut self, id: &str, part: usize, seconds: f64) -> Result<()> {
        if !(seconds > 0.0 && seconds < MAX_SECONDS) {
            return Err(Error::new(400, "this is not a length"));
        }
        self.book(id)?;
        let mut parts = self.parts(id)?.unwrap_or_default();
        parts.get_mut(part).ok_or_else(|| Error::new(404, "no such part of an audiobook"))?.seconds = seconds;
        let all: f64 = parts.iter().map(|part| part.seconds).sum();
        self.db
            .execute("UPDATE audio SET parts = ?2, seconds = ?3 WHERE book_id = ?1", params![id, list(&parts)?, all])?;
        Ok(())
    }

    pub(crate) fn remove_audio(&self, id: &str) -> Result<()> {
        remove_dir(&self.audio_dir(id))
    }

    /// A recording in the common folder waits in `.deleted` like the other files there and is never destroyed:
    /// another device may have taken the book back, and this one does not know it yet.
    pub(crate) fn put_audio_away(&self, id: &str) -> Result<()> {
        let (Some(folder), Some(shared)) = (&self.folder, self.shared_audio()) else { return Ok(()) };
        let from = shared.join(id);
        if !from.is_dir() {
            return Ok(());
        }
        let (title, author): (String, Option<String>) =
            self.db.query_row("SELECT title, author FROM books WHERE id = ?1", [id], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })?;
        let deleted = folder.join(DELETED);
        fs::create_dir_all(&deleted)?;
        let name = free_name(&deleted, &readable_name(&title, author.as_deref()), "audio");
        Ok(fs::rename(from, deleted.join(name))?)
    }

    /// The same for books that were deleted forever while the folder was away, after everything new was read.
    pub(crate) fn put_deleted_audio_away(&self) -> Result<()> {
        let mut ids = self.db.prepare_cached(
            "SELECT book_id FROM audio JOIN books ON books.id = book_id
             WHERE deleted_at IS NOT NULL AND trashed_at IS NULL",
        )?;
        let ids = ids.query_map([], |row| row.get(0))?.collect::<rusqlite::Result<Vec<String>>>()?;
        ids.iter().try_for_each(|id| self.put_audio_away(id))
    }

    /// Half a copy that stayed after a crash. A fresh one can still be in work.
    pub(crate) fn clean_audio(&self) -> Result<()> {
        let shared = self.shared_audio().and_then(|dir| fs::read_dir(dir).ok()); // the disk can be away
        for entry in fs::read_dir(self.audio_dir_for_new())?.chain(shared.into_iter().flatten()).flatten() {
            let changed = entry.metadata().and_then(|info| info.modified()).unwrap_or(SystemTime::now());
            if entry.file_name().to_string_lossy().starts_with(NEW) && changed.elapsed().is_ok_and(|time| time > DAY) {
                fs::remove_dir_all(entry.path())?;
            }
        }
        Ok(())
    }
}
