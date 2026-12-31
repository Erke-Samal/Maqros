// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// makes an .apkg, the file Anki opens with a double click.
// inside it is a zip with a small SQLite database (collection.anki2) and a list of pictures (media, empty here)
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { crc32 } from "node:zlib";

// always the same, so Anki doesn't add a new card type on every import
const QUOTE_MODEL = 1735200000000;
const WORD_MODEL = 1735100000000;

const TABLES = `
  CREATE TABLE col (id INTEGER PRIMARY KEY, crt INTEGER, mod INTEGER, scm INTEGER, ver INTEGER, dty INTEGER, usn INTEGER,
    ls INTEGER, conf TEXT, models TEXT, decks TEXT, dconf TEXT, tags TEXT);
  CREATE TABLE notes (id INTEGER PRIMARY KEY, guid TEXT, mid INTEGER, mod INTEGER, usn INTEGER, tags TEXT, flds TEXT,
    sfld TEXT, csum INTEGER, flags INTEGER, data TEXT);
  CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER, mod INTEGER, usn INTEGER, type INTEGER,
    queue INTEGER, due INTEGER, ivl INTEGER, factor INTEGER, reps INTEGER, lapses INTEGER, left INTEGER, odue INTEGER,
    odid INTEGER, flags INTEGER, data TEXT);
  CREATE TABLE revlog (id INTEGER PRIMARY KEY, cid INTEGER, usn INTEGER, ease INTEGER, ivl INTEGER, lastIvl INTEGER,
    factor INTEGER, time INTEGER, type INTEGER);
  CREATE TABLE graves (usn INTEGER, oid INTEGER, type INTEGER);`;

const field = (name, ord) => ({ name, ord, font: "Arial", size: 20, sticky: false, rtl: false, media: [] });

const CSS = `.card { font: 20px/1.5 Georgia, serif; max-width: 34em; margin: 1em auto; }
.source { font: 14px sans-serif; opacity: 0.6; } .word { font-size: 28px; }`;

const template = (name, ord, qfmt, back) => ({ name, ord, did: null, bqfmt: "", bafmt: "", qfmt, afmt: `{{FrontSide}}<hr id="answer">${back}` });

const model = (id, name, fields, templates, req) => ({
  id, name, type: 0, mod: 0, usn: -1, sortf: 0, did: 1, tags: [], vers: [],
  flds: fields.map(field), tmpls: templates, css: CSS, latexPre: "", latexPost: "", req,
});

const quoteModel = model(QUOTE_MODEL, "Maqros quote", ["Question", "Answer", "Source"],
  [template("Card 1", 0, "{{Question}}", '{{Answer}}<p class="source">{{Source}}</p>')], [[0, "any", [0]]]);

// two cards: the word -> its translation, and the sentence with a gap -> the word
const wordModel = model(WORD_MODEL, "Maqros word", ["Word", "Translation", "Sentence", "Gap", "Source"], [
  template("Word", 0, '<p class="word">{{Word}}</p>{{Sentence}}', '{{Translation}}<p class="source">{{Source}}</p>'),
  template("Gap", 1, "{{#Gap}}{{Gap}}<br>{{Translation}}{{/Gap}}", '<p class="word">{{Word}}</p><p class="source">{{Source}}</p>'),
], [[0, "any", [0]], [1, "all", [3]]]);

const deck = (id, name, now) => ({
  id, name, mod: now, usn: -1, desc: "", dyn: 0, conf: 1, collapsed: false, extendNew: 0, extendRev: 0,
  newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
});

const deckSettings = {
  id: 1, name: "Default", mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
  new: { bury: true, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 7], order: 1, perDay: 20, separate: true },
  rev: { bury: true, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, minSpace: 1, perDay: 200 },
  lapse: { delays: [10], leechAction: 0, leechFails: 8, minInt: 1, mult: 0 },
};

const html = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\n", "<br>");

// a comment works as the question and the quote as the answer. no comment -> the quote itself is on the front
function toFields(note) {
  const source = html([note.bookTitle, note.chapter].filter(Boolean).join(" · "));
  return note.text ? [html(note.text), html(note.quote), source] : [html(note.quote), source, ""];
}

// zip without compression: a header and the bytes for every file, then a list of all files at the end
function zip(files) {
  const parts = [];
  const list = [];
  let offset = 0;
  for (const [name, data] of files) {
    const info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0); // zip version 2.0
    info.writeUInt16LE(0x21, 8); // date 1980-01-01, the smallest one
    info.writeUInt32LE(crc32(data), 10);
    info.writeUInt32LE(data.length, 14);
    info.writeUInt32LE(data.length, 18);
    info.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from("PK\x03\x04"), info, Buffer.from(name), data);

    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(offset, 10);
    list.push(Buffer.from("PK\x01\x02\x14\x00"), info, rest, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

// rows: [{ guid, created, deckId, deckName, fields, cards }], cards = how many of the card types this note has
function makeApkg(model, rows) {
  const now = Math.floor(Date.now() / 1000);
  const decks = { 1: deck(1, "Default", now) };
  for (const { deckId, deckName } of rows) decks[deckId] ??= deck(deckId, deckName, now);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maqros-"));
  try {
    const file = path.join(dir, "collection.anki2");
    const db = new DatabaseSync(file);
    db.exec(TABLES);
    const conf = { nextPos: 1, curDeck: 1, activeDecks: [1], curModel: String(model.id), sortType: "noteFld", sortBackwards: false };
    db.prepare("INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, '{}')").run(
      now, now * 1000, now * 1000,
      ...[conf, { [model.id]: { ...model, mod: now } }, decks, { 1: deckSettings }].map((value) => JSON.stringify(value)),
    );
    const addNote = db.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, -1, ' maqros ', ?, ?, ?, 0, '')");
    const addCard = db.prepare("INSERT INTO cards VALUES (?, ?, ?, ?, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, '')");
    let lastId = 0;
    let cardId = 0;
    db.exec("BEGIN");
    rows.forEach(({ guid, created, deckId, fields, cards = 1 }, i) => {
      const id = Math.max(created, lastId + 1); // Anki also uses the time of creation as the id
      lastId = id;
      const checksum = Number.parseInt(createHash("sha1").update(fields[0]).digest("hex").slice(0, 8), 16);
      addNote.run(id, guid, model.id, now, fields.join("\x1f"), fields[0], checksum);
      for (let ord = 0; ord < cards; ord++) {
        cardId = Math.max(id, cardId + 1);
        addCard.run(cardId, id, deckId, ord, now, i + 1);
      }
    });
    db.exec("COMMIT");
    db.close();
    return zip([["collection.anki2", fs.readFileSync(file)], ["media", Buffer.from("{}")]]);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

const createdMs = (row) => new Date(row.createdAt).getTime();

// every book gets its own deck: Maqros::Alice's Adventures in Wonderland
// the guid is the same every time: a second import updates the card and keeps its learning progress
export function makeDeck(notes) {
  return makeApkg(quoteModel, notes.map((note) => ({
    guid: `maqros-${note.id}-${createdMs(note)}`,
    created: createdMs(note),
    deckId: QUOTE_MODEL + note.ebookId,
    deckName: `Maqros::${note.bookTitle.replaceAll("::", ":")}`,
    fields: toFields(note),
  })));
}

export function makeWordDeck(words) {
  return makeApkg(wordModel, words.map((row) => {
    const { word, translation, sentence, bookTitle } = row;
    const at = sentence ? sentence.toLowerCase().indexOf(word.toLowerCase()) : -1;
    const around = (middle) => html(sentence.slice(0, at)) + middle + html(sentence.slice(at + word.length));
    const gap = at >= 0 && sentence.length > word.length ? around("<b>[...]</b>") : "";
    const full = at >= 0 ? around(`<b>${html(sentence.slice(at, at + word.length))}</b>`) : html(sentence ?? "");
    return {
      guid: `maqros-word-${row.id}-${createdMs(row)}`,
      created: createdMs(row),
      deckId: WORD_MODEL + 1,
      deckName: "Maqros::Words",
      fields: [html(word), html(translation ?? ""), full, gap, html(bookTitle ?? "")],
      cards: gap ? 2 : 1,
    };
  }));
}
