// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::{audiobook, book, empty, note, quote, sql, status, word};
use maqros_core::{Draft, Library, NewNote, Stroke};
use std::fs;
use std::path::Path;

fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> =
        fs::read_dir(dir).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect();
    names.sort();
    names
}

fn quotes(library: &Library, id: &str) -> Vec<String> {
    let notes = library.notes(Some(id)).unwrap().into_iter().filter(|note| note.book_id.as_deref() == Some(id));
    notes.filter_map(|note| note.quote).collect()
}

fn stroke(number: u8) -> Stroke {
    Stroke {
        id: format!("00000000-0000-4000-8000-0000000000{number:02}"),
        page: 0,
        color: "red".into(),
        width: 30,
        points: "1 2 3 4".into(),
    }
}

/// The time passes.
fn days_later(dir: &tempfile::TempDir, days: i64) {
    for table in ["books", "trash"] {
        sql(dir).execute(&format!("UPDATE {table} SET trashed_at = trashed_at - ?1 * 86400000"), [days]).unwrap();
    }
}

#[test]
fn a_book_comes_back_as_it_was() {
    let (dir, mut library) = empty();
    let one = book(&mut library, "One");
    let id = one.id.clone();
    library.set_cover(&id, b"\xff\xd8").unwrap();
    library.set_favorite(&id, true).unwrap();
    library.save_progress(&id, "page 5", 0.5).unwrap();
    let old = library.add_note(quote(&one, "deleted before", None)).unwrap();
    library.delete_note(&old.id).unwrap();
    library.add_note(quote(&one, "stays", Some("my words"))).unwrap();
    let picture = library.add_picture(quote(&one, "", None), b"\xff\xd8 formula \xff\xd9");
    let picture = picture.unwrap().id;
    library.add_stroke(&id, &stroke(1)).unwrap();
    library.add_stroke(&id, &stroke(2)).unwrap();
    library.delete_stroke(&stroke(1).id).unwrap();
    let before = library.book(&id).unwrap();

    library.delete_book(&id).unwrap();
    assert!(library.books().unwrap().is_empty() && quotes(&library, &id).is_empty());
    assert_eq!(status(library.read_part(&id, 0, 5)), 404);
    let trash = library.trash().unwrap();
    assert_eq!((trash.len(), trash[0].title.as_str(), trash[0].days_left), (1, "One", Some(14)));

    drop(library);
    let mut library = Library::open(dir.path()).unwrap();
    assert_eq!(library.restore_book(&id).unwrap(), before);
    assert_eq!(library.read_part(&id, 0, 8).unwrap(), b"%PDF-One");
    assert_eq!(library.cover(&id).unwrap(), b"\xff\xd8");
    assert_eq!(library.picture(&picture).unwrap(), b"\xff\xd8 formula \xff\xd9");
    assert!(quotes(&library, &id).contains(&"stays".to_owned()));
    assert!(!quotes(&library, &id).contains(&"deleted before".to_owned()));
    assert_eq!(library.ink(&id).unwrap().len(), 1);
    assert!(library.trash().unwrap().is_empty());
    assert_eq!(status(library.restore_book(&id)), 404);
}

#[test]
fn after_two_weeks_or_by_hand_it_is_gone() {
    let (dir, mut library) = empty();
    let (one, two) = (book(&mut library, "One"), book(&mut library, "Two"));
    library.add_stroke(&one.id, &stroke(1)).unwrap();
    library.delete_book(&one.id).unwrap();
    library.delete_book(&two.id).unwrap();
    library.forget_book(&two.id).unwrap();
    assert_eq!(status(library.forget_book(&two.id)), 404);
    assert_eq!(names(&dir.path().join("books")), [format!("{}.pdf", one.id)]);

    days_later(&dir, 13);
    assert_eq!(library.trash().unwrap()[0].days_left, Some(1));
    days_later(&dir, 2);
    assert!(library.trash().unwrap().is_empty());
    assert!(names(&dir.path().join("books")).is_empty());
    let points: String = sql(&dir).query_row("SELECT points FROM ink", [], |row| row.get(0)).unwrap();
    assert_eq!(points, "");
}

#[test]
fn a_living_book_is_not_in_the_trash() {
    let (_dir, mut library) = empty();
    let id = book(&mut library, "One").id;
    for id in [id.as_str(), "../../etc/passwd"] {
        assert_eq!(status(library.restore_book(id)), 404);
        assert_eq!(status(library.forget_book(id)), 404);
    }
    assert_eq!(library.books().unwrap().len(), 1);
}

#[test]
fn the_same_file_brings_the_notes_back() {
    let (dir, mut library) = empty();
    let one = book(&mut library, "One");
    library.add_note(quote(&one, "stays", None)).unwrap();
    library.delete_book(&one.id).unwrap();
    assert_eq!(book(&mut library, "One").id, one.id);
    assert_eq!(quotes(&library, &one.id), ["stays"]);

    // also when its own file is lost
    library.delete_book(&one.id).unwrap();
    fs::remove_file(dir.path().join(format!("books/{}.pdf", one.id))).unwrap();
    assert_eq!(status(library.restore_book(&one.id)), 410);
    assert_eq!(library.trash().unwrap().len(), 1);
    book(&mut library, "One");
    assert_eq!(quotes(&library, &one.id), ["stays"]);
    assert_eq!(library.read_part(&one.id, 0, 8).unwrap(), b"%PDF-One");
}

#[test]
fn from_the_folder_of_the_reader() {
    let (dir, mut library) = empty();
    let folder = tempfile::tempdir().unwrap();
    let inside = book(&mut library, "Inside").id;
    library.delete_book(&inside).unwrap();
    library.set_books_folder(Some(folder.path())).unwrap();
    let one = book(&mut library, "One").id;

    library.delete_book(&one).unwrap();
    assert_eq!(names(folder.path()), [".deleted"]);
    library.restore_book(&one).unwrap();
    assert_eq!(names(folder.path()), [".deleted", "One.pdf"]);

    // somebody took its name, and the trash was moved by another device
    library.delete_book(&one).unwrap();
    fs::write(folder.path().join("One.pdf"), "another book").unwrap();
    fs::rename(folder.path().join(".deleted/One.pdf"), folder.path().join(".deleted/x.pdf")).unwrap();
    library.restore_book(&one).unwrap();
    assert_eq!(names(folder.path()), [".deleted", "One (2).pdf", "One.pdf"]);
    assert_eq!(library.read_part(&one, 0, 8).unwrap(), b"%PDF-One");

    // deleted before the folder was chosen
    library.restore_book(&inside).unwrap();
    assert_eq!(library.read_part(&inside, 0, 11).unwrap(), b"%PDF-Inside");
    assert!(folder.path().join("Inside.pdf").is_file());
    assert!(names(&dir.path().join("books")).is_empty());

    // forever = without the notes, but the file of the reader stays
    library.delete_book(&one).unwrap();
    library.forget_book(&one).unwrap();
    assert_eq!(names(&folder.path().join(".deleted")), ["One (2).pdf"]);
}

#[test]
fn the_disk_with_the_trash_is_away() {
    let (_dir, mut library) = empty();
    let place = tempfile::tempdir().unwrap();
    let folder = place.path().join("disk");
    fs::create_dir(&folder).unwrap();
    library.set_books_folder(Some(&folder)).unwrap();
    let id = book(&mut library, "One").id;
    library.delete_book(&id).unwrap();
    fs::rename(&folder, place.path().join("away")).unwrap();
    assert_eq!(status(library.restore_book(&id)), 410);
    fs::rename(place.path().join("away"), &folder).unwrap();
    library.restore_book(&id).unwrap();
    assert!(folder.join("One.pdf").is_file());
}

#[test]
fn a_recording_waits_in_the_trash_too() {
    let (dir, mut library) = empty();
    let book = audiobook(&mut library, "Heard", 2);
    let files = dir.path().join("audio").join(&book.id);
    library.set_audio_speed(&book.id, 1.5).unwrap();
    library.save_progress(&book.id, "audio:1:2", 0.5).unwrap();
    library.delete_book(&book.id).unwrap();
    assert!(files.join("002.mp3").is_file());

    let back = library.restore_book(&book.id).unwrap();
    assert_eq!((back.position.as_deref(), back.size_bytes), (Some("audio:1:2"), book.size_bytes));
    let audio = library.audio(&book.id).unwrap();
    assert!(audio.here && audio.speed == 1.5);

    library.delete_book(&book.id).unwrap();
    fs::remove_file(files.join("001.mp3")).unwrap();
    assert_eq!(status(library.restore_book(&book.id)), 410);
    library.forget_book(&book.id).unwrap();
    assert!(!files.exists());
}

const DRAFT: &str = "0b9f6d0e-5c4f-4b0e-9d3c-1f2a3b4c5d6e";

fn draft() -> Draft {
    Draft {
        id: DRAFT.into(),
        kind: "story".into(),
        title: "Night".into(),
        author: String::new(),
        body: r#"{"type":"doc"}"#.into(),
        start: "It was dark".into(),
        words: 3,
        book_id: None,
        updated_at: 0,
    }
}

/// What is in the trash beside the books: kind, text.
fn things(library: &mut Library) -> Vec<(String, String)> {
    let mut things: Vec<_> =
        library.trashed_things().unwrap().into_iter().map(|thing| (thing.kind, thing.text)).collect();
    things.sort();
    things
}

#[test]
fn notes_words_and_texts_come_back_too() {
    let (dir, mut library) = empty();
    let one = book(&mut library, "One");
    let comment = library.add_note(quote(&one, "a quote", Some("my words"))).unwrap();
    let picture = library.add_picture(quote(&one, "", None), b"\xff\xd8 formula \xff\xd9").unwrap();
    let whale = library.add_word(word("whale", "en")).unwrap();
    library.save_draft(&draft()).unwrap();

    library.delete_note(&comment.id).unwrap();
    library.delete_note(&picture.id).unwrap();
    library.delete_word(&whale.id).unwrap();
    library.delete_draft(DRAFT).unwrap();
    drop(library); // the files of deleted pictures are cleaned at the start
    let mut library = Library::open(dir.path()).unwrap();
    let pair = |kind: &str, text: &str| (kind.to_owned(), text.to_owned());
    assert_eq!(
        things(&mut library),
        [pair("draft", "Night"), pair("note", ""), pair("note", "my words"), pair("word", "whale")]
    );
    let thing = library.trashed_things().unwrap().into_iter().find(|thing| thing.id == comment.id).unwrap();
    assert_eq!((thing.book.as_deref(), thing.days_left, thing.has_picture), (Some("One"), Some(14), false));

    for (kind, id) in [("note", &comment.id), ("note", &picture.id), ("word", &whale.id), ("draft", &DRAFT.into())] {
        library.restore_thing(kind, id).unwrap();
        assert_eq!(status(library.restore_thing(kind, id)), 404);
    }
    assert!(things(&mut library).is_empty());
    assert_eq!(quotes(&library, &one.id).len(), 2);
    assert_eq!(library.picture(&picture.id).unwrap(), b"\xff\xd8 formula \xff\xd9");
    assert_eq!(library.words(None).unwrap().len(), 1);
    assert_eq!(library.draft(DRAFT).unwrap().body, r#"{"type":"doc"}"#);
    assert_eq!(status(library.restore_thing("book", &one.id)), 404);
}

#[test]
fn a_bookmark_without_words_is_not_kept() {
    let (_dir, mut library) = empty();
    let one = book(&mut library, "One");
    let mark = NewNote { book_id: Some(one.id), position: Some("page 5".into()), ..note("bookmark") };
    let mark = library.add_note(mark).unwrap();
    library.delete_note(&mark.id).unwrap();
    assert!(things(&mut library).is_empty());
}

#[test]
fn a_note_waits_for_its_book_and_goes_with_it() {
    let (dir, mut library) = empty();
    let one = book(&mut library, "One");
    let picture = library.add_picture(quote(&one, "", None), b"\xff\xd8 formula \xff\xd9").unwrap();
    library.delete_note(&picture.id).unwrap();
    library.delete_book(&one.id).unwrap();
    assert_eq!(status(library.restore_thing("note", &picture.id)), 409);
    assert_eq!(names(&dir.path().join("pictures")).len(), 1);
    library.forget_book(&one.id).unwrap();
    assert!(things(&mut library).is_empty());
    assert!(names(&dir.path().join("pictures")).is_empty());
}

#[test]
fn a_word_that_was_added_again_is_not_doubled() {
    let (_dir, mut library) = empty();
    let whale = library.add_word(word("whale", "en")).unwrap();
    library.delete_word(&whale.id).unwrap();
    library.add_word(word("Whale", "en")).unwrap();
    assert_eq!(status(library.restore_thing("word", &whale.id)), 409);
    library.forget_thing("word", &whale.id).unwrap();
    assert!(things(&mut library).is_empty());
}

#[test]
fn the_reader_says_how_long_the_trash_keeps() {
    let (dir, mut library) = empty();
    assert_eq!(library.trash_days().unwrap(), 14);
    for wrong in [-1, 3651] {
        assert_eq!(status(library.set_trash_days(wrong)), 400);
    }
    let one = book(&mut library, "One");
    let whale = library.add_word(word("whale", "en")).unwrap();
    library.delete_book(&one.id).unwrap();
    library.delete_word(&whale.id).unwrap();

    library.set_trash_days(0).unwrap(); // never by itself
    days_later(&dir, 400);
    assert_eq!(library.trash().unwrap()[0].days_left, None);
    assert_eq!(things(&mut library).len(), 1);

    library.set_trash_days(30).unwrap();
    drop(library);
    let mut library = Library::open(dir.path()).unwrap();
    assert_eq!(library.trash_days().unwrap(), 30);
    assert!(library.trash().unwrap().is_empty() && things(&mut library).is_empty());
    assert_eq!((library.take_gone(), library.take_gone()), (2, 0)); // the page tells it once
}

#[test]
fn the_trash_is_emptied_at_once() {
    let (dir, mut library) = empty();
    let (one, two) = (book(&mut library, "One"), book(&mut library, "Two"));
    let comment = library.add_note(quote(&two, "a quote", None)).unwrap();
    library.save_draft(&draft()).unwrap();
    library.delete_note(&comment.id).unwrap();
    library.delete_draft(DRAFT).unwrap();
    library.delete_book(&one.id).unwrap();
    library.empty_trash().unwrap();
    assert!(library.trash().unwrap().is_empty() && things(&mut library).is_empty());
    assert_eq!(names(&dir.path().join("books")), [format!("{}.pdf", two.id)]);
    assert_eq!(library.take_gone(), 0); // the reader did it, it is no news
    assert_eq!(status(library.restore_thing("draft", DRAFT)), 404);
}

#[test]
fn what_was_deleted_before_the_update_keeps_its_30_days() {
    let (dir, mut library) = empty();
    let one = book(&mut library, "One");
    library.delete_book(&one.id).unwrap();
    drop(library);
    let old = sql(&dir);
    old.execute_batch("DROP TABLE trash").unwrap();
    old.pragma_update(None, "user_version", 19).unwrap();
    old.execute("UPDATE books SET trashed_at = trashed_at - 20 * 86400000", []).unwrap();
    drop(old);
    let mut library = Library::open(dir.path()).unwrap();
    assert_eq!(library.trash().unwrap()[0].days_left, Some(10));
}
