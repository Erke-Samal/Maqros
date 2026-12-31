// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the .apkg is opened again as a real SQLite database
mod common;
use common::*;
use maqros_core::NewWord;
use rusqlite::Connection;
use serde_json::Value;
use std::io::{Cursor, Read};

const QUOTE_MODEL: i64 = 1735200000000;
const WORD_MODEL: i64 = 1735100000000;

fn open(apkg: Vec<u8>) -> Connection {
    let mut zip = zip::ZipArchive::new(Cursor::new(apkg)).unwrap();
    assert_eq!(zip.by_name("media").unwrap().size(), 2);
    let mut data = Vec::new();
    zip.by_name("collection.anki2").unwrap().read_to_end(&mut data).unwrap();
    let mut db = Connection::open_in_memory().unwrap();
    db.deserialize_read_exact("main", data.as_slice(), data.len(), true).unwrap();
    db
}

fn fields(db: &Connection) -> Vec<Vec<String>> {
    let mut rows = db.prepare("SELECT flds FROM notes ORDER BY id").unwrap();
    let rows = rows.query_map([], |row| row.get::<_, String>(0)).unwrap();
    rows.map(|row| row.unwrap().split('\x1f').map(Into::into).collect()).collect()
}

fn column<T: rusqlite::types::FromSql>(db: &Connection, sql: &str) -> Vec<T> {
    let mut rows = db.prepare(sql).unwrap();
    rows.query_map([], |row| row.get(0)).unwrap().map(Result::unwrap).collect()
}

fn json(db: &Connection, name: &str) -> Value {
    serde_json::from_str(&column::<String>(db, &format!("SELECT {name} FROM col"))[0]).unwrap()
}

#[test]
fn a_comment_is_the_question_and_every_book_has_a_deck() {
    let (_dir, mut library) = empty();
    let (cpp, ab) = (book(&mut library, "C++"), book(&mut library, "A::B"));
    library.add_note(quote(&cpp, "a < b && c", Some("What is\ncompared?"))).unwrap();
    library.add_note(quote(&cpp, "Только цитата", None)).unwrap();
    library.add_note(quote(&ab, "x", Some("y"))).unwrap();
    library.add_note(maqros_core::NewNote { text: Some("not a card".into()), ..note("thought") }).unwrap();

    let db = open(library.quotes_deck(None).unwrap());
    let cards = fields(&db);
    assert_eq!(cards.len(), 3);
    // a click on the name of the book opens the page
    let source = format!(r#"<a href="maqros://read/{}?at=epubcfi%28%2F6%2F4%29">C++ · Chapter 1</a>"#, cpp.id);
    assert_eq!(cards[0], ["What is<br>compared?", "a &lt; b &amp;&amp; c", &source]);
    assert_eq!(cards[1], ["Только цитата", &source, ""]);
    let decks = json(&db, "decks");
    let mut names: Vec<_> = decks.as_object().unwrap().values().map(|deck| deck["name"].as_str().unwrap()).collect();
    names.sort();
    assert_eq!(names, ["Default", "Maqros::A:B", "Maqros::C++"]);
    assert!(json(&db, "models").get(QUOTE_MODEL.to_string()).is_some());
    assert_eq!(column::<i64>(&db, "SELECT count(*) FROM cards c JOIN notes n ON n.id = c.nid"), [3]);

    let one = open(library.quotes_deck(Some(&ab.id)).unwrap());
    assert_eq!(fields(&one).len(), 1);
    // the first 4 bytes of the sha256 of the file "%PDF-A::B"
    let sha: String = sql(&_dir).query_row("SELECT sha256 FROM books WHERE id = ?1", [&ab.id], |r| r.get(0)).unwrap();
    let deck = QUOTE_MODEL + 1_000_000 + i64::from_str_radix(&sha[..8], 16).unwrap();
    assert_eq!(column::<i64>(&one, "SELECT did FROM cards"), [deck]);
}

#[test]
fn anki_knows_the_cards_again() {
    let (dir, mut library) = empty();
    let alice = book(&mut library, "Alice");
    let old = library.add_note(quote(&alice, "old", None)).unwrap();
    let new = library.add_note(quote(&alice, "new", None)).unwrap();
    let db = sql(&dir);
    db.execute("UPDATE notes SET anki_guid = 'maqros-7-1766743200000', created_at = 5 WHERE id = ?1", [&old.id])
        .unwrap();
    db.execute("UPDATE books SET anki_deck = ?1", [QUOTE_MODEL + 3]).unwrap();

    let first = open(library.quotes_deck(None).unwrap());
    let guids = column::<String>(&first, "SELECT guid FROM notes ORDER BY id");
    assert_eq!(guids, ["maqros-7-1766743200000".to_string(), format!("maqros-{}", new.id)]);
    assert_eq!(column::<i64>(&first, "SELECT DISTINCT did FROM cards"), [QUOTE_MODEL + 3]);
    let second = open(library.quotes_deck(None).unwrap());
    assert_eq!(column::<String>(&second, "SELECT guid FROM notes ORDER BY id"), guids);
    assert_eq!(column::<i64>(&second, "SELECT DISTINCT did FROM cards"), [QUOTE_MODEL + 3]);
}

#[test]
fn one_card_is_the_same_card_as_in_the_deck() {
    let (_dir, mut library) = empty();
    let alice = book(&mut library, "Alice");
    library.add_note(quote(&alice, "first", None)).unwrap();
    let second = library.add_note(quote(&alice, "second", Some("why?"))).unwrap();
    let thought =
        library.add_note(maqros_core::NewNote { text: Some("not a card".into()), ..note("thought") }).unwrap();

    let one = open(library.quote_card(&second.id).unwrap());
    let all = open(library.quotes_deck(None).unwrap());
    let sql = "SELECT n.guid || c.did || n.flds FROM notes n JOIN cards c ON c.nid = n.id ORDER BY n.id";
    assert_eq!(column::<String>(&one, sql), column::<String>(&all, sql)[1..]);
    assert_eq!(status(library.quote_card(&thought.id)), 404);
    library.delete_note(&second.id).unwrap();
    assert_eq!(status(library.quote_card(&second.id)), 404);
}

#[test]
fn a_word_has_two_cards_when_there_is_a_sentence() {
    let (_dir, mut library) = empty();
    let alice = book(&mut library, "Alice");
    let new = |text: &str, sentence: &str| NewWord {
        book_id: Some(alice.id.clone()),
        translation: Some("перевод".into()),
        sentence: Some(sentence.into()),
        ..word(text, "")
    };
    library.add_word(new("дом", "Старый Дом <у реки>")).unwrap();
    library.add_word(new("cat", "no such word here")).unwrap();
    library.add_word(new("Alone", "Alone")).unwrap();
    library.add_word(new("i", "İ i")).unwrap(); // the small letter of İ is longer than İ

    let db = open(library.words_deck().unwrap());
    let cards = fields(&db);
    assert_eq!(
        cards[0],
        ["дом", "перевод", "Старый <b>Дом</b> &lt;у реки&gt;", "Старый <b>[...]</b> &lt;у реки&gt;", "Alice"]
    );
    assert_eq!(cards[1], ["cat", "перевод", "no such word here", "", "Alice"]);
    assert_eq!(cards[2], ["Alone", "перевод", "<b>Alone</b>", "", "Alice"]);
    assert_eq!(cards[3][2], "İ <b>i</b>");
    assert_eq!(column::<i64>(&db, "SELECT count(*) FROM cards"), [6]);
    assert_eq!(column::<i64>(&db, "SELECT DISTINCT did FROM cards"), [WORD_MODEL + 1]);
    assert!(json(&db, "models").get(WORD_MODEL.to_string()).is_some());
}

#[test]
fn nothing_to_export() {
    let (_dir, mut library) = empty();
    let id = book(&mut library, "Alice").id;
    assert_eq!(status(library.quotes_deck(None)), 404);
    assert_eq!(status(library.quotes_deck(Some(&id))), 404);
    assert_eq!(status(library.quotes_deck(Some("nothing"))), 404);
    assert_eq!(status(library.words_deck()), 404);
}

#[test]
fn a_picture_goes_into_the_card() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Calculus");
    let jpeg = b"\xff\xd8formula\xff\xd9";
    let note = library.add_picture(quote(&book, "", None), jpeg).unwrap();
    library.ask_note(&note.id, "The rule?").unwrap();
    let apkg = library.quotes_deck(None).unwrap();
    let mut zip = zip::ZipArchive::new(Cursor::new(&apkg)).unwrap();
    let mut read = |name: &str| {
        let mut data = Vec::new();
        zip.by_name(name).unwrap().read_to_end(&mut data).unwrap();
        data
    };
    let name = format!("maqros-{}.jpg", note.id);
    assert_eq!(serde_json::from_slice::<Value>(&read("media")).unwrap(), serde_json::json!({ "0": name }));
    assert_eq!(read("0"), jpeg);
    let data = read("collection.anki2");
    let mut db = Connection::open_in_memory().unwrap();
    db.deserialize_read_exact("main", data.as_slice(), data.len(), true).unwrap();
    assert_eq!(fields(&db)[0][..2], ["The rule?".to_owned(), format!("<img src=\"{name}\">")]);
}
