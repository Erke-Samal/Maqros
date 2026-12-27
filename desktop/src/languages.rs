// SPDX-License-Identifier: AGPL-3.0-or-later
//! Models of Mozilla that translate on this device, the same ones as in Firefox. Here they are only downloaded and
//! kept. The page translates with them itself (client/public/bergamot), so it works on every device.
use crate::loads::{Loads, Remote};
use maqros_core::{Error, Result};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;

const HOME: &str = "https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/";
const SITES: [&str; 1] = ["firefox-settings-attachments.cdn.mozilla.net"];
/// How the files are called here, in the order of `Pair::files`.
const NAMES: [&str; 3] = ["model", "words", "letters"];

struct Pair {
    id: &'static str,
    from: &'static str,
    to: &'static str,
    files: [Remote; 3],
}

const PAIRS: [Pair; 2] = [
    Pair {
        id: "en-ru",
        from: "en",
        to: "ru",
        files: [
            Remote {
                name: "db6b48bb-b563-4ea1-bbf4-b033fa9cc482.bin",
                bytes: 31_561_787,
                sha256: "184cb5cda528eeefc0f75f5d0035d787b71d74af135e3c5608d01ae02ecfb920",
            },
            Remote {
                name: "e88cc45c-0e0b-45d3-a957-8d1ba3a9b5aa.bin",
                bytes: 2_774_540,
                sha256: "4d91839726b960e70b6d05c53d0cffd16262832b1c0e1ea99d66f412dcc6a239",
            },
            Remote {
                name: "568807dd-9620-4c4d-a0b5-d651d64c0ab0.spm",
                bytes: 904_455,
                sha256: "56ee63e14e8cb926c394242adc3ed7cc602644c3d33058cff2ce2959d52a6258",
            },
        ],
    },
    Pair {
        id: "ru-en",
        from: "ru",
        to: "en",
        files: [
            Remote {
                name: "20260901210056--9781ee2a-d15e-4fe8-893d-687193373fff--37b65106-c6cd-4ed2-a28e-3acd72725429.bin",
                bytes: 31_561_787,
                sha256: "aa0efa194b3dbd2da129ba0b8db8ef139126cb0914e57072f62061294746f1e2",
            },
            Remote {
                name: "20260901210100--fd808a7b-0081-427d-83a5-7043bdd97a87--215ca362-0436-495d-b89d-542187b696cb.bin",
                bytes: 4_397_908,
                sha256: "c944e753f298bbdf6506388de7257fb48cbd12c83e2807e2c284fc323771895b",
            },
            Remote {
                name: "20260901210058--222363ca-4a98-48a9-9162-65acdffc2572--ba370dc8-709d-42cd-b68c-83b912bd3e38.spm",
                bytes: 952_371,
                sha256: "de8af5f87e231ee4016cec4bb482e6b584cb1ca34dcb624fc7b8398f25bb35df",
            },
        ],
    },
];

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
            files: NAMES.iter().zip(&pair.files).map(|(name, file)| Part { name, size: file.bytes }).collect(),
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
                for (name, file) in NAMES.iter().zip(&pair.files) {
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
        let (name, file) = NAMES.iter().zip(&pair.files).find(|(own, _)| **own == name).ok_or_else(wrong)?;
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
        assert!(PAIRS.iter().flat_map(|pair| &pair.files).all(|file| file.sha256.len() == 64));
        fs::remove_dir_all(dir).unwrap();
    }
}
