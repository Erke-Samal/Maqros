// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! The files of `maqros-sync` under a password, for a folder that goes through somebody else's cloud. A locked file is
//! `maqros-lock-1`, 16 bytes of salt, 24 bytes of nonce and the text in XChaCha20-Poly1305. The key is Argon2id of the
//! password and the salt. The kind of the file is signed too, so a file can't be given out as another one.
use crate::{Error, Result};
use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{Key as CipherKey, XChaCha20Poly1305, XNonce};
use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

const MAGIC: &[u8] = b"maqros-lock-1\n";
const SALT: usize = 16;
const NONCE: usize = 24;
const HEAD: usize = MAGIC.len() + SALT + NONCE;
/// 64 MB and three passes, the advice of RFC 9106 for a computer without much memory. It takes a part of a second.
const MEMORY: u32 = 64 * 1024;
const PASSES: u32 = 3;
const LANES: u32 = 4;
/// Letters of a password. Somebody who has the files can try as long as they want.
pub(crate) const SHORTEST: usize = 8;

pub(crate) type Salt = [u8; SALT];

/// Stays on this device. It is not the password, which may be used somewhere else too.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct Key {
    pub salt: Salt,
    key: [u8; 32],
}

pub(crate) enum Opened {
    /// Written the way this device writes.
    Text(Vec<u8>),
    /// Not locked, and it should be.
    Plain(Vec<u8>),
    /// Locked with a key that is not here.
    Strange(Salt),
    /// Not complete, or somebody changed it.
    Broken,
}

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|error| Error::new(500, error.to_string()))?;
    Ok(bytes)
}

pub(crate) fn new_salt() -> Result<Salt> {
    random()
}

impl Key {
    pub fn new(password: &str, salt: Salt) -> Result<Self> {
        let wrong = |error: argon2::Error| Error::new(500, error.to_string());
        let params = Params::new(MEMORY, PASSES, LANES, Some(32)).map_err(wrong)?;
        // й can be one letter or two, it depends on the keyboard
        let password: String = password.nfkc().collect();
        let mut key = [0; 32];
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into(password.as_bytes(), &salt, &mut key)
            .map_err(wrong)?;
        Ok(Self { salt, key })
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new(&CipherKey::from(self.key))
    }

    pub fn lock(&self, kind: &str, text: &[u8]) -> Result<Vec<u8>> {
        let nonce: [u8; NONCE] = random()?;
        let locked = self
            .cipher()
            .encrypt(&XNonce::from(nonce), Payload { msg: text, aad: kind.as_bytes() })
            .map_err(|_| Error::new(500, "the file could not be locked"))?;
        Ok([MAGIC, &self.salt, &nonce, &locked].concat())
    }
}

/// The salt of a locked file. None = it is not locked.
fn salt_of(data: &[u8]) -> Option<Salt> {
    data.strip_prefix(MAGIC)?.get(..SALT)?.try_into().ok()
}

/// The keys of the folder, the first one locks. Without keys the files are ordinary texts.
#[derive(Clone, Default, Serialize, Deserialize)]
pub(crate) struct Lock(pub Vec<Key>);

impl Lock {
    pub fn write(&self, kind: &str, text: &[u8]) -> Result<Vec<u8>> {
        self.0.first().map_or_else(|| Ok(text.to_vec()), |key| key.lock(kind, text))
    }

    pub fn read(&self, kind: &str, data: Vec<u8>) -> Opened {
        if data.starts_with(MAGIC) {
            open(&self.0, kind, &data)
        } else if self.0.is_empty() {
            Opened::Text(data)
        } else {
            Opened::Plain(data)
        }
    }

    /// Only what this device would write itself.
    pub fn text(&self, kind: &str, data: Vec<u8>) -> Option<Vec<u8>> {
        if let Opened::Text(text) = self.read(kind, data) { Some(text) } else { None }
    }
}

fn open(keys: &[Key], kind: &str, data: &[u8]) -> Opened {
    let (Some(salt), Some(nonce)) = (salt_of(data), data.get(MAGIC.len() + SALT..HEAD)) else { return Opened::Broken };
    let Ok(nonce) = <[u8; NONCE]>::try_from(nonce) else { return Opened::Broken };
    let Some(key) = keys.iter().find(|key| key.salt == salt) else { return Opened::Strange(salt) };
    let text = key.cipher().decrypt(&XNonce::from(nonce), Payload { msg: &data[HEAD..], aad: kind.as_bytes() });
    text.map_or(Opened::Broken, Opened::Text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_same_password_and_the_same_file_open() {
        let salt = new_salt().unwrap();
        let key = Key::new("құпия сөзй", salt).unwrap();
        let file = key.lock("a.notes", b"Curiouser").unwrap();
        assert!(!file.windows(9).any(|part| part == b"Curiouser"));
        assert_ne!(file, key.lock("a.notes", b"Curiouser").unwrap());
        let open = |key: &Key, kind: &str, file: &[u8]| match open(std::slice::from_ref(key), kind, file) {
            Opened::Text(text) => Some(text),
            _ => None,
        };
        assert_eq!(open(&key, "a.notes", &file).unwrap(), b"Curiouser");
        // the same letter from another keyboard
        assert!(open(&Key::new("құпия сөзи\u{306}", salt).unwrap(), "a.notes", &file).is_some());
        assert!(open(&Key::new("құпия сөзи", salt).unwrap(), "a.notes", &file).is_none());
        assert!(open(&key, "b.notes", &file).is_none());
        for i in [0, MAGIC.len(), HEAD - 1, HEAD, file.len() - 1] {
            let mut changed = file.clone();
            changed[i] ^= 1;
            assert!(open(&key, "a.notes", &changed).is_none(), "{i}");
        }
        for length in 0..file.len() {
            assert!(open(&key, "a.notes", &file[..length]).is_none(), "{length}");
        }
    }
}
