// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;
use common::{book, empty, note, sql, status};
use maqros_core::{Library, NewBook, NewNote, books_in};
use std::fs::{self, File};
use std::path::Path;
use std::time::{Duration, SystemTime};
use tempfile::TempDir;

/// All files, also the hidden ones, with / between the parts.
fn names(dir: &Path) -> Vec<String> {
    let mut names = Vec::new();
    for entry in fs::read_dir(dir).unwrap().map(Result::unwrap) {
        let name = entry.file_name().into_string().unwrap();
        if entry.path().is_dir() {
            names.extend(self::names(&entry.path()).into_iter().map(|inside| format!("{name}/{inside}")));
        } else {
            names.push(name);
        }
    }
    names.sort();
    names
}

/// A file that was copied a while ago.
fn put(folder: &TempDir, name: &str, data: &[u8]) {
    let path = folder.path().join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, data).unwrap();
    File::options().write(true).open(path).unwrap().set_modified(SystemTime::now() - Duration::from_secs(60)).unwrap();
}

fn new_names(library: &mut Library) -> Vec<String> {
    library.new_files().unwrap().into_iter().map(|file| file.name).collect()
}

fn text(library: &Library, id: &str) -> String {
    String::from_utf8(library.read_part(id, 0, u64::MAX).unwrap()).unwrap()
}

#[test]
fn books_move_to_the_folder_and_back() {
    let (dir, mut library) = empty();
    let folder = tempfile::tempdir().unwrap();
    let first = book(&mut library, "Абай жолы");
    let second = book(&mut library, "A/B: C");
    let here = book(&mut library, "Already there");
    put(&folder, "old/my name.pdf", b"%PDF-Already there");

    library.set_books_folder(Some(folder.path())).unwrap();
    assert_eq!(names(folder.path()), ["A B C.pdf", "old/my name.pdf", "Абай жолы.pdf"]);
    assert!(names(&dir.path().join("books")).is_empty());
    let third = book(&mut library, "Third");
    drop(library);

    let mut library = Library::open(dir.path()).unwrap();
    for (book, data) in
        [(&first, "%PDF-Абай жолы"), (&second, "%PDF-A/B: C"), (&here, "%PDF-Already there"), (&third, "%PDF-Third")]
    {
        assert_eq!(text(&library, &book.id), data);
    }
    assert!(new_names(&mut library).is_empty());

    library.set_books_folder(None).unwrap();
    assert_eq!(names(&dir.path().join("books")).len(), 4);
    assert_eq!(names(folder.path()).len(), 4, "a folder of the reader is never emptied");
    assert_eq!(text(&library, &third.id), "%PDF-Third");
    library.set_books_folder(Some(folder.path())).unwrap();
    assert_eq!(names(folder.path()).len(), 4, "no second copies");
}

#[test]
fn a_new_file_becomes_a_book() {
    let (_dir, mut library) = empty();
    let folder = tempfile::tempdir().unwrap();
    library.set_books_folder(Some(folder.path())).unwrap();
    put(&folder, "Physics/new.pdf", b"%PDF-new");
    put(&folder, "letter.docx", b"PK\x03\x04");
    put(&folder, ".stversions/old.pdf", b"%PDF-old");
    fs::write(folder.path().join("still copying.pdf"), b"%PDF-1").unwrap();
    assert_eq!(new_names(&mut library), ["Physics/new.pdf"]);

    assert!(library.is_new("Physics/new.pdf").unwrap());
    assert_eq!(library.read_new_file("Physics/new.pdf", 0, u64::MAX).unwrap(), b"%PDF-new");
    assert_eq!(library.read_new_file("Physics/new.pdf", 5, 7).unwrap(), b"ne");
    let book = library.add_file("Physics/new.pdf", "New", Some("Me")).unwrap();
    assert_eq!((book.title.as_str(), book.format.as_str(), book.size_bytes), ("New", "pdf", 8));
    assert_eq!(text(&library, &book.id), "%PDF-new");
    assert!(new_names(&mut library).is_empty());
    assert!(folder.path().join("Physics/new.pdf").is_file());
}

#[test]
fn the_window_reads_only_new_books_of_the_folder() {
    let (dir, mut library) = empty();
    let folder = tempfile::tempdir().unwrap();
    library.set_books_folder(Some(folder.path())).unwrap();
    put(&folder, "a.txt", b"secret");
    library.new_files().unwrap();
    let outside = dir.path().join("maqros.db");
    for name in ["a.txt", "../a.pdf", "/etc/passwd", outside.to_str().unwrap()] {
        assert_eq!(status(library.read_new_file(name, 0, 9)), 404, "{name}");
        assert_eq!(status(library.is_new(name)), 404, "{name}");
        assert_eq!(status(library.add_file(name, "T", None)), 404, "{name}");
    }
}

#[test]
fn renamed_changed_and_copied_files_are_the_same_book() {
    let (_dir, mut library) = empty();
    let folder = tempfile::tempdir().unwrap();
    library.set_books_folder(Some(folder.path())).unwrap();
    let book = book(&mut library, "One");
    library
        .add_note(NewNote { book_id: Some(book.id.clone()), position: Some("p".into()), ..note("bookmark") })
        .unwrap();
    let path = folder.path().join("One.pdf");

    fs::remove_file(&path).unwrap();
    assert_eq!(status(library.read_part(&book.id, 0, 8)), 410);
    put(&folder, "shelf/Two.pdf", b"%PDF-One");
    assert_eq!(new_names(&mut library), ["shelf/Two.pdf"]);
    assert!(!library.is_new("shelf/Two.pdf").unwrap());
    assert_eq!(text(&library, &book.id), "%PDF-One");

    put(&folder, "copy.pdf", b"%PDF-One");
    assert_eq!(new_names(&mut library), ["copy.pdf"]);
    assert!(!library.is_new("copy.pdf").unwrap());
    assert!(new_names(&mut library).is_empty(), "a second copy is not offered again");

    put(&folder, "shelf/Two.pdf", b"%PDF-One with a new title");
    assert!(new_names(&mut library).is_empty());
    assert_eq!(text(&library, &book.id), "%PDF-One with a new title");
    assert_eq!(library.books().unwrap().len(), 1);
    assert_eq!(library.notes(Some(&book.id)).unwrap().len(), 1);
}

#[test]
fn a_text_becomes_a_book_only_by_hand() {
    let (_dir, mut library) = empty();
    let folder = tempfile::tempdir().unwrap();
    library.set_books_folder(Some(folder.path())).unwrap();
    put(&folder, "notes/my note.md", b"# Note");
    put(&folder, "LICENSE.txt", b"words");
    assert!(new_names(&mut library).is_empty());

    let new = NewBook { file_name: "a.txt".into(), title: "One".into(), author: None };
    let book = library.add_book(new, b"story").unwrap(); // as long as the license
    assert!(new_names(&mut library).is_empty());
    fs::remove_file(folder.path().join("One.txt")).unwrap();
    put(&folder, "shelf/Two.txt", b"story");
    assert!(new_names(&mut library).is_empty());
    assert_eq!(text(&library, &book.id), "story");
    assert_eq!(library.books().unwrap().len(), 1);
}

#[test]
fn a_deleted_book_can_be_taken_back() {
    let (dir, mut library) = empty();
    let folder = tempfile::tempdir().unwrap();
    library.set_books_folder(Some(folder.path())).unwrap();
    let id = book(&mut library, "One").id;
    library.delete_book(&id).unwrap();
    assert_eq!(names(folder.path()), [".deleted/One.pdf"]);
    assert!(new_names(&mut library).is_empty());

    put(&folder, "One.pdf", b"%PDF-One");
    assert_eq!(new_names(&mut library), ["One.pdf"]);
    assert!(library.is_new("One.pdf").unwrap());
    library.add_file("One.pdf", "One", None).unwrap();
    drop(library);
    let library = Library::open(dir.path()).unwrap();
    assert_eq!(text(&library, &id), "%PDF-One");
}

#[test]
fn a_disk_that_is_not_here() {
    let (dir, mut library) = empty();
    let place = tempfile::tempdir().unwrap();
    let folder = place.path().join("disk");
    fs::create_dir(&folder).unwrap();
    library.set_books_folder(Some(&folder)).unwrap();
    let id = book(&mut library, "One").id;
    drop(library);
    fs::rename(&folder, place.path().join("away")).unwrap();

    let mut library = Library::open(dir.path()).unwrap();
    assert_eq!(library.books().unwrap().len(), 1);
    assert_eq!(status(library.new_files()), 410);
    assert_eq!(status(library.read_part(&id, 0, 5)), 410);
    assert_eq!(status(library.delete_book(&id)), 410);
    assert_eq!(library.books().unwrap().len(), 1, "it can't be deleted while its file is away");
    assert!(!folder.exists(), "an empty folder in place of the disk would hide the books");
    fs::rename(place.path().join("away"), &folder).unwrap();
    assert_eq!(text(&library, &id), "%PDF-One");
}

#[test]
fn a_wrong_folder_and_a_failed_move_change_nothing() {
    let (dir, mut library) = empty();
    let id = book(&mut library, "One").id;
    for folder in [dir.path(), dir.path().parent().unwrap(), &dir.path().join("books")] {
        assert_eq!(status(library.set_books_folder(Some(folder))), 400);
    }
    let folder = tempfile::tempdir().unwrap();
    sql(&dir).execute_batch("CREATE TRIGGER no BEFORE UPDATE ON books BEGIN SELECT RAISE(FAIL, 'no'); END").unwrap();
    assert!(library.set_books_folder(Some(folder.path())).is_err());
    assert!(names(folder.path()).is_empty());
    assert_eq!(library.books_folder(), None);
    assert_eq!(text(&library, &id), "%PDF-One");
}

#[test]
fn many_books_from_any_folder() {
    let (_dir, mut library) = empty();
    let folder = tempfile::tempdir().unwrap();
    fs::create_dir_all(folder.path().join("Физика/.hidden")).unwrap();
    for (name, data) in [
        ("Физика/a.pdf", "%PDF-a"),
        ("Физика/the same.pdf", "%PDF-a"),
        ("Физика/.hidden/b.pdf", "%PDF-b"),
        ("README.txt", "words"),
        ("wrong.pdf", "words"),
    ] {
        fs::write(folder.path().join(name), data).unwrap();
    }
    let books = books_in(folder.path()).unwrap();
    let names: Vec<_> = books.iter().map(|book| (book.number, book.name.as_str(), book.size)).collect();
    assert_eq!(names, [(0, "wrong.pdf", 5), (1, "Физика/a.pdf", 6), (2, "Физика/the same.pdf", 6)]);
    assert_eq!(books[1].read(1, 100).unwrap(), b"PDF-a");

    assert!(!library.has_copy(&books[1]).unwrap());
    let book = library.add_found(&books[1], "A", Some("B")).unwrap();
    assert_eq!((book.title.as_str(), book.author.as_deref(), book.size_bytes), ("A", Some("B"), 6));
    assert!(library.has_copy(&books[2]).unwrap());
    assert_eq!(status(library.add_found(&books[2], "A", None)), 409);
    assert_eq!(status(library.add_found(&books[0], "A", None)), 400);
    assert_eq!(library.read_part(&book.id, 0, 6).unwrap(), b"%PDF-a");
    assert!(folder.path().join("Физика/a.pdf").is_file(), "the file of the reader stays");
}
