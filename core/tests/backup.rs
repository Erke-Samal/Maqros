// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::*;
use maqros_core::{Library, Restored};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tempfile::TempDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const NOTHING_LOST: Restored = Restored { missing: 0, folder_gone: false, sync_off: false };

fn backup(library: &Library, out: &TempDir, with_books: bool) -> PathBuf {
    let path = out.path().join("copy.zip");
    assert_eq!(library.backup(with_books, false).unwrap().write(&path, b"{\"look\":1}").unwrap(), 0);
    path
}

fn titles(library: &Library) -> Vec<String> {
    let mut titles: Vec<String> = library.books().unwrap().into_iter().map(|book| book.title).collect();
    titles.sort();
    titles
}

fn unzip(path: &Path) -> Vec<(String, Vec<u8>)> {
    let mut zip = ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
    (0..zip.len())
        .map(|number| {
            let mut entry = zip.by_index(number).unwrap();
            let mut data = Vec::new();
            entry.read_to_end(&mut data).unwrap();
            (entry.name().unwrap().into_owned(), data)
        })
        .collect()
}

fn zip(path: &Path, files: &[(String, Vec<u8>)]) {
    let mut zip = ZipWriter::new(fs::File::create(path).unwrap());
    for (name, data) in files {
        zip.start_file(name.as_str(), SimpleFileOptions::DEFAULT.compression_method(CompressionMethod::Stored))
            .unwrap();
        zip.write_all(data).unwrap();
    }
    zip.finish().unwrap();
}

/// The same backup with another database inside.
fn with_database(path: &Path, sql: &str) {
    let out = tempfile::tempdir().unwrap();
    let mut files = unzip(path);
    let file = files.iter_mut().find(|file| file.0 == "maqros.db").unwrap();
    let db = out.path().join("a.db");
    fs::write(&db, &file.1).unwrap();
    let sql = format!("PRAGMA ignore_check_constraints = ON; {sql}");
    rusqlite::Connection::open(&db).unwrap().execute_batch(&sql).unwrap();
    file.1 = fs::read(&db).unwrap();
    zip(path, &files);
}

#[test]
fn the_whole_library_goes_to_another_computer() {
    let (_old, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    let (one, two) = (book(&mut library, "One"), book(&mut library, "Two"));
    library.add_note(quote(&one, "words", Some("thought"))).unwrap();
    library.delete_book(&two.id).unwrap();
    let path = backup(&library, &out, true);

    let (_new, mut other) = empty();
    book(&mut other, "Here");
    assert_eq!(other.restore(&path, b"here").unwrap(), NOTHING_LOST);
    assert_eq!(titles(&other), ["One"]);
    assert_eq!(other.read_part(&one.id, 0, 8).unwrap(), b"%PDF-One");
    assert_eq!(other.restored_page().unwrap().unwrap(), b"{\"look\":1}");
    other.forget_restored_page().unwrap();
    assert_eq!(other.restored_page().unwrap(), None);
    // the trash came along
    assert_eq!(other.restore_book(&two.id).unwrap().title, "Two");

    assert!(other.before_restore().is_some());
    other.undo_restore(b"restored").unwrap();
    assert_eq!(titles(&other), ["Here"]);
    assert_eq!(other.restored_page().unwrap().unwrap(), b"here");
    let here = other.books().unwrap().remove(0);
    assert!(other.read_part(&here.id, 0, 4).is_ok());
    // and forward again
    other.undo_restore(b"here").unwrap();
    assert_eq!(titles(&other), ["One", "Two"]);
}

#[test]
fn a_copy_without_books_finds_them_here() {
    let (dir, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    let kept = book(&mut library, "Kept");
    let gone = book(&mut library, "Gone");
    let path = backup(&library, &out, false);
    assert!(unzip(&path).iter().all(|(name, _)| !name.starts_with("books/")));

    library.delete_book(&gone.id).unwrap();
    library.forget_book(&gone.id).unwrap();
    book(&mut library, "Later");
    assert_eq!(library.restore(&path, b"").unwrap(), Restored { missing: 1, ..NOTHING_LOST });
    assert_eq!(titles(&library), ["Gone", "Kept"]);
    assert_eq!(fs::read(dir.path().join(format!("books/{}.pdf", kept.id))).unwrap(), b"%PDF-Kept");

    // the file is added again and the book is the same one
    let again = book(&mut library, "Gone");
    assert_eq!(again.id, gone.id);
    assert!(library.read_part(&again.id, 0, 4).is_ok());
    assert_eq!(library.books().unwrap().len(), 2);
}

#[test]
fn passwords_and_keys_are_not_in_the_file() {
    let (dir, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    book(&mut library, "One");
    library.set_translator_key(Some("SECRET-KEY-1234")).unwrap();
    library.add_catalog("Shop", "https://books.example/opds", Some("me"), Some("SECRET-PASSWORD-1234")).unwrap();
    let path = backup(&library, &out, true);
    let data = fs::read(&path).unwrap();
    for secret in ["SECRET-KEY-1234", "SECRET-PASSWORD-1234"] {
        assert!(!data.windows(secret.len()).any(|part| part == secret.as_bytes()), "{secret}");
    }
    // but this device doesn't lose its own ones
    library.restore(&path, b"").unwrap();
    assert_eq!(library.translator_key().unwrap().as_deref(), Some("SECRET-KEY-1234"));
    assert_eq!(library.catalogs().unwrap()[0].password.as_deref(), Some("SECRET-PASSWORD-1234"));
    assert!(
        fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .all(|entry| !entry.file_name().to_string_lossy().ends_with(".part"))
    );
}

#[test]
fn a_folder_that_is_not_here() {
    let (dir, mut library) = empty();
    let (folder, out) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let one = book(&mut library, "One");
    library.set_books_folder(Some(folder.path())).unwrap();
    library.set_sync(true).unwrap();
    let path = backup(&library, &out, true);

    // the folder is here: the books stay in it
    assert_eq!(library.restore(&path, b"").unwrap(), Restored { sync_off: true, ..NOTHING_LOST });
    assert_eq!(library.books_folder(), Some(&*dunce::canonicalize(folder.path()).unwrap()));
    assert!(library.read_part(&one.id, 0, 4).is_ok());
    assert_eq!(fs::read_dir(dir.path().join("books")).unwrap().count(), 0);

    folder.close().unwrap();
    let (new, mut other) = empty();
    assert_eq!(other.restore(&path, b"").unwrap(), Restored { missing: 0, folder_gone: true, sync_off: true });
    assert_eq!(other.books_folder(), None);
    assert!(new.path().join(format!("books/{}.pdf", one.id)).is_file());
}

#[test]
fn a_wrong_file_changes_nothing() {
    let (dir, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    let one = book(&mut library, "One");
    let good = backup(&library, &out, true);
    let files = unzip(&good);
    let bad = out.path().join("bad.zip");
    let mut check = |what: &str, message: &str| {
        let error = library.restore(&bad, b"").expect_err(what);
        assert_eq!((error.status, error.message.as_str()), (400, message), "{what}");
        assert_eq!(titles(&library), ["One"], "{what}");
        assert!(!dir.path().join("restore").exists(), "{what}");
        assert!(library.before_restore().is_none(), "{what}");
    };
    let (other, damaged) = ("this file is not a backup of Maqros", "this backup is damaged");

    fs::write(&bad, b"text").unwrap();
    check("not a zip", other);
    zip(&bad, &files[1..]);
    check("no manifest", other);
    let mut newer = files.clone();
    newer[0].1 = br#"{"app":"maqros","version":99,"createdAt":1,"withBooks":true}"#.to_vec();
    zip(&bad, &newer);
    check("newer", "this backup was made in a newer Maqros, update the program");
    let mut data = fs::read(&good).unwrap();
    let place = data.windows(8).position(|part| part == b"%PDF-One").unwrap();
    data[place + 5] = b'X';
    fs::write(&bad, data).unwrap();
    check("a changed byte", damaged);
    for sql in [
        "CREATE TRIGGER a AFTER INSERT ON notes BEGIN DELETE FROM books; END",
        "CREATE VIEW a AS SELECT 1",
        "DROP TABLE notes",
        "UPDATE books SET format = '../../a'",
        "PRAGMA foreign_keys = OFF; UPDATE books SET id = '../a'",
    ] {
        fs::copy(&good, &bad).unwrap();
        with_database(&bad, sql);
        check(sql, damaged);
    }

    // strange names are not taken out
    let mut more = files.clone();
    for name in ["../evil.jpg", "covers/../../evil.jpg", "books/../evil.pdf", "device-id", "books/evil.pdf"] {
        more.push((name.into(), b"evil".to_vec()));
    }
    zip(&bad, &more);
    let device = fs::read(dir.path().join("device-id")).unwrap();
    library.restore(&bad, b"").unwrap();
    assert_eq!(fs::read(dir.path().join("device-id")).unwrap(), device);
    assert!(!dir.path().join("evil.jpg").exists() && !dir.path().parent().unwrap().join("evil.jpg").exists());
    assert_eq!(fs::read_dir(dir.path().join("books")).unwrap().count(), 1);
    assert!(library.read_part(&one.id, 0, 4).is_ok());
}

#[test]
fn a_restore_that_was_cut_goes_on_at_the_next_start() {
    // every place where the power can go off: so many things are moved already
    for moved in 0..8 {
        let (dir, mut library) = empty();
        book(&mut library, "Old");
        drop(library);
        let (stage, before) = (dir.path().join("restore"), dir.path().join("before-restore"));
        let mut new = Library::open(&stage).unwrap();
        book(&mut new, "New");
        drop(new);
        fs::remove_file(stage.join("device-id")).unwrap();
        fs::create_dir_all(&before).unwrap();
        fs::write(before.join("since"), "1").unwrap();
        let items = ["maqros.db", "books", "covers", "pictures"];
        for item in items.iter().take(moved) {
            fs::rename(dir.path().join(item), before.join(item)).unwrap();
        }
        for item in items.iter().take(moved.saturating_sub(4)) {
            fs::rename(stage.join(item), dir.path().join(item)).unwrap();
        }
        fs::write(stage.join(if moved > 4 { "moved" } else { "ready" }), "").unwrap();
        if moved > 4 {
            fs::write(before.join("since"), i64::MAX.to_string()).unwrap();
        }

        let mut library = Library::open(dir.path()).unwrap();
        assert_eq!(titles(&library), ["New"], "{moved}");
        assert!(!stage.exists());
        library.undo_restore(b"").unwrap();
        assert_eq!(titles(&library), ["Old"], "{moved}");
        assert!(library.read_part(&library.books().unwrap()[0].id, 0, 4).is_ok());
    }
    // and one that was not ready is only thrown away
    let (dir, mut library) = empty();
    book(&mut library, "Old");
    drop(library);
    drop(Library::open(&dir.path().join("restore")).unwrap());
    assert_eq!(titles(&Library::open(dir.path()).unwrap()), ["Old"]);
    assert!(!dir.path().join("restore").exists());
}

#[test]
fn the_library_before_a_restore_waits_30_days() {
    let (dir, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    let path = backup(&library, &out, true);
    library.restore(&path, b"").unwrap();
    drop(library);
    let since = dir.path().join("before-restore/since");
    let time: i64 = fs::read_to_string(&since).unwrap().parse().unwrap();
    fs::write(&since, (time - 29 * 24 * 60 * 60 * 1000).to_string()).unwrap();
    assert!(Library::open(dir.path()).unwrap().before_restore().is_some());
    fs::write(&since, (time - 31 * 24 * 60 * 60 * 1000).to_string()).unwrap();
    let mut library = Library::open(dir.path()).unwrap();
    assert!(!dir.path().join("before-restore").exists());
    assert_eq!(status(library.undo_restore(b"")), 404);
}

#[test]
fn own_copies_once_a_week() {
    let (dir, mut library) = empty();
    assert!(!library.own_copy_is_due().unwrap(), "nothing to keep yet");
    book(&mut library, "One");
    assert!(library.own_copy_is_due().unwrap());
    let path = library.new_own_copy().unwrap();
    library.backup(false, false).unwrap().write(&path, b"").unwrap();
    assert!(!library.own_copy_is_due().unwrap());

    let newest = library.own_copies().unwrap()[0].created_at;
    let week = 7 * 24 * 60 * 60 * 1000;
    for weeks in 1..5 {
        fs::copy(&path, library.own_copy_path(newest - weeks * week)).unwrap();
    }
    fs::write(dir.path().join("backups/mine.zip"), "").unwrap();
    library.forget_old_copies().unwrap();
    let times: Vec<i64> = library.own_copies().unwrap().iter().map(|copy| copy.created_at).collect();
    assert_eq!(times, [newest, newest - week, newest - 2 * week]);
    assert!(dir.path().join("backups/mine.zip").exists());
    fs::remove_file(&path).unwrap();
    assert!(library.own_copy_is_due().unwrap());
    library.restore(&library.own_copy_path(newest - week), b"").unwrap();
    assert_eq!(titles(&library), ["One"]);
}

/// A library with one book, a copy of it, and a word that came after the copy.
fn with_own_copy() -> TempDir {
    let (dir, mut library) = empty();
    book(&mut library, "One");
    let path = library.new_own_copy().unwrap();
    library.backup(false, false).unwrap().write(&path, b"{\"look\":1}").unwrap();
    library.add_word(word("later", "en")).unwrap();
    dir
}

#[test]
fn a_damaged_database_is_noticed_and_the_copy_helps() {
    let break_it: [fn(&Path); 4] = [
        |path| fs::write(path, "this is not a database at all, but it is long enough").unwrap(),
        |path| fs::write(path, "").unwrap(),
        // a hole in the middle: the header is still good
        |path| {
            let mut data = fs::read(path).unwrap();
            data[8192..].fill(0xab);
            fs::write(path, data).unwrap();
        },
        // the disk was full or the file was cut
        |path| {
            let data = fs::read(path).unwrap();
            fs::write(path, &data[..data.len() / 2]).unwrap();
        },
    ];
    for (number, break_it) in break_it.into_iter().enumerate() {
        let dir = with_own_copy();
        break_it(&dir.path().join("maqros.db"));
        let broken = fs::read(dir.path().join("maqros.db")).unwrap();
        let mut library = Library::open(dir.path()).unwrap();
        assert!(library.was_damaged(), "{number}");
        assert!(library.books().unwrap().is_empty());
        assert!(!library.own_copy_is_due().unwrap());
        let kept = fs::read_dir(dir.path().join("damaged")).unwrap().flatten();
        assert!(kept.into_iter().any(|entry| fs::read(entry.path()).unwrap() == broken), "it is not thrown away");
        drop(library);
        library = Library::open(dir.path()).unwrap();
        assert!(library.was_damaged(), "it asks until there is an answer");

        let copy = library.own_copies().unwrap()[0].created_at;
        assert_eq!(library.restore(&library.own_copy_path(copy), b"").unwrap(), NOTHING_LOST);
        assert_eq!(titles(&library), ["One"]);
        assert!(!library.was_damaged());
    }
}

#[test]
fn a_sound_or_a_new_library_is_not_damaged() {
    let dir = with_own_copy();
    assert!(!Library::open(dir.path()).unwrap().was_damaged());
    assert!(!dir.path().join("damaged").exists());

    // an empty file and no copies = the program was closed in its first moment
    let new = tempfile::tempdir().unwrap();
    fs::write(new.path().join("maqros.db"), "").unwrap();
    assert!(!Library::open(new.path()).unwrap().was_damaged());

    let other = with_own_copy();
    fs::write(other.path().join("maqros.db"), "nothing").unwrap();
    let library = Library::open(other.path()).unwrap();
    library.forget_damage().unwrap();
    drop(library);
    assert!(!Library::open(other.path()).unwrap().was_damaged());
}

#[test]
fn a_copy_is_made_before_the_tables_change() {
    let (dir, mut library) = empty();
    book(&mut library, "One");
    drop(library);
    assert!(Library::open(dir.path()).unwrap().own_copies().unwrap().is_empty(), "nothing changes now");
    // as it was before the trash and the passwords of catalogs came
    let old = tempfile::tempdir().unwrap();
    let db = rusqlite::Connection::open(old.path().join("maqros.db")).unwrap();
    db.execute_batch(include_str!("../migrations/001_start.sql")).unwrap();
    db.execute_batch(
        "INSERT INTO books (id, sha256, file_name, title, format, size_bytes, created_at, updated_at)
           VALUES ('0b9f7a52-6f0e-4b77-9d0c-3c8f4f1f2a11', 'hash', 'a.pdf', 'Old', 'pdf', 3, 1, 2);
         PRAGMA user_version = 1;",
    )
    .unwrap();
    drop(db);
    let mut library = Library::open(old.path()).unwrap();
    let copies = library.own_copies().unwrap();
    assert_eq!(copies.len(), 1);
    book(&mut library, "New");
    library.restore(&library.own_copy_path(copies[0].created_at), b"").unwrap();
    assert_eq!(titles(&library), ["Old"]);
    drop(library);
    assert_eq!(Library::open(old.path()).unwrap().own_copies().unwrap().len(), 1);
}

fn backup_with_audio(library: &Library, out: &TempDir) -> PathBuf {
    let path = out.path().join("audio.zip");
    assert_eq!(library.backup(true, true).unwrap().write(&path, b"").unwrap(), 0);
    path
}

#[test]
fn recordings_only_when_the_reader_wants() {
    let (_old, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    let (heard, trashed) = (audiobook(&mut library, "Heard", 2), audiobook(&mut library, "Trashed", 1));
    library.delete_book(&trashed.id).unwrap();
    assert_eq!(library.audio_size().unwrap(), heard.size_bytes + trashed.size_bytes);

    let path = backup(&library, &out, true);
    assert!(unzip(&path).iter().all(|(name, _)| !name.starts_with("audio/") && !name.starts_with("books/")));
    let (_new, mut other) = empty();
    // the book in the trash is not whole either
    assert_eq!(other.restore(&path, b"").unwrap(), Restored { missing: 2, ..NOTHING_LOST });
    assert_eq!(titles(&other), ["Heard"]);
    assert!(!other.audio(&heard.id).unwrap().here);
    assert_eq!(other.audio_size().unwrap(), 0);

    let path = backup_with_audio(&library, &out);
    let (_new, mut other) = empty();
    assert_eq!(other.restore(&path, b"").unwrap(), NOTHING_LOST);
    assert!(other.audio(&heard.id).unwrap().here);
    for part in 0..2 {
        let read = |library: &Library| fs::read(library.audio_part(&heard.id, part).unwrap()).unwrap();
        assert_eq!(read(&other), read(&library));
    }
    assert!(other.restore_book(&trashed.id).is_ok());
}

#[test]
fn a_copy_without_recordings_finds_them_here() {
    let (_dir, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    let heard = audiobook(&mut library, "Heard", 2);
    let path = backup(&library, &out, true);
    library.set_audio_speed(&heard.id, 2.0).unwrap();
    audiobook(&mut library, "Later", 1);
    assert_eq!(library.restore(&path, b"").unwrap(), NOTHING_LOST);
    let audio = library.audio(&heard.id).unwrap();
    assert!(audio.here && audio.speed == 1.0);
    library.undo_restore(b"").unwrap();
    assert_eq!(titles(&library), ["Heard", "Later"]);
    assert!(library.books().unwrap().iter().all(|book| library.audio(&book.id).unwrap().here));
}

#[test]
fn a_recording_that_is_away_is_told() {
    let (dir, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    let heard = audiobook(&mut library, "Heard", 2);
    fs::remove_file(dir.path().join("audio").join(&heard.id).join("002.mp3")).unwrap();
    let path = out.path().join("copy.zip");
    assert_eq!(library.backup(true, true).unwrap().write(&path, b"").unwrap(), 1);
    assert_eq!(library.backup(true, false).unwrap().write(&path, b"").unwrap(), 0); // nobody asked for it
}

#[test]
fn strange_names_of_recordings_stay_in_the_zip() {
    let (_old, mut library) = empty();
    let out = tempfile::tempdir().unwrap();
    let heard = audiobook(&mut library, "Heard", 1);
    let path = backup_with_audio(&library, &out);
    let mut files = unzip(&path);
    let bad = ["../../x.mp3", "999.mp3", "001.exe", "1.mp3", "001.mp3/x", "", "002.mp3"];
    files.extend(bad.map(|name| (format!("audio/{}/{name}", heard.id), b"bad".to_vec())));
    files.push(("audio/other/001.mp3".into(), b"bad".to_vec()));
    zip(&path, &files);
    let (new, mut other) = empty();
    assert_eq!(other.restore(&path, b"").unwrap(), NOTHING_LOST);
    let names = |path: PathBuf| -> Vec<String> {
        fs::read_dir(path).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect()
    };
    assert_eq!(names(new.path().join("audio")), std::slice::from_ref(&heard.id));
    assert_eq!(names(new.path().join("audio").join(&heard.id)), ["001.mp3"]);
    assert!(!new.path().join("x.mp3").exists());

    // a list of parts from a stranger
    with_database(&path, r#"UPDATE audio SET parts = '[{"seconds":1,"size":3,"ending":"../../x"}]'"#);
    let (_new, mut other) = empty();
    assert_eq!(status(other.restore(&path, b"")), 400);
}
