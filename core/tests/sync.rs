// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::{audiobook, note, quote, sql, status, word};
use maqros_core::{Book, Details, Draft, Library, NewBook, NewNote, Note, Stroke, Word};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};
use tempfile::TempDir;

/// Two devices, each with its own copy of the folder, and `carry` is the cloud between them.
struct Device {
    dir: TempDir,
    folder: TempDir,
    library: Library,
}

fn device() -> Device {
    let (dir, mut library) = common::empty();
    let folder = tempfile::tempdir().unwrap();
    library.set_books_folder(Some(folder.path())).unwrap();
    library.set_sync(true).unwrap();
    Device { dir, folder, library }
}

fn files(dir: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for entry in fs::read_dir(dir).unwrap().map(Result::unwrap) {
        if entry.path().is_dir() { files.extend(self::files(&entry.path())) } else { files.push(entry.path()) }
    }
    files
}

fn copy_file(from: &Path, to: &Path) {
    fs::create_dir_all(to.parent().unwrap()).unwrap();
    fs::copy(from, to).unwrap();
    // Syncthing keeps the time of the file
    let time = fs::metadata(from).unwrap().modified().unwrap();
    File::options().write(true).open(to).unwrap().set_modified(time).unwrap();
}

/// What the device wrote about itself, without the books.
fn carry_notes(from: &Device, to: &Device) {
    let id = fs::read_to_string(from.dir.path().join("device-id")).unwrap();
    for file in files(&from.folder.path().join("maqros-sync")) {
        let name = file.file_name().unwrap().to_str().unwrap();
        if name.starts_with(&id) || name.ends_with(".jpg") {
            copy_file(&file, &to.folder.path().join(file.strip_prefix(from.folder.path()).unwrap()));
        }
    }
}

fn carry(from: &Device, to: &Device) {
    carry_notes(from, to);
    for file in files(from.folder.path()) {
        let name = file.strip_prefix(from.folder.path()).unwrap();
        let ours = name.starts_with("maqros-sync") && !name.starts_with("maqros-sync/audio");
        if !ours && !name.starts_with(".deleted") {
            copy_file(&file, &to.folder.path().join(name));
        }
    }
}

/// Until both know everything.
fn meet(a: &mut Device, b: &mut Device) {
    for _ in 0..2 {
        a.library.sync().unwrap();
        carry(a, b);
        b.library.sync().unwrap();
        carry(b, a);
    }
    a.library.sync().unwrap();
    assert_eq!(everything(a), everything(b), "both devices know the same");
}

/// All rows, without what every device has for itself.
fn everything(device: &Device) -> Vec<String> {
    let db = sql(&device.dir);
    let mut all = Vec::new();
    for table in ["books", "words", "notes", "reading_state", "reading_days", "reviews", "ink"] {
        let mut names = db.prepare(&format!("SELECT name FROM pragma_table_info('{table}')")).unwrap();
        let names: Vec<String> = names.query_map([], |row| row.get(0)).unwrap().map(Result::unwrap).collect();
        let own = ["file", "size_bytes", "trashed_at", "trash_file"];
        let names: Vec<_> = names.into_iter().filter(|name| !own.contains(&&**name)).collect();
        // what waits in the trash is not sent
        let only = match table {
            "reading_state" => "WHERE book_id IN (SELECT id FROM books WHERE deleted_at IS NULL)",
            _ => "",
        };
        let mut rows =
            db.prepare(&format!("SELECT json_array({}) FROM {table} {only} ORDER BY 1", names.join(","))).unwrap();
        all.extend(
            rows.query_map([], |row| row.get::<_, String>(0)).unwrap().map(|row| format!("{table} {}", row.unwrap())),
        );
    }
    all
}

fn book(device: &mut Device, title: &str) -> Book {
    common::book(&mut device.library, title)
}

fn notes(device: &Device) -> Vec<Note> {
    device.library.notes(None).unwrap()
}

fn words(device: &Device) -> Vec<Word> {
    device.library.words(None).unwrap()
}

fn today(device: &Device) -> String {
    sql(&device.dir).query_row("SELECT date('now')", [], |row| row.get(0)).unwrap()
}

fn text(device: &Device, id: &str) -> String {
    String::from_utf8(device.library.read_part(id, 0, u64::MAX).unwrap()).unwrap()
}

/// New files are found only when they are a few seconds old.
fn make_old(device: &Device) {
    for file in files(device.folder.path()) {
        let time = SystemTime::now() - Duration::from_secs(60);
        File::options().write(true).open(file).unwrap().set_modified(time).unwrap();
    }
}

#[test]
fn everything_comes_to_the_other_device() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Абай жолы");
    a.library.edit_book(&abai.id, "Путь Абая", Some("Мұхтар Әуезов")).unwrap();
    a.library.set_favorite(&abai.id, true).unwrap();
    a.library.set_finished(&abai.id, true).unwrap();
    a.library.set_cover(&abai.id, b"\xff\xd8cover\xff\xd9").unwrap();
    a.library.save_progress(&abai.id, "epubcfi(/6/8)", 0.0).unwrap();
    a.library.add_note(quote(&abai, "Қыс \"туралы\"\nекі жол", Some("мысль"))).unwrap();
    let day = today(&a);
    a.library.add_time(&abai.id, &day, 30).unwrap();
    let saved = a.library.add_word(word("қалам", "kk")).unwrap();
    a.library.review_word(&saved.id, &day, 4).unwrap();
    let thought = a.library.add_note(NewNote { text: Some("ой".into()), ..note("thought") }).unwrap();
    let asked = a.library.notes(Some(&abai.id)).unwrap()[0].id.clone();
    a.library.ask_note(&asked, "Не туралы?").unwrap();
    a.library.link_notes(&asked, &thought.id, true).unwrap();
    a.library.review_note(&asked, &day, 4).unwrap();

    assert!(!a.library.sync().unwrap(), "nothing new for this device");
    carry(&a, &b);
    assert!(b.library.sync().unwrap());
    let here = b.library.book(&abai.id).unwrap();
    assert_eq!((here.title.as_str(), here.favorite, here.has_cover), ("Путь Абая", true, true));
    assert!(here.finished);
    assert_eq!(here.position.as_deref(), Some("epubcfi(/6/8)"));
    assert_eq!(text(&b, &abai.id), "%PDF-Абай жолы");
    assert_eq!(b.library.cover(&abai.id).unwrap(), b"\xff\xd8cover\xff\xd9");
    let there = b.library.notes(Some(&abai.id)).unwrap().remove(0);
    assert_eq!(there.quote.as_deref(), Some("Қыс \"туралы\"\nекі жол"));
    assert_eq!((there.question.as_deref(), there.links[0].id.as_str()), (Some("Не туралы?"), thought.id.as_str()));
    assert!(b.library.notes_to_review(&day).unwrap().is_empty(), "the note was answered on the other device");
    assert_eq!(b.library.stats(&day).unwrap().today_seconds, 30);
    assert!(b.library.words_to_review(&day).unwrap().is_empty(), "the word was answered on the other device");
    make_old(&b);
    assert!(b.library.new_files().unwrap().is_empty(), "the file is known already");
    meet(&mut a, &mut b);
    let info = b.library.sync_now().unwrap();
    assert!(info.on && info.devices == 1 && info.last.is_some() && info.error.is_none(), "{info:?}");
}

#[test]
fn a_finished_book_can_be_unfinished_on_the_other_device() {
    let (mut a, mut b) = (device(), device());
    let dune = book(&mut a, "Dune");
    a.library.set_finished(&dune.id, true).unwrap();
    meet(&mut a, &mut b);
    b.library.set_finished(&dune.id, false).unwrap();
    meet(&mut a, &mut b);
    assert!(!a.library.book(&dune.id).unwrap().finished);
}

#[test]
fn an_older_program_does_not_empty_the_shelves() {
    let (mut a, mut b) = (device(), device());
    let dune = book(&mut a, "Dune");
    a.library.arrange_book(&dune.id, Some("Dune"), Some(1.0), &["Best".into()]).unwrap();
    let own = Details { language: Some("en".into()), year: Some(1965), ..Details::default() };
    a.library.describe_book(&dune.id, &own).unwrap();
    a.library.set_finished(&dune.id, true).unwrap();
    meet(&mut a, &mut b);
    assert_eq!(b.library.book(&dune.id).unwrap().shelves, ["Best"]);

    // the other device gives a new title, but knows nothing about shelves
    b.library.edit_book(&dune.id, "Дюна", None).unwrap();
    b.library.sync().unwrap();
    let id = fs::read_to_string(b.dir.path().join("device-id")).unwrap();
    let file = Path::new("maqros-sync").join(format!("{id}.books.jsonl"));
    let rows = fs::read_to_string(b.folder.path().join(&file)).unwrap();
    let rows = rows.lines().map(|line| {
        let mut row: serde_json::Value = serde_json::from_str(line).unwrap();
        for name in ["series", "series_number", "shelves", "language", "year", "genres", "finished_at"] {
            row.as_object_mut().unwrap().remove(name);
        }
        format!("{row}\n")
    });
    fs::write(a.folder.path().join(&file), rows.collect::<String>()).unwrap();
    assert!(a.library.sync().unwrap());
    let here = a.library.book(&dune.id).unwrap();
    assert_eq!((here.title.as_str(), here.series.as_deref(), here.series_number), ("Дюна", Some("Dune"), Some(1.0)));
    assert_eq!(here.shelves, ["Best"]);
    assert_eq!((here.language.as_deref(), here.year), (Some("en"), Some(1965)));
    assert!(here.finished);
}

#[test]
fn an_older_program_does_not_lose_the_page_of_a_note() {
    let (mut a, mut b) = (device(), device());
    let dune = book(&mut a, "Dune");
    let note = a.library.add_note(NewNote { page: Some("xii".into()), ..quote(&dune, "spice", None) }).unwrap();
    meet(&mut a, &mut b);
    assert_eq!(b.library.notes(None).unwrap()[0].page.as_deref(), Some("xii"));

    b.library.edit_note(&note.id, Some("why?"), None).unwrap();
    b.library.sync().unwrap();
    let id = fs::read_to_string(b.dir.path().join("device-id")).unwrap();
    let file = Path::new("maqros-sync").join(format!("{id}.notes.jsonl"));
    let rows = fs::read_to_string(b.folder.path().join(&file)).unwrap();
    assert!(rows.contains(r#""paper_page":"xii""#));
    let rows = rows.lines().map(|line| {
        let mut row: serde_json::Value = serde_json::from_str(line).unwrap();
        row.as_object_mut().unwrap().remove("paper_page");
        format!("{row}\n")
    });
    fs::write(a.folder.path().join(&file), rows.collect::<String>()).unwrap();
    assert!(a.library.sync().unwrap());
    let here = &a.library.notes(None).unwrap()[0];
    assert_eq!((here.text.as_deref(), here.page.as_deref()), (Some("why?"), Some("xii")));
}

#[test]
fn a_quiet_folder_stays_quiet() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    a.library.add_note(quote(&abai, "one", None)).unwrap();
    meet(&mut a, &mut b);
    let times = |device: &Device| -> Vec<_> {
        files(device.folder.path()).iter().map(|file| fs::metadata(file).unwrap().modified().unwrap()).collect()
    };
    let before = (times(&a), times(&b));
    for device in [&mut a, &mut b] {
        assert!(!device.library.sync().unwrap());
        device.library = Library::open(device.dir.path()).unwrap();
        assert!(!device.library.sync().unwrap(), "also after a start");
    }
    assert_eq!(before, (times(&a), times(&b)), "nothing is written again");
}

#[test]
fn the_newer_change_wins_also_with_a_wrong_clock() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    let one = a.library.add_note(quote(&abai, "one", Some("first"))).unwrap();
    a.library.save_progress(&abai.id, "a", 0.1).unwrap();
    // the clock of the first device is a day ahead
    let day = 24 * 60 * 60 * 1000;
    sql(&a.dir).execute_batch(&format!("UPDATE notes SET updated_at = updated_at + {day}; UPDATE books SET updated_at = updated_at + {day}; UPDATE reading_state SET updated_at = updated_at + {day}")).unwrap();
    a.library.set_sync(true).unwrap();
    meet(&mut a, &mut b);

    b.library.edit_note(&one.id, Some("second"), None).unwrap();
    b.library.edit_book(&abai.id, "New title", None).unwrap();
    b.library.save_progress(&abai.id, "b", 0.2).unwrap();
    meet(&mut a, &mut b);
    assert_eq!(notes(&a)[0].text.as_deref(), Some("second"));
    let here = a.library.book(&abai.id).unwrap();
    assert_eq!((here.title.as_str(), here.position.as_deref()), ("New title", Some("b")));
    b.library.delete_note(&one.id).unwrap();
    meet(&mut a, &mut b);
    assert!(notes(&a).is_empty());
}

#[test]
fn changes_on_both_sides_without_a_connection() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    let one = a.library.add_note(quote(&abai, "one", None)).unwrap();
    meet(&mut a, &mut b);
    let day = today(&a);
    for (device, name) in [(&mut a, "from a"), (&mut b, "from b")] {
        device.library.add_note(quote(&abai, name, None)).unwrap();
        device.library.edit_note(&one.id, Some(name), None).unwrap();
        device.library.add_time(&abai.id, &day, 60).unwrap();
    }
    // even when it happened in the same millisecond
    for device in [&a, &b] {
        sql(&device.dir).execute("UPDATE notes SET updated_at = 5 WHERE id = ?1", [&one.id]).unwrap();
    }
    sql(&a.dir).execute("UPDATE notes SET updated_at = 5", []).unwrap();
    meet(&mut a, &mut b);
    assert_eq!(notes(&a).len(), 3);
    assert_eq!(a.library.stats(&day).unwrap().today_seconds, 120);
}

#[test]
fn a_deleted_book_goes_everywhere_but_its_file_is_kept() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    let other = book(&mut a, "Other");
    a.library.set_cover(&abai.id, b"\xff\xd8cover\xff\xd9").unwrap();
    meet(&mut a, &mut b);
    b.library.add_note(quote(&abai, "not sent yet", None)).unwrap();
    b.library.save_progress(&abai.id, "b", 0.5).unwrap();
    a.library.delete_book(&abai.id).unwrap();
    a.library.sync().unwrap();
    carry(&a, &b);
    b.library.sync().unwrap();
    assert_eq!(b.library.books().unwrap().len(), 1);
    assert!(notes(&b).is_empty());
    assert_eq!(fs::read(b.folder.path().join(".deleted/Abai.pdf")).unwrap(), b"%PDF-Abai");
    assert!(!b.folder.path().join("Abai.pdf").exists());
    make_old(&b);
    assert!(b.library.new_files().unwrap().is_empty());
    meet(&mut a, &mut b);
    assert!(!a.folder.path().join(format!("maqros-sync/covers/{}.jpg", abai.id)).exists());

    book(&mut b, "Abai");
    meet(&mut a, &mut b);
    assert_eq!(a.library.books().unwrap().len(), 2, "it can come back");
    assert_eq!(text(&a, &abai.id), "%PDF-Abai");
    assert_eq!(text(&a, &other.id), "%PDF-Other");
}

#[test]
fn the_same_word_on_two_devices_is_one_word() {
    let (mut a, mut b) = (device(), device());
    let day = today(&a);
    let first = a.library.add_word(word("Pen", "en")).unwrap();
    std::thread::sleep(Duration::from_millis(5));
    let second = b.library.add_word(word("pen", "en")).unwrap();
    b.library.edit_word(&second.id, "ручка").unwrap();
    b.library.review_word(&second.id, &day, 4).unwrap();
    meet(&mut a, &mut b);
    for device in [&a, &b] {
        let words = words(device);
        assert_eq!(words.len(), 1);
        assert_eq!((&words[0].id, words[0].translation.as_deref()), (&first.id, Some("ручка")));
        assert!(device.library.words_to_review(&day).unwrap().is_empty(), "the answer is not lost");
    }
}

#[test]
fn the_file_can_come_before_the_title() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    a.library.edit_book(&abai.id, "My title", None).unwrap();
    a.library.sync().unwrap();
    copy_file(&a.folder.path().join("Abai.pdf"), &b.folder.path().join("Abai.pdf"));
    make_old(&b);
    assert_eq!(b.library.new_files().unwrap().len(), 1);
    b.library.add_file("Abai.pdf", "Title from the file", None).unwrap();
    b.library.set_cover(&abai.id, b"\xff\xd8cover\xff\xd9").unwrap();
    meet(&mut a, &mut b);
    assert_eq!(b.library.book(&abai.id).unwrap().title, "My title");

    // and the other way: the book is known, the file comes later
    let later = book(&mut a, "Later");
    a.library.sync().unwrap();
    carry_notes(&a, &b);
    b.library.sync().unwrap();
    assert_eq!(status(b.library.read_part(&later.id, 0, 5)), 410);
    carry(&a, &b);
    assert_eq!(text(&b, &later.id), "%PDF-Later");
}

#[test]
fn two_books_with_one_name() {
    let (mut a, mut b) = (device(), device());
    let add = |device: &mut Device, data: &[u8]| {
        let new = NewBook { file_name: "x.pdf".into(), title: "Same".into(), author: None };
        device.library.add_book(new, data).unwrap()
    };
    let (first, second) = (add(&mut a, b"%PDF-1"), add(&mut b, b"%PDF-second"));
    a.library.sync().unwrap();
    b.library.sync().unwrap();
    carry_notes(&a, &b);
    carry_notes(&b, &a);
    // the cloud keeps the first file and gives the second one another name, on both devices
    for device in [&a, &b] {
        fs::write(device.folder.path().join("Same.pdf"), b"%PDF-1").unwrap();
        fs::write(device.folder.path().join("Same.conflict.pdf"), b"%PDF-second").unwrap();
        make_old(device);
    }
    for device in [&mut a, &mut b] {
        device.library.sync().unwrap();
        for file in device.library.new_files().unwrap() {
            assert!(!device.library.is_new(&file.name).unwrap(), "{file:?} is in the library");
        }
        assert!(device.library.new_files().unwrap().is_empty());
        assert_eq!(text(device, &first.id), "%PDF-1");
        assert_eq!(text(device, &second.id), "%PDF-second");
    }
}

#[test]
fn a_file_that_is_not_complete_waits() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    a.library.add_note(quote(&abai, "one", None)).unwrap();
    a.library.sync().unwrap();
    carry(&a, &b);
    let id = fs::read_to_string(a.dir.path().join("device-id")).unwrap();
    let sync = b.folder.path().join("maqros-sync");
    let books = sync.join(format!("{id}.books.jsonl"));
    let whole = fs::read(&books).unwrap();
    fs::write(&books, &whole[..whole.len() - 20]).unwrap();
    assert!(!b.library.sync().unwrap());
    assert!(notes(&b).is_empty(), "a note without its book waits too");
    fs::write(&books, &whole).unwrap();
    assert!(b.library.sync().unwrap());
    assert_eq!(notes(&b).len(), 1);
}

#[test]
fn a_bad_file_does_no_harm() {
    let mut a = device();
    let abai = book(&mut a, "Abai");
    a.library.add_note(NewNote { text: Some("mine".into()), ..note("thought") }).unwrap();
    a.library.sync().unwrap();
    let sync = a.folder.path().join("maqros-sync");
    let id = "7b0c1a52-6d43-4b39-9b0e-0d8f0f1f2a11";
    let row = |id: &str, sha: &str, file: &str| {
        format!(
            r#"{{"id":"{id}","sha256":"{sha}","file_name":"x","title":"Bad","author":null,"format":"pdf","favorite":0,"anki_deck":null,"created_at":1,"updated_at":9,"deleted_at":null,"size_bytes":3,"file":"{file}"}}"#
        )
    };
    let sha = "a".repeat(64);
    // a wrong id, a path outside, a time after which nothing could be newer, a wrong kind
    let real: String = sql(&a.dir).query_row("SELECT sha256 FROM books", [], |row| row.get(0)).unwrap();
    let books = [
        "{\"maqros\":1}".to_owned(),
        row("../../x", &sha, "a.pdf"),
        row(id, &sha, "a.pdf"),
        row(&abai.id, &real, "../../a.pdf").replace("\"updated_at\":9", "\"updated_at\":9223372036854775807"),
        "{}".to_owned(),
    ];
    fs::write(sync.join(format!("{id}.books.jsonl")), books.join("\n")).unwrap();
    let notes = r#"{"id":"n1","book_id":null,"kind":"virus","text":"x","color":"yellow","anki_guid":"g","created_at":1,"updated_at":1}
{"id":"n2","book_id":null,"kind":"thought","text":"good","color":"yellow","anki_guid":"g","created_at":1,"updated_at":1}"#;
    fs::write(sync.join(format!("{id}.notes.jsonl")), format!("{{\"maqros\":1}}\n{notes}\n")).unwrap();
    fs::write(sync.join(format!("{id}.words.jsonl")), b"\xff\xfe\x00").unwrap();
    a.library.sync().unwrap();
    let texts: Vec<_> = self::notes(&a).into_iter().filter_map(|note| note.text).collect();
    assert_eq!(texts, ["mine", "good"]);
    assert_eq!(a.library.books().unwrap().len(), 1);
    assert_eq!(a.library.book(&abai.id).unwrap().title, "Abai");

    fs::write(sync.join(format!("{id}.words.jsonl")), "{\"maqros\":2}\n").unwrap();
    assert_eq!(status(a.library.sync()), 409, "a newer program");
    assert!(a.library.sync_now().unwrap().error.unwrap().contains("newer Maqros"));
}

#[test]
fn off_means_off() {
    let (_dir, mut library) = common::empty();
    assert_eq!(status(library.set_sync(true)), 400, "first a folder");
    let mut a = device();
    a.library.set_sync(false).unwrap();
    book(&mut a, "Abai");
    assert!(!a.library.sync().unwrap());
    assert!(!a.folder.path().join("maqros-sync").exists());
    a.library.set_sync(true).unwrap();
    a.library.set_books_folder(None).unwrap();
    assert!(!a.library.sync_on().unwrap());
}

#[test]
fn a_big_library_is_fast() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    a.library.sync().unwrap();
    sql(&a.dir)
        .execute_batch(&format!(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 10000)
             INSERT INTO notes (id, book_id, kind, position, quote, color, anki_guid, created_at, updated_at)
             SELECT 'n' || i, '{}', 'highlight', 'epubcfi(/6/4)', printf('%.*c', 300, 'q'), 'blue', i, i, i FROM n;
             WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000)
             INSERT INTO words (id, word, word_key, lang, anki_guid, created_at, updated_at)
             SELECT 'w' || i, 'word' || i, 'word' || i, 'en', i, i, i FROM n;
             WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 50000)
             INSERT INTO reviews (id, word_id, day, rating, reviewed_at)
             SELECT 'r' || i, 'w' || (1 + i % 5000), '2026-12-27', 3, i FROM n;",
            abai.id
        ))
        .unwrap();
    a.library.set_sync(true).unwrap();
    let time = Instant::now();
    a.library.sync().unwrap();
    println!("write everything: {:?}", time.elapsed());
    carry(&a, &b);
    let time = Instant::now();
    b.library.sync().unwrap();
    println!("read everything: {:?}", time.elapsed());
    assert!(time.elapsed() < Duration::from_secs(20));
    a.library.save_progress(&abai.id, "x", 0.5).unwrap();
    let time = Instant::now();
    a.library.sync().unwrap();
    println!("one page turned: {:?}", time.elapsed());
    let time = Instant::now();
    a.library.sync().unwrap();
    println!("nothing changed: {:?}", time.elapsed());
    assert_eq!(b.library.words(None).unwrap().len(), 5000);
}

#[test]
fn a_picture_of_a_note_comes_and_goes_with_it() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Абай жолы");
    let jpeg = b"\xff\xd8formula\xff\xd9";
    let note = a.library.add_picture(quote(&abai, "", None), jpeg).unwrap();
    a.library.sync().unwrap();
    let shared = |device: &Device| device.folder.path().join(format!("maqros-sync/pictures/{}.jpg", note.id));
    let whole = fs::read(shared(&a)).unwrap();
    fs::write(shared(&a), &whole[..5]).unwrap(); // a cloud did not bring all of it yet
    carry(&a, &b);
    b.library.sync().unwrap();
    assert!(b.library.notes(None).unwrap()[0].has_picture);
    assert_eq!(status(b.library.picture(&note.id)), 404);

    fs::write(shared(&b), &whole).unwrap();
    assert!(b.library.sync().unwrap());
    assert_eq!(b.library.picture(&note.id).unwrap(), jpeg);
    b.library.delete_note(&note.id).unwrap();
    b.library.sync().unwrap();
    assert!(!shared(&b).exists());
    carry(&b, &a);
    a.library.sync().unwrap();
    assert!(!a.dir.path().join(format!("pictures/{}.jpg", note.id)).exists());
}

const PASSWORD: &str = "seven black cats";

/// Everything in `maqros-sync`, as a cloud sees it.
fn cloud_sees(device: &Device, word: &[u8]) -> bool {
    let files = files(&device.folder.path().join("maqros-sync"));
    assert!(!files.is_empty());
    files.iter().any(|file| fs::read(file).unwrap().windows(word.len()).any(|part| part == word))
}

#[test]
fn under_a_password_a_cloud_reads_nothing() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Абай жолы");
    let jpeg = b"\xff\xd8formula\xff\xd9";
    a.library.set_cover(&abai.id, b"\xff\xd8cover\xff\xd9").unwrap();
    let note = a.library.add_picture(quote(&abai, "", None), jpeg).unwrap();
    a.library.add_note(quote(&abai, "a secret thought", None)).unwrap();
    b.library.add_word(word("secret", "en")).unwrap();
    // both write without a password, and every folder has the files of both
    meet(&mut a, &mut b);
    meet(&mut a, &mut b);
    assert!(cloud_sees(&a, b"secret") && cloud_sees(&a, b"formula") && cloud_sees(&a, b"cover\xff"));

    assert_eq!(status(a.library.set_sync_password(Some("short"))), 400);
    a.library.set_sync_password(Some(PASSWORD)).unwrap();
    let info = a.library.sync_now().unwrap();
    assert!(info.locked && !info.ask && info.error.is_none(), "{info:?}");
    for word in [&b"secret"[..], b"formula", b"cover\xff", "Абай".as_bytes()] {
        assert!(!cloud_sees(&a, word), "also the files of the other device are gone");
    }

    // the other device does not know it: it reads nothing and writes nothing
    carry(&a, &b);
    b.library.add_note(thought("written before the password")).unwrap();
    let info = b.library.sync_now().unwrap();
    assert!(info.ask && !info.locked);
    assert!(!cloud_sees(&b, b"written before the password"));
    assert_eq!(status(b.library.set_sync_password(Some("seven white cats"))), 403);
    assert!(!cloud_sees(&b, b"written before the password"));

    b.library.set_sync_password(Some(PASSWORD)).unwrap();
    assert!(b.library.sync_now().unwrap().error.is_none());
    assert!(!cloud_sees(&b, b"secret") && !cloud_sees(&b, b"written"));
    meet(&mut a, &mut b);
    meet(&mut a, &mut b);
    assert_eq!(everything(&a), everything(&b));
    assert_eq!(notes(&a).len(), 3);
    assert_eq!(b.library.picture(&note.id).unwrap(), jpeg);

    // a new device gets all of it, the cover too
    let mut c = device();
    carry(&a, &c);
    carry_notes(&b, &c);
    assert!(c.library.sync_now().unwrap().ask);
    c.library.set_sync_password(Some(PASSWORD)).unwrap();
    assert!(c.library.sync_now().unwrap().error.is_none());
    assert_eq!(everything(&a), everything(&c));
    assert_eq!(c.library.cover(&abai.id).unwrap(), b"\xff\xd8cover\xff\xd9");
}

#[test]
fn a_password_is_changed_and_taken_away() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    a.library.add_picture(quote(&abai, "", None), b"\xff\xd8formula\xff\xd9").unwrap();
    for device in [&mut a, &mut b] {
        device.library.set_sync_password(Some(PASSWORD)).unwrap(); // both at once, without a connection
        device.library.sync().unwrap();
    }
    carry(&a, &b);
    // the same words, but each device made its own key
    assert!(b.library.sync_now().unwrap().ask);
    b.library.set_sync_password(Some(PASSWORD)).unwrap();
    assert!(b.library.sync_now().unwrap().error.is_none());
    assert_eq!(notes(&b).len(), 1);
    carry(&b, &a);
    a.library.sync_now().unwrap();
    a.library.set_sync_password(Some(PASSWORD)).unwrap();
    assert!(a.library.sync_now().unwrap().error.is_none());

    // the same password again changes nothing
    let before: Vec<_> = files(a.folder.path()).iter().map(|file| fs::read(file).unwrap()).collect();
    a.library.set_sync_password(Some(PASSWORD)).unwrap();
    a.library.sync().unwrap();
    assert_eq!(before, files(a.folder.path()).iter().map(|file| fs::read(file).unwrap()).collect::<Vec<_>>());

    a.library.set_sync_password(Some("nine green dogs")).unwrap();
    assert!(a.library.sync_now().unwrap().error.is_none());
    carry(&a, &b);
    assert!(b.library.sync_now().unwrap().ask);
    assert_eq!(status(b.library.set_sync_password(Some("two green dogs"))), 403);
    b.library.set_sync_password(Some("nine green dogs")).unwrap();
    assert!(b.library.sync_now().unwrap().error.is_none());

    b.library.set_sync_password(None).unwrap();
    let info = b.library.sync_now().unwrap();
    assert!(!info.locked && info.error.is_none(), "{info:?}");
    assert!(cloud_sees(&b, b"formula") && cloud_sees(&b, b"Abai"));
    // a device with a password does not take ordinary texts, anybody could have written them
    b.library.add_note(thought("not from a friend")).unwrap();
    b.library.sync().unwrap();
    carry(&b, &a);
    let info = a.library.sync_now().unwrap();
    assert!(info.locked && !info.ask && info.error.unwrap().contains("without the password"));
    assert_eq!(notes(&a).len(), 1);
    a.library.set_sync_password(None).unwrap();
    a.library.sync().unwrap();
    assert_eq!(notes(&a).len(), 2);
}

fn thought(text: &str) -> NewNote {
    NewNote { text: Some(text.into()), ..note("thought") }
}

#[test]
fn lines_of_a_pen_from_two_devices_come_together() {
    let (mut a, mut b) = (device(), device());
    let (physics, art) = (book(&mut a, "Physics"), book(&mut a, "Art"));
    let stroke = |number: u8| Stroke {
        id: format!("00000000-0000-4000-8000-0000000000{number:02}"),
        page: 3,
        color: "blue".into(),
        width: 30,
        points: "1 2 3 4".into(),
    };
    a.library.add_stroke(&physics.id, &stroke(1)).unwrap();
    a.library.add_stroke(&art.id, &stroke(2)).unwrap();
    meet(&mut a, &mut b);
    assert_eq!(b.library.ink(&physics.id).unwrap(), [stroke(1)]);

    // both draw on the same page, one rubs out an old line, the other deletes a book with a line on it
    a.library.add_stroke(&physics.id, &stroke(3)).unwrap();
    b.library.add_stroke(&physics.id, &stroke(4)).unwrap();
    b.library.delete_stroke(&stroke(1).id).unwrap();
    a.library.add_stroke(&art.id, &stroke(5)).unwrap();
    b.library.delete_book(&art.id).unwrap();
    meet(&mut a, &mut b);
    let ids =
        |device: &Device| device.library.ink(&physics.id).unwrap().into_iter().map(|one| one.id).collect::<Vec<_>>();
    assert_eq!(ids(&a), [stroke(3).id, stroke(4).id]);
    assert_eq!(ids(&a), ids(&b));
    assert!(a.library.ink(&art.id).unwrap().is_empty());
}

#[test]
fn a_book_comes_out_of_the_trash_everywhere() {
    let (mut a, mut b) = (device(), device());
    let abai = book(&mut a, "Abai");
    let line = Stroke {
        id: "00000000-0000-4000-8000-000000000001".into(),
        page: 3,
        color: "blue".into(),
        width: 30,
        points: "1 2 3 4".into(),
    };
    a.library.set_cover(&abai.id, b"\xff\xd8cover\xff\xd9").unwrap();
    a.library.add_note(quote(&abai, "from a", None)).unwrap();
    let old = a.library.add_note(quote(&abai, "deleted before", None)).unwrap();
    a.library.delete_note(&old.id).unwrap();
    a.library.add_stroke(&abai.id, &line).unwrap();
    meet(&mut a, &mut b);
    let formula = NewNote { quote: None, ..quote(&abai, "", None) };
    b.library.add_picture(formula, b"\xff\xd8 formula \xff\xd9").unwrap();
    b.library.save_progress(&abai.id, "place of b", 0.5).unwrap();
    meet(&mut a, &mut b);

    // deleted here, taken back there, and then the other way round
    for turn in [true, false] {
        let (one, two) = if turn { (&mut a, &mut b) } else { (&mut b, &mut a) };
        one.library.delete_book(&abai.id).unwrap();
        fs::remove_file(two.folder.path().join("Abai.pdf")).unwrap(); // the cloud moves it into .deleted there too
        fs::create_dir_all(two.folder.path().join(".deleted")).unwrap();
        fs::copy(one.folder.path().join(".deleted/Abai.pdf"), two.folder.path().join(".deleted/Abai.pdf")).unwrap();
        meet(one, two);
        assert!(one.library.books().unwrap().is_empty() && two.library.books().unwrap().is_empty());
        assert_eq!(two.library.trash().unwrap().len(), 1);

        two.library.restore_book(&abai.id).unwrap();
        meet(one, two);
        for device in [&*one, &*two] {
            let book = &device.library.books().unwrap()[0];
            assert_eq!((book.position.as_deref(), book.has_cover), (Some("place of b"), true));
            assert_eq!(text(device, &abai.id), "%PDF-Abai");
            assert_eq!(notes(device).len(), 2);
            let picture = notes(device).into_iter().find(|note| note.has_picture).unwrap();
            assert_eq!(device.library.picture(&picture.id).unwrap(), b"\xff\xd8 formula \xff\xd9");
            assert_eq!(device.library.ink(&abai.id).unwrap(), std::slice::from_ref(&line));
        }
    }

    // forever there, and then the same file again: a new book, also where the old one was still in the trash
    a.library.delete_book(&abai.id).unwrap();
    meet(&mut a, &mut b);
    a.library.forget_book(&abai.id).unwrap();
    std::thread::sleep(Duration::from_millis(5));
    book(&mut a, "Abai");
    meet(&mut a, &mut b);
    for device in [&mut a, &mut b] {
        let book = &device.library.books().unwrap()[0];
        assert!(book.position.is_none() && notes(device).is_empty());
        assert!(device.library.trash().unwrap().is_empty());
    }
}

#[test]
fn own_texts_travel_without_a_book() {
    let (mut a, mut b) = (device(), device());
    let mut draft = Draft {
        id: "0b9f6d0e-5c4f-4b0e-9d3c-1f2a3b4c5d6e".into(),
        kind: "poem".into(),
        title: "Snow".into(),
        author: String::new(),
        body: r#"{"type":"doc"}"#.into(),
        start: "Снег".into(),
        words: 1,
        book_id: None,
        updated_at: 0,
    };
    a.library.save_draft(&draft).unwrap();
    a.library.sync().unwrap();
    carry_notes(&a, &b);
    b.library.sync().unwrap();
    assert_eq!(b.library.draft(&draft.id).unwrap().body, draft.body);

    draft.title = "White snow".into();
    b.library.save_draft(&draft).unwrap();
    b.library.sync().unwrap();
    carry_notes(&b, &a);
    a.library.sync().unwrap();
    assert_eq!(a.library.drafts().unwrap()[0].title, "White snow");

    a.library.delete_draft(&draft.id).unwrap();
    a.library.sync().unwrap();
    carry_notes(&a, &b);
    b.library.sync().unwrap();
    assert!(b.library.drafts().unwrap().is_empty());
}

fn share(device: &Device) {
    for (from, to) in device.library.audio_to_share().unwrap() {
        maqros_core::share_audio(&from, &to, |_| (), || Some(())).unwrap();
    }
}

fn shared(device: &Device) -> PathBuf {
    device.folder.path().join("maqros-sync/audio")
}

fn own(device: &Device, book: &Book) -> PathBuf {
    device.dir.path().join("audio").join(&book.id)
}

fn edit_audio(from: &Device, change: impl Fn(&mut serde_json::Value)) {
    let file = files(&from.folder.path().join("maqros-sync"));
    let file = file.iter().find(|file| file.to_str().unwrap().ends_with(".audio.jsonl")).unwrap();
    let text = fs::read_to_string(file).unwrap();
    let (first, row) = text.trim_end().split_once('\n').unwrap();
    let mut row = serde_json::from_str(row).unwrap();
    change(&mut row);
    fs::write(file, format!("{first}\n{row}\n")).unwrap();
}

#[test]
fn a_recording_travels_without_its_files() {
    let (mut pc, mut phone) = (device(), device());
    let heard = audiobook(&mut pc.library, "Heard", 2);
    pc.library.set_audio_speed(&heard.id, 1.5).unwrap();
    pc.library.save_progress(&heard.id, "audio:1:2", 0.7).unwrap();
    let today = today(&pc);
    pc.library.add_listening(&heard.id, &today, 60).unwrap();
    let new = NewNote { book_id: Some(heard.id.clone()), position: Some("audio:0:1".into()), ..note("bookmark") };
    pc.library.add_note(new).unwrap();
    assert!(!pc.library.audio_sync().unwrap() && pc.library.audio_to_share().unwrap().is_empty());
    meet(&mut pc, &mut phone);

    assert!(!shared(&pc).exists());
    let book = phone.library.book(&heard.id).unwrap();
    assert_eq!((book.position.as_deref(), book.audio_seconds), (Some("audio:1:2"), heard.audio_seconds));
    let audio = phone.library.audio(&heard.id).unwrap();
    assert!(!audio.here && audio.speed == 1.5 && audio.parts.len() == 2);
    assert_eq!(status(phone.library.audio_part(&heard.id, 0)), 410);
    assert_eq!(notes(&phone).len(), 1);
    phone.library.add_listening(&heard.id, &today, 30).unwrap();
    phone.library.set_audio_speed(&heard.id, 2.0).unwrap();
    meet(&mut phone, &mut pc);
    assert_eq!(pc.library.stats(&today).unwrap().today_listened, 90);
    let audio = pc.library.audio(&heard.id).unwrap();
    assert!(audio.here && audio.speed == 2.0);

    // the same recording added on the phone from its own files
    assert_eq!(audiobook(&mut phone.library, "Heard", 2).id, heard.id);
    assert!(phone.library.audio(&heard.id).unwrap().here);
}

#[test]
fn recordings_in_the_common_folder() {
    let (mut pc, mut phone) = (device(), device());
    let heard = audiobook(&mut pc.library, "Heard", 2);
    pc.library.set_audio_sync(true).unwrap();
    assert!(pc.library.audio_sync().unwrap());
    // stopped in the middle the last time
    let to = shared(&pc).join(&heard.id);
    fs::create_dir_all(&to).unwrap();
    fs::copy(own(&pc, &heard).join("001.mp3"), to.join("001.mp3")).unwrap();
    fs::write(to.join("002.mp3"), b"half").unwrap();
    assert!(pc.library.audio(&heard.id).unwrap().here);
    share(&pc);
    assert!(!own(&pc, &heard).exists() && pc.library.audio(&heard.id).unwrap().here);
    assert_eq!(files(&shared(&pc)).len(), 2);
    assert!(pc.library.audio_to_share().unwrap().is_empty());
    meet(&mut pc, &mut phone);
    assert!(phone.library.audio(&heard.id).unwrap().here);
    let common = dunce::canonicalize(phone.folder.path()).unwrap();
    assert!(phone.library.audio_part(&heard.id, 1).unwrap().starts_with(common));
    assert!(phone.library.new_files().unwrap().is_empty());
    let there = maqros_core::audio_in(&[phone.folder.path().to_path_buf()]).unwrap();
    assert!(there.is_empty()); // the program's own files are not new books

    pc.library.set_audio_sync(false).unwrap();
    let later = audiobook(&mut pc.library, "Later", 1);
    share(&pc);
    assert!(own(&pc, &later).is_dir() && files(&shared(&pc)).len() == 2);
    assert!(pc.library.audio(&heard.id).unwrap().here);

    // another folder: nothing may be lost
    let folder = tempfile::tempdir().unwrap();
    pc.library.set_books_folder(Some(folder.path())).unwrap();
    assert!(pc.library.audio(&heard.id).unwrap().here && files(&shared(&pc)).len() == 2);

    // deleted forever
    phone.library.delete_book(&heard.id).unwrap();
    assert!(shared(&phone).join(&heard.id).is_dir());
    phone.library.forget_book(&heard.id).unwrap();
    assert!(!shared(&phone).join(&heard.id).exists());
    assert_eq!(files(&phone.folder.path().join(".deleted")).len(), 2); // a cloud carries it, and the pc may want it
}

#[test]
fn a_start_does_not_touch_a_common_recording() {
    let (mut pc, mut phone) = (device(), device());
    let heard = audiobook(&mut pc.library, "Heard", 1);
    pc.library.set_audio_sync(true).unwrap();
    share(&pc);
    meet(&mut pc, &mut phone);
    // the phone was away while the pc took the book back
    phone.library.delete_book(&heard.id).unwrap();
    phone.library.forget_book(&heard.id).unwrap();
    carry(&pc, &phone);
    phone.library = Library::open(phone.dir.path()).unwrap();
    assert!(shared(&phone).join(&heard.id).join("001.mp3").is_file());
    phone.library.sync().unwrap();
    assert!(!shared(&phone).join(&heard.id).exists());
}

#[test]
fn recordings_are_shared_only_with_the_sync() {
    let mut pc = device();
    audiobook(&mut pc.library, "Heard", 1);
    pc.library.set_audio_sync(true).unwrap();
    pc.library.set_sync(false).unwrap();
    assert!(!pc.library.audio_sync().unwrap() && pc.library.audio_to_share().unwrap().is_empty());
    assert_eq!(status(pc.library.set_audio_sync(true)), 400);
    pc.library.set_audio_sync(false).unwrap();
}

#[test]
fn two_devices_named_the_same_recording_differently() {
    let (mut pc, mut phone) = (device(), device());
    let heard = audiobook(&mut pc.library, "Heard", 1);
    pc.library.sync().unwrap();
    edit_audio(&pc, |row| row["parts"] = row["parts"].as_str().unwrap().replace("mp3", "m4a").into());
    audiobook(&mut phone.library, "Heard", 1);
    edit_audio(&pc, |row| row["updated_at"] = (row["updated_at"].as_i64().unwrap() + 100_000).into());
    carry(&pc, &phone);
    phone.library.sync().unwrap();
    let audio = phone.library.audio(&heard.id).unwrap();
    assert!(audio.parts[0].ending == "m4a" && audio.here);
    assert!(phone.library.audio_part(&heard.id, 0).is_ok());
}

#[test]
fn a_wrong_list_of_parts_is_not_taken() {
    let part = |ending: &str, seconds: &str| format!(r#"[{{"seconds":{seconds},"size":3,"ending":"{ending}"}}]"#);
    let many = format!("[{}]", vec![r#"{"seconds":1,"size":3,"ending":"mp3"}"#; 2001].join(","));
    let bad = [part("../../x", "1"), part("exe", "1"), part("mp3", "-1"), "[]".into(), "{".into(), many];
    for (column, value) in bad.iter().map(|parts| ("parts", parts.as_str())).chain([
        ("chapters", "[{\"title\":\"\",\"part\":7,\"start\":0}]"),
        ("chapters", "[{\"title\":\"\",\"part\":0,\"start\":-1}]"),
        ("chapters", "no"),
    ]) {
        let (mut pc, mut phone) = (device(), device());
        let heard = audiobook(&mut pc.library, "Heard", 1);
        pc.library.sync().unwrap();
        edit_audio(&pc, |row| row[column] = value.into());
        carry(&pc, &phone);
        phone.library.sync().unwrap();
        assert!(phone.library.book(&heard.id).is_ok());
        assert_eq!(status(phone.library.audio(&heard.id)), 404, "{value:.80}");
    }
    let (mut pc, mut phone) = (device(), device());
    let heard = audiobook(&mut pc.library, "Heard", 1);
    pc.library.sync().unwrap();
    edit_audio(&pc, |row| row["speed"] = 99.into());
    carry(&pc, &phone);
    phone.library.sync().unwrap();
    assert_eq!(status(phone.library.audio(&heard.id)), 404);
}

#[test]
fn a_password_does_not_touch_recordings_and_unknown_tables_are_left_out() {
    let mut pc = device();
    let heard = audiobook(&mut pc.library, "Heard", 1);
    pc.library.set_audio_sync(true).unwrap();
    share(&pc);
    let before = fs::read(pc.library.audio_part(&heard.id, 0).unwrap()).unwrap();
    // from a program with more tables than this one
    let strange = pc.folder.path().join("maqros-sync/7b0f0c7e-6a51-4b0e-9d43-0a8f1d3c2b11.films.jsonl");
    fs::write(&strange, "{\"maqros\":1}\n{\"id\":\"1\"}\n").unwrap();
    assert!(pc.library.sync_now().unwrap().error.is_none());
    pc.library.set_sync_password(Some("long password")).unwrap();
    assert!(pc.library.sync_now().unwrap().error.is_none());
    assert_eq!(fs::read(pc.library.audio_part(&heard.id, 0).unwrap()).unwrap(), before);
    assert!(strange.is_file());
}

#[test]
fn a_recording_is_not_moved_to_a_folder_that_is_not_wanted_anymore() {
    let mut pc = device();
    pc.library.sync().unwrap();
    let book = audiobook(&mut pc.library, "Heard", 2);
    pc.library.set_audio_sync(true).unwrap();
    let (from, to) = pc.library.audio_to_share().unwrap().remove(0);
    maqros_core::share_audio(&from, &to, |_| (), || None::<()>).unwrap();
    assert!(own(&pc, &book).is_dir() && !to.exists());
    assert!(pc.library.audio(&book.id).unwrap().here);
}

#[test]
fn recordings_come_home_before_the_folder_is_changed() {
    let mut pc = device();
    pc.library.sync().unwrap();
    let book = audiobook(&mut pc.library, "Heard", 2);
    pc.library.set_audio_sync(true).unwrap();
    share(&pc);
    assert!(!own(&pc, &book).exists());
    let now = pc.folder.path().to_path_buf();
    assert!(pc.library.audio_to_take_home(Some(&now)).unwrap().is_empty());

    let new = tempfile::tempdir().unwrap();
    let all = pc.library.audio_to_take_home(Some(new.path())).unwrap();
    assert_eq!(all.len(), 1);
    maqros_core::copy_audio_home(&all).unwrap();
    assert!(pc.library.audio_to_take_home(Some(new.path())).unwrap().is_empty());
    pc.library.set_books_folder(Some(new.path())).unwrap();
    assert!(pc.library.audio(&book.id).unwrap().here);
}

/// Between two disks the files are copied, and that takes minutes. Linux has a second disk for the test in the memory.
#[test]
#[cfg(target_os = "linux")]
fn the_reader_changes_the_folder_while_a_recording_is_copied() {
    let (own, disk) = (tempfile::tempdir().unwrap(), tempfile::tempdir_in("/dev/shm").unwrap());
    let (from, to) = (own.path().join("book"), disk.path().join("book"));
    fs::create_dir(&from).unwrap();
    fs::write(from.join("0001.mp3"), "sound").unwrap();
    let mut asked = 0;
    let mut wanted = || {
        asked += 1;
        (asked == 1).then_some(())
    };
    maqros_core::share_audio(&from, &to, |_| (), &mut wanted).unwrap();
    assert!(from.join("0001.mp3").is_file() && files(disk.path()).is_empty());
    assert_eq!(asked, 2);
    maqros_core::share_audio(&from, &to, |_| (), || Some(())).unwrap();
    assert!(to.join("0001.mp3").is_file() && !from.exists());
}
