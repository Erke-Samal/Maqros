// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! What an audio file says about itself: length, names, chapters, picture. The file can come from anywhere,
//! so every size in it can be a lie. The sound itself is never read.
use crate::books::clean;
use crate::{Error, Result};
use lofty::config::ParseOptions;
use lofty::file::AudioFile as _;
use lofty::id3::v2::{Frame, FrameId, Id3v2Tag};
use lofty::mp4::{AtomData, AtomIdent, Ilst, Mp4File};
use lofty::mpeg::MpegFile;
use lofty::picture::{Picture, PictureType};
use lofty::tag::Accessor;
use std::borrow::Cow;
use std::fs::File;
use std::io::{self, BufReader, Read, Seek, SeekFrom};
use std::path::Path;

const MAX_HEADERS: u64 = 64 << 20;
const MAX_BOXES: usize = 10_000;
const MAX_CHAPTERS: usize = 2000;
const MAX_PICTURE: usize = 20 << 20;
const MAX_SECONDS: f64 = 1000.0 * 3600.0;

#[derive(Debug, Clone, PartialEq)]
pub struct AudioFile {
    pub seconds: f64,
    pub title: Option<String>,
    pub album: Option<String>,
    pub author: Option<String>,
    pub narrator: Option<String>,
    pub track: Option<u32>,
    pub disc: Option<u32>,
    /// From the beginning to the end, the first one starts at 0. A title can be empty.
    pub chapters: Vec<FileChapter>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FileChapter {
    pub title: String,
    pub start: f64,
}

/// The first bytes say what is inside, the name only says that it is about sound: m4a and m4b are the same thing.
pub fn audio_ending(data: &[u8], name: &str) -> Option<&'static str> {
    let ending = name.rsplit_once('.')?.1.to_lowercase();
    if !["mp3", "m4a", "m4b"].contains(&ending.as_str()) {
        return None;
    }
    if is_mp4(data) {
        return Some(if ending == "m4b" { "m4b" } else { "m4a" });
    }
    let sound = &data[data.iter().position(|&byte| byte != 0)?..]; // some programs put zeros first
    let frame = |head: &[u8]| {
        head[0] == 0xff && head[1] & 0xe6 == 0xe2 && head[1] & 0x18 != 0x08 && head[2] >> 4 != 15 && head[2] & 12 != 12
    };
    (sound.starts_with(b"ID3") || sound.get(..3).is_some_and(frame)).then_some("mp3")
}

fn is_mp4(data: &[u8]) -> bool {
    data.get(4..8) == Some(b"ftyp")
}

pub fn read_audio(path: &Path) -> Result<AudioFile> {
    let mut file = Limited::open(path)?;
    let mut audio = if is_mp4(&file.start()?) { read_mp4(&mut file)? } else { read_mp3(&mut file)? };
    if !(audio.seconds > 0.0 && audio.seconds < MAX_SECONDS) {
        return Err(damaged());
    }
    audio.chapters = in_order(audio.chapters, audio.seconds);
    if audio.narrator == audio.author {
        audio.narrator = None;
    }
    Ok(audio)
}

/// The picture as it lies in the file, jpeg or png. A broken one is the same as none.
pub fn audio_picture(path: &Path) -> Result<Option<Vec<u8>>> {
    let mut file = Limited::open(path)?;
    let mp4 = is_mp4(&file.start()?);
    let options = ParseOptions::new().read_properties(false);
    let pictures: Vec<Picture> = if mp4 {
        let file = Mp4File::read_from(&mut file, options).ok();
        file.and_then(|file| Some(file.ilst()?.pictures()?.cloned().collect())).unwrap_or_default()
    } else {
        let file = MpegFile::read_from(&mut file, options).ok();
        let picture = |frame: &Frame| match frame {
            Frame::Picture(frame) => Some(frame.picture.clone().into_owned()),
            _ => None,
        };
        file.and_then(|file| Some(file.id3v2()?.iter().filter_map(picture).collect())).unwrap_or_default()
    };
    let front = pictures.iter().position(|picture| picture.pic_type() == PictureType::CoverFront).unwrap_or(0);
    let data = pictures.into_iter().nth(front).map(Picture::into_data);
    Ok(data.filter(|data| data.len() <= MAX_PICTURE))
}

fn damaged() -> Error {
    Error::new(400, "this audio file is damaged")
}

fn in_order(mut chapters: Vec<FileChapter>, seconds: f64) -> Vec<FileChapter> {
    chapters.retain(|chapter| chapter.start >= 0.0 && chapter.start < seconds);
    chapters.sort_by(|a, b| a.start.total_cmp(&b.start));
    chapters.dedup_by(|next, chapter| next.start == chapter.start);
    chapters.truncate(MAX_CHAPTERS);
    if let Some(first) = chapters.first_mut() {
        first.start = 0.0;
    }
    chapters
}

fn title_of(text: &str) -> String {
    clean(&text.replace(|c: char| c.is_control(), " ")).unwrap_or_default()
}

/// A file that says "my header is 4 GB" must not be read to its end.
struct Limited {
    file: BufReader<File>,
    left: u64,
}

impl Limited {
    fn open(path: &Path) -> Result<Self> {
        Ok(Limited { file: BufReader::new(File::open(path)?), left: MAX_HEADERS })
    }

    fn start(&mut self) -> Result<Vec<u8>> {
        let mut start = Vec::new();
        self.file.by_ref().take(12).read_to_end(&mut start)?;
        self.rewind()?;
        Ok(start)
    }

    fn part(&mut self, from: u64, size: u64) -> Result<Vec<u8>> {
        if size > self.left {
            return Err(damaged());
        }
        let mut data = Vec::new();
        self.seek(SeekFrom::Start(from))?;
        self.by_ref().take(size).read_to_end(&mut data).map_err(|_| damaged())?;
        if (data.len() as u64) < size { Err(damaged()) } else { Ok(data) }
    }
}

impl Read for Limited {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if self.left == 0 && !buffer.is_empty() {
            return Err(io::Error::other("the headers are too big"));
        }
        let size = buffer.len().min(usize::try_from(self.left).unwrap_or(usize::MAX));
        let size = self.file.read(&mut buffer[..size])?;
        self.left -= size as u64;
        Ok(size)
    }
}

impl Seek for Limited {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        self.file.seek(to)
    }
}

// ---- mp3

fn read_mp3(file: &mut Limited) -> Result<AudioFile> {
    let options = ParseOptions::new().read_cover_art(false);
    let sound = MpegFile::read_from(file, options).or_else(|_| {
        // broken names are not a reason to lose the book
        file.left = MAX_HEADERS;
        file.rewind()?;
        MpegFile::read_from(file, { options }.read_tags(false))
    });
    let sound = sound.map_err(|_| damaged())?;
    let mut audio = empty(sound.properties().duration().as_secs_f64());
    if let Some(tag) = sound.id3v2() {
        let text = |id: &'static str| tag.get_text(&FrameId::Valid(Cow::Borrowed(id))).and_then(old_text);
        audio.title = text("TIT2");
        audio.album = text("TALB");
        audio.author = text("TPE2").or_else(|| text("TPE1"));
        audio.narrator = text("TCOM");
        (audio.track, audio.disc) = (tag.track(), tag.disk());
        audio.chapters = mp3_chapters(tag);
    } else if let Some(tag) = sound.id3v1() {
        audio.title = tag.title().and_then(|text| old_text(&text));
        audio.album = tag.album().and_then(|text| old_text(&text));
        audio.author = tag.artist().and_then(|text| old_text(&text));
        audio.track = tag.track();
    }
    Ok(audio)
}

fn empty(seconds: f64) -> AudioFile {
    let (title, album, author, narrator) = (None, None, None, None);
    AudioFile { seconds, title, album, author, narrator, track: None, disc: None, chapters: Vec::new() }
}

fn mp3_chapters(tag: &Id3v2Tag) -> Vec<FileChapter> {
    let chapter = |frame: &Frame| match frame {
        Frame::Chapter(frame) => Some(FileChapter {
            title: frame.title().and_then(old_text).unwrap_or_default(),
            start: f64::from(frame.times.start) / 1000.0,
        }),
        _ => None,
    };
    tag.iter().filter_map(chapter).collect()
}

const WINDOWS_1251: &str = "ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u{98}™љ›њќћџ\u{a0}ЎўЈ¤Ґ¦§Ё©Є«¬\u{ad}®Ї°±Ііґµ¶·ё№є»јЅѕї";

/// Old Russian files say "Latin" about their names, but it is windows-1251: "Äþíà" is "Дюна".
/// Words of other languages have such letters too ("été"), but never three of them together.
fn old_text(text: &str) -> Option<String> {
    let text = title_of(text);
    let high = |c: char| ('À'..='ÿ').contains(&c) || c == '¨' || c == '¸';
    let count = text.chars().filter(|&c| high(c)).count();
    let latin = text.chars().filter(char::is_ascii_alphabetic).count();
    let together = text.split(|c| !high(c)).any(|part| part.chars().count() > 2);
    let russian = count > 1 && text.chars().all(|c| c <= 'ÿ') && (latin == 0 || together);
    let text = if russian { text.chars().map(from_1251).collect() } else { text };
    (!text.is_empty()).then_some(text)
}

fn from_1251(c: char) -> char {
    match c as u32 {
        code @ 0xc0..=0xff => char::from_u32(code - 0xc0 + 0x410).unwrap_or(c),
        code @ 0x80..=0xbf => WINDOWS_1251.chars().nth(code as usize - 0x80).unwrap_or(c),
        _ => c,
    }
}

// ---- m4a and m4b. The file is made of boxes: size, name of four letters, content.

struct Part {
    name: [u8; 4],
    from: u64,
    to: u64,
}

fn read_mp4(file: &mut Limited) -> Result<AudioFile> {
    let chapters = mp4_chapters(file)?;
    file.left = MAX_HEADERS;
    file.rewind()?;
    let options = ParseOptions::new().read_cover_art(false);
    let sound = Mp4File::read_from(file, options).or_else(|_| {
        file.left = MAX_HEADERS;
        file.rewind()?;
        Mp4File::read_from(file, { options }.read_tags(false))
    });
    let sound = sound.map_err(|_| damaged())?;
    if sound.properties().is_drm_protected() {
        return Err(protected());
    }
    let mut audio = empty(sound.properties().duration().as_secs_f64());
    audio.chapters = chapters;
    if let Some(tag) = sound.ilst() {
        audio.title = mp4_text(tag, b"\xa9nam");
        audio.album = mp4_text(tag, b"\xa9alb");
        audio.author = mp4_text(tag, b"aART").or_else(|| mp4_text(tag, b"\xa9ART"));
        audio.narrator = mp4_text(tag, b"\xa9nrt").or_else(|| mp4_text(tag, b"\xa9wrt"));
        (audio.track, audio.disc) = (tag.track(), tag.disk());
    }
    Ok(audio)
}

fn protected() -> Error {
    Error::new(400, "this audiobook is protected by its shop")
}

fn mp4_text(tag: &Ilst, name: &[u8; 4]) -> Option<String> {
    let text = tag.get(&AtomIdent::Fourcc(*name))?.data().find_map(|data| match data {
        AtomData::UTF8(text) | AtomData::UTF16(text) => Some(title_of(text)),
        _ => None,
    })?;
    (!text.is_empty()).then_some(text)
}

fn parts(file: &mut Limited, from: u64, to: u64) -> Result<Vec<Part>> {
    let mut parts = Vec::new();
    let mut at = from;
    while at + 8 <= to {
        let head = file.part(at, 8)?;
        let (mut size, mut start) = (u64::from(number(&head, 0)?), at + 8);
        match size {
            0 => size = to - at, // up to the end
            1 if at + 16 <= to => {
                let long = file.part(at + 8, 8)?;
                size = u64::from(number(&long, 0)?) << 32 | u64::from(number(&long, 4)?);
                start = at + 16;
            }
            _ => {}
        }
        let end = at.checked_add(size).filter(|&end| end >= start && end <= to).ok_or_else(damaged)?;
        if parts.len() == MAX_BOXES {
            return Err(damaged());
        }
        parts.push(Part { name: [head[4], head[5], head[6], head[7]], from: start, to: end });
        at = end;
    }
    Ok(parts)
}

fn inside(file: &mut Limited, part: &Part, path: &[&[u8; 4]]) -> Result<Option<Part>> {
    let mut found = Part { ..*part };
    for name in path {
        match parts(file, found.from, found.to)?.into_iter().find(|part| part.name == **name) {
            Some(part) => found = part,
            None => return Ok(None),
        }
    }
    Ok(Some(found))
}

fn content(file: &mut Limited, part: &Part, path: &[&[u8; 4]]) -> Result<Option<Vec<u8>>> {
    match inside(file, part, path)? {
        Some(part) => file.part(part.from, part.to - part.from).map(Some),
        None => Ok(None),
    }
}

fn number(data: &[u8], at: usize) -> Result<u32> {
    let bytes = data.get(at..at.saturating_add(4)).ok_or_else(damaged)?;
    Ok(u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

fn numbers(data: &[u8], from: usize) -> Vec<u32> {
    let data = data.get(from..).unwrap_or_default();
    data.as_chunks().0.iter().map(|bytes| u32::from_be_bytes(*bytes)).collect()
}

/// There are two ways to write chapters, many files have both. The short list holds 255 at most.
fn mp4_chapters(file: &mut Limited) -> Result<Vec<FileChapter>> {
    let end = file.seek(SeekFrom::End(0))?;
    let all = parts(file, 0, end)?;
    if let Some(kind) = all.iter().find(|part| part.name == *b"ftyp") {
        let brand = file.part(kind.from, (kind.to - kind.from).min(4))?;
        if brand == b"aax " || brand == b"aaxc" {
            return Err(protected());
        }
    }
    let movie = all.iter().find(|part| part.name == *b"moov").ok_or_else(damaged)?;
    let tracks: Vec<Part> =
        parts(file, movie.from, movie.to)?.into_iter().filter(|part| part.name == *b"trak").collect();
    for track in &tracks {
        if let Some(stsd) = inside(file, track, &[b"mdia", b"minf", b"stbl", b"stsd"])? {
            let head = file.part(stsd.from, (stsd.to - stsd.from).min(16))?;
            if [&b"drms"[..], b"aavd", b"adrm", b"enca"].contains(&head.get(12..16).unwrap_or_default()) {
                return Err(protected());
            }
        }
    }
    // chapters are not a reason to lose the book
    let short = short_list(file, movie).unwrap_or_default();
    let long = text_track(file, &tracks).unwrap_or_default();
    Ok(if long.len() > short.len() { long } else { short })
}

/// moov/udta/chpl: time in 1/10 of a microsecond, one byte for the length of a title.
fn short_list(file: &mut Limited, movie: &Part) -> Result<Vec<FileChapter>> {
    let Some(data) = content(file, movie, &[b"udta", b"chpl"])? else { return Ok(Vec::new()) };
    let (count, mut at) = (number(&data, 5)? as usize, 9);
    let mut chapters = Vec::new();
    for _ in 0..count.min(MAX_CHAPTERS) {
        let start = u64::from(number(&data, at)?) << 32 | u64::from(number(&data, at + 4)?);
        let size = usize::from(*data.get(at + 8).ok_or_else(damaged)?);
        let title = data.get(at + 9..at + 9 + size).ok_or_else(damaged)?;
        chapters.push(FileChapter { title: title_of(&String::from_utf8_lossy(title)), start: start as f64 / 1e7 });
        at += 9 + size;
    }
    Ok(chapters)
}

/// The way of QuickTime: a track of texts, and the track of the sound names it.
fn text_track(file: &mut Limited, tracks: &[Part]) -> Result<Vec<FileChapter>> {
    let mut named = Vec::new();
    for track in tracks {
        named.extend(numbers(&content(file, track, &[b"tref", b"chap"])?.unwrap_or_default(), 0));
    }
    for track in tracks {
        let head = content(file, track, &[b"tkhd"])?.unwrap_or_default();
        let id = number(&head, if head.first() == Some(&1) { 20 } else { 12 })?;
        let kind = content(file, track, &[b"mdia", b"hdlr"])?.unwrap_or_default();
        if named.contains(&id) && [&b"text"[..], b"sbtl"].contains(&kind.get(8..12).unwrap_or_default()) {
            return texts(file, track);
        }
    }
    Ok(Vec::new())
}

fn texts(file: &mut Limited, track: &Part) -> Result<Vec<FileChapter>> {
    let head = content(file, track, &[b"mdia", b"mdhd"])?.ok_or_else(damaged)?;
    let scale = f64::from(number(&head, if head.first() == Some(&1) { 20 } else { 12 })?.max(1));
    let table = inside(file, track, &[b"mdia", b"minf", b"stbl"])?.ok_or_else(damaged)?;

    let mut starts = Vec::new();
    let mut time = 0u64;
    for run in numbers(&content(file, &table, &[b"stts"])?.ok_or_else(damaged)?, 8).as_chunks::<2>().0 {
        for _ in 0..(run[0] as usize).min(MAX_CHAPTERS - starts.len()) {
            starts.push(time as f64 / scale);
            time += u64::from(run[1]);
        }
    }

    let sizes = content(file, &table, &[b"stsz"])?.ok_or_else(damaged)?;
    let (same, sizes) = (number(&sizes, 4)?, numbers(&sizes, 12));
    let chunks: Vec<u64> = match content(file, &table, &[b"stco"])? {
        Some(data) => numbers(&data, 8).into_iter().map(u64::from).collect(),
        None => {
            let data = content(file, &table, &[b"co64"])?.ok_or_else(damaged)?;
            numbers(&data, 8).as_chunks::<2>().0.iter().map(|two| u64::from(two[0]) << 32 | u64::from(two[1])).collect()
        }
    };
    // which chunk, how many texts are in it, one more number
    let runs = numbers(&content(file, &table, &[b"stsc"])?.ok_or_else(damaged)?, 8);

    let mut chapters: Vec<FileChapter> = Vec::new();
    let mut run = 0;
    for (index, &chunk) in chunks.iter().enumerate() {
        while runs.get((run + 1) * 3).is_some_and(|&first| first as usize <= index + 1) {
            run += 1;
        }
        let mut at = chunk;
        for _ in 0..runs.get(run * 3 + 1).copied().unwrap_or(1) {
            let Some(&start) = starts.get(chapters.len()) else { return Ok(chapters) };
            let size = if same > 0 { same } else { sizes.get(chapters.len()).copied().ok_or_else(damaged)? };
            chapters.push(FileChapter { title: text_at(file, at, size)?, start });
            at = at.checked_add(u64::from(size)).ok_or_else(damaged)?;
        }
    }
    Ok(chapters)
}

/// Two bytes of length, then the text. After it there can be other things, about the look.
fn text_at(file: &mut Limited, at: u64, size: u32) -> Result<String> {
    if size < 2 {
        return Ok(String::new());
    }
    let head = file.part(at, 2)?;
    let length = u32::from(u16::from_be_bytes([head[0], head[1]])).min(size - 2).min(2400); // 300 letters fit
    let data = file.part(at + 2, u64::from(length))?;
    let wide = |read: fn([u8; 2]) -> u16| {
        let letters: Vec<u16> = data[2..].as_chunks().0.iter().map(|two| read(*two)).collect();
        String::from_utf16_lossy(&letters)
    };
    Ok(title_of(&match data.get(..2) {
        Some(b"\xfe\xff") => wide(u16::from_be_bytes),
        Some(b"\xff\xfe") => wide(u16::from_le_bytes),
        _ => String::from_utf8_lossy(&data).into_owned(),
    }))
}
