// SPDX-License-Identifier: AGPL-3.0-or-later
use crate::{Error, Result};
use rusqlite::Connection;
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;
use uuid::Uuid;

/// Number 1 is the first. Never change an old one, add the next.
const MIGRATIONS: [&str; 1] = [include_str!("../migrations/001_start.sql")];

/// `maqros.db`, `device-id`, `books/<id>.<format>` and `covers/<id>.jpg` in one folder.
pub struct Library {
    pub(crate) db: Connection,
    pub(crate) dir: PathBuf,
    pub(crate) device_id: String,
}

impl Library {
    pub fn open(dir: &Path) -> Result<Library> {
        for folder in ["books", "covers"] {
            fs::create_dir_all(dir.join(folder))?;
        }
        let mut db = Connection::open(dir.join("maqros.db"))?;
        migrate(&mut db)?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        db.pragma_update(None, "foreign_keys", true)?;

        let library = Library { db, dir: dir.into(), device_id: device_id(dir)? };
        library.clean_up()?;
        Ok(library)
    }

    /// Files that stayed after a crash. A file nobody knows is not touched, it can be someone's book.
    fn clean_up(&self) -> Result<()> {
        for folder in ["books", "covers"] {
            for entry in fs::read_dir(self.dir.join(folder))? {
                let path = entry?.path();
                if path.extension().is_some_and(|ext| ext == "part") {
                    fs::remove_file(path)?;
                }
            }
        }
        let mut deleted = self.db.prepare("SELECT id, format FROM books WHERE deleted_at IS NOT NULL")?;
        let deleted = deleted.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        for book in deleted {
            let (id, format): (String, String) = book?;
            self.remove_files(&id, &format)?;
        }
        Ok(())
    }
}

fn migrate(db: &mut Connection) -> Result<()> {
    let version: usize = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if version > MIGRATIONS.len() {
        return Err(Error::new(500, "this library was opened in a newer Maqros, update the program"));
    }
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
    let part = path.with_extension("part");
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
