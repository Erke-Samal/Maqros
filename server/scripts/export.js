// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node scripts/export.js <copy of .data> <new folder> --email <email>   one person's library as files, for maqros-import
// node scripts/export.js <copy of .data>                                shows the accounts
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REAL_DATA = fileURLToPath(new URL("../.data", import.meta.url));

// null = the folder is fine
export function badSource(dir) {
  if (!dir || !fs.existsSync(path.join(dir, "PG_VERSION"))) return "this folder is not a Maqros database";
  if (fs.existsSync(REAL_DATA) && fs.realpathSync(dir) === fs.realpathSync(REAL_DATA)) return "copy the folder first";
  return null;
}

const ms = (date) => new Date(date).getTime();

export async function exportLibrary(userId, dir) {
  const { query } = await import("../src/db.js");
  const { readCover, readFile } = await import("../src/models/ebooks.js");
  for (const folder of ["books", "covers"]) fs.mkdirSync(path.join(dir, folder), { recursive: true });

  const books = await query(
    `SELECT id, title, author, format, size_bytes AS "sizeBytes", position, progress, favorite, cover IS NOT NULL AS "hasCover",
            finished_at IS NOT NULL AS finished, created_at AS "createdAt", opened_at AS "openedAt"
     FROM ebooks WHERE user_id = $1 ORDER BY id`,
    [userId],
  );
  for (const book of books) {
    const hash = createHash("sha256");
    const file = fs.openSync(path.join(dir, "books", `${book.id}.${book.format}`), "wx");
    let size = 0;
    for await (const piece of readFile(book.id, 0, book.sizeBytes - 1)) {
      hash.update(piece);
      fs.writeSync(file, piece);
      size += piece.length;
    }
    fs.closeSync(file);
    if (size !== book.sizeBytes) throw new Error(`the file of "${book.title}" is not complete`);
    if (book.hasCover) fs.writeFileSync(path.join(dir, "covers", `${book.id}.jpg`), await readCover(book.id));
    Object.assign(book, { sha256: hash.digest("hex"), createdAt: ms(book.createdAt), openedAt: ms(book.openedAt) });
  }

  const all = (sql) => query(sql, [userId]);
  const withTime = (rows) => rows.map((row) => ({ ...row, createdAt: ms(row.createdAt) }));
  const notes = withTime(await all(
    `SELECT id, ebook_id AS "ebookId", kind, position, chapter, quote, text, color, created_at AS "createdAt"
     FROM notes WHERE user_id = $1 ORDER BY id`,
  ));
  const words = withTime(await all(
    `SELECT id, ebook_id AS "ebookId", word, lang, translation, sentence, position, created_at AS "createdAt"
     FROM words WHERE user_id = $1 ORDER BY id`,
  ));
  const days = await all(
    `SELECT ebook_id AS "ebookId", to_char(day, 'YYYY-MM-DD') AS day, seconds
     FROM reading_days WHERE user_id = $1 ORDER BY day, ebook_id`,
  );
  const data = { version: 1, books, notes, words, days };
  fs.writeFileSync(path.join(dir, "data.json"), JSON.stringify(data, null, 2)); // last: no data.json = not finished
  return data;
}

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf("--email");
  const [email] = at < 0 ? [] : args.splice(at, 2).slice(1);
  const [from, to] = args;
  const bad = badSource(from);
  if (bad) throw new Error(bad);
  if (email && (!to || (fs.existsSync(to) && fs.readdirSync(to).length))) throw new Error("the second folder must be new or empty");

  process.env.PGLITE_DIR = path.resolve(from);
  process.env.DATABASE_URL = ""; // never the real postgres from .env
  const { query, initDb, closeDb } = await import("../src/db.js");
  await initDb(); // an old copy gets the newer tables
  try {
    const users = await query(
      "SELECT u.id, u.email, COUNT(e.id)::int AS books FROM users u LEFT JOIN ebooks e ON e.user_id = u.id GROUP BY u.id ORDER BY u.id",
    );
    const user = users.find((row) => row.email === email);
    if (!user) {
      if (email) throw new Error("no such account");
      for (const row of users) console.log(`${row.email}: ${row.books} books`);
      return;
    }
    const { books, notes, words, days } = await exportLibrary(user.id, to);
    console.log(`books: ${books.length}, notes: ${notes.length}, words: ${words.length}, days: ${days.length}`);
  } finally {
    await closeDb();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
