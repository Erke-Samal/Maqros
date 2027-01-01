// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod common;

use common::{empty, note, sql, status};
use maqros_core::{Book, FoundAudio, Library, NewBook, NewNote, audio_in, copy_audio};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

fn sample(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/files/audio").join(name)
}

/// A folder with recordings. Bytes at the end make every file another one, a player does not hear them.
fn folder(files: &[&str]) -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (i, name) in files.iter().enumerate() {
        let path = dir.path().join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut data = match name.rsplit_once('.').unwrap().1 {
            "mp3" => fs::read(sample("bare.mp3")).unwrap(),
            "m4b" | "m4a" => fs::read(sample("track.m4b")).unwrap(),
            _ => b"PK\x03\x04".to_vec(),
        };
        if name.ends_with(".mp3") {
            data.extend(vec![0; i]);
        } else {
            data.extend([0, 0, 0, 9 + i as u8, b'f', b'r', b'e', b'e']); // an empty box
            data.extend(vec![0; i + 1]);
        }
        fs::write(path, data).unwrap();
    }
    dir
}

fn found(dir: &TempDir) -> Vec<FoundAudio> {
    audio_in(&[dir.path().to_path_buf()]).unwrap()
}

fn titles(found: &[FoundAudio]) -> Vec<&str> {
    found.iter().map(|book| book.title.as_str()).collect()
}

fn add(library: &mut Library, found: &FoundAudio) -> maqros_core::Result<Book> {
    let copy = copy_audio(found, &library.audio_dir_for_new(), true, |_| true)?;
    library.add_audio(copy, &found.title, found.author.as_deref())
}

/// Names in the folder with the recordings.
fn stored(dir: &TempDir) -> Vec<String> {
    let entries = fs::read_dir(dir.path().join("audio")).unwrap();
    entries.map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect()
}

/// An ID3v1 tag at the end is enough for a title and a number.
fn tag(path: &Path, title: &str, track: u8) {
    let mut data = fs::read(path).unwrap();
    let mut end = [0u8; 128];
    end[..3].copy_from_slice(b"TAG");
    end[3..3 + title.len()].copy_from_slice(title.as_bytes());
    end[126] = track;
    end[127] = 255;
    data.extend(end);
    fs::write(path, data).unwrap();
}

/// The names of the chapters show the order.
fn chapters(library: &mut Library, found: &FoundAudio) -> Vec<String> {
    let book = add(library, found).unwrap();
    library.audio(&book.id).unwrap().chapters.into_iter().map(|chapter| chapter.title).collect()
}

#[test]
fn a_folder_is_one_book() {
    let dir = folder(&["Дюна/10. Конец.mp3", "Дюна/2. Пески.mp3", "Дюна/1. Буря.mp3", "Дюна/._1. Буря.mp3"]);
    let books = found(&dir);
    assert_eq!(titles(&books), ["Дюна"]);
    assert_eq!((books[0].files, books[0].number), (3, 0));
    assert!((books[0].seconds - 9.0).abs() < 0.2, "{}", books[0].seconds);
    let (_dir, mut library) = empty();
    assert_eq!(chapters(&mut library, &books[0]), ["Буря", "Пески", "Конец"]);
}

#[test]
fn discs_are_one_book() {
    let dir = folder(&["Дюна/CD2/01 Б.mp3", "Дюна/CD1/01 А.mp3", "Дюна/CD10/01 Г.mp3", "Дюна/Диск 3/01 В.mp3"]);
    let books = found(&dir);
    assert_eq!(titles(&books), ["Дюна"]);
    assert_eq!(books[0].files, 4);
    // a disc that was chosen alone still has the name of its book
    let one = audio_in(&[dir.path().join("Дюна/CD1")]).unwrap();
    assert_eq!((titles(&one), one[0].files), (vec!["Дюна"], 1));
    let (_dir, mut library) = empty();
    assert_eq!(chapters(&mut library, &books[0])[..3], ["А", "Б", "Г"]);
}

#[test]
fn other_folders_are_other_books() {
    let dir = folder(&["Герберт/Мессия/1.mp3", "Герберт/Дюна/1.mp3", "Герберт/Дюна/2.mp3"]);
    let books = found(&dir);
    assert_eq!(titles(&books), ["Дюна", "Мессия"]);
    assert_eq!(books.iter().map(|book| (book.number, book.files)).collect::<Vec<_>>(), [(0, 2), (1, 1)]);
}

#[test]
fn every_m4b_is_a_book() {
    let dir = folder(&["a.m4b", "b.m4b"]);
    let books = found(&dir);
    assert_eq!(books.len(), 2);
    assert_eq!((books[0].title.as_str(), books[0].author.as_deref()), ("Дюна", Some("Фрэнк Герберт")));
    assert_eq!(books[0].narrator.as_deref(), Some("Иван Чтец"));
}

#[test]
fn names_without_numbers() {
    let dir = folder(&["Дюна/Вторая.mp3", "Дюна/Третья.mp3", "Дюна/Первая.mp3"]);
    for (name, track) in [("Первая", 1), ("Вторая", 2), ("Третья", 3)] {
        tag(&dir.path().join(format!("Дюна/{name}.mp3")), "Dune", track);
    }
    let (_dir, mut library) = empty();
    // one title for every file says nothing, the names are better
    assert_eq!(chapters(&mut library, &found(&dir)[0]), ["Первая", "Вторая", "Третья"]);
}

#[test]
fn a_prologue_without_a_number() {
    let dir = folder(&["Дюна/Глава 1.mp3", "Дюна/Глава 2.mp3", "Дюна/Пролог.mp3"]);
    for (name, track) in [("Пролог", 1), ("Глава 1", 2), ("Глава 2", 3)] {
        tag(&dir.path().join(format!("Дюна/{name}.mp3")), "", track);
    }
    let (_dir, mut library) = empty();
    assert_eq!(chapters(&mut library, &found(&dir)[0]), ["Пролог", "Глава 1", "Глава 2"]);
}

#[test]
fn a_text_book_between() {
    let dir = folder(&["Дюна/1.mp3", "Дюна/Дюна.epub"]);
    let books = found(&dir);
    assert_eq!((books.len(), books[0].files), (1, 1));
    assert!(audio_in(&[dir.path().join("Дюна/Дюна.epub")]).unwrap().is_empty());
}

#[test]
fn chosen_files() {
    let dir = folder(&["Загрузки/01.mp3", "Загрузки/02.mp3", "Загрузки/Дюна.mp3", "Загрузки/другое.mp3"]);
    let path = |name: &str| dir.path().join("Загрузки").join(name);
    let two = audio_in(&[path("02.mp3"), path("01.mp3")]).unwrap();
    assert_eq!((two.len(), two[0].files), (1, 2));
    // the folder of a single file is often only the downloads
    assert_eq!(titles(&audio_in(&[path("Дюна.mp3")]).unwrap()), ["Дюна"]);
    // the folder and a file from it
    let all = audio_in(&[dir.path().to_path_buf(), path("01.mp3")]).unwrap();
    assert_eq!((all.len(), all[0].files), (1, 4));
}

#[test]
fn one_broken_file() {
    let dir = folder(&["Дюна/1.mp3", "Дюна/2.mp3", "Дюна/3.mp3"]);
    fs::write(dir.path().join("Дюна/2.mp3"), b"not a sound").unwrap();
    let error = audio_in(&[dir.path().to_path_buf()]).err().unwrap();
    assert_eq!(error.status, 400);
    assert!(error.message.contains("2.mp3"), "{}", error.message);
}

#[test]
fn a_cover_from_the_file_or_beside_it() {
    let dir = folder(&["Дюна/CD1/1.mp3", "Мессия/1.mp3"]);
    fs::write(dir.path().join("Дюна/Folder.JPG"), b"\xff\xd8 picture").unwrap();
    let books = found(&dir);
    assert_eq!(books[0].cover().unwrap().unwrap(), b"\xff\xd8 picture");
    assert!(books[1].cover().unwrap().is_none());
    let inside = audio_in(&[sample("chapters.m4b")]).unwrap();
    assert!(inside[0].cover().unwrap().is_some());
}

#[test]
fn add_and_read() {
    let from = folder(&["Дюна/1.mp3", "Дюна/2.mp3", "Дюна/3.mp3"]);
    let (dir, mut library) = empty();
    let mut told = Vec::new();
    let found = found(&from);
    let copy = copy_audio(&found[0], &library.audio_dir_for_new(), true, |done| {
        told.push(done);
        true
    })
    .unwrap();
    library.add_audio(copy, " Дюна ", Some("Фрэнк Герберт")).unwrap();
    assert_eq!(told.last(), Some(&found[0].size));

    let book = library.books().unwrap().remove(0);
    assert_eq!((book.title.as_str(), book.format.as_str()), ("Дюна", "mp3"));
    assert_eq!(book.size_bytes, found[0].size);
    assert!((book.audio_seconds.unwrap() - 9.0).abs() < 0.2);
    let audio = library.audio(&book.id).unwrap();
    assert_eq!((audio.parts.len(), audio.chapters.len()), (3, 3));
    assert_eq!((audio.speed, audio.here, audio.listened_at), (1.0, true, None));
    assert_eq!((audio.chapters[2].part, audio.chapters[2].start), (2, 0.0));
    assert_eq!(audio.chapters[2].title, ""); // only a number in the name, the page writes its own words
    let part = library.audio_part(&book.id, 2).unwrap();
    assert!(part.ends_with(format!("{}/003.mp3", book.id)));
    assert_eq!(fs::read(part).unwrap(), fs::read(from.path().join("Дюна/3.mp3")).unwrap());
    assert_eq!(stored(&dir), std::slice::from_ref(&book.id));

    library.save_progress(&book.id, "1:2.5", 0.5).unwrap();
    assert!(library.audio(&book.id).unwrap().listened_at.is_some());
    let text = common::book(&mut library, "Text");
    assert_eq!(text.audio_seconds, None);
    assert_eq!(status(library.audio(&text.id)), 404);
}

#[test]
fn chapters_inside_the_file() {
    let (_dir, mut library) = empty();
    let book = add(&mut library, &audio_in(&[sample("chapters.m4b")]).unwrap()[0]).unwrap();
    assert_eq!(book.format, "m4b");
    let audio = library.audio(&book.id).unwrap();
    assert!(audio.chapters.len() > 1);
    assert!(audio.chapters.iter().all(|chapter| chapter.part == 0));
    assert_eq!(audio.narrator.as_deref(), Some("Иван Чтец"));
}

#[test]
fn same_book_with_other_names() {
    let from = folder(&["Дюна/1.mp3", "Дюна/2.mp3"]);
    let (dir, mut library) = empty();
    add(&mut library, &found(&from)[0]).unwrap();
    fs::rename(from.path().join("Дюна/1.mp3"), from.path().join("Дюна/01 Буря.mp3")).unwrap();
    assert_eq!(status(add(&mut library, &found(&from)[0])), 409);
    assert_eq!(stored(&dir).len(), 1);
}

#[test]
fn one_file_or_a_folder_with_it() {
    let from = folder(&["Дюна/1.mp3"]);
    let (_dir, mut library) = empty();
    add(&mut library, &audio_in(&[from.path().join("Дюна/1.mp3")]).unwrap()[0]).unwrap();
    assert_eq!(status(add(&mut library, &found(&from)[0])), 409);
}

#[test]
fn cancelled() {
    let from = folder(&["Дюна/1.mp3", "Дюна/2.mp3"]);
    let (dir, library) = empty();
    let mut calls = 0;
    let copy = copy_audio(&found(&from)[0], &library.audio_dir_for_new(), true, |_| {
        calls += 1;
        calls < 2
    });
    assert_eq!(status(copy), 499);
    assert!(stored(&dir).is_empty());
    assert!(from.path().join("Дюна/1.mp3").is_file());
}

#[test]
fn a_copy_that_breaks_in_the_middle() {
    let from = folder(&["Дюна/1.mp3", "Дюна/2.mp3"]);
    let (dir, library) = empty();
    let copy = copy_audio(&found(&from)[0], &library.audio_dir_for_new(), true, |_| {
        drop(fs::remove_file(from.path().join("Дюна/2.mp3")));
        true
    });
    assert!(copy.is_err());
    assert!(stored(&dir).is_empty());
    assert!(library.books().unwrap().is_empty());
}

#[test]
fn a_copy_nobody_wanted() {
    let from = folder(&["Дюна/1.mp3"]);
    let (dir, library) = empty();
    drop(copy_audio(&found(&from)[0], &library.audio_dir_for_new(), true, |_| true).unwrap());
    assert!(stored(&dir).is_empty());
}

#[test]
fn files_of_a_phone_move() {
    let from = folder(&["Дюна/1.mp3"]);
    let (_dir, mut library) = empty();
    let copy = copy_audio(&found(&from)[0], &library.audio_dir_for_new(), false, |_| true).unwrap();
    let book = library.add_audio(copy, "Дюна", None).unwrap();
    assert!(library.audio(&book.id).unwrap().here);
    assert!(!from.path().join("Дюна/1.mp3").exists());
}

#[test]
fn files_come_back() {
    let from = folder(&["Дюна/1.m4a", "Дюна/2.m4a"]);
    let (dir, mut library) = empty();
    let book = add(&mut library, &found(&from)[0]).unwrap();
    library.save_progress(&book.id, "1:2.5", 0.8).unwrap();
    library.set_audio_speed(&book.id, 1.5).unwrap();
    let new = NewNote { book_id: Some(book.id.clone()), position: Some("0:1".into()), ..note("bookmark") };
    library.add_note(new).unwrap();
    fs::remove_file(dir.path().join("audio").join(&book.id).join("002.m4a")).unwrap();
    assert!(!library.audio(&book.id).unwrap().here);
    assert_eq!(status(library.audio_part(&book.id, 1)), 410);

    let again = add(&mut library, &found(&from)[0]).unwrap();
    assert_eq!((again.id.as_str(), again.position.as_deref()), (book.id.as_str(), Some("1:2.5")));
    let audio = library.audio(&book.id).unwrap();
    assert_eq!((audio.here, audio.speed), (true, 1.5));
    assert_eq!(library.notes(Some(&book.id)).unwrap().len(), 1);
    assert_eq!(stored(&dir), [book.id]);
}

#[test]
fn the_same_file_with_another_ending_comes_back() {
    let from = folder(&["Дюна.m4b"]);
    let (dir, mut library) = empty();
    let book = add(&mut library, &found(&from)[0]).unwrap();
    fs::remove_dir_all(dir.path().join("audio").join(&book.id)).unwrap();
    fs::rename(from.path().join("Дюна.m4b"), from.path().join("Дюна.m4a")).unwrap();
    add(&mut library, &found(&from)[0]).unwrap();
    assert!(library.audio(&book.id).unwrap().here);
}

#[test]
fn a_deleted_book_added_again_is_new() {
    let from = folder(&["Дюна/1.mp3"]);
    let (_dir, mut library) = empty();
    let book = add(&mut library, &found(&from)[0]).unwrap();
    library.set_audio_speed(&book.id, 2.0).unwrap();
    library.delete_book(&book.id).unwrap();
    library.forget_book(&book.id).unwrap();
    add(&mut library, &found(&from)[0]).unwrap();
    let audio = library.audio(&book.id).unwrap();
    assert_eq!((audio.here, audio.speed), (true, 1.0));
}

#[test]
fn wrong_parts() {
    let from = folder(&["Дюна/1.mp3"]);
    let (_dir, mut library) = empty();
    let book = add(&mut library, &found(&from)[0]).unwrap();
    assert_eq!(status(library.audio_part(&book.id, 99)), 404);
    assert_eq!(status(library.audio_part("../x", 0)), 404);
}

#[test]
fn speed_and_real_length() {
    let from = folder(&["Дюна/1.mp3", "Дюна/2.mp3"]);
    let (_dir, mut library) = empty();
    let book = add(&mut library, &found(&from)[0]).unwrap();
    for speed in [0.0, 0.4, 3.1, f64::NAN] {
        assert_eq!(status(library.set_audio_speed(&book.id, speed)), 400);
    }
    for seconds in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(status(library.set_part_seconds(&book.id, 0, seconds)), 400);
    }
    assert_eq!(status(library.set_part_seconds(&book.id, 2, 5.0)), 404);
    let second = library.audio(&book.id).unwrap().parts[1].seconds;
    library.set_part_seconds(&book.id, 0, 5.0).unwrap();
    assert_eq!(library.audio(&book.id).unwrap().parts[0].seconds, 5.0);
    assert!((library.book(&book.id).unwrap().audio_seconds.unwrap() - 5.0 - second).abs() < 1e-9);
}

#[test]
fn a_recording_is_not_a_book_to_read() {
    let (_dir, mut library) = empty();
    let new = NewBook { file_name: "a.mp3".into(), title: "A".into(), author: None };
    assert_eq!(status(library.add_book(new, &fs::read(sample("bare.mp3")).unwrap())), 400);
}

#[test]
fn a_recording_has_no_text_to_ask_for() {
    let from = folder(&["Дюна/1.mp3"]);
    let (_dir, mut library) = empty();
    add(&mut library, &found(&from)[0]).unwrap();
    assert!(library.books_to_ask().unwrap().is_empty());
}

#[test]
fn half_a_copy_from_an_old_crash() {
    let (dir, library) = empty();
    drop(library);
    let old = dir.path().join("audio/.new-old");
    let fresh = dir.path().join("audio/.new-fresh");
    fs::create_dir(&old).unwrap();
    fs::create_dir(&fresh).unwrap();
    let time = std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 24 * 3600);
    let mut open = fs::File::options();
    open.read(true);
    #[cfg(windows)] // a folder opens only with FILE_FLAG_BACKUP_SEMANTICS
    std::os::windows::fs::OpenOptionsExt::custom_flags(open.write(true), 0x0200_0000);
    open.open(&old).unwrap().set_modified(time).unwrap();
    drop(Library::open(dir.path()).unwrap());
    assert!(!old.exists() && fresh.exists());
    let count: i64 = sql(&dir).query_row("SELECT COUNT(*) FROM audio", [], |row| row.get(0)).unwrap();
    assert_eq!(count, 0);
}

#[test]
fn one_damaged_book_does_not_stop_the_others() {
    let dir = tempfile::tempdir().unwrap();
    fs::copy(sample("chapters.m4b"), dir.path().join("good.m4b")).unwrap();
    fs::write(dir.path().join("bad.m4b"), "not a sound").unwrap();
    let found = audio_in(&[dir.path().to_path_buf()]).unwrap();
    assert_eq!(found.len(), 2);
    assert!(found[0].problem.as_ref().unwrap().ends_with("bad.m4b") && found[0].title == "bad");
    assert!(found[1].problem.is_none());
    let to = tempfile::tempdir().unwrap();
    assert_eq!(maqros_core::copy_audio(&found[0], to.path(), true, |_| true).err().unwrap().status, 400);

    fs::remove_file(dir.path().join("good.m4b")).unwrap();
    assert_eq!(audio_in(&[dir.path().to_path_buf()]).err().unwrap().status, 400);
}
