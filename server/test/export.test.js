// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = "";
const { closeDb, query, resetDb } = await import("../src/db.js");
const { addSampleBooks } = await import("../src/sampleBooks.js");
const { badSource, exportLibrary } = await import("../scripts/export.js");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maqros-test-"));
after(async () => {
  await closeDb();
  fs.rmSync(dir, { recursive: true });
});

const sha256 = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const samples = new URL("../../samples/", import.meta.url);

test("export: the same files, notes, words and days", async () => {
  await resetDb();
  await addSampleBooks();
  await query("INSERT INTO words (user_id, ebook_id, word, created_at) VALUES (1, 6, 'дом', '2026-12-26T10:00:00.123456Z')");
  await query("INSERT INTO reading_days VALUES (1, 6, '2026-12-26', 60)");
  await query("INSERT INTO notes (user_id, kind, text) VALUES (2, 'thought', 'of another person')");
  await query("UPDATE ebooks SET progress = 1");
  await query("UPDATE ebooks SET finished_at = NOW() WHERE id = 6");
  await exportLibrary(1, dir);

  const data = JSON.parse(fs.readFileSync(path.join(dir, "data.json"), "utf8"));
  const expected = fs.readdirSync(samples).filter((name) => /\.(epub|pdf|djvu|fb2|mobi|cbz)$/.test(name))
    .map((name) => sha256(new URL(name, samples)));
  assert.equal(expected.length, 6);
  assert.deepEqual(data.books.map((book) => book.sha256).sort(), expected.sort());
  for (const book of data.books) assert.equal(sha256(path.join(dir, "books", `${book.id}.${book.format}`)), book.sha256);
  assert.equal(fs.readdirSync(path.join(dir, "covers")).length, 5);
  for (const book of data.books) assert.equal(book.finished, book.id === 6);
  assert.deepEqual(data.notes.map((note) => note.text), ["Read the chapter about templates before Friday."]);
  assert.equal(data.words[0].createdAt, Date.parse("2026-12-26T10:00:00.123Z"));
  assert.deepEqual(data.days, [{ ebookId: 6, day: "2026-12-26", seconds: 60 }]);
});

test("export: only from a copy", () => {
  assert.equal(badSource(dir), "this folder is not a Maqros database");
  assert.equal(badSource(undefined), "this folder is not a Maqros database");
  const copy = path.join(dir, "copy");
  fs.mkdirSync(copy);
  fs.writeFileSync(path.join(copy, "PG_VERSION"), "17");
  assert.equal(badSource(copy), null);
  const real = new URL("../.data", import.meta.url);
  if (!fs.existsSync(real)) return; // a fresh clone has no database
  const link = path.join(dir, "link");
  fs.symlinkSync(real, link);
  assert.equal(badSource(link), "copy the folder first");
});
