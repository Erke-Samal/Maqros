// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use flate2::{Compression, write::GzEncoder};
use maqros_core::Dictionaries;
use std::fs;
use std::io::Write;
use std::path::Path;
use tempfile::TempDir;

fn gzip(data: &[u8]) -> Vec<u8> {
    let mut packed = GzEncoder::new(Vec::new(), Compression::default());
    packed.write_all(data).unwrap();
    packed.finish().unwrap()
}

/// `types` is sametypesequence, `synonyms` are (word, number of the article).
fn stardict(dir: &Path, name: &str, types: &str, articles: &[(&str, &[u8])], synonyms: &[(&str, u32)]) {
    let (mut index, mut data, mut syn) = (Vec::new(), Vec::new(), Vec::new());
    for (word, article) in articles {
        index.extend([word.as_bytes(), &[0]].concat());
        index.extend((data.len() as u32).to_be_bytes());
        index.extend((article.len() as u32).to_be_bytes());
        data.extend(*article);
    }
    for (word, number) in synonyms {
        syn.extend([word.as_bytes(), &[0], &number.to_be_bytes()].concat());
    }
    let types = if types.is_empty() { String::new() } else { format!("sametypesequence={types}\n") };
    let ifo = format!("StarDict's dict ifo file\nversion=2.4.2\nbookname={name}\n{types}");
    fs::write(dir.join(format!("{name}.ifo")), ifo).unwrap();
    fs::write(dir.join(format!("{name}.idx")), index).unwrap();
    fs::write(dir.join(format!("{name}.dict.dz")), gzip(&data)).unwrap();
    if !syn.is_empty() {
        fs::write(dir.join(format!("{name}.syn")), syn).unwrap();
    }
}

fn empty() -> (TempDir, TempDir, Dictionaries) {
    let (data, folder) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let dictionaries = Dictionaries::open(data.path()).unwrap();
    (data, folder, dictionaries)
}

fn texts(dictionaries: &Dictionaries, word: &str, lang: &str) -> Vec<String> {
    dictionaries.find(word, lang).unwrap().into_iter().map(|article| article.text).collect()
}

#[test]
fn finds_a_word_and_its_other_forms() {
    let (_data, folder, mut dictionaries) = empty();
    let articles: &[(&str, &[u8])] = &[
        ("book", b"kniga"),
        ("café", b"coffee house"),
        ("go", b"idti"),
        ("library", b"biblioteka"),
        ("Polish", b"from Poland"),
        ("polish", b"make it shine"),
        ("give up", b"stop trying"),
        ("книга", "book".as_bytes()),
        ("увидеть", "to see".as_bytes()),
        ("книжный", "of books".as_bytes()),
        ("Haus", b"house"),
        ("кітап", "a book".as_bytes()),
        ("кітапхана", "a library".as_bytes()),
    ];
    stardict(folder.path(), "Words", "m", articles, &[("went", 2)]);
    let report = dictionaries.add_folder(folder.path()).unwrap();
    assert_eq!((report.added, report.failed.len()), (vec!["Words".to_string()], 0));
    assert_eq!(dictionaries.list().unwrap()[0].words, 13);

    for (word, lang, text) in [
        ("book", "en", "kniga"),
        ("Books,", "en", "kniga"),
        ("cafe", "", "coffee house"),
        ("went", "en", "idti"),
        ("libraries", "en-GB", "biblioteka"),
        ("give up", "en", "stop trying"),
        ("книгами", "ru", "book"),
        ("увидел", "ru", "to see"),
        ("Häuser", "de", "house"),
        ("кітаптарымыздан", "kk", "a book"),
        ("кітабы", "kk", "a book"),
        ("кітапханада", "kk", "a library"),
    ] {
        assert_eq!(texts(&dictionaries, word, lang), [text], "{word}");
    }
    assert_eq!(texts(&dictionaries, "Polish", "en"), ["from Poland", "make it shine"]);
    assert_eq!(texts(&dictionaries, "polish", "en"), ["make it shine", "from Poland"]);
    for word in ["", " ", "...", "%", "zebra", &"long ".repeat(50)] {
        assert!(dictionaries.find(word, "en").unwrap().is_empty(), "{word}");
    }
}

#[test]
fn articles_become_plain_text() {
    let (_data, folder, mut dictionaries) = empty();
    let html = b"<k>sun</k><b>sun</b> &lt;noun&gt; &amp;lt; a &#1103;&#x44F;<br/><script>bad()</script><ol><li>star</li><li>light</li></ol> 1 < 2 & 3";
    stardict(folder.path(), "Html", "h", &[("sun", html)], &[]);
    // no sametypesequence: every part has its letter, a sound (W) is skipped
    let parts = [&b"tsAn\0W\0\0\0\x03abcm"[..], b"star\n\n day\0"].concat();
    stardict(folder.path(), "Parts", "", &[("sun", &parts)], &[]);
    stardict(folder.path(), "Pair", "tm", &[("sun", b"sAn\0our star")], &[]);
    dictionaries.add_folder(folder.path()).unwrap();
    let found = texts(&dictionaries, "sun", "en");
    assert_eq!(found, ["sun <noun> &lt; a яя\n• star\n• light\n 1 < 2 & 3", "[sAn]\nour star", "[sAn]\nstar\n day"]);
}

#[test]
fn reads_dictd() {
    let (_data, folder, mut dictionaries) = empty();
    let inside = folder.path().join("inside");
    fs::create_dir(&inside).unwrap();
    // the numbers are written with A-Z a-z 0-9 + /: Y = 24, BE = 68
    let name = "00-database-short\n  Small\n";
    let long = "tree /triː/\n  a big plant with a trunk, much bigger than any {flower}";
    let data = format!("{name}{long}");
    let number = |n: usize| {
        let signs = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        format!("{}{}", signs[n / 64] as char, signs[n % 64] as char)
    };
    let index =
        format!("00-database-short\tA\t{}\ntree\t{}\t{}\n", number(name.len()), number(name.len()), number(long.len()));
    fs::write(inside.join("small.index"), index).unwrap();
    fs::write(inside.join("small.dict"), data).unwrap();
    fs::write(folder.path().join("other.index"), "not a dictionary").unwrap();
    assert_eq!(dictionaries.add_folder(folder.path()).unwrap().added, ["Small"]);
    assert_eq!(texts(&dictionaries, "trees", "en"), [long.replace(['{', '}'], "")]);
}

#[test]
fn a_broken_dictionary_changes_nothing() {
    let (data, folder, mut dictionaries) = empty();
    assert_eq!(dictionaries.add_folder(folder.path()).unwrap_err().status, 400);
    stardict(folder.path(), "Good", "m", &[("one", b"1")], &[]);
    stardict(folder.path(), "Cut", "m", &[("one", b"1"), ("two", b"2")], &[]);
    fs::write(folder.path().join("Cut.dict.dz"), gzip(b"1")).unwrap();
    stardict(folder.path(), "Lost", "m", &[("one", b"1")], &[]);
    fs::remove_file(folder.path().join("Lost.idx")).unwrap();
    stardict(folder.path(), "Unpacked", "m", &[("one", b"1")], &[]);
    fs::write(folder.path().join("Unpacked.dict.dz"), b"no gzip").unwrap();
    let report = dictionaries.add_folder(folder.path()).unwrap();
    assert_eq!(report.added, ["Good"]);
    let failed: Vec<&str> = report.failed.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(failed, ["Cut.ifo", "Lost.ifo", "Unpacked.ifo"]);
    assert_eq!(texts(&dictionaries, "one", "en"), ["1"]);

    // the second import replaces the first
    stardict(folder.path(), "Good", "m", &[("one", b"new")], &[]);
    dictionaries.add_folder(folder.path()).unwrap();
    assert_eq!(texts(&dictionaries, "one", "en"), ["new"]);
    drop(dictionaries);

    let mut dictionaries = Dictionaries::open(data.path()).unwrap();
    let list = dictionaries.list().unwrap();
    assert_eq!(list.len(), 1);
    dictionaries.delete(list[0].id).unwrap();
    assert!(dictionaries.list().unwrap().is_empty() && texts(&dictionaries, "one", "en").is_empty());
}

#[test]
fn a_damaged_file_does_not_stop_the_program() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("dictionaries.db"), "this is not a database at all, but it is long enough").unwrap();
    assert!(maqros_core::Dictionaries::open(dir.path()).unwrap().list().unwrap().is_empty());
    assert_eq!(std::fs::read_dir(dir.path().join("damaged")).unwrap().count(), 1);
}
