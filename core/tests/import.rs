// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::*;
use maqros_core::{ImportReport, Library};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;
use tempfile::TempDir;

const AT: i64 = 1766743200000;

fn old_book(dir: &Path, id: u32, data: &[u8]) -> Value {
    fs::create_dir_all(dir.join("books")).unwrap();
    fs::write(dir.join(format!("books/{id}.pdf")), data).unwrap();
    let sha256: String = Sha256::digest(data).iter().map(|byte| format!("{byte:02x}")).collect();
    json!({
        "id": id, "title": format!("Book {id}"), "author": "Someone", "format": "pdf", "sizeBytes": data.len(),
        "position": null, "progress": 0, "favorite": false, "hasCover": false,
        "createdAt": AT, "openedAt": AT + i64::from(id), "sha256": sha256,
    })
}

fn old_note(id: u32, book: u32) -> Value {
    json!({
        "id": id, "ebookId": book, "kind": "highlight", "position": "x", "chapter": null, "quote": format!("quote {id}"),
        "text": null, "color": "pink", "createdAt": AT,
    })
}

/// Books 7 and 9 are the same file, 8 has a cover and a place.
fn old_library() -> (TempDir, Value) {
    let dir = tempfile::tempdir().unwrap();
    let mut second = old_book(dir.path(), 8, b"%PDF-second");
    second["position"] = json!("epubcfi(/6/4)");
    second["progress"] = json!(0.5);
    second["favorite"] = json!(true);
    second["hasCover"] = json!(true);
    fs::create_dir_all(dir.path().join("covers")).unwrap();
    fs::write(dir.path().join("covers/8.jpg"), b"\xff\xd8cover").unwrap();
    let mut twin = old_book(dir.path(), 9, b"%PDF-first");
    twin["position"] = json!("page 3");
    twin["progress"] = json!(0.1);
    let word = |id, book: Option<u32>, word| {
        json!({ "id": id, "ebookId": book, "word": word, "lang": "", "translation": null, "sentence": null,
                "position": null, "createdAt": AT })
    };
    let data = json!({
        "version": 1,
        "books": [old_book(dir.path(), 7, b"%PDF-first"), second, twin],
        "notes": [
            old_note(1, 7), old_note(2, 9),
            { "id": 3, "ebookId": null, "kind": "thought", "position": null, "chapter": null, "quote": null,
              "text": "free", "color": "yellow", "createdAt": AT },
        ],
        "words": [word(1, Some(8), "Дом"), word(2, None, "cat")],
        "days": [
            { "ebookId": 7, "day": "2026-12-26", "seconds": 60 }, { "ebookId": 9, "day": "2026-12-26", "seconds": 40 },
            { "ebookId": 8, "day": "2026-12-25", "seconds": 30 },
        ],
    });
    (dir, data)
}

fn save(dir: &TempDir, data: &Value) {
    fs::write(dir.path().join("data.json"), data.to_string()).unwrap();
}

fn files(dir: &TempDir) -> usize {
    fs::read_dir(dir.path().join("books")).unwrap().count()
}

#[test]
fn everything_moves_and_only_once() {
    let (old, data) = old_library();
    save(&old, &data);
    let (dir, mut library) = empty();
    let report = library.import(old.path()).unwrap();
    assert_eq!(report, ImportReport { books: 2, notes: 3, words: 2, days: 2 });

    let books = library.books().unwrap();
    assert_eq!(books.iter().map(|book| book.title.as_str()).collect::<Vec<_>>(), ["Book 7", "Book 8"]); // 9 was opened last
    let (first, second) = (&books[0], &books[1]);
    assert_eq!((first.position.as_deref(), first.progress), (Some("page 3"), 0.1));
    assert_eq!((second.position.as_deref(), second.progress, second.favorite), (Some("epubcfi(/6/4)"), 0.5, true));
    assert_eq!(second.created_at, "2025-12-26T10:00:00.000Z");
    assert_eq!(library.cover(&second.id).unwrap(), b"\xff\xd8cover");
    assert_eq!(library.read_part(&first.id, 0, 99).unwrap(), b"%PDF-first");
    // the same id as if the file was added by hand
    assert_eq!(book(&mut empty().1, "second").id, second.id);

    let notes = library.notes(Some(&first.id)).unwrap();
    assert_eq!(notes.iter().map(|note| note.quote.as_deref().unwrap()).collect::<Vec<_>>(), ["quote 2", "quote 1"]);
    assert_eq!((notes[0].color.as_str(), notes[0].created_at.as_str()), ("pink", "2025-12-26T10:00:00.000Z"));
    assert_eq!(library.words(Some(&second.id)).unwrap()[0].word, "Дом");
    assert_eq!(status(library.add_word(word("дом", ""))), 409);

    let db = sql(&dir);
    let texts = |sql: &str| -> Vec<String> {
        let mut rows = db.prepare(sql).unwrap();
        rows.query_map([], |row| row.get(0)).unwrap().map(Result::unwrap).collect()
    };
    let guid = |name: &str, id| format!("maqros-{name}{id}-{AT}"); // like in server/src/ankiDeck.js
    assert_eq!(texts("SELECT anki_guid FROM notes ORDER BY rowid"), [guid("", 1), guid("", 2), guid("", 3)]);
    assert_eq!(texts("SELECT anki_guid FROM words ORDER BY rowid"), [guid("word-", 1), guid("word-", 2)]);
    let decks = texts("SELECT CAST(anki_deck AS TEXT) FROM books ORDER BY anki_deck");
    assert_eq!(decks, ["1735200000007", "1735200000008"]);
    assert_eq!(
        texts("SELECT day || ' ' || seconds FROM reading_days ORDER BY day"),
        ["2026-12-25 30", "2026-12-26 100"]
    );

    // what I did in the app after the move stays
    library.edit_book(&second.id, "New title", None).unwrap();
    library.save_progress(&second.id, "further", 0.9).unwrap();
    library.delete_note(&notes[0].id).unwrap();
    library.delete_book(&first.id).unwrap();
    library.forget_book(&first.id).unwrap();
    assert_eq!(library.import(old.path()).unwrap(), ImportReport::default());
    let books = library.books().unwrap();
    assert_eq!((books.len(), books[0].title.as_str(), books[0].progress), (1, "New title", 0.9));
    assert_eq!((library.notes(None).unwrap().len(), files(&dir)), (1, 1));
    let sum = |library: &Library| {
        sql(&dir).query_row("SELECT SUM(seconds) FROM reading_days", [], |r| r.get::<_, i64>(0)).unwrap()
            + library.words(None).unwrap().len() as i64
    };
    assert_eq!(sum(&library), 130 + 2);
}

#[test]
fn finished_books_stay_finished() {
    let old = tempfile::tempdir().unwrap();
    let mut books: Vec<_> = (1..=6).map(|id| old_book(old.path(), id, format!("%PDF-{id}").as_bytes())).collect();
    for (book, progress) in books.iter_mut().zip([1.0, 0.98, 1.0, 0.2, 0.1, 1.0]) {
        book["position"] = json!("x");
        book["progress"] = json!(progress);
    }
    // an export of an older server knows only how far a book was read, a new one knows the mark
    books[2]["finished"] = json!(false);
    books[3]["finished"] = json!(true);
    // 5 and 6 are one file that was added twice
    fs::write(old.path().join("books/6.pdf"), b"%PDF-5").unwrap();
    books[5]["sha256"] = books[4]["sha256"].clone();
    save(&old, &json!({ "version": 1, "books": books, "notes": [], "words": [], "days": [] }));

    let (_dir, mut library) = empty();
    library.import(old.path()).unwrap();
    let mut read: Vec<_> = library.books().unwrap().into_iter().map(|book| (book.title, book.finished)).collect();
    read.sort();
    let expected = [("Book 1", true), ("Book 2", false), ("Book 3", false), ("Book 4", true), ("Book 5", true)];
    assert_eq!(read, expected.map(|(title, finished)| (title.to_string(), finished)));
}

#[test]
fn a_book_that_is_already_there_gets_its_notes() {
    let (old, data) = old_library();
    save(&old, &data);
    let (_dir, mut library) = empty();
    let mine = book(&mut library, "second"); // the same bytes as the old book 8
    assert_eq!(library.import(old.path()).unwrap().books, 1);
    let after = library.book(&mine.id).unwrap();
    assert_eq!((after.title.as_str(), after.progress), ("second", 0.5));
    assert_eq!(library.words(Some(&mine.id)).unwrap().len(), 1);
}

#[test]
fn a_broken_export_changes_nothing() {
    let (old, data) = old_library();
    let mut broken = Vec::new();
    let mut hash = data.clone();
    hash["books"][1]["sha256"] = json!("0".repeat(64));
    broken.push(hash);
    let mut format = data.clone();
    format["books"][0]["format"] = json!("../pdf");
    broken.push(format);
    let mut note = data.clone();
    note["notes"][1]["color"] = json!("black"); // the last step fails
    broken.push(note);
    let mut lost = data.clone();
    lost["notes"][1]["ebookId"] = json!(5);
    broken.push(lost);
    let mut version = data.clone();
    version["version"] = json!(2);
    broken.push(version);

    for data in broken {
        save(&old, &data);
        let (dir, mut library) = empty();
        assert!(library.import(old.path()).is_err());
        assert!(library.books().unwrap().is_empty() && library.notes(None).unwrap().is_empty());
        assert_eq!(files(&dir), 0);
    }
    let (_dir, mut library) = empty();
    assert!(library.import(&old.path().join("nothing")).is_err());
}
