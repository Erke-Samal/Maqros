// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Dictionaries that work without internet: StarDict and dictd. A dictionary is read once and kept in its own file,
//! `dictionaries.db`. The articles become plain text, so nothing from a dictionary can run in the page.
use crate::db::{is_sound, put_away};
use crate::stems::{drops_endings, tokens};
use crate::{Error, Result};
use flate2::read::MultiGzDecoder;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

const VERSION: u32 = 1;
const TABLES: &str = "
  CREATE TABLE dictionaries (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, words INTEGER NOT NULL);
  CREATE TABLE articles (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
  CREATE TABLE words (key TEXT NOT NULL, article INTEGER NOT NULL, word TEXT NOT NULL,
    PRIMARY KEY (key, article, word)) WITHOUT ROWID;";

/// An unpacked file, so a small broken archive can't fill the memory.
const MAX_FILE: u64 = 1 << 30;
const MAX_ENTRIES: usize = 20_000;
const MAX_ARTICLES: usize = 12;
const MAX_ARTICLE: usize = 20_000;

pub struct Dictionaries {
    db: Connection,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Dictionary {
    pub id: i64,
    pub name: String,
    pub words: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Article {
    pub dictionary: String,
    pub word: String,
    pub text: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Added {
    pub added: Vec<String>,
    /// The file and what is wrong with it.
    pub failed: Vec<(String, String)>,
}

/// A dictionary that was read from files, before it is written.
struct Content {
    name: String,
    /// The word and its place in `data`.
    words: Vec<(String, u64, u64)>,
    /// One more word for the same article: the number in `words`.
    synonyms: Vec<(String, usize)>,
    data: Vec<u8>,
    /// How to read an article. dictd has only plain text.
    types: Option<String>,
}

impl Dictionaries {
    pub fn open(dir: &Path) -> Result<Dictionaries> {
        // it can be big, so only its beginning is checked. the dictionaries can be added again
        let path = dir.join("dictionaries.db");
        if !is_sound(&path, "SELECT COUNT(*) FROM sqlite_master")? {
            put_away(dir, "dictionaries.db")?;
        }
        let mut db = Connection::open(path)?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        let version: u32 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version == 0 {
            let change = db.transaction()?;
            change.execute_batch(TABLES)?;
            change.pragma_update(None, "user_version", VERSION)?;
            change.commit()?;
        }
        Ok(Dictionaries { db })
    }

    pub fn list(&self) -> Result<Vec<Dictionary>> {
        let mut list = self.db.prepare("SELECT id, name, words FROM dictionaries ORDER BY id")?;
        let list =
            list.query_map([], |row| Ok(Dictionary { id: row.get(0)?, name: row.get(1)?, words: row.get(2)? }))?;
        Ok(list.collect::<rusqlite::Result<_>>()?)
    }

    /// Adds every dictionary of the folder and of the folders inside it. A second import replaces the first one.
    pub fn add_folder(&mut self, folder: &Path) -> Result<Added> {
        let mut report = Added::default();
        for file in dictionary_files(folder)? {
            let name = file.file_name().unwrap_or_default().to_string_lossy().into_owned();
            let content = if has_extension(&file, "ifo") { read_stardict(&file) } else { read_dictd(&file) };
            match content.and_then(|content| self.add(&content).map(|()| content.name)) {
                Ok(name) => report.added.push(name),
                Err(error) => report.failed.push((name, error.message)),
            }
        }
        if report == Added::default() {
            return Err(Error::new(400, "there are no StarDict (.ifo) or dictd (.index) dictionaries in this folder"));
        }
        Ok(report)
    }

    pub fn delete(&mut self, id: i64) -> Result<()> {
        let change = self.db.transaction()?;
        delete(&change, id)?;
        change.commit()?;
        Ok(())
    }

    fn add(&mut self, content: &Content) -> Result<()> {
        let change = self.db.transaction()?;
        let same = "SELECT id FROM dictionaries WHERE name = ?1";
        if let Some(id) = change.query_row(same, [&content.name], |row| row.get(0)).optional()? {
            delete(&change, id)?;
        }
        change.execute("INSERT INTO dictionaries (name, words) VALUES (?1, 0)", [&content.name])?;
        let dictionary = change.last_insert_rowid();
        let mut count = 0;
        {
            let mut article = change.prepare("INSERT INTO articles (id, text) VALUES (?1, ?2)")?;
            let mut insert = change.prepare("INSERT OR IGNORE INTO words (key, article, word) VALUES (?1, ?2, ?3)")?;
            let mut add_word = |word: &str, id: i64| -> Result<usize> {
                let key = key(word);
                Ok(if key.is_empty() { 0 } else { insert.execute(params![key, id, word])? })
            };
            let mut places: HashMap<(u64, u64), Option<i64>> = HashMap::new(); // several words can share an article
            let mut ids = Vec::with_capacity(content.words.len());
            let mut next = dictionary << 32;
            for (word, start, size) in &content.words {
                let id = match places.get(&(*start, *size)) {
                    Some(id) => *id,
                    None => {
                        let end = start.checked_add(*size).and_then(|end| usize::try_from(end).ok());
                        let bytes = end.and_then(|end| content.data.get(*start as usize..end));
                        let bytes = bytes.ok_or_else(|| Error::new(400, "the dictionary is broken"))?;
                        let text = article_text(bytes, content.types.as_deref());
                        let id = (!text.is_empty()).then_some(next);
                        if let Some(id) = id {
                            article.execute(params![id, text])?;
                            next += 1;
                        }
                        places.insert((*start, *size), id);
                        id
                    }
                };
                if let Some(id) = id {
                    count += add_word(word, id)?;
                }
                ids.push(id);
            }
            for (word, number) in &content.synonyms {
                if let Some(Some(id)) = ids.get(*number) {
                    add_word(word, *id)?;
                }
            }
        }
        if count == 0 {
            return Err(Error::new(400, "the dictionary is empty"));
        }
        change.execute("UPDATE dictionaries SET words = ?2 WHERE id = ?1", params![dictionary, count])?;
        change.commit()?;
        Ok(())
    }

    /// The word itself, and if it is not there, the word it was made from: книгами -> книга.
    pub fn find(&self, text: &str, lang: &str) -> Result<Vec<Article>> {
        let text = text.trim();
        if text.is_empty() || text.chars().count() > 100 {
            return Ok(Vec::new());
        }
        let key = key(text);
        let mut words = self.words(&key)?;
        if words.is_empty() && !key.contains(' ') {
            words = if drops_endings(lang) { self.beginning(&key)? } else { self.same_stem(text, &key, lang)? };
        }
        // Polish and polish: first as it is written in the book
        words.sort_by_key(|(word, _)| word != text);
        let mut article = self.db.prepare_cached(
            "SELECT name, text FROM articles JOIN dictionaries ON dictionaries.id = articles.id >> 32
             WHERE articles.id = ?1",
        )?;
        let mut found: Vec<Article> = Vec::new();
        let mut seen = Vec::new();
        for (word, id) in words {
            if seen.contains(&id) || found.len() == MAX_ARTICLES {
                continue;
            }
            seen.push(id);
            let (dictionary, text): (String, String) = article.query_row([id], |row| Ok((row.get(0)?, row.get(1)?)))?;
            found.push(Article { dictionary, word, text: text.chars().take(MAX_ARTICLE).collect() });
        }
        Ok(found)
    }

    fn words(&self, key: &str) -> Result<Vec<(String, i64)>> {
        let mut words = self.db.prepare_cached("SELECT word, article FROM words WHERE key = ?1 ORDER BY article")?;
        Ok(words.query_map([key], |row| Ok((row.get(0)?, row.get(1)?)))?.collect::<rusqlite::Result<_>>()?)
    }

    /// Kazakh adds endings one after another: кітаптарымыздан -> кітап. The last letter can get softer: кітабы.
    fn beginning(&self, key: &str) -> Result<Vec<(String, i64)>> {
        let letters: Vec<char> = key.chars().collect();
        for length in (3..letters.len()).rev() {
            let mut start: String = letters[..length].iter().collect();
            let words = self.words(&start)?;
            if !words.is_empty() {
                return Ok(words);
            }
            let hard = match start.pop() {
                Some('б') => 'п',
                Some('г') => 'к',
                Some('ғ') => 'қ',
                Some('b') => 'p',
                Some('g') => 'k',
                Some('d') => 't',
                _ => continue,
            };
            start.push(hard);
            let words = self.words(&start)?;
            if !words.is_empty() {
                return Ok(words);
            }
        }
        Ok(Vec::new())
    }

    fn same_stem(&self, text: &str, key: &str, lang: &str) -> Result<Vec<(String, i64)>> {
        let stem = stem(text, lang);
        // the last letter of a stem is not always in the word: libraries -> librari -> library
        let common = stem.chars().zip(key.chars()).take_while(|(a, b)| a == b).count();
        let length = common.min(stem.chars().count().saturating_sub(1)).max(2);
        let start: String = key.chars().take(length).collect();
        let mut near = self.db.prepare_cached(
            "SELECT word, article FROM words WHERE key >= ?1 AND key < ?1 || char(1114111) ORDER BY key LIMIT 5000",
        )?;
        let near = near.query_map([start], |row| Ok((row.get(0)?, row.get(1)?)))?;
        let mut near: Vec<(String, i64)> = near.collect::<rusqlite::Result<_>>()?;
        let mut same = near.clone();
        same.retain(|(word, _)| self::stem(word, lang) == stem);
        same.sort_by_key(|(word, _)| word.chars().count());
        if !same.is_empty() {
            return Ok(same);
        }
        // a rule can miss: увидел and увидеть have different stems. then the word with the longest common beginning
        let long = key.chars().count();
        let common = |word: &str| {
            let word = self::key(word);
            let common = word.chars().zip(key.chars()).take_while(|(a, b)| a == b).count();
            let longest = word.chars().count().max(long);
            (common >= 4 && common * 3 >= longest * 2).then_some((common, std::cmp::Reverse(longest)))
        };
        let Some(best) = near.iter().filter_map(|(word, _)| common(word)).max() else { return Ok(Vec::new()) };
        near.retain(|(word, _)| common(word) == Some(best));
        near.truncate(3);
        Ok(near)
    }
}

fn delete(db: &Connection, id: i64) -> Result<()> {
    let ids = [id << 32, (id + 1) << 32];
    db.execute("DELETE FROM words WHERE article >= ?1 AND article < ?2", ids)?;
    db.execute("DELETE FROM articles WHERE id >= ?1 AND id < ?2", ids)?;
    db.execute("DELETE FROM dictionaries WHERE id = ?1", [id])?;
    Ok(())
}

/// Without capital letters, marks and signs, so "Café," finds "cafe".
fn key(word: &str) -> String {
    stem(word, "")
}

fn stem(word: &str, lang: &str) -> String {
    let words: Vec<String> = tokens(word, lang).into_iter().map(|token| token.stem).collect();
    words.join(" ")
}

fn has_extension(path: &Path, extension: &str) -> bool {
    path.extension().is_some_and(|name| name.eq_ignore_ascii_case(extension))
}

fn dictionary_files(folder: &Path) -> Result<Vec<PathBuf>> {
    let mut files = Vec::new();
    let mut folders = vec![folder.to_path_buf()];
    let mut seen = 0;
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            seen += 1;
            if seen > MAX_ENTRIES {
                return Err(Error::new(400, "there are too many files, choose the folder with the dictionaries"));
            }
            let kind = entry.file_type()?;
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            let path = entry.path();
            if kind.is_dir() {
                folders.push(path);
            } else if kind.is_file()
                && (has_extension(&path, "ifo") || has_extension(&path, "index") && beside(&path, DICT).is_some())
            {
                files.push(path);
            }
        }
    }
    files.sort();
    Ok(files)
}

const DICT: &[&str] = &["dict.dz", "dict"];

/// words.ifo -> words.dict.dz
fn beside(path: &Path, extensions: &[&str]) -> Option<PathBuf> {
    extensions.iter().map(|extension| path.with_extension(extension)).find(|path| path.is_file())
}

fn read(path: Option<PathBuf>, what: &str) -> Result<Vec<u8>> {
    let path = path.ok_or_else(|| Error::new(400, format!("there is no {what} file next to it")))?;
    let file = fs::File::open(&path)?;
    let packed = has_extension(&path, "dz") || has_extension(&path, "gz");
    let reader: Box<dyn Read> = if packed { Box::new(MultiGzDecoder::new(file)) } else { Box::new(file) };
    let mut data = Vec::new();
    reader.take(MAX_FILE + 1).read_to_end(&mut data).map_err(|_| Error::new(400, "the dictionary is broken"))?;
    if data.len() as u64 > MAX_FILE {
        return Err(Error::new(400, "the dictionary is too big"));
    }
    Ok(data)
}

fn read_stardict(ifo: &Path) -> Result<Content> {
    let info = read(Some(ifo.to_path_buf()), ".ifo")?;
    let info = String::from_utf8_lossy(&info);
    let info: HashMap<&str, &str> =
        info.lines().filter_map(|line| line.split_once('=')).map(|(name, value)| (name.trim(), value.trim())).collect();
    let long = info.get("idxoffsetbits") == Some(&"64");

    let index = read(beside(ifo, &["idx", "idx.gz"]), ".idx")?;
    let mut words = Vec::new();
    let mut rest = &index[..];
    while !rest.is_empty() {
        let (word, after) = until_zero(rest)?;
        let (start, after) = if long { number(after, 8)? } else { number(after, 4)? };
        let (size, after) = number(after, 4)?;
        words.push((String::from_utf8_lossy(word).into_owned(), start, size));
        rest = after;
    }

    let mut synonyms = Vec::new();
    if let Some(path) = beside(ifo, &["syn", "syn.dz", "syn.gz"]) {
        let file = read(Some(path), ".syn")?;
        let mut rest = &file[..];
        while !rest.is_empty() {
            let (word, after) = until_zero(rest)?;
            let (place, after) = number(after, 4)?;
            synonyms.push((String::from_utf8_lossy(word).into_owned(), place as usize));
            rest = after;
        }
    }

    let file_name = ifo.file_stem().unwrap_or_default().to_string_lossy();
    let name = info.get("bookname").filter(|name| !name.is_empty()).map_or(file_name.as_ref(), |name| *name);
    let types = info.get("sametypesequence").unwrap_or(&"").to_string();
    Ok(Content { name: name.into(), words, synonyms, data: read(beside(ifo, DICT), ".dict")?, types: Some(types) })
}

fn read_dictd(index: &Path) -> Result<Content> {
    let list = read(Some(index.to_path_buf()), ".index")?;
    let data = read(beside(index, DICT), ".dict")?;
    let mut name = index.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let mut words = Vec::new();
    for line in String::from_utf8_lossy(&list).lines() {
        let mut parts = line.split('\t');
        let (Some(word), Some(start), Some(size)) = (parts.next(), parts.next(), parts.next()) else { continue };
        let (Some(start), Some(size)) = (dictd_number(start), dictd_number(size)) else {
            return Err(Error::new(400, "the dictionary is broken"));
        };
        // the name and other facts about the dictionary are written as words too
        if let Some(fact) = word.strip_prefix("00-database-").or_else(|| word.strip_prefix("00database")) {
            let text = data.get(start as usize..start.saturating_add(size) as usize);
            if fact == "short"
                && let Some(line) = text.and_then(|text| {
                    let text = String::from_utf8_lossy(text).into_owned();
                    text.lines()
                        .map(str::trim)
                        .find(|line| !line.is_empty() && !line.starts_with("00"))
                        .map(String::from)
                })
            {
                name = line;
            }
            continue;
        }
        // the fourth part is the word as it is written, the first one can be without capital letters
        words.push((parts.next().unwrap_or(word).to_string(), start, size));
    }
    Ok(Content { name, words, synonyms: Vec::new(), data, types: None })
}

fn dictd_number(text: &str) -> Option<u64> {
    text.bytes().try_fold(0u64, |number, letter| {
        let digit = match letter {
            b'A'..=b'Z' => letter - b'A',
            b'a'..=b'z' => letter - b'a' + 26,
            b'0'..=b'9' => letter - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        number.checked_mul(64)?.checked_add(digit.into())
    })
}

fn until_zero(data: &[u8]) -> Result<(&[u8], &[u8])> {
    let end = data.iter().position(|&byte| byte == 0).ok_or_else(|| Error::new(400, "the dictionary is broken"))?;
    Ok((&data[..end], &data[end + 1..]))
}

fn number(data: &[u8], length: usize) -> Result<(u64, &[u8])> {
    let (bytes, rest) = data.split_at_checked(length).ok_or_else(|| Error::new(400, "the dictionary is broken"))?;
    Ok((bytes.iter().fold(0, |number, &byte| number << 8 | u64::from(byte)), rest))
}

/// An article of StarDict has one or several parts, a letter says what every part is: m is a text, h is HTML, W is a
/// sound. If all articles have the same letters, they are written only once, in the .ifo file.
fn article_text(data: &[u8], types: Option<&str>) -> String {
    let mut parts: Vec<String> = Vec::new();
    let mut add = |kind: u8, part: &[u8]| {
        let text = String::from_utf8_lossy(part);
        let text = match kind {
            b'g' | b'h' | b'x' => without_tags(&text),
            b't' => format!("[{}]", text.trim()),
            b'm' | b'l' | b'y' | b'w' => tidy(&text),
            _ => return, // pictures, sounds and names of files
        };
        if !text.is_empty() {
            parts.push(text);
        }
    };
    let Some(types) = types else {
        add(b'm', data);
        return parts.join("\n").replace(['{', '}'], ""); // {word} is a link to another article
    };
    let mut rest = data;
    let mut known = types.bytes().peekable();
    while !rest.is_empty() {
        let (kind, last) = match known.next() {
            Some(kind) => (kind, known.peek().is_none()),
            None if types.is_empty() => {
                let kind = rest[0];
                rest = &rest[1..];
                (kind, false)
            }
            None => break,
        };
        let part = if last {
            std::mem::take(&mut rest)
        } else if kind.is_ascii_uppercase() {
            let Ok((size, after)) = number(rest, 4) else { break };
            let Some((part, after)) = after.split_at_checked(size as usize) else { break };
            rest = after;
            part
        } else {
            let end = rest.iter().position(|&byte| byte == 0).unwrap_or(rest.len());
            let part = &rest[..end];
            rest = rest.get(end + 1..).unwrap_or_default();
            part
        };
        add(kind, part);
    }
    parts.join("\n")
}

/// HTML, XDXF and Pango to a plain text. Only the new lines stay.
pub fn without_tags(html: &str) -> String {
    let mut text = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(at) = rest.find('<') {
        text.push_str(&rest[..at]);
        rest = &rest[at..];
        // "a < b" is not a tag
        let is_tag = rest[1..].starts_with(|c: char| c.is_ascii_alphabetic() || matches!(c, '/' | '!' | '?'));
        let Some(end) = rest.find('>').filter(|_| is_tag) else {
            text.push('<');
            rest = &rest[1..];
            continue;
        };
        let tag = rest[1..end].to_ascii_lowercase();
        rest = &rest[end + 1..];
        let name = tag.trim_start_matches('/').split(|c: char| !c.is_ascii_alphanumeric()).next().unwrap_or_default();
        match name {
            // the word itself is shown above the article, scripts and styles are not a text
            "k" | "script" | "style" if !tag.starts_with('/') && !tag.ends_with('/') => {
                let close = format!("</{name}>");
                if let Some(at) = rest.to_ascii_lowercase().find(&close) {
                    rest = &rest[at + close.len()..];
                }
            }
            "li" if !tag.starts_with('/') => text.push_str("\n• "),
            "br" | "p" | "div" | "li" | "ul" | "ol" | "dl" | "dt" | "dd" | "tr" | "table" | "blockquote" | "hr"
            | "def" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => text.push('\n'),
            "td" | "th" => text.push(' '),
            _ => {}
        }
    }
    text.push_str(rest);
    tidy(&entities(&text))
}

fn entities(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        result.push_str(&rest[..at]);
        rest = &rest[at..];
        let end = rest.bytes().take(12).position(|byte| byte == b';');
        let sign = end.and_then(|end| match &rest[1..end] {
            "lt" => Some('<'),
            "gt" => Some('>'),
            "amp" => Some('&'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            "ndash" => Some('–'),
            "mdash" => Some('—'),
            "hellip" => Some('…'),
            "laquo" => Some('«'),
            "raquo" => Some('»'),
            code => {
                let code = code.strip_prefix('#')?;
                let hex = code.strip_prefix(['x', 'X']);
                char::from_u32(hex.map_or_else(|| code.parse(), |hex| u32::from_str_radix(hex, 16)).ok()?)
            }
        });
        match (sign, end) {
            (Some(sign), Some(end)) => {
                result.push(sign);
                rest = &rest[end + 1..];
            }
            _ => {
                result.push('&');
                rest = &rest[1..];
            }
        }
    }
    result + rest
}

/// No spaces at the end of a line and no empty lines.
fn tidy(text: &str) -> String {
    let lines = text.lines().map(str::trim_end).filter(|line| !line.trim().is_empty() && line.trim() != "•");
    lines.collect::<Vec<_>>().join("\n").trim().replace('\0', "")
}
