// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Books to listen to among files and folders, and their copy. The library is not needed here, so it is free
//! while gigabytes are being copied.
use crate::audio::{Chapter, Part, part_name};
use crate::audio_file::{AudioFile, audio_ending, audio_picture, read_audio};
use crate::books::clean;
use crate::folder::{MAX_ENTRIES, first_bytes};
use crate::sync::SYNC_DIR;
use crate::{Error, Result};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub(crate) const MAX_PARTS: usize = 2000;
/// A book with more chapters is not a book, then every file is one chapter.
pub(crate) const MAX_CHAPTERS: usize = 5000;
const MAX_PICTURE: u64 = 20 << 20;
/// A copy that is not complete yet.
pub(crate) const NEW: &str = ".new-";

#[derive(Debug, Clone, Serialize)]
pub struct FoundAudio {
    /// The place in the list, the page names a book only by it.
    pub number: usize,
    pub title: String,
    pub author: Option<String>,
    pub narrator: Option<String>,
    pub files: usize,
    pub size: u64,
    pub seconds: f64,
    /// Why it can not be added. The other books of the same folder do not wait for it.
    pub problem: Option<String>,
    /// The name of the file or of the folder.
    #[serde(skip)]
    name: String,
    #[serde(skip)]
    folder: PathBuf,
    #[serde(skip)]
    paths: Vec<PathBuf>,
    #[serde(skip)]
    chapters: Vec<Chapter>,
}

/// Files and folders together. A folder with mp3 is one book, every m4b is a book too.
pub fn audio_in(chosen: &[PathBuf]) -> Result<Vec<FoundAudio>> {
    let (mut seen, mut count) = (HashSet::new(), 0);
    let mut groups: BTreeMap<Place, Vec<PathBuf>> = BTreeMap::new();
    for start in chosen {
        // "Dune/." has no name of its own
        let start = &start.canonicalize()?;
        let mut paths = Vec::new();
        if start.is_dir() {
            scan(start, &mut paths, &mut count)?;
        } else if is_audio(start) {
            paths.push(start.clone());
        }
        for path in paths {
            if !seen.insert(path.clone()) {
                continue;
            }
            let alone = ending(&path) == "m4b";
            let folder = if alone { path.clone() } else { book_folder(&path) };
            groups.entry(Place(folder)).or_default().push(path);
        }
    }
    let one_file = chosen.len() == 1 && chosen[0].is_file();
    let (mut books, mut first_error) = (Vec::new(), None);
    for (number, (Place(folder), paths)) in groups.into_iter().enumerate() {
        books.push(match read_book(number, folder.clone(), paths.clone(), one_file) {
            Ok(book) => book,
            Err(error) => {
                let book = damaged(number, folder, paths, &error);
                first_error.get_or_insert(error);
                book
            }
        });
    }
    match first_error {
        Some(error) if books.iter().all(|book| book.problem.is_some()) => Err(error),
        _ => Ok(books),
    }
}

/// It is only shown, `copy_audio` does not take it.
fn damaged(number: usize, folder: PathBuf, paths: Vec<PathBuf>, error: &Error) -> FoundAudio {
    let title = if folder.is_dir() { name(&folder) } else { stem(&folder) };
    FoundAudio {
        number,
        title: clean(&title).unwrap_or_else(|| "Untitled".into()),
        author: None,
        narrator: None,
        files: paths.len(),
        size: paths.iter().filter_map(|path| fs::metadata(path).ok()).map(|info| info.len()).sum(),
        seconds: 0.0,
        problem: Some(error.message.clone()),
        name: name(&folder),
        folder,
        paths,
        chapters: Vec::new(),
    }
}

/// The endings are enough, the bytes are read later.
fn is_audio(path: &Path) -> bool {
    ["mp3", "m4a", "m4b"].contains(&ending(path).as_str())
}

pub fn is_audio_name(name: &str) -> bool {
    is_audio(Path::new(name))
}

fn ending(path: &Path) -> String {
    path.extension().unwrap_or_default().to_string_lossy().to_lowercase()
}

fn name(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

fn stem(path: &Path) -> String {
    path.file_stem().unwrap_or_default().to_string_lossy().into_owned()
}

/// Hidden files belong to other programs, links could lead in a circle.
fn scan(folder: &Path, files: &mut Vec<PathBuf>, count: &mut usize) -> Result<()> {
    let mut waiting = vec![folder.to_path_buf()];
    while let Some(dir) = waiting.pop() {
        let entries = match fs::read_dir(&dir) {
            Err(_) if dir != folder => continue, // a closed folder inside
            entries => entries?,
        };
        for entry in entries {
            *count += 1;
            if *count > MAX_ENTRIES {
                return Err(Error::new(400, "there are too many files in this folder, choose one only for books"));
            }
            let entry = entry?;
            let Ok(kind) = entry.file_type() else { continue };
            let name = entry.file_name();
            if name.to_string_lossy().starts_with('.') || name == SYNC_DIR {
                continue;
            }
            if kind.is_dir() {
                waiting.push(entry.path());
            } else if kind.is_file() && is_audio(&entry.path()) {
                files.push(entry.path());
            }
        }
    }
    Ok(())
}

/// "Dune/CD1" and "Dune/Disc 2" are parts of one book.
fn is_disc(name: &str) -> bool {
    let word: String = name.to_lowercase().chars().filter(|c| !c.is_numeric()).collect();
    let word = word.trim_matches(|c: char| !c.is_alphabetic());
    name.contains(|c: char| c.is_ascii_digit())
        && ["cd", "disc", "disk", "part", "диск", "часть", "бөлім", "сд"].contains(&word)
}

fn book_folder(file: &Path) -> PathBuf {
    let mut folder = file.parent().unwrap_or(file);
    while is_disc(&name(folder)) {
        let Some(parent) = folder.parent() else { break };
        folder = parent;
    }
    folder.to_path_buf()
}

/// Paths in the order of a person: 2 is before 10.
#[derive(PartialEq, Eq)]
struct Place(PathBuf);

impl Ord for Place {
    fn cmp(&self, other: &Self) -> Ordering {
        by_name(&self.0, &other.0)
    }
}

impl PartialOrd for Place {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// Folder by folder, so what lies in "CD 1" is before everything from "CD 2".
fn by_name(a: &Path, b: &Path) -> Ordering {
    let pieces = |path: &Path| -> Vec<Vec<Piece>> {
        path.components().map(|part| pieces(&part.as_os_str().to_string_lossy())).collect()
    };
    pieces(a).cmp(&pieces(b)).then_with(|| a.cmp(b))
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Piece {
    /// The length without zeros and the digits: a number of any size.
    Number(usize, String),
    Text(String),
}

fn pieces(name: &str) -> Vec<Piece> {
    let mut pieces = Vec::new();
    let mut rest = name;
    while let Some(first) = rest.chars().next() {
        let digits = first.is_ascii_digit();
        let end = rest.find(|c: char| c.is_ascii_digit() != digits).unwrap_or(rest.len());
        let (piece, after) = rest.split_at(end);
        pieces.push(if digits {
            let number = piece.trim_start_matches('0');
            Piece::Number(number.len(), number.to_owned())
        } else {
            Piece::Text(piece.to_lowercase())
        });
        rest = after;
    }
    pieces
}

/// "01 - The storm" is only "The storm".
fn without_number(name: &str) -> &str {
    let rest = name.trim_start_matches(|c: char| c.is_ascii_digit());
    if rest.len() == name.len() { name } else { rest.trim_start_matches(|c: char| !c.is_alphanumeric()) }
}

fn read_book(number: usize, folder: PathBuf, mut paths: Vec<PathBuf>, one_file: bool) -> Result<FoundAudio> {
    if paths.len() > MAX_PARTS {
        return Err(Error::new(400, "there are too many files in this audiobook"));
    }
    paths.sort_by(|a, b| by_name(a, b));
    let mut files = Vec::new();
    let mut size = 0;
    for path in paths {
        let file = read_audio(&path)
            .map_err(|error| Error { message: format!("{}: {}", error.message, name(&path)), ..error })?;
        size += fs::metadata(&path)?.len();
        files.push((path, file));
    }
    order_by_tracks(&mut files);

    let album =
        files[0].1.album.clone().filter(|album| files.iter().all(|(_, file)| file.album.as_ref() == Some(album)));
    let (first, file) = &files[0];
    let of_file = || file.title.clone().or_else(|| clean(&stem(first)));
    let alone = files.len() == 1 && (one_file || ending(first) == "m4b");
    let title = album.or_else(|| if alone { of_file() } else { clean(&name(&folder)) });
    Ok(FoundAudio {
        number,
        title: title.unwrap_or_else(|| "Untitled".into()),
        author: file.author.clone(),
        narrator: file.narrator.clone(),
        files: files.len(),
        size,
        seconds: files.iter().map(|(_, file)| file.seconds).sum(),
        problem: None,
        name: name(if files.len() == 1 { first } else { &folder }),
        folder: if folder.is_dir() { folder } else { folder.parent().unwrap_or(&folder).to_path_buf() },
        chapters: chapters(&files),
        paths: files.into_iter().map(|(path, _)| path).collect(),
    })
}

/// Names without numbers have no order of their own, the numbers of the tracks can have it.
fn order_by_tracks(files: &mut [(PathBuf, AudioFile)]) {
    if files.iter().all(|(path, _)| stem(path).contains(|c: char| c.is_ascii_digit())) {
        return;
    }
    let mut seen = HashSet::new();
    let known = |(path, file): &(PathBuf, AudioFile)| {
        file.track.is_some_and(|track| seen.insert((path.parent().map(Path::to_path_buf), file.disc, track)))
    };
    if files.iter().all(known) {
        files.sort_by(|(a, one), (b, two)| {
            let folder = |path: &Path| path.parent().map(Path::to_path_buf).unwrap_or_default();
            by_name(&folder(a), &folder(b)).then((one.disc, one.track).cmp(&(two.disc, two.track)))
        });
    }
}

fn chapters(files: &[(PathBuf, AudioFile)]) -> Vec<Chapter> {
    let inside: usize = files.iter().map(|(_, file)| file.chapters.len().max(1)).sum();
    // many programs write the title of the book into every file
    let title = &files[0].1.title;
    let same = files.len() > 1 && files.iter().all(|(_, file)| file.title == *title);
    let mut chapters = Vec::new();
    for (part, (path, file)) in files.iter().enumerate() {
        if inside <= MAX_CHAPTERS && !file.chapters.is_empty() {
            let own = file.chapters.iter();
            chapters.extend(own.map(|own| Chapter { title: own.title.clone(), part, start: own.start }));
            continue;
        }
        let tag = file.title.clone().filter(|_| !same);
        let title = tag.or_else(|| clean(without_number(&stem(path)))).unwrap_or_default();
        chapters.push(Chapter { title, part, start: 0.0 });
    }
    chapters
}

impl FoundAudio {
    /// jpeg or png as it is, from the first file or beside it.
    pub fn cover(&self) -> Result<Option<Vec<u8>>> {
        if let Some(picture) = audio_picture(&self.paths[0])? {
            return Ok(Some(picture));
        }
        let beside = [self.paths[0].parent().unwrap_or(&self.folder), &self.folder];
        for folder in beside {
            let entries = fs::read_dir(folder).into_iter().flatten().flatten();
            let files: Vec<_> =
                entries.map(|entry| (entry.file_name().to_string_lossy().to_lowercase(), entry)).collect();
            for name in ["cover.jpg", "folder.jpg", "cover.jpeg", "cover.png"] {
                let file = files.iter().find(|(file, _)| file == name).map(|(_, entry)| entry.path());
                if let Some(path) = file
                    && fs::metadata(&path).is_ok_and(|info| info.is_file() && info.len() <= MAX_PICTURE)
                {
                    return Ok(Some(fs::read(path)?));
                }
            }
        }
        Ok(None)
    }
}

/// A folder that goes away when nobody took it.
pub(crate) struct NewFolder(pub(crate) PathBuf);

impl NewFolder {
    pub(crate) fn create(dir: &Path) -> Result<Self> {
        let folder = dir.join(format!("{NEW}{}", Uuid::new_v4()));
        fs::create_dir_all(&folder)?;
        Ok(NewFolder(folder))
    }
}

impl Drop for NewFolder {
    fn drop(&mut self) {
        drop(fs::remove_dir_all(&self.0)); // it was renamed, or the next start removes it
    }
}

/// All files of one book, ready for the library.
pub struct AudioCopy {
    pub(crate) folder: NewFolder,
    pub(crate) sha256: Vec<u8>,
    pub(crate) name: String,
    pub(crate) narrator: Option<String>,
    pub(crate) parts: Vec<Part>,
    pub(crate) chapters: Vec<Chapter>,
}

/// `dir` is the place from `audio_dir_for_new`. `keep` = false moves the files, for a phone that has made its own copy.
/// `tell` gets how many bytes are ready, its false stops everything.
pub fn copy_audio(found: &FoundAudio, dir: &Path, keep: bool, mut tell: impl FnMut(u64) -> bool) -> Result<AudioCopy> {
    if let Some(problem) = &found.problem {
        return Err(Error::new(400, problem.clone()));
    }
    let folder = NewFolder::create(dir)?;
    let (mut parts, mut hashes, mut done) = (Vec::new(), Vec::new(), 0);
    for (i, path) in found.paths.iter().enumerate() {
        let ending = audio_ending(&first_bytes(path)?, &name(path))
            .or_else(|| ["mp3", "m4a", "m4b"].into_iter().find(|known| *known == ending(path)))
            .ok_or_else(|| Error::new(400, "this audio file is damaged"))?;
        let to = folder.0.join(part_name(i, ending));
        let moved = !keep && fs::rename(path, &to).is_ok();
        let mut from = File::open(if moved { &to } else { path })?;
        let mut copy = if moved { None } else { Some(File::create(&to)?) };
        let (mut hash, mut size, mut piece) = (Sha256::new(), 0, vec![0; 1 << 20]);
        loop {
            let read = from.read(&mut piece)?;
            if read == 0 {
                break;
            }
            hash.update(&piece[..read]);
            if let Some(copy) = &mut copy {
                copy.write_all(&piece[..read])?;
            }
            size += read as u64;
            done += read as u64;
            if !tell(done) {
                return Err(Error::new(499, "stopped"));
            }
        }
        if let Some(copy) = copy {
            copy.sync_all()?;
        }
        if !keep && !moved {
            drop(fs::remove_file(path)); // the system empties its cache itself
        }
        hashes.push(hash.finalize().to_vec());
        parts.push(Part { seconds: 0.0, size, ending: ending.into() });
    }
    for (i, part) in parts.iter_mut().enumerate() {
        part.seconds = read_audio(&folder.0.join(part_name(i, &part.ending)))?.seconds;
    }
    // the names of the files are not a part of the book
    let sha256 = if hashes.len() == 1 { hashes.remove(0) } else { Sha256::digest(hashes.concat()).to_vec() };
    Ok(AudioCopy {
        folder,
        sha256,
        name: found.name.clone(),
        narrator: found.narrator.clone(),
        parts,
        chapters: found.chapters.clone(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_order_of_a_person() {
        let mut names = ["10.mp3", "2.mp3", "02 b.mp3", "глава 9.mp3", "Глава 10.mp3", "1.mp3"].map(PathBuf::from);
        names.sort_by(|a, b| by_name(a, b));
        let names = names.map(|name| name.to_string_lossy().into_owned());
        assert_eq!(names, ["1.mp3", "02 b.mp3", "2.mp3", "10.mp3", "глава 9.mp3", "Глава 10.mp3"]);
    }

    #[test]
    fn discs() {
        for name in ["CD1", "cd 02", "Disc 1", "Диск 2", "Часть 3", "1-бөлім", "Part_4", "[CD 5]"] {
            assert!(is_disc(name), "{name}");
        }
        for name in ["CD", "Дюна", "Дюна 2", "2", "Часть первая", "Том 1"] {
            assert!(!is_disc(name), "{name}");
        }
    }
}
