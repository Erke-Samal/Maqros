// SPDX-License-Identifier: AGPL-3.0-or-later
//! The library of one reader: books, notes, words. It knows nothing about the window.

mod anki;
mod books;
mod calibre;
mod db;
mod dictionary;
mod error;
mod folder;
mod import;
mod notes;
mod review;
mod search;
mod stats;
mod stems;
mod sync;
mod words;

pub use books::{Book, NewBook};
pub use calibre::{CalibreBook, FromCalibre, calibre_books};
pub use db::Library;
pub use dictionary::{Added, Article, Dictionaries, Dictionary};
pub use error::{Error, Result};
pub use folder::{NewFile, read_bytes};
pub use import::ImportReport;
pub use notes::{NewNote, Note};
pub use review::ReviewCard;
pub use search::{FoundBook, Hit, Piece, Search};
pub use stats::{BookTime, Day, Stats};
pub use sync::SyncInfo;
pub use words::{NewWord, Word};
