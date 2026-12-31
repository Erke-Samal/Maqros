// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use serde::Serialize;
use std::collections::BTreeMap;
use std::fmt;

pub type Result<T> = std::result::Result<T, Error>;

/// The same as the server answers: 404, 409..., a message and what is wrong with every field.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Error {
    pub status: u16,
    pub message: String,
    pub fields: BTreeMap<String, String>,
}

impl Error {
    pub fn new(status: u16, message: impl Into<String>) -> Self {
        Error { status, message: message.into(), fields: BTreeMap::new() }
    }

    pub fn field(name: &str, message: &str) -> Self {
        Error { fields: BTreeMap::from([(name.into(), message.into())]), ..Error::new(400, "check the fields") }
    }

    /// Nothing wrong = Ok.
    pub(crate) fn check(wrong: &[(&str, String)]) -> Result<()> {
        if wrong.is_empty() {
            return Ok(());
        }
        let fields = wrong.iter().map(|(name, message)| (name.to_string(), message.clone())).collect();
        Err(Error { fields, ..Error::new(400, "check the fields") })
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for Error {}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Error::new(500, format!("database: {error}"))
    }
}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Error::new(500, format!("file: {error}"))
    }
}
