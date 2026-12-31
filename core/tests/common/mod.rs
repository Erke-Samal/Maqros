// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
#![allow(dead_code)] // every test file takes only what it needs
use maqros_core::{Book, Error, Library, NewBook, NewNote, NewWord};
use tempfile::TempDir;

pub fn empty() -> (TempDir, Library) {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::open(dir.path()).unwrap();
    (dir, library)
}

/// A small fake PDF. The title is inside, so every title is another file.
pub fn book(library: &mut Library, title: &str) -> Book {
    let new = NewBook { file_name: "a.pdf".into(), title: title.into(), author: None };
    library.add_book(new, format!("%PDF-{title}").as_bytes()).unwrap()
}

pub fn note(kind: &str) -> NewNote {
    NewNote { kind: kind.into(), ..NewNote::default() }
}

pub fn quote(book: &Book, quote: &str, text: Option<&str>) -> NewNote {
    NewNote {
        book_id: Some(book.id.clone()),
        position: Some("epubcfi(/6/4)".into()),
        chapter: Some("Chapter 1".into()),
        quote: Some(quote.into()),
        text: text.map(Into::into),
        ..note("highlight")
    }
}

pub fn word(text: &str, lang: &str) -> NewWord {
    NewWord { word: text.into(), lang: lang.into(), ..NewWord::default() }
}

pub fn status<T>(result: Result<T, Error>) -> u16 {
    result.err().expect("an error").status
}

/// The names of the wrong fields.
pub fn fields<T>(result: Result<T, Error>) -> Vec<String> {
    let error = result.err().expect("an error");
    assert_eq!(error.status, 400);
    error.fields.into_keys().collect()
}

pub fn sql(dir: &TempDir) -> rusqlite::Connection {
    rusqlite::Connection::open(dir.path().join("maqros.db")).unwrap()
}
