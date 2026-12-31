// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Models of Mozilla that translate on this device, the same ones as in Firefox. Here they are only downloaded and
//! kept. The page translates with them itself (client/public/bergamot), so it works on every device.
use crate::language_files::{PAIRS, Pair};
use crate::loads::Loads;
use maqros_core::{Error, Result};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;

const HOME: &str = "https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/";
const SITES: [&str; 1] = ["firefox-settings-attachments.cdn.mozilla.net"];
/// How the files are called here, in the order of `Pair::files`.
const NAMES: [&str; 4] = ["model", "words", "letters", "letters2"];

fn pair(id: &str) -> Result<&'static Pair> {
    PAIRS.iter().find(|pair| pair.id == id).ok_or_else(|| Error::new(404, "there is no such language"))
}

#[derive(Serialize)]
struct Part {
    name: &'static str,
    size: u64,
}

#[derive(Serialize)]
pub struct LanguageInfo {
    id: &'static str,
    from: &'static str,
    to: &'static str,
    bytes: u64,
    files: Vec<Part>,
    has: bool,
    /// So many bytes are here already, None = nobody downloads it now.
    got: Option<u64>,
}

pub struct Languages {
    dir: PathBuf,
    loads: Loads,
}

impl Languages {
    pub fn new(dir: PathBuf) -> Self {
        Languages { loads: Loads::new(&dir, HOME, &SITES, "MAQROS_TEST_LANGUAGES"), dir }
    }

    /// The folder gets its name only when all files are in it.
    fn has(&self, id: &str) -> bool {
        self.dir.join(id).is_dir()
    }

    pub fn list(&self) -> Vec<LanguageInfo> {
        let info = |pair: &Pair| LanguageInfo {
            id: pair.id,
            from: pair.from,
            to: pair.to,
            bytes: pair.files.iter().map(|file| file.bytes).sum(),
            files: NAMES.iter().zip(pair.files).map(|(name, file)| Part { name, size: file.bytes }).collect(),
            has: self.has(pair.id),
            got: self.loads.got(pair.id),
        };
        PAIRS.iter().map(info).collect()
    }

    /// false = the reader changed their mind.
    pub fn download(&self, id: &str) -> Result<bool> {
        let pair = pair(id)?;
        if self.has(id) {
            return Ok(true);
        }
        self.loads.run(pair.id, |number| {
            let new = self.dir.join(format!("{number}.new"));
            let done = (|| {
                for (name, file) in NAMES.iter().zip(pair.files) {
                    if !self.loads.fetch(file, number, &new.join(name))? {
                        return Ok(false);
                    }
                }
                fs::rename(&new, self.dir.join(pair.id))?;
                Ok(true)
            })();
            drop(fs::remove_dir_all(&new)); // nothing is there when all went well
            done
        })
    }

    pub fn cancel(&self) {
        self.loads.cancel();
    }

    pub fn delete(&self, id: &str) -> Result<()> {
        let place = self.dir.join(pair(id)?.id);
        if place.exists() {
            fs::remove_dir_all(place)?;
        }
        Ok(())
    }

    /// A phone can not take a whole model at once.
    pub fn read(&self, id: &str, name: &str, from: u64, to: u64) -> Result<Vec<u8>> {
        let pair = pair(id)?;
        let wrong = || Error::new(404, "there is no such language");
        let (name, file) = NAMES.iter().zip(pair.files).find(|(own, _)| **own == name).ok_or_else(wrong)?;
        if !self.has(id) {
            return Err(wrong());
        }
        maqros_core::read_bytes(&self.dir.join(pair.id).join(name), from, to.min(file.bytes))
    }
}

#[cfg(test)]
mod tests {
    use super::{Languages, PAIRS};
    use std::fs;

    #[test]
    fn only_known_files_are_read_and_deleted() {
        let dir = std::env::temp_dir().join(format!("maqros-languages-{}", std::process::id()));
        fs::create_dir_all(dir.join("1.new")).unwrap(); // a broken download
        fs::write(dir.join("secret"), "x").unwrap();
        let languages = Languages::new(dir.clone());
        assert!(!dir.join("1.new").exists());
        assert!(languages.list().iter().all(|one| !one.has && one.got.is_none()));
        assert!(languages.read("en-ru", "model", 0, 1).is_err());
        fs::create_dir_all(dir.join("en-ru")).unwrap();
        fs::write(dir.join("en-ru/model"), "abc").unwrap();
        assert_eq!(languages.read("en-ru", "model", 1, 3).unwrap(), b"bc");
        assert!(languages.read("en-ru", "../secret", 0, 1).is_err());
        assert!(languages.read("..", "model", 0, 1).is_err());
        assert!(languages.delete("..").is_err());
        languages.delete("en-ru").unwrap();
        assert!(!dir.join("en-ru").exists());
        assert!(PAIRS.iter().flat_map(|pair| pair.files).all(|file| file.sha256.len() == 64));
        fs::remove_dir_all(dir).unwrap();
    }
}
