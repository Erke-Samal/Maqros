// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! The key of the reader for a translator, and what it has already translated. Both stay on this device.
//! The app itself asks the translator (desktop/src/translator.rs).
use crate::db::{Library, now};
use crate::{Error, Result};
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use sha2::{Digest, Sha256};

pub(crate) const KEY: &str = "deepl-key";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Translation {
    pub text: String,
    /// The language of the original.
    pub lang: String,
}

fn hash(text: &str, to: &str) -> Vec<u8> {
    Sha256::new().chain_update(to).chain_update([0]).chain_update(text).finalize().to_vec()
}

/// The key goes into a header of a request.
pub fn translator_key(key: &str) -> Result<&str> {
    let key = key.trim();
    let is_good = !key.is_empty() && key.len() <= 200 && key.bytes().all(|letter| letter.is_ascii_graphic());
    is_good.then_some(key).ok_or_else(|| Error::field("key", "this is not a key of DeepL"))
}

impl Library {
    pub fn translator_key(&self) -> Result<Option<String>> {
        Ok(self.db.query_row("SELECT value FROM settings WHERE key = ?1", [KEY], |row| row.get(0)).optional()?)
    }

    /// None forgets the key. The translations stay, they are paid for.
    pub fn set_translator_key(&mut self, key: Option<&str>) -> Result<()> {
        match key.map(translator_key).transpose()? {
            None => self.db.execute("DELETE FROM settings WHERE key = ?1", [KEY])?,
            Some(key) => self.db.execute(
                "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, 0)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                [KEY, key],
            )?,
        };
        Ok(())
    }

    /// In the order of the texts, None = not translated yet.
    pub fn translations(&self, texts: &[String], to: &str) -> Result<Vec<Option<Translation>>> {
        let mut find = self.db.prepare_cached("SELECT text, lang FROM translations WHERE hash = ?1")?;
        let mut found = Vec::with_capacity(texts.len());
        for text in texts {
            let row = |row: &rusqlite::Row| Ok(Translation { text: row.get(0)?, lang: row.get(1)? });
            found.push(find.query_row([hash(text, to)], row).optional()?);
        }
        Ok(found)
    }

    pub fn keep_translations(&mut self, done: &[(String, Translation)], to: &str) -> Result<()> {
        let change = self.db.transaction()?;
        for (text, translation) in done {
            change.execute(
                "INSERT OR REPLACE INTO translations (hash, text, lang, added_at) VALUES (?1, ?2, ?3, ?4)",
                params![hash(text, to), translation.text, translation.lang, now()],
            )?;
        }
        Ok(change.commit()?)
    }
}
