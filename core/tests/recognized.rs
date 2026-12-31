// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::{book, empty, sql, status};
use maqros_core::RecognizedPage;

fn page(number: u32, word: &str) -> RecognizedPage {
    RecognizedPage { page: number, lang: "kaz".into(), lines: vec![vec![(10, 20, 300, 40, word.into())]] }
}

#[test]
fn words_of_a_scan_live_as_long_as_the_book() {
    let (dir, mut library) = empty();
    let (one, other) = (book(&mut library, "Abai"), book(&mut library, "Art"));
    library.keep_recognized(&one.id, &page(4, "сөз")).unwrap();
    library.keep_recognized(&one.id, &page(0, "old")).unwrap();
    library.keep_recognized(&one.id, &page(0, "қара")).unwrap();
    assert_eq!(library.recognized(&one.id).unwrap(), [page(0, "қара"), page(4, "сөз")]);
    assert!(library.recognized(&other.id).unwrap().is_empty());

    library.delete_book(&one.id).unwrap();
    library.forget_book(&one.id).unwrap();
    let left: u32 = sql(&dir).query_row("SELECT count(*) FROM recognized", [], |row| row.get(0)).unwrap();
    assert_eq!(left, 0);
    assert_eq!(status(library.keep_recognized(&one.id, &page(1, "late"))), 404);
}

#[test]
fn only_real_words_are_taken() {
    let (_dir, mut library) = empty();
    let book = book(&mut library, "Abai");
    let good = page(0, "сөз");
    let outside = vec![vec![(10_001, 0, 1, 1, "a".to_string())]];
    let long = vec![vec![(0, 0, 1, 1, "a".repeat(1001))]];
    for bad in [
        RecognizedPage { lines: outside, ..good.clone() },
        RecognizedPage { lines: long, ..good.clone() },
        RecognizedPage { lang: "KAZ".into(), ..good.clone() },
        RecognizedPage { page: 1_000_000, ..good.clone() },
    ] {
        assert_eq!(status(library.keep_recognized(&book.id, &bad)), 400);
    }
    let empty = RecognizedPage { lang: String::new(), lines: vec![], ..good };
    library.keep_recognized(&book.id, &empty).unwrap();
}
