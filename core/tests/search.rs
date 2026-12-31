// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use maqros_core::{Hit, Search};
use tempfile::TempDir;

fn empty() -> (TempDir, Search) {
    let dir = tempfile::tempdir().unwrap();
    let search = Search::open(dir.path()).unwrap();
    (dir, search)
}

fn add(search: &mut Search, id: &str, lang: &str, sections: &[&str]) {
    let sections: Vec<String> = sections.iter().map(|text| text.to_string()).collect();
    search.add(id, lang, &sections).unwrap();
}

fn found(search: &Search, text: &str) -> Vec<String> {
    let mut ids: Vec<String> = search.find(text, None, 3).unwrap().into_iter().map(|book| book.book_id).collect();
    ids.sort();
    ids
}

fn words(hit: &Hit) -> Vec<&str> {
    hit.excerpt.iter().filter(|piece| piece.found).map(|piece| piece.text.as_str()).collect()
}

/// Is this word found in a book with only this text?
fn finds(lang: &str, text: &str, query: &str) -> bool {
    let (_dir, mut search) = empty();
    add(&mut search, "a", lang, &[text]);
    !found(&search, query).is_empty()
}

#[test]
fn finds_other_forms_of_a_word() {
    for (lang, text, query) in [
        ("ru", "Он увидел старые книги на полке.", "книга"),
        ("ru", "Ёлка стояла в углу", "елки"),
        ("ru", "старый за́мок на горе", "замок"),
        ("en", "She was reading in the libraries.", "library"),
        ("de", "Die alten Häuser standen leer.", "Haus"),
        ("fr", "Il va au café", "cafe"),
        ("tr", "Eski kitapları okudum. ISPARTA", "ısparta"),
        ("kk", "Кітапханадағы балалар", "кітапхана"),
        ("kk", "Мектептерімізде", "мектеп"),
        ("uk", "у великих містах", "місто"),
        ("ar", "كَتَبَ الولد", "كتب"),
    ] {
        assert!(finds(lang, text, query), "{lang}: {query} in {text}");
    }
    assert!(!finds("ru", "Он увидел стол", "книга"));
    assert!(!finds("vi", "con ma", "má"));
}

#[test]
fn signs_without_spaces_are_found_as_they_stand() {
    assert!(finds("zh", "我在图书馆看书。", "图书馆"));
    assert!(!finds("zh", "书馆图在这里", "图书馆"));
    assert!(finds("ja", "図書館で本を読みました", "読み"));
    assert!(finds("ko", "도서관에서 책을 읽었다", "도서관"));
    assert!(finds("ja", "ファイルシステムの設計", "システム"));
    assert!(finds("th", "ผมอ่านหนังสือในห้องสมุด", "หนังสือ"));
}

#[test]
fn one_sign_in_different_writing_is_one_sign() {
    for (lang, text, query) in [
        ("zh", "他喜歡天文學。", "天文学"),
        ("zh", "他喜欢天文学。", "天文學"),
        ("ja", "帝國圖書館にて", "図書館"),
        ("ja", "ｶﾞｲﾄﾞﾌﾞｯｸを買う", "ガイドブック"),
        ("ja", "ＮＨＫのニュース", "nhk"),
    ] {
        assert!(finds(lang, text, query), "{lang}: {query} in {text}");
    }
    assert!(!finds("zh", "他喜歡文學。", "天文学"));
}

#[test]
fn a_word_divided_at_the_end_of_a_line_is_one_word() {
    assert!(finds("ru", "это боль- шая библио- тека", "библиотека"));
    assert!(finds("en", "a soft\u{AD}ware book", "software"));
    assert!(finds("en", "well-known author", "known"));
}

#[test]
fn all_words_are_near_and_quotes_keep_the_order() {
    let (_dir, mut search) = empty();
    let far = "слово ".repeat(400);
    add(&mut search, "near", "ru", &["Мир и война, а потом снова война и мир."]);
    add(&mut search, "far", "ru", &[&format!("Война началась. {far} Настал мир.")]);
    assert_eq!(found(&search, "война мир"), ["near"]);
    assert_eq!(found(&search, "\"снова война\""), ["near"]);
    assert!(found(&search, "\"война снова\"").is_empty());
    assert!(found(&search, "«война снова»").is_empty());
}

#[test]
fn every_language_has_its_own_stem() {
    let (_dir, mut search) = empty();
    add(&mut search, "en", "en-GB", &["Two hands"]);
    add(&mut search, "de", "de", &["Zwei Hände"]);
    add(&mut search, "unknown", "", &["Hand"]);
    assert_eq!(found(&search, "hand"), ["de", "en", "unknown"]);
}

#[test]
fn the_place_is_counted_like_in_javascript() {
    let (_dir, mut search) = empty();
    let text = format!("😀 Глава\n{}\nВ конце были книги.", "Длинный абзац. ".repeat(100));
    add(&mut search, "a", "ru", &["Пусто", &text]);
    let books = search.find("книга", None, 3).unwrap();
    let hit = &books[0].hits[0];
    assert_eq!(hit.section, 1);
    let units: Vec<u16> = text.encode_utf16().collect();
    let marked = |&(from, to): &(usize, usize)| String::from_utf16(&units[from..to]).unwrap();
    assert_eq!(hit.marks.iter().map(marked).collect::<Vec<_>>(), ["книги"]);
    assert_eq!(words(hit), ["книги"]);
}

#[test]
fn an_excerpt_is_short_and_has_whole_words() {
    let (_dir, mut search) = empty();
    add(&mut search, "a", "en", &[&format!("{} needle {}", "before ".repeat(50), "after ".repeat(50))]);
    let hit = &search.find("needles", None, 3).unwrap()[0].hits[0];
    let text: String = hit.excerpt.iter().map(|piece| piece.text.as_str()).collect();
    assert!(text.len() < 230, "{text}");
    assert!(text.split_whitespace().all(|word| ["before", "needle", "after"].contains(&word)), "{text}");
}

#[test]
fn shows_only_the_best_places_but_counts_all() {
    let (_dir, mut search) = empty();
    let pages = ["a cat here"; 10];
    add(&mut search, "a", "en", &pages);
    add(&mut search, "b", "en", &pages);
    let books = search.find("cats", None, 3).unwrap();
    assert_eq!(books.iter().map(|book| (book.count, book.hits.len())).collect::<Vec<_>>(), [(10, 3), (10, 3)]);
    let books = search.find("cats", Some("b"), 100).unwrap();
    assert_eq!(books.len(), 1);
    assert_eq!(books[0].hits.len(), 10);
}

#[test]
fn an_unfinished_word_is_found_when_there_is_nothing_better() {
    let (_dir, mut search) = empty();
    add(&mut search, "long", "en", &["The big encyclopedia"]);
    let hit = &search.find("big encyc", None, 3).unwrap()[0].hits[0];
    assert_eq!(words(hit), ["big", "encyclopedia"]);
    add(&mut search, "short", "en", &["big encyc"]);
    assert_eq!(found(&search, "big encyc"), ["short"]);
}

#[test]
fn a_word_with_a_slip_is_found_when_there_is_nothing_better() {
    let (_dir, mut search) = empty();
    add(&mut search, "ru", "ru", &["Преступление совершено, а старуха убита."]);
    add(&mut search, "en", "en", &["The white rabbit ran away."]);
    for (query, id) in [
        ("приступление", "ru"),
        ("старуха преступлнеие", "ru"),
        ("ghtcnegktybt", "ru"),
        ("rabit", "en"),
        ("white rabibt", "en"),
        ("кфииш", "en"), // rabbi, not finished
    ] {
        assert_eq!(found(&search, query), [id], "{query}");
    }
    let hit = &search.find("wite rabit", None, 3).unwrap()[0].hits[0];
    assert_eq!(words(hit), ["white", "rabbit"]);
    assert!(found(&search, "крокодил").is_empty());
    assert!(found(&search, "rat").is_empty()); // a short word is what it is
    add(&mut search, "slip", "en", &["one rabit"]);
    assert_eq!(found(&search, "rabit"), ["slip"]);
}

#[test]
fn strange_queries_are_not_an_error() {
    let (_dir, mut search) = empty();
    add(&mut search, "a", "en", &["AND OR NOT NEAR stems: a* (b) don't 3.14"]);
    for query in [
        "",
        " ",
        "\"",
        "\"\"\"",
        "*",
        "(",
        "NOT",
        "a AND",
        "stems:",
        "NEAR(a b)",
        "don't",
        "don’t",
        "3.14",
        "א\"ב",
        "-",
        "\0",
    ] {
        search.find(query, None, 3).unwrap_or_else(|error| panic!("{query:?}: {error}"));
    }
    assert_eq!(found(&search, "don’t"), ["a"]);
    assert!(search.find(&"a".repeat(301), None, 3).is_err());
}

#[test]
fn remembers_what_is_indexed_and_forgets_deleted_books() {
    let (dir, mut search) = empty();
    add(&mut search, "a", "en", &["first cat"]);
    add(&mut search, "b", "en", &[]); // only pictures
    add(&mut search, "gone", "en", &["old cat"]);
    drop(search);
    let mut search = Search::open(dir.path()).unwrap();
    let books = ["a", "b", "c"].map(String::from);
    assert_eq!(search.missing(&books).unwrap(), ["c"]);
    assert_eq!(found(&search, "cat"), ["a"]);
    add(&mut search, "a", "en", &["first dog"]); // again, instead of the old one
    assert!(found(&search, "cat").is_empty());
    search.remove("a").unwrap();
    assert!(found(&search, "dog").is_empty());
}

#[test]
fn a_broken_index_is_made_again() {
    let (dir, search) = empty();
    drop(search);
    for name in ["search.db", "search.db-wal"] {
        std::fs::write(dir.path().join(name), "not a database".repeat(1000)).unwrap();
    }
    let mut search = Search::open(dir.path()).unwrap();
    assert_eq!(search.missing(&["a".into()]).unwrap(), ["a"]);
}
