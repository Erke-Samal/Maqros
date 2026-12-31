// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Makes an .apkg, the file Anki opens with a double click. Inside it is a zip with a small SQLite
//! database (collection.anki2) and the pictures: they are called 0, 1, 2…, and `media` has their
//! real names.
use crate::db::{Library, now};
use crate::{Error, Result};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use rusqlite::{Connection, MAIN_DB, params};
use serde_json::{Map, Value, json};
use sha1::{Digest, Sha1};
use std::io::{Cursor, Write};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

// always the same, so Anki doesn't add a new card type on every import
pub(crate) const QUOTE_MODEL: i64 = 1735200000000;
const WORD_MODEL: i64 = 1735100000000;

const TABLES: &str = "
  CREATE TABLE col (id INTEGER PRIMARY KEY, crt INTEGER, mod INTEGER, scm INTEGER, ver INTEGER, dty INTEGER, usn INTEGER,
    ls INTEGER, conf TEXT, models TEXT, decks TEXT, dconf TEXT, tags TEXT);
  CREATE TABLE notes (id INTEGER PRIMARY KEY, guid TEXT, mid INTEGER, mod INTEGER, usn INTEGER, tags TEXT, flds TEXT,
    sfld TEXT, csum INTEGER, flags INTEGER, data TEXT);
  CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER, mod INTEGER, usn INTEGER, type INTEGER,
    queue INTEGER, due INTEGER, ivl INTEGER, factor INTEGER, reps INTEGER, lapses INTEGER, left INTEGER, odue INTEGER,
    odid INTEGER, flags INTEGER, data TEXT);
  CREATE TABLE revlog (id INTEGER PRIMARY KEY, cid INTEGER, usn INTEGER, ease INTEGER, ivl INTEGER, lastIvl INTEGER,
    factor INTEGER, time INTEGER, type INTEGER);
  CREATE TABLE graves (usn INTEGER, oid INTEGER, type INTEGER);";

const CSS: &str = ".card { font: 20px/1.5 Georgia, serif; max-width: 34em; margin: 1em auto; }
.source { font: 14px sans-serif; opacity: 0.6; } .word { font-size: 28px; }";

/// A card type: its fields and [name, front, back] of every card.
fn model(id: i64, name: &str, fields: &[&str], cards: &[[&str; 3]], req: Value) -> Value {
    let field = |(ord, name)| json!({ "name": name, "ord": ord, "font": "Arial", "size": 20, "sticky": false, "rtl": false, "media": [] });
    let card = |(ord, [name, front, back]): (usize, &[&str; 3])| {
        json!({
            "name": name, "ord": ord, "did": null, "bqfmt": "", "bafmt": "", "qfmt": front,
            "afmt": format!("{{{{FrontSide}}}}<hr id=\"answer\">{back}"),
        })
    };
    json!({
        "id": id, "name": name, "type": 0, "mod": now() / 1000, "usn": -1, "sortf": 0, "did": 1, "tags": [], "vers": [],
        "flds": fields.iter().enumerate().map(field).collect::<Vec<_>>(),
        "tmpls": cards.iter().enumerate().map(card).collect::<Vec<_>>(),
        "css": CSS, "latexPre": "", "latexPost": "", "req": req,
    })
}

fn quote_model() -> Value {
    let card = ["Card 1", "{{Question}}", r#"{{Answer}}<p class="source">{{Source}}</p>"#];
    model(QUOTE_MODEL, "Maqros quote", &["Question", "Answer", "Source"], &[card], json!([[0, "any", [0]]]))
}

/// Two cards: the word -> its translation, and the sentence with a gap -> the word.
fn word_model() -> Value {
    let word =
        ["Word", r#"<p class="word">{{Word}}</p>{{Sentence}}"#, r#"{{Translation}}<p class="source">{{Source}}</p>"#];
    let gap = [
        "Gap",
        "{{#Gap}}{{Gap}}<br>{{Translation}}{{/Gap}}",
        r#"<p class="word">{{Word}}</p><p class="source">{{Source}}</p>"#,
    ];
    let fields = ["Word", "Translation", "Sentence", "Gap", "Source"];
    model(WORD_MODEL, "Maqros word", &fields, &[word, gap], json!([[0, "any", [0]], [1, "all", [3]]]))
}

fn deck(id: i64, name: &str) -> Value {
    json!({
        "id": id, "name": name, "mod": now() / 1000, "usn": -1, "desc": "", "dyn": 0, "conf": 1, "collapsed": false,
        "extendNew": 0, "extendRev": 0, "newToday": [0, 0], "revToday": [0, 0], "lrnToday": [0, 0], "timeToday": [0, 0],
    })
}

fn deck_settings() -> Value {
    json!({
        "id": 1, "name": "Default", "mod": 0, "usn": 0, "maxTaken": 60, "autoplay": true, "timer": 0, "replayq": true,
        "dyn": false,
        "new": { "bury": true, "delays": [1, 10], "initialFactor": 2500, "ints": [1, 4, 7], "order": 1, "perDay": 20,
                 "separate": true },
        "rev": { "bury": true, "ease4": 1.3, "fuzz": 0.05, "ivlFct": 1, "maxIvl": 36500, "minSpace": 1, "perDay": 200 },
        "lapse": { "delays": [10], "leechAction": 0, "leechFails": 8, "minInt": 1, "mult": 0 },
    })
}

fn html(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('\n', "<br>")
}

/// The name of the book. A click on it in Anki opens the page in Maqros.
fn source(name: &str, book_id: Option<String>, position: Option<String>) -> String {
    match (book_id, position) {
        (Some(id), Some(place)) => {
            let place = utf8_percent_encode(&place, NON_ALPHANUMERIC);
            format!("<a href=\"maqros://read/{id}?at={place}\">{}</a>", html(name))
        }
        _ => html(name),
    }
}

/// One note in Anki. `cards` = how many of the card types it has.
struct Card {
    guid: String,
    created: i64,
    deck: i64,
    deck_name: String,
    fields: Vec<String>,
    cards: usize,
    /// Its picture, the note has the name of it.
    picture: Option<(String, Vec<u8>)>,
}

fn make_apkg(model: Value, rows: &[Card]) -> Result<Vec<u8>> {
    let model_id = model["id"].clone();
    let time = now() / 1000;
    let mut decks = Map::from_iter([("1".to_string(), deck(1, "Default"))]);
    for row in rows {
        decks.entry(row.deck.to_string()).or_insert_with(|| deck(row.deck, &row.deck_name));
    }
    let conf = json!({
        "nextPos": 1, "curDeck": 1, "activeDecks": [1], "curModel": model_id.to_string(), "sortType": "noteFld",
        "sortBackwards": false,
    });
    let models = Map::from_iter([(model_id.to_string(), model)]);

    let mut db = Connection::open_in_memory()?;
    db.execute_batch(TABLES)?;
    let change = db.transaction()?;
    change.execute(
        "INSERT INTO col VALUES (1, ?1, ?2, ?2, 11, 0, 0, 0, ?3, ?4, ?5, ?6, '{}')",
        params![
            time,
            time * 1000,
            conf.to_string(),
            Value::from(models).to_string(),
            Value::from(decks).to_string(),
            json!({ "1": deck_settings() }).to_string()
        ],
    )?;
    {
        let mut add_note =
            change.prepare("INSERT INTO notes VALUES (?1, ?2, ?3, ?4, -1, ' maqros ', ?5, ?6, ?7, 0, '')")?;
        let mut add_card = change
            .prepare("INSERT INTO cards VALUES (?1, ?2, ?3, ?4, ?5, -1, 0, 0, ?6, 0, 0, 0, 0, 0, 0, 0, 0, '')")?;
        let (mut id, mut card_id) = (0, 0);
        for (i, row) in rows.iter().enumerate() {
            id = row.created.max(id + 1); // Anki also uses the time of creation as the id
            let hash = Sha1::digest(&row.fields[0]);
            let checksum = u32::from_be_bytes([hash[0], hash[1], hash[2], hash[3]]);
            let fields = row.fields.join("\x1f");
            add_note.execute(params![id, row.guid, model_id.as_i64(), time, fields, row.fields[0], checksum])?;
            for ord in 0..row.cards {
                card_id = id.max(card_id + 1);
                add_card.execute(params![card_id, id, row.deck, ord, time, i + 1])?;
            }
        }
    }
    change.commit()?;

    let data = db.serialize(MAIN_DB)?;
    let zip_error = |error| Error::new(500, format!("zip: {error}"));
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let pictures: Vec<_> = rows.iter().filter_map(|row| row.picture.as_ref()).collect();
    let names = pictures.iter().enumerate().map(|(i, (name, _))| (i.to_string(), json!(name)));
    let media = Value::from(names.collect::<Map<_, _>>()).to_string();
    let mut files = vec![("collection.anki2".to_owned(), &data[..]), ("media".to_owned(), media.as_bytes())];
    files.extend(pictures.iter().enumerate().map(|(i, (_, jpeg))| (i.to_string(), &jpeg[..])));
    for (name, data) in files {
        zip.start_file(name, options).map_err(zip_error)?;
        zip.write_all(data)?;
    }
    Ok(zip.finish().map_err(zip_error)?.into_inner())
}

/// Small letters. Σ inside a word is σ and at the end ς, here they are the same.
fn small(text: &str) -> impl Iterator<Item = char> {
    text.chars().flat_map(char::to_lowercase).map(|letter| if letter == 'ς' { 'σ' } else { letter })
}

/// Where the word is in the sentence, big or small letters. Only whole letters: İ is two small ones.
fn find(sentence: &str, word: &str) -> Option<(usize, usize)> {
    let ends = |from: usize| {
        let mut word = small(word).peekable();
        for (at, letter) in sentence[from..].char_indices() {
            if word.peek().is_none() {
                return Some(from + at);
            }
            if !small(letter.encode_utf8(&mut [0; 4])).all(|part| word.next() == Some(part)) {
                return None;
            }
        }
        word.peek().is_none().then_some(sentence.len())
    };
    sentence.char_indices().find_map(|(from, _)| Some((from, ends(from)?)))
}

impl Library {
    /// Every book gets its own deck: Maqros::Alice's Adventures in Wonderland. The question of the note is on the
    /// front. Without it a comment works as the question and the quote as the answer, without a comment the quote itself is on the front.
    pub fn quotes_deck(&self, book_id: Option<&str>) -> Result<Vec<u8>> {
        if let Some(id) = book_id {
            self.book(id)?;
        }
        self.quotes(book_id, None)
    }

    /// Only one card. Anki knows it by its guid, so later the whole deck doesn't add it again.
    pub fn quote_card(&self, note_id: &str) -> Result<Vec<u8>> {
        self.quotes(None, Some(note_id))
    }

    fn quotes(&self, book_id: Option<&str>, note_id: Option<&str>) -> Result<Vec<u8>> {
        let mut quotes = self.db.prepare_cached(
            "SELECT n.id, n.has_picture, n.anki_guid, n.created_at, n.quote, n.text, n.question, n.chapter, n.position, n.book_id, b.title, b.anki_deck, b.sha256
             FROM notes n JOIN books b ON b.id = n.book_id
             WHERE n.kind = 'highlight' AND n.deleted_at IS NULL AND (?1 IS NULL OR n.book_id = ?1)
               AND (?2 IS NULL OR n.id = ?2)
             ORDER BY n.created_at, n.rowid",
        )?;
        let quotes = quotes.query_map([book_id, note_id], |row| {
            let (quote, text): (String, Option<String>) = (row.get("quote")?, row.get("text")?);
            let (title, chapter): (String, Option<String>) = (row.get("title")?, row.get("chapter")?);
            let name = chapter.map_or(title.clone(), |chapter| format!("{title} · {chapter}"));
            let source = source(&name, row.get("book_id")?, row.get("position")?);
            let sha256: String = row.get("sha256")?;
            let id: String = row.get("id")?;
            let picture = row.get::<_, Option<bool>>("has_picture")?.unwrap_or_default();
            // without the file, when it did not come from the other device yet, only the words are left
            let picture = if picture { self.picture(&id).ok() } else { None };
            let picture = picture.map(|jpeg| (format!("maqros-{id}.jpg"), jpeg));
            let quote = picture.as_ref().map_or_else(|| html(&quote), |(name, _)| format!("<img src=\"{name}\">"));
            Ok(Card {
                guid: row.get("anki_guid")?,
                created: row.get("created_at")?,
                deck: row.get::<_, Option<i64>>("anki_deck")?.unwrap_or_else(|| deck_number(&sha256)),
                deck_name: format!("Maqros::{}", title.replace("::", ":")),
                fields: match (row.get::<_, Option<String>>("question")?, text) {
                    (Some(question), text) => {
                        let comment = text.map(|text| format!("<br><br>{}", html(&text))).unwrap_or_default();
                        vec![html(&question), quote + &comment, source]
                    }
                    (None, Some(text)) => vec![html(&text), quote, source],
                    (None, None) => vec![quote, source, String::new()],
                },
                cards: 1,
                picture,
            })
        })?;
        let quotes = quotes.collect::<rusqlite::Result<Vec<_>>>()?;
        if quotes.is_empty() {
            return Err(Error::new(404, "no highlighted quotes yet, select some text in a book first"));
        }
        make_apkg(quote_model(), &quotes)
    }

    pub fn words_deck(&self) -> Result<Vec<u8>> {
        let mut words = self.db.prepare_cached(
            "SELECT w.anki_guid, w.created_at, w.word, w.translation, w.sentence, w.position, b.id AS book_id, b.title
             FROM words w LEFT JOIN books b ON b.id = w.book_id AND b.deleted_at IS NULL
             WHERE w.deleted_at IS NULL ORDER BY w.created_at, w.rowid",
        )?;
        let words = words.query_map([], |row| {
            let word: String = row.get("word")?;
            let text = |name| row.get::<_, Option<String>>(name).map(Option::unwrap_or_default);
            let sentence = text("sentence")?;
            let (mut full, mut gap) = (html(&sentence), String::new());
            if let Some((from, to)) = find(&sentence, &word) {
                let around =
                    |middle: &str| format!("{}<b>{middle}</b>{}", html(&sentence[..from]), html(&sentence[to..]));
                full = around(&html(&sentence[from..to]));
                if to - from < sentence.len() {
                    gap = around("[...]");
                }
            }
            Ok(Card {
                guid: row.get("anki_guid")?,
                created: row.get("created_at")?,
                deck: WORD_MODEL + 1,
                deck_name: "Maqros::Words".into(),
                cards: if gap.is_empty() { 1 } else { 2 },
                picture: None,
                fields: vec![
                    html(&word),
                    html(&text("translation")?),
                    full,
                    gap,
                    source(&text("title")?, row.get("book_id")?, row.get("position")?),
                ],
            })
        })?;
        let words = words.collect::<rusqlite::Result<Vec<_>>>()?;
        if words.is_empty() {
            return Err(Error::new(404, "no saved words yet"));
        }
        make_apkg(word_model(), &words)
    }
}

/// The same on every device. Far from the numbers of the old database, those were small.
fn deck_number(sha256: &str) -> i64 {
    QUOTE_MODEL + 1_000_000 + sha256.get(..8).and_then(|part| i64::from_str_radix(part, 16).ok()).unwrap_or(0)
}
