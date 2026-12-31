// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::{empty, status};
use maqros_core::calibre_books;
use rusqlite::Connection;
use std::fs;
use std::path::Path;

/// The tables of calibre 7 that are read, without its triggers and views.
fn calibre(folder: &Path) {
    let db = Connection::open(folder.join("metadata.db")).unwrap();
    db.execute_batch(
        "CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT NOT NULL DEFAULT 'Unknown', sort TEXT,
           series_index REAL NOT NULL DEFAULT 1.0, author_sort TEXT, path TEXT NOT NULL DEFAULT '', has_cover BOOL DEFAULT 0);
         CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
         CREATE TABLE books_authors_link (id INTEGER PRIMARY KEY, book INTEGER, author INTEGER);
         CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
         CREATE TABLE books_tags_link (id INTEGER PRIMARY KEY, book INTEGER, tag INTEGER);
         CREATE TABLE series (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
         CREATE TABLE books_series_link (id INTEGER PRIMARY KEY, book INTEGER, series INTEGER);
         CREATE TABLE data (id INTEGER PRIMARY KEY, book INTEGER, format TEXT, uncompressed_size INTEGER, name TEXT);
         ALTER TABLE books ADD COLUMN pubdate TIMESTAMP DEFAULT '0101-01-01 00:00:00+00:00';
         CREATE TABLE languages (id INTEGER PRIMARY KEY, lang_code TEXT);
         CREATE TABLE books_languages_link (id INTEGER PRIMARY KEY, book INTEGER, lang_code INTEGER, item_order INTEGER);
         CREATE TABLE publishers (id INTEGER PRIMARY KEY, name TEXT);
         CREATE TABLE books_publishers_link (id INTEGER PRIMARY KEY, book INTEGER, publisher INTEGER);
         CREATE TABLE comments (id INTEGER PRIMARY KEY, book INTEGER, text TEXT);
         INSERT INTO languages VALUES (1, 'rus'); INSERT INTO books_languages_link VALUES (1, 1, 1, 0);
         INSERT INTO publishers VALUES (1, 'АСТ'); INSERT INTO books_publishers_link VALUES (1, 1, 1);
         INSERT INTO comments VALUES (1, 1, '<div><p>Пустыня</p></div>');
         INSERT INTO books VALUES (1, 'Дюна', 'Дюна', 2.5, 'Б', 'Herbert/Dune (1)', 1, '1965-08-01 00:00:00+00:00'), (2, 'Plain', 'Plain', 1.0, 'A', 'A/Plain (2)', 0, '0101-01-01 00:00:00+00:00'),
           (3, 'Only Word', 'Only Word', 1.0, 'C', 'A/Word (3)', 0, '0101-01-01 00:00:00+00:00'), (4, 'Bad path', 'Z', 1.0, 'D', '../out', 0, '0101-01-01 00:00:00+00:00');
         INSERT INTO authors VALUES (1, 'Герберт| Фрэнк'), (2, 'Second');
         INSERT INTO books_authors_link VALUES (1, 1, 1), (2, 1, 2);
         INSERT INTO tags VALUES (1, 'Фантастика'), (2, 'Best');
         INSERT INTO books_tags_link VALUES (1, 1, 1), (2, 1, 2);
         INSERT INTO series VALUES (1, 'Хроники');
         INSERT INTO books_series_link VALUES (1, 1, 1);
         INSERT INTO data VALUES (1, 1, 'PDF', 1, 'Dune'), (2, 1, 'EPUB', 1, 'Dune'), (3, 1, 'FB2', 1, 'gone'),
           (4, 2, 'TXT', 1, 'Plain'), (5, 3, 'LIT', 1, 'Word'), (6, 4, 'PDF', 1, 'secret');",
    )
    .unwrap();
    for (name, data) in [
        ("Herbert/Dune (1)/Dune.pdf", "%PDF-dune"),
        ("Herbert/Dune (1)/Dune.epub", "PK\x03\x04 dune"),
        ("Herbert/Dune (1)/cover.jpg", "a cover"),
        ("A/Plain (2)/Plain.txt", "some words"),
        ("A/Word (3)/Word.lit", "ITOLITLS"),
    ] {
        fs::create_dir_all(folder.join(name).parent().unwrap()).unwrap();
        fs::write(folder.join(name), data).unwrap();
    }
}

#[test]
fn books_with_their_series_and_tags() {
    let (_dir, mut library) = empty();
    let both = tempfile::tempdir().unwrap();
    let folder = both.path().join("Calibre Library");
    fs::create_dir_all(both.path().join("out")).unwrap();
    fs::write(both.path().join("out/secret.pdf"), "%PDF-secret").unwrap();
    fs::create_dir(&folder).unwrap();
    calibre(&folder);
    let before = fs::read(folder.join("metadata.db")).unwrap();

    let books = calibre_books(&folder).unwrap();
    assert_eq!(
        books.iter().map(|book| book.name.as_str()).collect::<Vec<_>>(),
        ["Plain", "Only Word", "Bad path", "Дюна"]
    );
    assert_eq!(books.iter().map(|book| book.size).collect::<Vec<_>>(), [10, 0, 0, 9]);

    let dune = library.add_from_calibre(&books[3]).unwrap();
    assert!(dune.added);
    let dune = dune.book;
    assert_eq!((dune.title.as_str(), dune.author.as_deref()), ("Дюна", Some("Герберт, Фрэнк, Second")));
    assert_eq!(
        (dune.series.as_deref(), dune.series_number, dune.format.as_str()),
        (Some("Хроники"), Some(2.5), "epub")
    );
    assert_eq!(dune.shelves, ["Best", "Фантастика"]);
    assert_eq!(
        (dune.language.as_deref(), dune.year, dune.publisher.as_deref()),
        (Some("rus"), Some(1965), Some("АСТ"))
    );
    assert_eq!(dune.genres, ["Best", "Фантастика"]);
    assert_eq!(library.about_book(&dune.id).unwrap().as_deref(), Some("Пустыня"));
    assert_eq!(library.books_to_ask().unwrap(), std::slice::from_ref(&dune.id), "the file itself is asked too");
    assert_eq!(books[3].cover().unwrap(), b"a cover");
    assert_eq!(status(books[0].cover()), 404);

    let plain = library.add_from_calibre(&books[0]).unwrap().book;
    assert_eq!((plain.year, &plain.language), (None, &None));
    assert_eq!((plain.format.as_str(), plain.series, plain.series_number), ("txt", None, None));
    // no format that can be read, and a path that leads out
    assert_eq!(status(library.add_from_calibre(&books[1])), 400);
    assert_eq!(status(library.add_from_calibre(&books[2])), 400);

    // again: nothing is doubled, and what the reader wrote stays
    library.arrange_book(&dune.id, None, None, &["Mine".into()]).unwrap();
    let again = library.add_from_calibre(&books[3]).unwrap();
    assert!(!again.added);
    assert_eq!((again.book.series, again.book.shelves), (None, vec!["Mine".to_owned()]));
    assert_eq!(library.books().unwrap().len(), 2);

    assert!(folder.join("Herbert/Dune (1)/Dune.epub").is_file(), "calibre keeps its files");
    assert_eq!(fs::read(folder.join("metadata.db")).unwrap(), before);
}

#[test]
fn another_folder_is_refused() {
    let folder = tempfile::tempdir().unwrap();
    assert_eq!(status(calibre_books(folder.path())), 400);
    fs::write(folder.path().join("metadata.db"), "not a database at all, only some text").unwrap();
    assert_eq!(status(calibre_books(folder.path())), 400);
}
