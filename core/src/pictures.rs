// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Notes that are a picture: a formula or a drawing cut out of a page. Next to the covers, `pictures/<note>.jpg`.
use crate::db::{Library, remove_file, write_file};
use crate::lock::Lock;
use crate::notes::{NewNote, Note};
use crate::{Error, Result};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const MAX_PICTURE: usize = 5 << 20;

/// A picture that is not complete yet has no end mark.
pub(crate) fn is_whole(jpeg: &[u8]) -> bool {
    jpeg.starts_with(b"\xff\xd8") && jpeg.ends_with(b"\xff\xd9")
}

/// The id of a note can come from another device, and it could be "../../something".
fn file_name(id: &str) -> Result<String> {
    let id = Uuid::parse_str(id).map_err(|_| Error::new(404, "no picture"))?;
    Ok(format!("{id}.jpg"))
}

impl Library {
    fn picture_path(&self, id: &str) -> Result<PathBuf> {
        Ok(self.dir.join("pictures").join(file_name(id)?))
    }

    /// A highlight without words, its answer is the picture.
    pub fn add_picture(&mut self, new: NewNote, jpeg: &[u8]) -> Result<Note> {
        if !is_whole(jpeg) {
            return Err(Error::new(400, "the picture must be a jpeg"));
        }
        if jpeg.len() > MAX_PICTURE {
            return Err(Error::new(413, "the picture is too big"));
        }
        let id = Uuid::new_v4().to_string();
        let path = self.picture_path(&id)?;
        write_file(&path, jpeg)?;
        self.insert_note(&id, new, true).inspect_err(|_| drop(remove_file(&path)))
    }

    /// 404 also when it did not come from the other device yet.
    pub fn picture(&self, id: &str) -> Result<Vec<u8>> {
        if !self.note(id)?.has_picture {
            return Err(Error::new(404, "no picture"));
        }
        fs::read(self.picture_path(id)?).map_err(|_| Error::new(404, "the picture is not here yet"))
    }

    pub(crate) fn remove_picture(&self, id: &str) -> Result<()> {
        self.picture_path(id).map_or(Ok(()), |path| remove_file(&path))
    }

    /// Notes with a picture, whether they are deleted, and whether they wait in the trash, alone or with their book.
    fn picture_notes(&self) -> Result<Vec<(String, bool, bool)>> {
        let mut notes = self.db.prepare_cached(
            "SELECT n.id, n.deleted_at IS NOT NULL, COALESCE(b.trashed_at IS NOT NULL AND n.deleted_at >= b.deleted_at, 0)
               OR EXISTS (SELECT 1 FROM trash WHERE kind = 'note' AND id = n.id)
             FROM notes n LEFT JOIN books b ON b.id = n.book_id WHERE n.has_picture = 1",
        )?;
        let notes = notes.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        Ok(notes.collect::<rusqlite::Result<_>>()?)
    }

    pub(crate) fn clean_pictures(&self) -> Result<()> {
        for (id, deleted, trashed) in self.picture_notes()? {
            if deleted && !trashed {
                self.remove_picture(&id)?;
            }
        }
        Ok(())
    }

    /// A picture never changes, so it only has to be on both sides. true = a new one came.
    pub(crate) fn sync_pictures(&self, dir: &Path, lock: &Lock) -> Result<bool> {
        let there: HashSet<String> =
            fs::read_dir(dir)?.flatten().filter_map(|entry| entry.file_name().into_string().ok()).collect();
        let mut changed = false;
        for (id, deleted, trashed) in self.picture_notes()? {
            let Ok(name) = file_name(&id) else { continue };
            let kind = format!("pictures/{id}");
            let (here, shared, is_there) = (self.picture_path(&id)?, dir.join(&name), there.contains(&name));
            if deleted {
                if !trashed {
                    remove_file(&here)?;
                }
                if is_there {
                    remove_file(&shared)?;
                }
            } else if !is_there && here.exists() {
                write_file(&shared, &lock.write(&kind, &fs::read(&here)?)?)?;
            } else if is_there
                && !here.exists()
                && fs::metadata(&shared).is_ok_and(|info| info.len() <= MAX_PICTURE as u64 + 1024)
                && let Some(jpeg) = lock.text(&kind, fs::read(&shared)?)
                && is_whole(&jpeg)
            {
                write_file(&here, &jpeg)?;
                changed = true;
            }
        }
        Ok(changed)
    }
}
