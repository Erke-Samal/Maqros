// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use crate::backup::{self, finish_restore};
use crate::folder::{NewFile, SETTING};
use crate::sync::SYNC_DIR;
use crate::{Error, Result};
use rusqlite::types::Value;
use rusqlite::{Connection, ErrorCode, OptionalExtension};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;
use uuid::Uuid;

/// Number 1 is the first. Never change an old one, add the next.
const MIGRATIONS: [&str; 20] = [
    include_str!("../migrations/001_start.sql"),
    include_str!("../migrations/002_folder.sql"),
    include_str!("../migrations/003_reviews.sql"),
    include_str!("../migrations/004_formats.sql"),
    include_str!("../migrations/005_shelves.sql"),
    include_str!("../migrations/006_catalogs.sql"),
    include_str!("../migrations/007_details.sql"),
    include_str!("../migrations/008_cards.sql"),
    include_str!("../migrations/009_pictures.sql"),
    include_str!("../migrations/010_ink.sql"),
    include_str!("../migrations/011_translations.sql"),
    include_str!("../migrations/012_recognized.sql"),
    include_str!("../migrations/013_trash.sql"),
    include_str!("../migrations/014_styles.sql"),
    include_str!("../migrations/015_drafts.sql"),
    include_str!("../migrations/016_finished.sql"),
    include_str!("../migrations/017_titles.sql"),
    include_str!("../migrations/018_paper_page.sql"),
    include_str!("../migrations/019_audio.sql"),
    include_str!("../migrations/020_trash.sql"),
];

/// A file that is not complete yet.
pub(crate) const PART: &str = ".maqros-";

/// `maqros.db`, `device-id`, `books/<id>.<format>`, `audio/<id>/001.mp3`, `covers/<id>.jpg` and `pictures/<note>.jpg`
/// in one folder.
/// The books can also be in a folder of the reader, see folder.rs.
pub struct Library {
    pub(crate) db: Connection,
    pub(crate) dir: PathBuf,
    pub(crate) device_id: String,
    pub(crate) folder: Option<PathBuf>,
    pub(crate) found: HashSet<NewFile>,
    pub(crate) ignored: HashSet<NewFile>,
    /// Changes in the database when the files for the other devices were written.
    pub(crate) exported: Option<u64>,
    /// How many things left the trash by themselves and nobody was told yet.
    pub(crate) gone: usize,
}

impl Library {
    pub fn open(dir: &Path) -> Result<Library> {
        finish_restore(dir)?;
        for folder in ["books", "audio", "covers", "pictures"] {
            fs::create_dir_all(dir.join(folder))?;
        }
        put_damaged_away(dir)?;
        let mut db = Connection::open(dir.join(DB))?;
        let copy = backup::copy_before_update(&db, dir);
        migrate(&mut db).inspect_err(|_| {
            // every start would leave one more
            if let Some(copy) = &copy {
                drop(remove_file(copy));
            }
        })?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        db.pragma_update(None, "foreign_keys", true)?;

        let folder: Option<String> =
            db.query_row("SELECT value FROM settings WHERE key = ?1", [SETTING], |row| row.get(0)).optional()?;
        let mut library = Library {
            db,
            dir: dir.into(),
            device_id: device_id(dir)?,
            folder: folder.map(PathBuf::from),
            found: HashSet::new(),
            ignored: HashSet::new(),
            exported: None,
            gone: 0,
        };
        library.clean_up()?;
        library.forget_old()?;
        Ok(library)
    }

    /// Files that stayed after a crash. A file nobody knows is not touched, it can be someone's book.
    fn clean_up(&self) -> Result<()> {
        for folder in ["books", "covers", "pictures"] {
            for entry in fs::read_dir(self.dir.join(folder))? {
                let path = entry?.path();
                if path.extension().is_some_and(|ext| ext == "part") {
                    fs::remove_file(path)?;
                }
            }
        }
        self.clean_audio()?;
        // the reader may have closed the program in the middle of a backup
        for folder in [self.dir.clone(), self.dir.join("backups")] {
            for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
                if entry.file_name().to_str().is_some_and(|name| name.starts_with(PART) && name.ends_with(".part")) {
                    fs::remove_file(entry.path())?;
                }
            }
        }
        // in the folder of the reader only our own ones, and it can be on a disk that is not here now
        let ours = self.folder.iter().flat_map(|folder| {
            let sync = folder.join(SYNC_DIR);
            [folder.clone(), sync.join("covers"), sync.join("pictures"), sync]
        });
        for entry in ours.filter_map(|folder| fs::read_dir(folder).ok()).flatten().flatten() {
            if entry.file_name().to_str().is_some_and(|name| name.starts_with(PART) && name.ends_with(".part")) {
                fs::remove_file(entry.path())?;
            }
        }
        let mut deleted =
            self.db.prepare("SELECT id, format FROM books WHERE deleted_at IS NOT NULL AND trashed_at IS NULL")?;
        let deleted = deleted.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        for book in deleted {
            let (id, format): (String, String) = book?;
            self.remove_files(&id, &format)?;
        }
        self.clean_pictures()
    }
}

pub(crate) const DB: &str = "maqros.db";
/// What could not be read goes here and stays: somebody may still get something out of it.
const DAMAGED: &str = "damaged";
/// In DAMAGED: the reader has not decided yet what to do.
const ASK: &str = "ask";

/// `sql` gives one text or number. false = this is not a database any more. A full disk or a locked file is an error.
pub(crate) fn is_sound(path: &Path, sql: &str) -> Result<bool> {
    let answer = Connection::open(path).and_then(|db| db.query_row(sql, [], |row| row.get::<_, Value>(0)));
    match answer {
        Ok(Value::Text(answer)) => Ok(answer == "ok"),
        Ok(_) => Ok(true),
        Err(error)
            if matches!(error.sqlite_error_code(), Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase)) =>
        {
            Ok(false)
        }
        Err(error) => Err(error.into()),
    }
}

/// `<dir>/damaged/<time>-maqros.db`, with its -wal and -shm.
pub(crate) fn put_away(dir: &Path, name: &str) -> Result<()> {
    let (to, time) = (dir.join(DAMAGED), now());
    fs::create_dir_all(&to)?;
    // the database is the last one: until it is gone the next start does this again
    for end in ["-shm", "-wal", ""] {
        match fs::rename(dir.join(format!("{name}{end}")), to.join(format!("{time}-{name}{end}"))) {
            Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    Ok(())
}

/// A program that does not start can't help, so it starts with an empty library and offers the last copy.
fn put_damaged_away(dir: &Path) -> Result<()> {
    let path = dir.join(DB);
    // a file that lost everything looks like a new one
    let is_empty = fs::metadata(&path).is_ok_and(|file| file.len() == 0) && !backup::own_copies(dir)?.is_empty();
    if path.exists() && (is_empty || !is_sound(&path, "PRAGMA quick_check(1)")?) {
        fs::create_dir_all(dir.join(DAMAGED))?;
        write_file(&dir.join(DAMAGED).join(ASK), b"")?;
        put_away(dir, DB)?;
    }
    Ok(())
}

impl Library {
    /// The database could not be read at a start, and the reader has not answered yet.
    pub fn was_damaged(&self) -> bool {
        self.dir.join(DAMAGED).join(ASK).exists()
    }

    pub fn forget_damage(&self) -> Result<()> {
        remove_file(&self.dir.join(DAMAGED).join(ASK))
    }
}

pub(crate) fn version(db: &Connection) -> rusqlite::Result<usize> {
    db.pragma_query_value(None, "user_version", |row| row.get(0))
}

pub(crate) fn is_old(db: &Connection) -> rusqlite::Result<bool> {
    Ok((1..MIGRATIONS.len()).contains(&version(db)?))
}

pub(crate) fn migrate(db: &mut Connection) -> Result<()> {
    let version = version(db)?;
    if version > MIGRATIONS.len() {
        return Err(Error::new(500, "this library was opened in a newer Maqros, update the program"));
    }
    // a table that is made again is gone for a moment, its notes must not go with it
    db.pragma_update(None, "foreign_keys", false)?;
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(version) {
        let change = db.transaction()?;
        change.execute_batch(sql)?;
        change.pragma_update(None, "user_version", i + 1)?;
        change.commit()?;
    }
    Ok(())
}

/// Not in the database: a copy of the database on another computer must not become the same device.
fn device_id(dir: &Path) -> Result<String> {
    let path = dir.join("device-id");
    if let Ok(id) = fs::read_to_string(&path)
        && let Ok(id) = Uuid::parse_str(id.trim())
    {
        return Ok(id.to_string());
    }
    let id = Uuid::new_v4().to_string();
    write_file(&path, id.as_bytes())?;
    Ok(id)
}

pub(crate) fn now() -> i64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |time| time.as_millis() as i64)
}

/// The file is there completely or not at all, even when the light goes out.
pub(crate) fn write_file(path: &Path, data: &[u8]) -> Result<()> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let part = path.with_file_name(format!("{PART}{name}.part"));
    let write = || {
        let mut file = File::create(&part)?;
        file.write_all(data)?;
        file.sync_all()?;
        fs::rename(&part, path)?;
        #[cfg(unix)] // the new name must be on the disk too
        File::open(path.parent().unwrap_or(path))?.sync_all()?;
        Ok(())
    };
    write().inspect_err(|_| drop(fs::remove_file(&part)))
}

pub(crate) fn remove_file(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}
