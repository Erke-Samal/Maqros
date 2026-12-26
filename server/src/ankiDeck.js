// makes an .apkg, the file Anki opens with a double click.
// inside it is a zip with a small SQLite database (collection.anki2) and a list of pictures (media, empty here)
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { crc32 } from "node:zlib";

const MODEL_ID = 1735200000000; // always the same, so Anki doesn't add a new card type on every import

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

const model = (now) => ({
  id: MODEL_ID, name: "Maqros quote", type: 0, mod: now, usn: -1, sortf: 0, did: 1, tags: [], vers: [],
  flds: [field("Question", 0), field("Answer", 1), field("Source", 2)],
  tmpls: [{
    name: "Card 1", ord: 0, did: null, bqfmt: "", bafmt: "",
    qfmt: "{{Question}}",
    afmt: '{{FrontSide}}<hr id="answer">{{Answer}}<p class="source">{{Source}}</p>',
  }],
  css: ".card { font: 20px/1.5 Georgia, serif; max-width: 34em; margin: 1em auto; } .source { font: 14px sans-serif; opacity: 0.6; }",
  latexPre: "", latexPost: "", req: [[0, "any", [0]]],
});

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

// every book gets its own deck: Maqros::Alice's Adventures in Wonderland
export function makeDeck(notes) {
  const now = Math.floor(Date.now() / 1000);
  const deckName = (note) => `Maqros::${note.bookTitle.replaceAll("::", ":")}`;
  const decks = { 1: deck(1, "Default", now) };
  for (const note of notes) decks[MODEL_ID + note.ebookId] ??= deck(MODEL_ID + note.ebookId, deckName(note), now);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maqros-"));
  try {
    const file = path.join(dir, "collection.anki2");
    const db = new DatabaseSync(file);
    db.exec(TABLES);
    const conf = { nextPos: 1, curDeck: 1, activeDecks: [1], curModel: String(MODEL_ID), sortType: "noteFld", sortBackwards: false };
    db.prepare("INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, '{}')").run(
      now, now * 1000, now * 1000,
      ...[conf, { [MODEL_ID]: model(now) }, decks, { 1: deckSettings }].map((value) => JSON.stringify(value)),
    );
    const addNote = db.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, -1, ' maqros ', ?, ?, ?, 0, '')");
    const addCard = db.prepare("INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, '')");
    const used = new Set();
    notes.forEach((note, i) => {
      const created = new Date(note.createdAt).getTime();
      let id = created; // Anki also uses the time of creation as the id
      while (used.has(id)) id++;
      used.add(id);
      const fields = toFields(note);
      const checksum = Number.parseInt(createHash("sha1").update(fields[0]).digest("hex").slice(0, 8), 16);
      // the same guid every time: a second import updates the card and keeps its learning progress
      addNote.run(id, `maqros-${note.id}-${created}`, MODEL_ID, now, fields.join("\x1f"), fields[0], checksum);
      addCard.run(id, id, MODEL_ID + note.ebookId, now, i + 1);
    });
    db.close();
    return zip([["collection.anki2", fs.readFileSync(file)], ["media", Buffer.from("{}")]]);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}
