// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::*;
use maqros_core::NewNote;

#[test]
fn bookmark_comment_and_thought() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Alice");
    let place = NewNote { book_id: Some(book.id.clone()), position: Some(" x ".into()), ..note("bookmark") };
    let bookmark = library.add_note(place).unwrap();
    assert_eq!((bookmark.position.as_deref(), bookmark.color.as_str()), (Some("x"), "yellow"));

    let comment = library.add_note(quote(&book, "a quote", Some("why?"))).unwrap();
    assert_eq!(comment.book_title.as_deref(), Some("Alice"));
    let thought = library.add_note(NewNote { text: Some("free".into()), ..note("thought") }).unwrap();
    assert_eq!(thought.book_id, None);

    let ids: Vec<_> = library.notes(None).unwrap().into_iter().map(|note| note.id).collect();
    assert_eq!(ids, [&*thought.id, &comment.id, &bookmark.id]); // newest first
    assert_eq!(library.notes(Some(&book.id)).unwrap().len(), 2);
    assert_eq!(library.notes(Some("nothing")).unwrap().len(), 0);
}

#[test]
fn only_the_text_and_the_color_change() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Alice");
    let id = library.add_note(quote(&book, "a quote", Some("why?"))).unwrap().id;
    let changed = library.edit_note(&id, None, Some("blue")).unwrap();
    assert_eq!((changed.text.as_deref(), changed.color.as_str()), (Some("why?"), "blue"));
    let changed = library.edit_note(&id, Some(" "), None).unwrap();
    assert_eq!((changed.text, changed.color.as_str()), (None, "blue"));
    assert_eq!(changed.quote.as_deref(), Some("a quote"));

    assert_eq!(fields(library.edit_note(&id, None, None)), ["text"]);
    assert_eq!(fields(library.edit_note(&id, None, Some("black"))), ["color"]);
    let thought = library.add_note(NewNote { text: Some("free".into()), ..note("thought") }).unwrap();
    assert_eq!(fields(library.edit_note(&thought.id, Some(" "), None)), ["text"]);
    assert_eq!(status(library.edit_note("nothing", Some("x"), None)), 404);
}

#[test]
fn wrong_notes() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Alice");
    assert_eq!(fields(library.add_note(note("poem"))), ["kind", "position"]);
    assert_eq!(fields(library.add_note(note("bookmark"))), ["position"]);
    assert_eq!(fields(library.add_note(NewNote { text: Some(" ".into()), ..note("thought") })), ["text"]);
    let black = NewNote { text: Some("x".into()), color: Some("black".into()), ..note("thought") };
    assert_eq!(fields(library.add_note(black)), ["color"]);
    assert_eq!(fields(library.add_note(quote(&book, " ", None))), ["quote"]);
    assert!(library.add_note(quote(&book, &"я".repeat(5000), Some(&"я".repeat(5000)))).is_ok());
    assert_eq!(fields(library.add_note(quote(&book, &"я".repeat(5001), Some(&"я".repeat(5001))))), ["quote", "text"]);
    let far = NewNote { position: Some("x".repeat(2001)), ..quote(&book, "a", None) };
    assert_eq!(fields(library.add_note(far)), ["position"]);
    let lost = NewNote { book_id: Some("nothing".into()), ..quote(&book, "a", None) };
    assert_eq!(status(library.add_note(lost)), 404);
}

#[test]
fn text_is_only_text() {
    let (_dir, mut library) = empty();
    let text = "'); DROP TABLE notes; --";
    let saved = library.add_note(NewNote { text: Some(text.into()), ..note("thought") }).unwrap();
    assert_eq!(saved.text.as_deref(), Some(text));
    assert_eq!(library.notes(None).unwrap().len(), 1);
}

#[test]
fn a_deleted_note_leaves_a_mark_and_goes_with_the_book() {
    let (dir, mut library) = empty();
    let book = book(&mut library, "Alice");
    let first = library.add_note(quote(&book, "one", None)).unwrap();
    library.add_note(quote(&book, "two", None)).unwrap();
    library.add_note(NewNote { text: Some("free".into()), ..note("thought") }).unwrap();

    library.delete_note(&first.id).unwrap();
    assert_eq!(status(library.delete_note(&first.id)), 404);
    assert_eq!(status(library.edit_note(&first.id, Some("x"), None)), 404);
    assert_eq!(library.notes(None).unwrap().len(), 2);
    library.delete_book(&book.id).unwrap();
    let left = library.notes(None).unwrap();
    assert_eq!((left.len(), left[0].kind.as_str()), (1, "thought"));
    let marks = "SELECT count(*) FROM notes WHERE deleted_at IS NOT NULL";
    assert_eq!(sql(&dir).query_row(marks, [], |row| row.get::<_, i64>(0)).unwrap(), 2);
}

#[test]
fn json_is_like_from_the_server() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Alice");
    let new =
        serde_json::json!({ "kind": "highlight", "ebookId": book.id, "position": "x", "quote": "q", "prefix": "a" });
    let saved = library.add_note(serde_json::from_value(new).unwrap()).unwrap();
    let json = serde_json::to_value(&saved).unwrap();
    assert_eq!(json["ebookId"], serde_json::json!(book.id));
    assert_eq!(json["bookTitle"], "Alice");
    assert!(json["createdAt"].as_str().unwrap().ends_with('Z'));
}

#[test]
fn two_notes_of_different_books_belong_together() {
    let (_dir, mut library) = empty();
    let (alice, abai) = (book(&mut library, "Alice"), book(&mut library, "Абай жолы"));
    let one = library.add_note(quote(&alice, "one", None)).unwrap().id;
    let two = library.add_note(quote(&abai, "two", Some("мысль"))).unwrap().id;
    let linked = library.link_notes(&one, &two, true).unwrap();
    assert_eq!(linked.links.len(), 1);
    assert_eq!((linked.links[0].id.as_str(), linked.links[0].text.as_str()), (two.as_str(), "мысль"));
    assert_eq!(linked.links[0].book_title.as_deref(), Some("Абай жолы"));
    let notes = library.notes(Some(&abai.id)).unwrap();
    assert_eq!(notes[0].links[0].id, one, "seen from the other side too");

    library.link_notes(&two, &one, true).unwrap();
    assert_eq!(library.notes(Some(&abai.id)).unwrap()[0].links.len(), 1, "not two times");
    assert!(library.link_notes(&two, &one, false).unwrap().links.is_empty());
    library.link_notes(&two, &one, true).unwrap();
    library.delete_note(&two).unwrap();
    assert!(library.notes(Some(&alice.id)).unwrap()[0].links.is_empty());
    assert_eq!(fields(library.link_notes(&one, &one, true)), ["other"]);
    assert_eq!(status(library.link_notes(&one, &two, true)), 404);
}

#[test]
fn a_note_can_be_a_picture() {
    let (dir, mut library) = empty();
    let book = book(&mut library, "Calculus");
    let jpeg = b"\xff\xd8formula\xff\xd9";
    let new = || NewNote { quote: None, ..quote(&book, "", None) };
    assert_eq!(status(library.add_picture(new(), b"\x89PNG")), 400);
    assert_eq!(fields(library.add_picture(NewNote { position: None, ..new() }, jpeg)), ["position"]);
    let pictures = || std::fs::read_dir(dir.path().join("pictures")).unwrap().count();
    assert_eq!(pictures(), 0, "a wrong note leaves no file");

    let note = library.add_picture(new(), jpeg).unwrap();
    assert!(note.has_picture);
    assert_eq!(library.picture(&note.id).unwrap(), jpeg);
    library.ask_note(&note.id, "What is the sum?").unwrap();
    let other = library.add_note(quote(&book, "words", None)).unwrap();
    assert_eq!(status(library.picture(&other.id)), 404);
    assert_eq!(status(library.picture("../covers/x")), 404);
    library.delete_note(&note.id).unwrap();
    assert_eq!(pictures(), 1, "it waits in the trash");
    library.forget_thing("note", &note.id).unwrap();
    assert_eq!(pictures(), 0);

    // with its book too, at the latest when the program starts again
    library.add_picture(new(), jpeg).unwrap();
    library.delete_book(&book.id).unwrap();
    library.forget_book(&book.id).unwrap();
    drop(library);
    maqros_core::Library::open(dir.path()).unwrap();
    assert_eq!(pictures(), 0);
}

#[test]
fn a_highlight_has_a_style_and_new_colors() {
    let (dir, mut library) = empty();
    let book = book(&mut library, "Physics");
    let new = NewNote { color: Some("orange".into()), style: Some("wave".into()), ..quote(&book, "a", None) };
    let note = library.add_note(new).unwrap();
    assert_eq!((note.color.as_str(), note.style.as_deref()), ("orange", Some("wave")));
    let note = library.edit_note(&note.id, None, Some("purple")).unwrap();
    assert_eq!((note.color.as_str(), note.style.as_deref()), ("purple", Some("wave")));
    let note = library.style_note(&note.id, "").unwrap();
    assert_eq!((note.color.as_str(), note.style), ("purple", None));
    assert_eq!(fields(library.style_note(&note.id, "gold")), ["style"]);
    assert_eq!(status(library.style_note("nothing", "line")), 404);

    for color in ["yellow", "green", "blue", "pink", "orange", "purple", "red", "teal", "brown", "gray"] {
        assert_eq!(library.edit_note(&note.id, None, Some(color)).unwrap().color, color);
        assert_eq!(library.notes(None).unwrap()[0].color, color);
    }
    assert_eq!(fields(library.edit_note(&note.id, None, Some("gold"))), ["color"]);

    // an older program knows only the first colors, and what it writes is true
    sql(&dir).execute("UPDATE notes SET color = 'green'", []).unwrap();
    assert_eq!(library.notes(None).unwrap()[0].color, "green");
}

#[test]
fn a_note_keeps_the_page_of_the_printed_book() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Physics");
    let new = NewNote { page: Some(" xii ".into()), ..quote(&book, "a", None) };
    let note = library.add_note(new).unwrap();
    assert_eq!(note.page.as_deref(), Some("xii"));
    let without = library.add_note(quote(&book, "b", None)).unwrap();
    assert_eq!(without.page, None);
    let long = NewNote { page: Some("1".repeat(200)), ..quote(&book, "c", None) };
    assert_eq!(library.add_note(long).unwrap().page.unwrap().len(), 20);
}
