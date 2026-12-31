// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::*;
use maqros_core::NewWord;

#[test]
fn save_edit_delete() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Alice");
    let new = || NewWord {
        book_id: Some(book.id.clone()),
        sentence: Some("Curiouser  and\ncuriouser!".into()),
        ..word(" Curiouser ", "en")
    };
    let saved = library.add_word(new()).unwrap();
    assert_eq!(saved.word, "Curiouser");
    assert_eq!(saved.sentence.as_deref(), Some("Curiouser and curiouser!"));
    assert_eq!(status(library.add_word(word("curiouser", "en"))), 409);
    library.add_word(NewWord { lang: "fr".into(), ..new() }).unwrap(); // another language = another word

    assert_eq!(library.edit_word(&saved.id, " всё страннее ").unwrap().translation.as_deref(), Some("всё страннее"));
    assert_eq!(library.edit_word(&saved.id, "").unwrap().translation, None);
    assert_eq!(library.words(Some(&book.id)).unwrap().len(), 2);

    library.delete_book(&book.id).unwrap();
    let left = library.words(None).unwrap();
    assert_eq!(left.len(), 2);
    assert_eq!((&left[0].book_id, &left[0].book_title), (&None, &None));

    library.delete_word(&saved.id).unwrap();
    assert_eq!(status(library.delete_word(&saved.id)), 404);
    assert_eq!(library.words(None).unwrap().len(), 1);
    library.add_word(word("Curiouser", "en")).unwrap(); // deleted, so it can be saved again
}

#[test]
fn the_same_word_in_any_alphabet() {
    let (_dir, mut library) = empty();
    for (first, second) in [("Дом", "дом"), ("Әлем", "әлем"), ("ÜBER", "über"), ("ΛΌΓΟΣ", "λόγος"), ("本", "本")]
    {
        library.add_word(word(first, "")).unwrap();
        assert_eq!(status(library.add_word(word(second, ""))), 409, "{second}");
    }
}

#[test]
fn wrong_words() {
    let (_dir, mut library) = empty();
    assert_eq!(fields(library.add_word(word(" ", ""))), ["word"]);
    assert_eq!(fields(library.add_word(word(&"x".repeat(101), "<b>"))), ["lang", "word"]);
    let long = NewWord { translation: Some("x".repeat(501)), sentence: Some("x".repeat(1001)), ..word("a", "") };
    assert_eq!(fields(library.add_word(long)), ["sentence", "translation"]);
    assert_eq!(status(library.add_word(NewWord { book_id: Some("nothing".into()), ..word("a", "") })), 404);
    assert_eq!(status(library.words(Some("nothing"))), 404);
    assert_eq!(status(library.edit_word("nothing", "x")), 404);
    let saved = library.add_word(word("a", "en")).unwrap();
    assert_eq!(fields(library.edit_word(&saved.id, &"x".repeat(501))), ["translation"]);
}
