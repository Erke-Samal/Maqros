// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Search in the text of all books. The index is a separate file: it is made only from the books,
//! so it can be deleted and made again, and a backup of `maqros.db` stays small.
use crate::stems::{Token, tokens};
use crate::{Error, Result, db};
use rusqlite::{Connection, params};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;
use std::path::Path;

/// Add one when the text is cut or the stems are made in another way: all books are indexed again.
const VERSION: u32 = 2;

const TABLES: &str = "
  CREATE TABLE books (number INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, lang TEXT NOT NULL);
  CREATE TABLE passages (id INTEGER PRIMARY KEY, section INTEGER NOT NULL, start INTEGER NOT NULL, text TEXT NOT NULL);
  CREATE VIRTUAL TABLE stems USING fts5 (text, content = '', contentless_delete = 1,
    tokenize = \"unicode61 remove_diacritics 0 categories 'L* N* M* Co'\");";

/// A passage is one or several paragraphs. All words of a query must be in one passage.
const SHORT: usize = 300;
const LONG: usize = 1000;

/// How much text is shown around the found words, in letters.
const BEFORE: usize = 60;
const AFTER: usize = 140;

pub struct Search {
    db: Connection,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundBook {
    pub book_id: String,
    /// How many passages were found, `hits` are only the best of them.
    pub count: usize,
    pub hits: Vec<Hit>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Hit {
    pub section: u32,
    /// The found words: from and to in the text of the section, in UTF-16 units like in JavaScript.
    pub marks: Vec<(usize, usize)>,
    pub excerpt: Vec<Piece>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Piece {
    pub text: String,
    pub found: bool,
}

/// Every phrase must be in the passage, in any order. One word is a phrase too.
struct Query {
    phrases: Vec<Vec<String>>,
    /// The last word is not finished: "libr" finds "library".
    open: bool,
}

enum Way {
    Exact,
    /// The last word is not finished.
    Open,
    /// Stems that are not in the books and what stands there in their place.
    Near(HashMap<String, String>),
}

/// How many wrong letters a word may have. In a short one every letter makes another word.
fn slips(word: &str) -> usize {
    match word.chars().count() {
        0..4 => 0,
        4..8 => 1,
        _ => 2,
    }
}

/// How many letters are different, None = more than `limit`. Two letters in the wrong order are one slip.
fn distance(one: &str, other: &str, limit: usize) -> Option<usize> {
    let (one, other): (Vec<char>, Vec<char>) = (one.chars().collect(), other.chars().collect());
    if one.len().abs_diff(other.len()) > limit {
        return None;
    }
    let mut older: Vec<usize> = Vec::new();
    let mut last: Vec<usize> = (0..=other.len()).collect();
    for i in 1..=one.len() {
        let mut row = vec![i];
        for k in 1..=other.len() {
            let changed = last[k - 1] + usize::from(one[i - 1] != other[k - 1]);
            let mut best = changed.min(last[k] + 1).min(row[k - 1] + 1);
            if i > 1 && k > 1 && one[i - 1] == other[k - 2] && one[i - 2] == other[k - 1] {
                best = best.min(older[k - 2] + 1);
            }
            row.push(best);
        }
        if row.iter().min().is_some_and(|best| *best > limit) {
            return None;
        }
        older = std::mem::replace(&mut last, row);
    }
    last.last().copied().filter(|distance| *distance <= limit)
}

/// ghbdtn -> привет. The same keys are in client/src/utils/spelling.js.
fn other_keyboard(text: &str) -> Option<String> {
    const LATIN: &str = "`qwertyuiop[]asdfghjkl;'zxcvbnm,.";
    const CYRILLIC: &str = "ёйцукенгшщзхъфывапролджэячсмитьбю";
    let text = text.to_lowercase();
    let (from, to) = if text.contains(|letter| ('а'..='я').contains(&letter) || letter == 'ё') {
        (CYRILLIC, LATIN)
    } else if text.contains(|letter: char| letter.is_ascii_lowercase()) {
        (LATIN, CYRILLIC)
    } else {
        return None;
    };
    let keys: HashMap<char, char> = from.chars().zip(to.chars()).collect();
    Some(text.chars().map(|letter| keys.get(&letter).copied().unwrap_or(letter)).collect())
}

impl Search {
    pub fn open(dir: &Path) -> Result<Search> {
        let path = dir.join("search.db");
        // a broken index is not a reason to stop the program
        Self::open_file(&path).or_else(|_| {
            for name in ["search.db", "search.db-wal", "search.db-shm"] {
                db::remove_file(&dir.join(name))?;
            }
            Self::open_file(&path)
        })
    }

    fn open_file(path: &Path) -> Result<Search> {
        let mut db = Connection::open(path)?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        let version: u32 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version != VERSION {
            let change = db.transaction()?;
            change.execute_batch(
                "DROP TABLE IF EXISTS books; DROP TABLE IF EXISTS passages; DROP TABLE IF EXISTS stems;",
            )?;
            change.execute_batch(TABLES)?;
            change.pragma_update(None, "user_version", VERSION)?;
            change.commit()?;
        }
        // the list of all stems, it is only a view of the index
        db.execute_batch("CREATE VIRTUAL TABLE temp.vocabulary USING fts5vocab(main, stems, row)")?;
        Ok(Search { db })
    }

    /// Which of these books have no index yet. Books that are not here any more are forgotten.
    pub fn missing(&mut self, books: &[String]) -> Result<Vec<String>> {
        let indexed: HashSet<String> = self
            .db
            .prepare("SELECT id FROM books")?
            .query_map([], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let known: HashSet<&String> = books.iter().collect();
        for id in indexed.iter().filter(|id| !known.contains(id)) {
            self.remove(id)?;
        }
        Ok(books.iter().filter(|id| !indexed.contains(*id)).cloned().collect())
    }

    /// `sections` are the chapters or the pages of the book, in the order of the book.
    pub fn add(&mut self, book_id: &str, lang: &str, sections: &[String]) -> Result<()> {
        self.remove(book_id)?;
        let change = self.db.transaction()?;
        change.execute("INSERT INTO books (id, lang) VALUES (?1, ?2)", [book_id, lang])?;
        let mut id = change.last_insert_rowid() << 32;
        {
            let mut passage =
                change.prepare("INSERT INTO passages (id, section, start, text) VALUES (?1, ?2, ?3, ?4)")?;
            let mut stems = change.prepare("INSERT INTO stems (rowid, text) VALUES (?1, ?2)")?;
            for (section, text) in sections.iter().enumerate() {
                let mut start = 0;
                let mut end = 0;
                for part in passages(text) {
                    start += utf16(&text[end..part.start]);
                    end = part.start;
                    let words = tokens(&text[part.clone()], lang);
                    if words.is_empty() {
                        continue;
                    }
                    let words: Vec<&str> = words.iter().map(|word| word.stem.as_str()).collect();
                    passage.execute(params![id, section, start, &text[part]])?;
                    stems.execute(params![id, words.join(" ")])?;
                    id += 1;
                }
            }
        }
        change.commit()?;
        Ok(())
    }

    pub fn remove(&mut self, book_id: &str) -> Result<()> {
        let change = self.db.transaction()?;
        let numbers: Vec<i64> = change
            .prepare("DELETE FROM books WHERE id = ?1 RETURNING number")?
            .query_map([book_id], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        for number in numbers {
            let ids = [number << 32, (number + 1) << 32];
            change.execute("DELETE FROM stems WHERE rowid >= ?1 AND rowid < ?2", ids)?;
            change.execute("DELETE FROM passages WHERE id >= ?1 AND id < ?2", ids)?;
        }
        change.commit()?;
        Ok(())
    }

    /// The best books first, not more than `limit` passages from each. With `book_id` only this book.
    pub fn find(&self, text: &str, book_id: Option<&str>, limit: usize) -> Result<Vec<FoundBook>> {
        if text.chars().count() > 300 {
            return Err(Error::new(400, "this text is too long to search"));
        }
        let mut books = self.db.prepare_cached("SELECT number, id, lang FROM books WHERE ?1 IS NULL OR id = ?1")?;
        let books: HashMap<i64, (String, String)> = books
            .query_map([book_id], |row| Ok((row.get(0)?, (row.get(1)?, row.get(2)?))))?
            .collect::<rusqlite::Result<_>>()?;
        let found = self.find_in(&books, text, &Way::Exact, limit)?;
        if !found.is_empty() {
            return Ok(found);
        }
        // nothing? maybe the last word is not finished yet
        let found = self.find_in(&books, text, &Way::Open, limit)?;
        if !found.is_empty() {
            return Ok(found);
        }
        // or it was written on the keyboard of the other language, or there is a slip in it
        if let Some(other) = other_keyboard(text) {
            for way in [Way::Exact, Way::Open] {
                let found = self.find_in(&books, &other, &way, limit)?;
                if !found.is_empty() {
                    return Ok(found);
                }
            }
        }
        self.find_in(&books, text, &Way::Near(self.nearest(&books, text)?), limit)
    }

    /// For every stem that no book has, the most similar one that is there.
    fn nearest(&self, books: &HashMap<i64, (String, String)>, text: &str) -> Result<HashMap<String, String>> {
        let langs: HashSet<&String> = books.values().map(|(_, lang)| lang).collect();
        let stems: HashSet<String> =
            langs.iter().flat_map(|lang| tokens(text, lang)).map(|word| word.stem).filter(|stem| slips(stem) > 0).collect();
        let mut nearest = HashMap::new();
        if stems.is_empty() {
            return Ok(nearest);
        }
        let mut best: HashMap<&String, (usize, i64)> = HashMap::new();
        let mut known = self.db.prepare_cached("SELECT term, doc FROM vocabulary")?;
        let mut known = known.query([])?;
        while let Some(row) = known.next()? {
            let (term, count): (String, i64) = (row.get(0)?, row.get(1)?);
            for stem in &stems {
                let Some(distance) = distance(stem, &term, slips(stem)) else { continue };
                // of two equal ones the word that is met more often
                let place = (distance, -count);
                if best.get(stem).is_none_or(|best| place < *best) {
                    best.insert(stem, place);
                    nearest.insert(stem.clone(), term.clone());
                }
            }
        }
        Ok(nearest)
    }

    fn find_in(
        &self,
        books: &HashMap<i64, (String, String)>,
        text: &str,
        way: &Way,
        limit: usize,
    ) -> Result<Vec<FoundBook>> {
        // the same word has another stem in every language
        let mut queries: BTreeMap<String, (Query, HashSet<&str>)> = BTreeMap::new();
        for (_, lang) in books.values() {
            let query = Query::new(text, lang, way);
            if !query.phrases.is_empty() {
                queries.entry(query.to_fts()).or_insert_with(|| (query, HashSet::new())).1.insert(lang);
            }
        }

        let mut best: Vec<(f64, FoundBook)> = Vec::new();
        for (fts, (query, langs)) in &queries {
            // the smaller the rank, the better
            let mut passages: HashMap<i64, Vec<(f64, i64)>> = HashMap::new();
            let mut rows = self.db.prepare_cached("SELECT rowid, rank FROM stems WHERE stems MATCH ?1")?;
            let mut rows = rows.query([fts])?;
            while let Some(row) = rows.next()? {
                let id: i64 = row.get(0)?;
                if books.get(&(id >> 32)).is_some_and(|(_, lang)| langs.contains(lang.as_str())) {
                    passages.entry(id >> 32).or_default().push((row.get(1)?, id));
                }
            }
            for (number, mut ids) in passages {
                let (book_id, lang) = &books[&number];
                let count = ids.len();
                ids.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
                let rank = ids[0].0;
                ids.truncate(limit);
                ids.sort_by_key(|&(_, id)| id); // in the order of the book
                let hits =
                    ids.iter().filter_map(|&(_, id)| self.hit(id, lang, query).transpose()).collect::<Result<_>>()?;
                best.push((rank, FoundBook { book_id: book_id.clone(), count, hits }));
            }
        }
        best.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.book_id.cmp(&b.1.book_id)));
        Ok(best.into_iter().map(|(_, book)| book).collect())
    }

    fn hit(&self, id: i64, lang: &str, query: &Query) -> Result<Option<Hit>> {
        let mut passage = self.db.prepare_cached("SELECT section, start, text FROM passages WHERE id = ?1")?;
        let (section, start, text): (u32, usize, String) =
            passage.query_row([id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        let marks = query.closest(&tokens(&text, lang));
        let (Some(first), Some(last)) = (marks.first(), marks.last()) else { return Ok(None) };

        let from = cut(&text, first.start, BEFORE, true);
        let to = cut(&text, last.end.min(first.start + 4 * AFTER).max(first.end), AFTER, false);
        let mut excerpt = Vec::new();
        let mut at = from;
        let mut piece = |text: &str, found| {
            if !text.is_empty() {
                excerpt.push(Piece { text: text.replace('\u{AD}', ""), found });
            }
        };
        for mark in marks.iter().filter(|mark| mark.end <= to) {
            piece(&text[at..mark.start], false);
            piece(&text[mark.clone()], true);
            at = mark.end;
        }
        piece(&text[at..to], false);

        let place = |at: usize| start + utf16(&text[..at]);
        let marks = marks.iter().map(|mark| (place(mark.start), place(mark.end))).collect();
        Ok(Some(Hit { section, marks, excerpt }))
    }
}

impl Query {
    /// Words in "quotes" must stand together. So do signs without spaces between them: 图书馆.
    fn new(text: &str, lang: &str, way: &Way) -> Query {
        let mut phrases: Vec<Vec<String>> = Vec::new();
        for (i, part) in text.split(['"', '“', '”', '„', '«', '»']).enumerate() {
            let mut end = None;
            for Token { stem, start, end: word_end } in tokens(part, lang) {
                let stem = match way {
                    Way::Near(nearest) => nearest.get(&stem).cloned().unwrap_or(stem),
                    _ => stem,
                };
                match phrases.last_mut() {
                    Some(phrase) if end.is_some_and(|end| end == start || i % 2 == 1) => phrase.push(stem),
                    _ => phrases.push(vec![stem]),
                }
                end = Some(word_end);
            }
        }
        phrases.dedup();
        Query { phrases, open: matches!(way, Way::Open) }
    }

    fn to_fts(&self) -> String {
        let phrases = self.phrases.iter().map(|words| format!("\"{}\"", words.join(" ").replace('"', "\"\"")));
        phrases.collect::<Vec<_>>().join(" AND ") + if self.open { "*" } else { "" }
    }

    /// The place where all phrases are nearest to each other.
    fn closest(&self, words: &[Token]) -> Vec<Range<usize>> {
        let mut found: Vec<(usize, Range<usize>)> = Vec::new(); // number of the phrase, place
        for i in 0..words.len() {
            for (number, phrase) in self.phrases.iter().enumerate() {
                let open = self.open && number + 1 == self.phrases.len();
                let same = words.len() - i >= phrase.len()
                    && phrase.iter().zip(&words[i..]).enumerate().all(|(k, (stem, word))| {
                        word.stem == *stem || open && k + 1 == phrase.len() && word.stem.starts_with(stem.as_str())
                    });
                if same {
                    found.push((number, words[i].start..words[i + phrase.len() - 1].end));
                }
            }
        }

        let mut best: Option<Range<usize>> = None; // in `found`
        let mut inside = vec![0; self.phrases.len()];
        let mut from = 0;
        for to in 0..found.len() {
            inside[found[to].0] += 1;
            while inside.iter().all(|&count| count > 0) {
                let length = |part: &Range<usize>| found[part.end - 1].1.end - found[part.start].1.start;
                if best.as_ref().is_none_or(|best| length(&(from..to + 1)) < length(best)) {
                    best = Some(from..to + 1);
                }
                inside[found[from].0] -= 1;
                from += 1;
            }
        }

        let mut marks: Vec<Range<usize>> = Vec::new();
        for (_, place) in best.map_or(&[][..], |best| &found[best]) {
            match marks.last_mut() {
                Some(last) if place.start < last.end => last.end = last.end.max(place.end),
                _ => marks.push(place.clone()),
            }
        }
        marks
    }
}

fn utf16(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Paragraphs are separated by a new line. Short ones go together, a long one is cut between sentences or words.
fn passages(text: &str) -> Vec<Range<usize>> {
    let mut parts: Vec<Range<usize>> = Vec::new();
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        let (mut start, end) = (at, at + line.len());
        at = end;
        if let Some(last) = parts.last_mut()
            && (text[last.clone()].chars().count() < SHORT && line.chars().count() < SHORT)
        {
            last.end = end;
            continue;
        }
        while let Some((long, _)) = text[start..end].char_indices().nth(LONG) {
            let part = &text[start..start + long];
            let cut = part.rfind(['.', '!', '?', '…', '。', '！', '？']).filter(|&at| at > long / 2);
            let cut = cut.or_else(|| part.rfind(char::is_whitespace)).unwrap_or(long);
            // together with the sign itself
            let cut = cut + part[cut..].chars().next().map_or(0, char::len_utf8);
            parts.push(start..start + cut);
            start += cut;
        }
        parts.push(start..end);
    }
    parts
}

/// Goes `count` letters to the left or to the right, but does not cut a word.
fn cut(text: &str, at: usize, count: usize, left: bool) -> usize {
    if left {
        let Some((from, _)) = text[..at].char_indices().rev().nth(count) else { return 0 };
        text[from..at].find(char::is_whitespace).map_or(from, |space| from + space + 1)
    } else {
        let Some((to, _)) = text[at..].char_indices().nth(count) else { return text.len() };
        text[at..at + to].rfind(char::is_whitespace).map_or(at + to, |space| at + space)
    }
}
