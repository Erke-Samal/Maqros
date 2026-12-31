// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::*;
use maqros_core::{Library, NewNote};

fn date(db: &rusqlite::Connection, change: &str) -> String {
    db.query_row("SELECT date('now', ?1)", [change], |row| row.get(0)).unwrap()
}

fn answer(db: &rusqlite::Connection, word: &str, day: &str, rating: u8) {
    db.execute(
        "INSERT INTO reviews VALUES (lower(hex(randomblob(16))), ?1, date('now', ?2), ?3, unixepoch('now', ?2) * 1000)",
        rusqlite::params![word, day, rating],
    )
    .unwrap();
}

fn names(library: &Library, today: &str) -> Vec<String> {
    library.words_to_review(today).unwrap().into_iter().map(|card| card.word.word).collect()
}

#[test]
fn a_new_word_goes_away_after_good_answers() {
    let (dir, mut library) = empty();
    let today = date(&sql(&dir), "+0 days");
    let id = library.add_word(word("rabbit", "en")).unwrap().id;
    let cards = library.words_to_review(&today).unwrap();
    assert!(cards.len() == 1 && cards[0].is_new);
    assert_eq!(cards[0].days[..3], [0, 0, 0]);
    assert!(cards[0].days[3] > 3, "{:?}", cards[0].days);

    let again = library.review_word(&id, &today, 3).unwrap().expect("once more today");
    assert!(!again.is_new && again.days[0] == 0 && again.days[2] > 0, "{again:?}");
    assert_eq!(names(&library, &today), ["rabbit"]);
    assert_eq!(library.review_word(&id, &today, 3).unwrap(), None);
    assert!(names(&library, &today).is_empty());
}

#[test]
fn the_days_become_longer() {
    let (dir, mut library) = empty();
    let db = sql(&dir);
    let today = date(&db, "+0 days");
    let [known, forgotten, early] =
        ["known", "forgotten", "early"].map(|text| library.add_word(word(text, "en")).unwrap().id);
    for id in [&known, &forgotten, &early] {
        answer(&db, id, "-40 days", 3);
        answer(&db, id, "-40 days", 3);
    }
    answer(&db, &known, "-30 days", 3);
    answer(&db, &forgotten, "-30 days", 1);
    answer(&db, &early, "-1 days", 4);

    let cards = library.words_to_review(&today).unwrap();
    assert_eq!(cards.iter().map(|card| card.word.word.as_str()).collect::<Vec<_>>(), ["forgotten", "known"]);
    let good = cards[1].days;
    assert!(good[0] <= 1 && good[1] < good[2] && good[2] < good[3] && good[2] > 30, "{good:?}");
}

#[test]
fn twenty_new_words_a_day() {
    let (dir, mut library) = empty();
    let today = date(&sql(&dir), "+0 days");
    for i in 0..25 {
        library.add_word(word(&format!("word{i:02}"), "en")).unwrap();
    }
    let cards = library.words_to_review(&today).unwrap();
    assert_eq!((cards.len(), cards[0].word.word.as_str()), (20, "word00"));
    library.review_word(&cards[0].word.id, &today, 4).unwrap();
    assert_eq!(names(&library, &today).len(), 19);
    library.delete_word(&cards[0].word.id).unwrap();
    assert_eq!(names(&library, &today).len(), 19);
}

#[test]
fn wrong_answers() {
    let (dir, mut library) = empty();
    let today = date(&sql(&dir), "+0 days");
    let id = library.add_word(word("word", "en")).unwrap().id;
    assert_eq!(fields(library.words_to_review("2020-01-01")), ["today"]);
    assert_eq!(fields(library.review_word(&id, "now", 3)), ["today"]);
    assert_eq!(fields(library.review_word(&id, &today, 5)), ["rating"]);
    assert_eq!(status(library.review_word("nobody", &today, 3)), 404);
    assert!(library.words_to_review(&today).unwrap()[0].is_new);
}

// 5000 words with 10 answers each: the page of words asks for them every time it opens
#[test]
fn many_words_are_fast() {
    let (dir, library) = empty();
    let db = sql(&dir);
    db.execute_batch(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000)
         INSERT INTO words (id, word, word_key, anki_guid, created_at, updated_at) SELECT i, i, i, i, i, i FROM n;
         WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 49999)
         INSERT INTO reviews SELECT i, i % 5000 + 1, date('now', (i / 5000 * 10 - 120) || ' days'), 3, i FROM n;",
    )
    .unwrap();
    let start = std::time::Instant::now();
    library.words_to_review(&date(&db, "+0 days")).unwrap();
    println!("{:?}", start.elapsed());
    assert!(start.elapsed().as_secs() < 5); // not a measurement, only against something very slow
}

#[test]
fn a_note_with_a_question_comes_again() {
    let (dir, mut library) = empty();
    let db = sql(&dir);
    let today = date(&db, "+0 days");
    let alice = book(&mut library, "Alice");
    let id = library.add_note(quote(&alice, "Curiouser and curiouser!", None)).unwrap().id;
    let plain = library.add_note(quote(&alice, "Off with her head", None)).unwrap().id;
    assert!(library.notes_to_review(&today).unwrap().is_empty());
    assert_eq!(status(library.review_note(&plain, &today, 3)), 404);

    let asked = library.ask_note(&id, " What did Alice cry? ").unwrap();
    assert_eq!(asked.question.as_deref(), Some("What did Alice cry?"));
    let cards = library.notes_to_review(&today).unwrap();
    assert!(cards.len() == 1 && cards[0].is_new && cards[0].note.id == id);
    assert!(library.review_note(&id, &today, 3).unwrap().is_some());
    assert_eq!(library.review_note(&id, &today, 3).unwrap(), None);
    assert!(library.notes_to_review(&today).unwrap().is_empty());
    assert!(library.words_to_review(&today).unwrap().is_empty());

    db.execute("UPDATE note_reviews SET day = date('now', '-30 days')", []).unwrap();
    assert!(!library.notes_to_review(&today).unwrap()[0].is_new);
    library.ask_note(&id, " ").unwrap();
    assert!(library.notes_to_review(&today).unwrap().is_empty(), "without a question it does not come");

    let mark = NewNote { quote: None, ..quote(&alice, "", None) };
    let mark = library.add_note(NewNote { kind: "bookmark".into(), ..mark }).unwrap().id;
    assert_eq!(fields(library.ask_note(&mark, "What?")), ["question"]);
    assert_eq!(fields(library.ask_note(&id, &"a".repeat(1001))), ["question"]);
}
