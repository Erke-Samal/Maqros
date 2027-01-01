// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! The samples are three seconds of silence:
//! ffmpeg -f lavfi -t 3 -i anullsrc=r=22050:cl=mono -i meta.txt -i cover.jpg -map 0:a -map 2:v -map_metadata 1
//!   -map_chapters 1 -c:a aac -b:a 16k -c:v copy -disposition:v attached_pic -fflags +bitexact -f ipod chapters.m4b
//! track.m4b is the same without the picture and with -movflags disable_chpl, chapters.mp3 is libmp3lame,
//! bare.mp3 has no tags: -map_metadata -1 -id3v2_version 0
use maqros_core::{AudioFile, audio_ending, audio_picture, read_audio};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;

fn sample(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/files/audio").join(name)
}

fn bytes(name: &str) -> Vec<u8> {
    fs::read(sample(name)).unwrap()
}

fn read(data: &[u8], name: &str) -> Result<AudioFile, maqros_core::Error> {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(name);
    fs::write(&path, data).unwrap();
    let result = read_audio(&path);
    drop(audio_picture(&path));
    result
}

fn replace(data: &mut [u8], from: &[u8], to: &[u8]) {
    let at = data.windows(from.len()).position(|part| part == from).expect("the bytes are there");
    data[at..at + to.len()].copy_from_slice(to);
}

fn chapters(file: &AudioFile) -> Vec<(&str, f64)> {
    file.chapters.iter().map(|chapter| (chapter.title.as_str(), chapter.start)).collect()
}

/// A tag of version 2.3 with texts of one byte for a letter.
fn old_tag(frames: &[(&str, &[u8])]) -> Vec<u8> {
    let mut body = Vec::new();
    for (id, text) in frames {
        body.extend(id.as_bytes());
        body.extend((text.len() as u32 + 1).to_be_bytes());
        body.extend([0, 0, 0]);
        body.extend(*text);
    }
    let size = body.len() as u32;
    let mut tag = b"ID3\x03\x00\x00".to_vec();
    tag.extend([21, 14, 7, 0].map(|shift| (size >> shift) as u8 & 0x7f));
    tag.extend(body);
    tag
}

#[test]
fn reads_an_m4b() {
    let file = read_audio(&sample("chapters.m4b")).unwrap();
    assert!((file.seconds - 3.0).abs() < 0.1, "{}", file.seconds);
    assert_eq!(file.album.as_deref(), Some("Дюна"));
    assert_eq!(file.title.as_deref(), Some("Дюна (полностью)"));
    assert_eq!(file.author.as_deref(), Some("Фрэнк Герберт"));
    assert_eq!(file.narrator.as_deref(), Some("Иван Чтец"));
    assert_eq!(chapters(&file), [("Начало", 0.0), ("Буря", 1.5)]);
}

#[test]
fn the_own_mark_of_a_narrator() {
    let mut data = bytes("chapters.m4b");
    replace(&mut data, b"\xa9wrt", b"\xa9nrt");
    assert_eq!(read(&data, "a.m4b").unwrap().narrator.as_deref(), Some("Иван Чтец"));
}

#[test]
fn reads_chapters_of_quicktime() {
    let file = read_audio(&sample("track.m4b")).unwrap();
    assert_eq!(chapters(&file), [("Начало", 0.0), ("Буря", 1.5)]);
}

#[test]
fn reads_chapters_of_mp3() {
    let file = read_audio(&sample("chapters.mp3")).unwrap();
    assert!((file.seconds - 3.0).abs() < 0.1, "{}", file.seconds);
    assert_eq!(file.author.as_deref(), Some("Фрэнк Герберт"));
    assert_eq!(chapters(&file), [("Начало", 0.0), ("Буря", 1.5)]);
}

#[test]
fn reads_an_mp3_in_old_russian() {
    // "Дюна", "Ёж №1" and "Größe" in the codes of their time
    let tag = old_tag(&[
        ("TALB", b"\xc4\xfe\xed\xe0"),
        ("TIT2", b"\xa8\xe6 \xb91"),
        ("TPE1", b"Gr\xf6\xdfe"),
        ("TRCK", b"7/12"),
    ]);
    let file = read(&[tag, bytes("bare.mp3")].concat(), "a.mp3").unwrap();
    assert_eq!(file.album.as_deref(), Some("Дюна"));
    assert_eq!(file.title.as_deref(), Some("Ёж №1"));
    assert_eq!(file.author.as_deref(), Some("Größe"));
    assert_eq!(file.track, Some(7));
}

#[test]
fn no_tags() {
    let file = read_audio(&sample("bare.mp3")).unwrap();
    assert!((file.seconds - 3.0).abs() < 0.1);
    assert_eq!((file.album, file.title, file.author, file.chapters.len()), (None, None, None, 0));
}

#[test]
fn picture_comes_out() {
    for name in ["chapters.m4b", "chapters.mp3"] {
        assert!(audio_picture(&sample(name)).unwrap().unwrap().starts_with(b"\xff\xd8"), "{name}");
    }
    assert!(audio_picture(&sample("bare.mp3")).unwrap().is_none());
}

#[test]
fn protected() {
    let mut shop = bytes("chapters.m4b");
    replace(&mut shop, b"ftypM4A ", b"ftypaax ");
    let mut track = bytes("chapters.m4b");
    replace(&mut track, b"mp4a", b"drms");
    for data in [shop, track] {
        let error = read(&data, "a.m4b").unwrap_err();
        assert_eq!((error.status, error.message.as_str()), (400, "this audiobook is protected by its shop"));
    }
}

#[test]
fn broken_files_are_errors() {
    for name in ["chapters.m4b", "track.m4b", "chapters.mp3", "bare.mp3"] {
        let data = bytes(name);
        for size in (0..data.len()).step_by(97) {
            drop(read(&data[..size], name));
        }
        for at in (0..data.len()).step_by(7) {
            for wrong in [0xff, 0x7f, 0] {
                let mut data = data.clone();
                data[at] = wrong;
                if let Ok(file) = read(&data, name) {
                    assert!(file.seconds.is_finite() && file.seconds > 0.0, "{name} {at}");
                    assert!(file.chapters.iter().all(|chapter| chapter.start.is_finite() && chapter.start >= 0.0));
                }
            }
        }
    }
}

#[test]
fn a_lying_size() {
    let mut data = bytes("chapters.m4b");
    let at = data.windows(4).position(|part| part == b"moov").unwrap() - 4;
    data[at..at + 4].copy_from_slice(&u32::MAX.to_be_bytes());
    assert!(read(&data, "a.m4b").is_err());

    // a real file of 3 GB that is only a header
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.m4b");
    let mut file = File::create(&path).unwrap();
    file.write_all(b"\0\0\0\x10ftypM4B \0\0\0\0\xb0\0\0\0moov").unwrap();
    file.set_len(3 << 30).unwrap();
    assert!(read_audio(&path).is_err());
}

#[test]
fn not_audio() {
    assert_eq!(audio_ending(b"Once upon a time", "a.mp3"), None);
    assert_eq!(
        audio_ending("\u{feff}Текст".encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>().as_slice(), "a.mp3"),
        None
    );
    assert_eq!(audio_ending(&bytes("chapters.mp3"), "a.epub"), None);
    assert_eq!(audio_ending(b"", "a.mp3"), None);
}

#[test]
fn endings() {
    assert_eq!(audio_ending(&bytes("chapters.mp3"), "a.MP3"), Some("mp3"));
    assert_eq!(audio_ending(&bytes("bare.mp3"), "a.mp3"), Some("mp3"));
    assert_eq!(audio_ending(&bytes("chapters.m4b"), "a.m4b"), Some("m4b"));
    assert_eq!(audio_ending(&bytes("chapters.m4b"), "a.m4a"), Some("m4a"));
    // the bytes know better than the name
    assert_eq!(audio_ending(&bytes("chapters.mp3"), "a.m4b"), Some("mp3"));
    assert_eq!(audio_ending(&bytes("chapters.m4b"), "a.mp3"), Some("m4a"));
}
