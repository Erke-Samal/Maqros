// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
use maqros_core::{Book, Details, Error, Library, NewBook};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

const SAMPLES: [(&str, &str); 6] = [
    ("alice-in-wonderland.epub", "epub"),
    ("calculus-made-easy.pdf", "pdf"),
    ("foundations-of-geometry.djvu", "djvu"),
    ("time-machine.fb2", "fb2"),
    ("sherlock-holmes.mobi", "mobi"),
    ("alice-illustrations.cbz", "cbz"),
];

fn sample(name: &str) -> Vec<u8> {
    fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../samples").join(name)).unwrap()
}

fn empty() -> (TempDir, Library) {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::open(dir.path()).unwrap();
    (dir, library)
}

fn add(library: &mut Library, name: &str, title: &str, data: &[u8]) -> Result<Book, Error> {
    library.add_book(NewBook { file_name: name.into(), title: title.into(), author: None }, data)
}

fn files(dir: &TempDir, folder: &str) -> Vec<PathBuf> {
    fs::read_dir(dir.path().join(folder)).unwrap().map(|entry| entry.unwrap().path()).collect()
}

fn sql(dir: &TempDir) -> rusqlite::Connection {
    rusqlite::Connection::open(dir.path().join("maqros.db")).unwrap()
}

fn status<T>(result: Result<T, Error>) -> u16 {
    result.err().expect("an error").status
}

#[test]
fn six_formats_and_the_same_bytes_back() {
    let (_dir, mut library) = empty();
    for (name, format) in SAMPLES {
        let data = sample(name);
        let book = add(&mut library, name, name, &data).unwrap();
        assert_eq!(book.format, format);
        assert_eq!(book.size_bytes, data.len() as u64);
        assert!(library.read_part(&book.id, 0, book.size_bytes).unwrap() == data, "{name}");
        assert_eq!(library.read_part(&book.id, 5, 10).unwrap(), data[5..10]);
    }
    assert_eq!(library.books().unwrap().len(), 6);
}

#[test]
fn a_book_from_a_file_is_the_same_as_from_bytes() {
    let (dir, mut library) = empty();
    let picked = dir.path().join("0"); // only NewBook knows the real name
    let new = |name: &str| NewBook { file_name: name.into(), title: "T".into(), author: None };
    for (name, format) in SAMPLES {
        let data = sample(name);
        fs::write(&picked, &data).unwrap();
        let book = library.add_book_from(new(name), &picked).unwrap();
        assert_eq!((book.format.as_str(), book.size_bytes), (format, data.len() as u64));
        assert!(library.read_part(&book.id, 0, book.size_bytes).unwrap() == data, "{name}");
        assert!(!picked.exists(), "the file moves");
        assert_eq!(status(add(&mut library, name, "T", &data)), 409); // the same id
        fs::write(&picked, &data).unwrap();
        assert_eq!(status(library.add_book_from(new(name), &picked)), 409);
    }
    fs::write(&picked, b"MZ not a book").unwrap();
    assert_eq!(status(library.add_book_from(new("virus.epub"), &picked)), 400);
    assert_eq!(files(&dir, "books").len(), 6);
}

#[test]
fn the_first_bytes_decide_and_inside_zip_the_name() {
    let (_dir, mut library) = empty();
    let azw3 = [&[0; 60][..], b"BOOKMOBI"].concat();
    let palm = [&[b'a'; 60][..], b"TEXtREAd"].concat();
    let tar = [&[b'a'; 257][..], b"ustar\x0000"].concat();
    let files: [(&str, &[u8], &str); 20] = [
        ("a.txt", b"%PDF-1.7", "pdf"),
        ("a.azw3", &azw3, "mobi"),
        ("a.FB2.zip", b"PK\x03\x04 1", "fbz"),
        ("a.CBZ", b"PK\x03\x04 2", "cbz"),
        ("a.epub", b"PK\x03\x04 3", "epub"),
        ("b.txt", b"<?xml?><FictionBook>", "fb2"),
        ("b.TXT", b"Just words", "txt"),
        ("a.markdown", b"# Title", "md"),
        ("a.htm", b"<p>Words", "html"),
        ("utf16.txt", b"\xff\xfeA\x00", "txt"),
        ("zip.cbr", b"PK\x03\x04 4", "cbz"),
        ("a.cbr", b"Rar!\x1a\x07\x01\x00", "cbr"),
        ("rar.cbz", b"Rar!\x1a\x07\x00", "cbr"),
        ("a.cb7", b"7z\xbc\xaf\x27\x1c", "cb7"),
        ("a.CBT", &tar, "cbt"),
        ("a.DOCX", b"PK\x03\x04 5", "docx"),
        ("a.odt", b"PK\x03\x04 6", "odt"),
        ("a.rtf", b"{\\rtf1 Words}", "rtf"),
        ("a.chm", b"ITSF\x03", "chm"),
        ("a.pdb", &palm, "pdb"),
    ];
    for (name, data, format) in files {
        assert_eq!(add(&mut library, name, "T", data).unwrap().format, format, "{name}");
    }
    assert_eq!(status(add(&mut library, "virus.epub", "T", b"MZ not a book")), 400);
    assert_eq!(status(add(&mut library, "programs.rar", "T", b"Rar!\x1a\x07\x01\x00 2")), 400);
    assert_eq!(status(add(&mut library, "empty.epub", "T", b"")), 400);
    assert_eq!(status(add(&mut library, "virus.txt", "T", b"MZ\x00\x00")), 400);
    assert_eq!(status(add(&mut library, "empty.txt", "T", b"")), 400);
}

#[test]
fn an_old_library_learns_the_new_formats_and_loses_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let old = sql(&dir);
    for file in ["001_start", "002_folder", "003_reviews"] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("migrations/{file}.sql"));
        old.execute_batch(&fs::read_to_string(path).unwrap()).unwrap();
    }
    old.execute_batch(
        "INSERT INTO books (id, sha256, file_name, title, format, size_bytes, favorite, anki_deck, file, created_at, updated_at)
           VALUES ('b', 'hash', 'a.pdf', 'Old', 'pdf', 3, 1, 7, 'x/Old.pdf', 1, 2);
         INSERT INTO reading_state VALUES ('b', 'device', 'place', 0.5, 1, 1);
         INSERT INTO notes (id, book_id, kind, position, anki_guid, created_at, updated_at)
           VALUES ('n', 'b', 'bookmark', 'place', 'guid', 1, 1);
         PRAGMA user_version = 3;",
    )
    .unwrap();
    drop(old);

    let mut library = Library::open(dir.path()).unwrap();
    let book = library.books().unwrap().remove(0);
    assert_eq!((book.title.as_str(), book.progress, book.favorite), ("Old", 0.5, true));
    assert_eq!(library.notes(Some("b")).unwrap().len(), 1);
    assert_eq!(add(&mut library, "a.txt", "T", b"words").unwrap().format, "txt");
    let db = sql(&dir);
    let row: (i64, String) = db
        .query_row("SELECT anki_deck, file FROM books WHERE id = 'b'", [], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap();
    assert_eq!(row, (7, "x/Old.pdf".into()));
    assert!(!db.prepare("PRAGMA foreign_key_check").unwrap().exists([]).unwrap());
    db.pragma_update(None, "foreign_keys", true).unwrap();
    assert!(db.execute("DELETE FROM books WHERE id = 'b'", []).is_err(), "the note still belongs to the book");
    assert!(db.execute("UPDATE books SET format = '../x'", []).is_err());
}

#[test]
fn books_that_were_read_before_stay_read() {
    let dir = tempfile::tempdir().unwrap();
    let old = sql(&dir);
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("migrations");
    let mut steps: Vec<_> = fs::read_dir(folder).unwrap().map(|file| file.unwrap().path()).collect();
    steps.sort();
    for path in &steps[..15] {
        old.execute_batch(&fs::read_to_string(path).unwrap()).unwrap();
    }
    for (id, progress) in [("read", 0.99), ("notes", 0.98), ("again", 1.0)] {
        old.execute(
            "INSERT INTO books (id, sha256, file_name, title, format, size_bytes, created_at, updated_at)
             VALUES (?1, ?1, 'a.pdf', ?1, 'pdf', 3, 1, 2)",
            [id],
        )
        .unwrap();
        old.execute("INSERT INTO reading_state VALUES (?1, 'pc', 'place', ?2, 5, 5)", rusqlite::params![id, progress])
            .unwrap();
    }
    // the newest place decides, like before
    old.execute("INSERT INTO reading_state VALUES ('again', 'phone', 'place', 0.1, 6, 6)", []).unwrap();
    old.pragma_update(None, "user_version", 15).unwrap();
    drop(old);

    let library = Library::open(dir.path()).unwrap();
    let mut read: Vec<_> = library.books().unwrap().into_iter().map(|book| (book.title, book.finished)).collect();
    read.sort();
    assert_eq!(read, [("again".into(), false), ("notes".into(), false), ("read".into(), true)]);
    let times: (i64, i64) = sql(&dir)
        .query_row("SELECT finished_at, updated_at FROM books WHERE id = 'read'", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    assert_eq!(times, (5, 2), "the day of the last page, and nothing new for the other devices");
}

#[test]
fn a_name_of_a_file_becomes_a_title_once() {
    let dir = tempfile::tempdir().unwrap();
    let old = sql(&dir);
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("migrations");
    let mut steps: Vec<_> = fs::read_dir(folder).unwrap().map(|file| file.unwrap().path()).collect();
    steps.sort();
    for path in &steps[..16] {
        old.execute_batch(&fs::read_to_string(path).unwrap()).unwrap();
    }
    let titles = ["foundations-of-geometry", "catch-22", "Do-Re-Mi", "2024-01-15-notes", "how - to - read", "-a-b-c"];
    for title in titles {
        old.execute(
            "INSERT INTO books (id, sha256, file_name, title, format, size_bytes, created_at, updated_at)
             VALUES (?1, ?1, 'a.pdf', ?1, 'pdf', 3, 1, 2)",
            [title],
        )
        .unwrap();
    }
    old.pragma_update(None, "user_version", 16).unwrap();
    drop(old);

    let library = Library::open(dir.path()).unwrap();
    for id in &titles[1..] {
        assert_eq!(library.book(id).unwrap().title, *id);
    }
    assert_eq!(library.book(titles[0]).unwrap().title, "Foundations of geometry");
    // newer than the old title of another device, older than a title from the reader
    let time = |id| -> i64 {
        sql(&dir).query_row("SELECT updated_at FROM books WHERE id = ?1", [id], |row| row.get(0)).unwrap()
    };
    assert_eq!((time(titles[0]), time(titles[1])), (3, 2));
}

#[test]
fn the_reader_says_when_a_book_is_finished() {
    let (dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "T", b"%PDF-1").unwrap().id;
    library.save_progress(&id, "the last page", 1.0).unwrap();
    assert!(!library.book(&id).unwrap().finished, "there may be notes at the end, or it was only opened there");

    assert!(library.set_finished(&id, true).unwrap().finished);
    let day = || -> i64 { sql(&dir).query_row("SELECT finished_at FROM books", [], |row| row.get(0)).unwrap() };
    sql(&dir).execute("UPDATE books SET finished_at = 7", []).unwrap();
    library.set_finished(&id, true).unwrap();
    assert_eq!(day(), 7, "the first day stays");

    library.save_progress(&id, "page 1", 0.1).unwrap();
    assert!(library.book(&id).unwrap().finished, "reading it again does not take the mark away");
    assert!(!library.set_finished(&id, false).unwrap().finished);
}

#[test]
fn parts_outside_of_the_file() {
    let (_dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "T", b"%PDF-123").unwrap().id;
    assert_eq!(library.read_part(&id, 5, 100).unwrap(), b"123");
    assert_eq!(status(library.read_part(&id, 8, 10)), 416);
    assert_eq!(status(library.read_part(&id, 5, 4)), 416);
}

#[test]
fn the_same_file_twice() {
    let (_dir, mut library) = empty();
    add(&mut library, "a.pdf", "One", b"%PDF-1").unwrap();
    let error = add(&mut library, "copy.pdf", "Two", b"%PDF-1").unwrap_err();
    assert_eq!((error.status, error.message.as_str()), (409, "this book is already in your library"));
    assert_eq!(library.books().unwrap()[0].title, "One");
}

#[test]
fn json_is_the_same_as_from_the_server() {
    let (_dir, mut library) = empty();
    let book = add(&mut library, "a.pdf", " Қазақ тілі ;, ", b"%PDF-1").unwrap();
    let json = serde_json::to_value(&book).unwrap();
    let mut keys: Vec<_> = json.as_object().unwrap().keys().map(String::as_str).collect();
    keys.sort();
    let expected = [
        "author",
        "createdAt",
        "favorite",
        "finished",
        "format",
        "genres",
        "hasCover",
        "id",
        "language",
        "position",
        "progress",
        "publisher",
        "series",
        "seriesNumber",
        "shelves",
        "sizeBytes",
        "title",
        "year",
    ];
    assert_eq!(keys, expected);
    assert_eq!(json["title"], "Қазақ тілі");
    assert_eq!(json["progress"], 0.0);
    assert_eq!(json["favorite"], false);
    assert!(json["author"].is_null() && json["position"].is_null());
    let date = json["createdAt"].as_str().unwrap();
    assert!(date.len() == 24 && date.starts_with("20") && date.ends_with('Z'), "{date}"); // like toISOString()
}

#[test]
fn title_author_and_favorite() {
    let (_dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "", b"%PDF-1").unwrap().id;
    assert_eq!(library.book(&id).unwrap().title, "Untitled");
    let book = library.edit_book(&id, " 三体 ", Some(" 刘慈欣, ")).unwrap();
    assert_eq!((book.title.as_str(), book.author.as_deref()), ("三体", Some("刘慈欣")));
    assert_eq!(library.edit_book(&id, "三体", Some(" ")).unwrap().author, None);
    assert_eq!(library.edit_book(&id, &"я".repeat(400), None).unwrap().title.chars().count(), 300);

    let error = library.edit_book(&id, "  ", None).unwrap_err();
    assert_eq!((error.status, error.fields["title"].as_str()), (400, "write a title"));
    assert!(library.set_favorite(&id, true).unwrap().favorite);
    assert!(!library.set_favorite(&id, false).unwrap().favorite);
}

#[test]
fn shelves_and_series() {
    let (_dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "Dune Messiah", b"%PDF-1").unwrap().id;
    // the file names a series, but only until the reader says something
    assert!(library.suggest_series(&id, "Dune ", Some(2.0)).unwrap());
    assert!(!library.suggest_series(&id, "Other", None).unwrap());
    let book = library.book(&id).unwrap();
    assert_eq!((book.series.as_deref(), book.series_number, book.shelves.len()), (Some("Dune"), Some(2.0), 0));

    let names = [" Фантастика ", "Қазақша", "Фантастика", " "].map(String::from);
    let book = library.arrange_book(&id, Some("Дюна"), Some(2.5), &names).unwrap();
    assert_eq!((book.series.as_deref(), book.series_number), (Some("Дюна"), Some(2.5)));
    assert_eq!(book.shelves, ["Фантастика", "Қазақша"]);
    let book = library.arrange_book(&id, Some(" "), Some(2.5), &[]).unwrap();
    assert_eq!((book.series, book.series_number, book.shelves), (None, None, vec![]));
    assert!(!library.suggest_series(&id, "Dune", None).unwrap(), "it was taken away by the reader");

    library.arrange_book(&id, Some("Дюна"), None, &names).unwrap();
    library.delete_book(&id).unwrap();
    library.forget_book(&id).unwrap();
    let book = add(&mut library, "a.pdf", "Again", b"%PDF-1").unwrap();
    assert_eq!((book.series, book.shelves), (None, vec![]));
}

#[test]
fn reading_place_does_not_touch_the_title() {
    let (dir, mut library) = empty();
    let first = add(&mut library, "1.pdf", "First", b"%PDF-1").unwrap().id;
    std::thread::sleep(std::time::Duration::from_millis(5));
    add(&mut library, "2.pdf", "Second", b"%PDF-2").unwrap();
    assert_eq!(library.books().unwrap()[0].title, "Second");

    std::thread::sleep(std::time::Duration::from_millis(5));
    let changed = |sql: &rusqlite::Connection| -> i64 {
        sql.query_row("SELECT updated_at FROM books WHERE id = ?1", [&first], |row| row.get(0)).unwrap()
    };
    let before = changed(&sql(&dir));
    library.save_progress(&first, "epubcfi(/6/4)", 0.25).unwrap();
    assert_eq!(changed(&sql(&dir)), before);
    library.edit_book(&first, "New title", None).unwrap();

    drop(library);
    let book = Library::open(dir.path()).unwrap().books().unwrap().remove(0); // opened last, so it is first
    assert_eq!(
        (book.title.as_str(), book.position.as_deref(), book.progress),
        ("New title", Some("epubcfi(/6/4)"), 0.25)
    );
}

#[test]
fn the_newest_place_of_all_devices_wins() {
    let (dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "T", b"%PDF-1").unwrap().id;
    library.save_progress(&id, "here", 0.5).unwrap();
    let phone = "INSERT INTO reading_state VALUES (?1, 'phone', 'on the phone', 0.7, ?2, ?2)";
    sql(&dir).execute(phone, (&id, i64::MAX / 2)).unwrap();
    assert_eq!(library.book(&id).unwrap().position.as_deref(), Some("on the phone"));
    assert_eq!(library.books().unwrap().len(), 1);
}

#[test]
fn wrong_place() {
    let (_dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "T", b"%PDF-1").unwrap().id;
    for (position, progress) in [("", 0.5), ("x", 1.1), ("x", -0.1), ("x", f64::NAN), (&"x".repeat(2001), 0.5)] {
        assert_eq!(status(library.save_progress(&id, position, progress)), 400);
    }
}

#[test]
fn no_book() {
    let (_dir, mut library) = empty();
    for id in ["nothing", "../maqros", ""] {
        assert_eq!(status(library.book(id)), 404);
        assert_eq!(status(library.edit_book(id, "T", None)), 404);
        assert_eq!(status(library.set_favorite(id, true)), 404);
        assert_eq!(status(library.set_finished(id, true)), 404);
        assert_eq!(status(library.save_progress(id, "x", 0.5)), 404);
        assert_eq!(status(library.delete_book(id)), 404);
        assert_eq!(status(library.read_part(id, 0, 1)), 404);
        assert_eq!(status(library.cover(id)), 404);
        assert_eq!(status(library.set_cover(id, b"\xff\xd8")), 404);
    }
}

#[test]
fn cover() {
    let (dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "T", b"%PDF-1").unwrap().id;
    assert_eq!(status(library.cover(&id)), 404);
    assert_eq!(status(library.set_cover(&id, b"<svg>")), 400);
    library.set_cover(&id, b"\xff\xd8 picture").unwrap();
    assert_eq!(library.cover(&id).unwrap(), b"\xff\xd8 picture");
    assert!(library.book(&id).unwrap().has_cover);
    assert_eq!(files(&dir, "covers").len(), 1);
}

#[test]
fn delete_and_add_again() {
    let (dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "Old", b"%PDF-1").unwrap().id;
    library.set_cover(&id, b"\xff\xd8").unwrap();
    library.set_favorite(&id, true).unwrap();
    library.set_finished(&id, true).unwrap();
    library.save_progress(&id, "page 5", 0.5).unwrap();
    let db = sql(&dir);
    let note = "INSERT INTO notes (id, book_id, kind, text, anki_guid, created_at, updated_at)
                VALUES ('n', ?1, 'thought', 'my thought', 'g1', 1, 1)";
    let word = "INSERT INTO words (id, book_id, word, word_key, anki_guid, created_at, updated_at)
                VALUES ('w', ?1, 'Дом', 'дом', 'g2', 1, 1)";
    db.execute(note, [&id]).unwrap();
    db.execute(word, [&id]).unwrap();

    library.delete_book(&id).unwrap();
    assert!(library.books().unwrap().is_empty());
    assert_eq!(status(library.book(&id)), 404);
    library.forget_book(&id).unwrap();
    assert!(files(&dir, "books").is_empty() && files(&dir, "covers").is_empty());
    let count = |sql: &str| -> i64 { db.query_row(sql, [], |row| row.get(0)).unwrap() };
    assert_eq!(count("SELECT count(*) FROM notes WHERE deleted_at IS NULL"), 0);
    assert_eq!(count("SELECT count(*) FROM words WHERE deleted_at IS NULL"), 1);
    assert_eq!(count("SELECT count(*) FROM books WHERE deleted_at <= updated_at"), 1); // a mark for the other devices

    let book = add(&mut library, "b.pdf", "New", b"%PDF-1").unwrap();
    assert_eq!((book.id.as_str(), book.title.as_str(), book.progress), (id.as_str(), "New", 0.0));
    assert!(book.position.is_none() && !book.favorite && !book.finished && !book.has_cover);
    assert_eq!(library.read_part(&id, 0, 6).unwrap(), b"%PDF-1");
    assert_eq!(count("SELECT count(*) FROM notes WHERE deleted_at IS NULL"), 0);
}

#[test]
fn one_file_has_one_id_everywhere() {
    let ((_a, mut one), (_b, mut two)) = (empty(), empty());
    let id = add(&mut one, "a.pdf", "One", b"%PDF-1").unwrap().id;
    assert_eq!(id, add(&mut two, "b.pdf", "Two", b"%PDF-1").unwrap().id);
    assert_ne!(id, add(&mut two, "a.pdf", "One", b"%PDF-2").unwrap().id);
    assert_eq!(id, "1c76a7cc-fac9-54c5-91ae-dcd435d46f8f"); // must never change, other devices already know it
}

#[test]
#[cfg(unix)]
fn no_book_without_a_file() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, mut library) = empty();
    let folder = dir.path().join("books");
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o500)).unwrap();
    let result = add(&mut library, "a.pdf", "T", b"%PDF-1");
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o700)).unwrap();
    assert_eq!(status(result), 500);
    assert!(library.books().unwrap().is_empty());
}

#[test]
fn no_file_without_a_book() {
    let (dir, mut library) = empty();
    sql(&dir)
        .execute_batch("CREATE TRIGGER full BEFORE INSERT ON books BEGIN SELECT RAISE(ABORT, 'disk is full'); END")
        .unwrap();
    assert_eq!(status(add(&mut library, "a.pdf", "T", b"%PDF-1")), 500);
    assert!(files(&dir, "books").is_empty());
}

#[test]
fn the_next_start_cleans_up() {
    let (dir, mut library) = empty();
    let gone = add(&mut library, "a.pdf", "T", b"%PDF-1").unwrap().id;
    add(&mut library, "b.pdf", "T", b"%PDF-2").unwrap();
    let file = dir.path().join(format!("books/{gone}.pdf"));
    library.delete_book(&gone).unwrap();
    library.forget_book(&gone).unwrap();
    drop(library);
    fs::write(&file, "the program was closed before it removed me").unwrap();
    fs::write(dir.path().join("books/half.part"), "%PDF-").unwrap();
    fs::write(dir.path().join("books/mine.pdf"), "nobody knows this file, so it stays").unwrap();

    let library = Library::open(dir.path()).unwrap();
    assert!(!file.exists());
    assert_eq!(files(&dir, "books").len(), 2);
    assert_eq!(library.books().unwrap().len(), 1);
}

#[test]
fn a_database_from_a_newer_program() {
    let (dir, library) = empty();
    drop(library);
    sql(&dir).pragma_update(None, "user_version", 99).unwrap();
    assert_eq!(status(Library::open(dir.path())), 500);
}

#[test]
fn the_device_keeps_its_id() {
    let (dir, library) = empty();
    let id = fs::read_to_string(dir.path().join("device-id")).unwrap();
    drop(library);
    Library::open(dir.path()).unwrap();
    assert_eq!(id.len(), 36);
    assert_eq!(fs::read_to_string(dir.path().join("device-id")).unwrap(), id);
}

#[test]
fn details_from_the_file_and_from_the_reader() {
    let (_dir, mut library) = empty();
    let id = add(&mut library, "a.pdf", "Dune", b"%PDF-1").unwrap().id;
    assert_eq!(library.books_to_ask().unwrap(), std::slice::from_ref(&id));
    let file = Details {
        language: Some("RU".into()),
        year: Some(1965),
        about: Some("<p>Desert &amp; water</p><script>x()</script>".into()),
        genres: ["sf", " sf ", "", "adventure"].map(String::from).to_vec(),
        ..Details::default()
    };
    let book = library.suggest_details(&id, &file).unwrap();
    assert_eq!((book.language.as_deref(), book.year, book.publisher), (Some("ru"), Some(1965), None));
    assert_eq!(book.genres, ["sf", "adventure"]);
    assert_eq!(library.about_book(&id).unwrap().as_deref(), Some("Desert & water"));
    assert!(library.books_to_ask().unwrap().is_empty());

    // what the reader took away does not come back from the file
    let own = Details { language: Some("kk".into()), publisher: Some("Атамұра".into()), ..Details::default() };
    library.describe_book(&id, &own).unwrap();
    let book = library.suggest_details(&id, &file).unwrap();
    assert_eq!((book.language.as_deref(), book.year, book.genres.len()), (Some("kk"), None, 0));
    assert_eq!((book.publisher.as_deref(), library.about_book(&id).unwrap()), (Some("Атамұра"), None));

    library.delete_book(&id).unwrap();
    library.forget_book(&id).unwrap();
    let book = add(&mut library, "a.pdf", "Again", b"%PDF-1").unwrap();
    assert_eq!((book.language, library.books_to_ask().unwrap().len()), (None, 1));
}
