// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! The library of one reader: books, notes, words. It knows nothing about the window.

mod anki;
mod audio;
mod audio_file;
mod audio_find;
mod backup;
mod books;
mod calibre;
mod db;
mod details;
mod dictionary;
mod drafts;
mod error;
mod folder;
mod import;
mod ink;
mod lock;
mod notes;
mod opds;
mod pictures;
mod recognized;
mod review;
mod safety;
mod search;
mod stats;
mod stems;
mod sync;
mod translations;
mod trash;
mod words;

pub use audio::{Audio, Chapter, Part, ToTakeHome, copy_audio_home, share_audio};
pub use audio_file::{AudioFile, FileChapter, audio_ending, audio_picture, read_audio};
pub use audio_find::{AudioCopy, FoundAudio, audio_in, copy_audio, is_audio_name};
pub use backup::{Backup, OwnCopy, Restored};
pub use books::{Book, NewBook};
pub use calibre::{CalibreBook, FromCalibre, calibre_books};
pub use db::Library;
pub use details::Details;
pub use dictionary::{Added, Article, Dictionaries, Dictionary, without_tags};
pub use drafts::Draft;
pub use error::{Error, Result};
pub use folder::{BookFile, NewFile, books_in, read_bytes};
pub use import::ImportReport;
pub use ink::Stroke;
pub use notes::{Linked, NewNote, Note};
pub use opds::{BookLink, Catalog, Entry, Feed, Searching, fill_template, read_feed, search_template};
pub use recognized::{PageWord, RecognizedPage};
pub use review::{NoteCard, ReviewCard};
pub use safety::check_download;
pub use search::{FoundBook, Hit, Piece, Search};
pub use stats::{BookTime, Day, Stats};
pub use sync::SyncInfo;
pub use translations::{Translation, translator_key};
pub use trash::{TrashedBook, TrashedThing};
pub use words::{NewWord, Word};
