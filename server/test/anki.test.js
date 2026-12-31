// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the .apkg is opened again as a real SQLite database
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeDeck } from "../src/ankiDeck.js";

test("anki: a comment is the question, the quote is the answer, a deck for every book", () => {
  const createdAt = "2026-12-26T10:00:00Z"; // the same second for all, the ids must still be different
  const quote = { kind: "highlight", chapter: "Chapter 1", createdAt };
  const apkg = makeDeck([
    { ...quote, id: 1, ebookId: 5, bookTitle: "C++", quote: "a < b && c", text: "What is\ncompared?" },
    { ...quote, id: 2, ebookId: 5, bookTitle: "C++", quote: "Только цитата", text: null },
    { ...quote, id: 3, ebookId: 6, bookTitle: "A::B", quote: "x", text: "y" },
  ]);
  assert.equal(apkg.subarray(0, 4).toString("latin1"), "PK\x03\x04");

  const size = apkg.readUInt32LE(18); // size of the first file in the zip
  const start = 30 + "collection.anki2".length;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maqros-test-"));
  const file = path.join(dir, "c.db");
  fs.writeFileSync(file, apkg.subarray(start, start + size));
  const db = new DatabaseSync(file);
  const fields = db.prepare("SELECT flds FROM notes ORDER BY id").all().map((row) => row.flds.split("\x1f"));
  assert.deepEqual(fields[0], ["What is<br>compared?", "a &lt; b &amp;&amp; c", "C++ · Chapter 1"]);
  assert.deepEqual(fields[1], ["Только цитата", "C++ · Chapter 1", ""]);
  const decks = Object.values(JSON.parse(db.prepare("SELECT decks FROM col").get().decks)).map((d) => d.name);
  assert.deepEqual(decks.sort(), ["Default", "Maqros::A:B", "Maqros::C++"]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cards c JOIN notes n ON n.id = c.nid").get().n, 3);
  db.close();
  fs.rmSync(dir, { recursive: true });
});
