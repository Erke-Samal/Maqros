// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// saved words, translation and the update of an old database
process.env.NODE_ENV = "test";
process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = ""; // never touch the real database from .env

import http from "node:http";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

// a small fake of DeepL, the real one is never called from the tests
let calls = 0;
const fakeDeepL = http.createServer(async (req, res) => {
  calls++;
  let body = "";
  for await (const part of req) body += part;
  const { text: [text], target_lang } = JSON.parse(body);
  assert.equal(req.headers.authorization, "DeepL-Auth-Key test:fx");
  if (text === "limit") return res.writeHead(456).end('{"message":"Quota exceeded"}');
  res.end(JSON.stringify({ translations: [{ detected_source_language: "EN", text: `${target_lang}:${text}` }] }));
}).listen(0);
await new Promise((ok) => fakeDeepL.once("listening", ok));
process.env.LIBRETRANSLATE_URL = "";
process.env.DEEPL_KEY = "test:fx";
process.env.DEEPL_URL = `http://localhost:${fakeDeepL.address().port}`;

const { app } = await import("../src/app.js");
const { resetDb, initDb, closeDb, query } = await import("../src/db.js");

let server, base, cookie;

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { cookie, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  const json = res.headers.get("content-type")?.includes("json");
  return { status: res.status, body: json ? JSON.parse(text) : text, cookie: res.headers.get("set-cookie") };
}

before(async () => {
  server = app.listen(0);
  await new Promise((ok) => server.once("listening", ok));
  base = `http://localhost:${server.address().port}`;
});
beforeEach(async () => {
  await resetDb();
  cookie = "";
  const res = await api("POST", "/api/auth/login", { email: "demo@maqros.app", password: "maqros123" });
  cookie = res.cookie.split(";")[0];
  await query(`INSERT INTO ebooks (user_id, title, format, size_bytes) VALUES (1, 'Mine', 'epub', 1), (2, 'Not mine', 'pdf', 1)`);
});
after(async () => {
  fakeDeepL.close();
  server.closeAllConnections();
  server.close();
  await closeDb();
});

test("words: save, edit, delete, the same word 409, a deleted book leaves the word", async () => {
  const word = { word: " Curiouser ", lang: "en", ebookId: 1, sentence: "Curiouser and curiouser!", position: "x" };
  const saved = await api("POST", "/api/words", word);
  assert.equal(saved.status, 201);
  assert.equal(saved.body.word, "Curiouser");
  assert.equal((await api("POST", "/api/words", { ...word, word: "curiouser" })).status, 409);
  assert.equal((await api("POST", "/api/words", { ...word, lang: "fr" })).status, 201); // another language = another word

  const url = `/api/words/${saved.body.id}`;
  assert.equal((await api("PATCH", url, { translation: "всё страннее" })).body.translation, "всё страннее");
  assert.equal((await api("PATCH", url, {})).status, 400);
  assert.match((await api("GET", "/api/words/anki")).body, /^PK/);

  await api("DELETE", "/api/ebooks/1");
  const list = (await api("GET", "/api/words")).body;
  assert.equal(list.length, 2);
  assert.equal(list[0].bookTitle, null);
  assert.equal((await api("DELETE", url)).status, 204);
  assert.equal((await api("GET", "/api/words")).body.length, 1);
});

test("words: 400, 401, 403, 404", async () => {
  assert.equal((await api("POST", "/api/words", { word: "" })).status, 400);
  assert.equal((await api("POST", "/api/words", { word: "x".repeat(101) })).status, 400);
  assert.equal((await api("POST", "/api/words", { word: "a", lang: "<b>" })).status, 400);
  assert.equal((await api("POST", "/api/words", { word: "a", ebookId: 2 })).status, 403);
  assert.equal((await api("GET", "/api/words?ebookId=99")).status, 404);
  assert.equal((await api("GET", "/api/words/anki")).status, 404);
  const [{ id }] = await query("INSERT INTO words (user_id, word) VALUES (2, 'secret') RETURNING id");
  assert.equal((await api("PATCH", `/api/words/${id}`, { translation: "x" })).status, 403);
  assert.equal((await api("DELETE", `/api/words/${id}`)).status, 403);
  assert.deepEqual((await api("GET", "/api/words")).body, []);
  cookie = "";
  assert.equal((await api("GET", "/api/words")).status, 401);
  assert.equal((await api("POST", "/api/translate", { text: "a", to: "ru" })).status, 401);
});

test("translate: the second time comes from the database, limits, bad data", async () => {
  calls = 0;
  const first = await api("POST", "/api/translate", { text: "hello", to: "ru" });
  assert.deepEqual(first.body, { text: "RU:hello", lang: "en" });
  assert.deepEqual((await api("POST", "/api/translate", { text: " hello ", to: "ru" })).body, first.body);
  assert.equal(calls, 1);
  assert.equal((await api("POST", "/api/translate", { text: "hello", to: "Russian" })).status, 400);
  assert.equal((await api("POST", "/api/translate", { text: "x".repeat(2001), to: "ru" })).status, 400);
  assert.equal((await api("POST", "/api/translate", { text: "limit", to: "ru" })).status, 429);
  const many = await Promise.all(Array.from({ length: 31 }, (_, i) => api("POST", "/api/translate", { text: `word ${i}`, to: "ru" })));
  assert.ok(many.some((res) => res.status === 429));
});

test("an old database gets the new tables and keeps its books", async () => {
  await query("DROP TABLE words");
  await query("DROP TABLE translations");
  await query("DROP TABLE migrations");
  await query("ALTER TABLE ebooks DROP COLUMN finished_at");
  await query("UPDATE ebooks SET progress = 0.99, opened_at = '2026-12-20T10:00:00Z' WHERE id = 1");
  await query("UPDATE ebooks SET progress = 0.98, title = 'foundations-of-geometry' WHERE id = 2");
  const [{ title }] = await query("SELECT title FROM ebooks WHERE id = 1");
  assert.equal(await initDb(), false);
  // what was read to the end before is still finished
  assert.deepEqual(
    (await query("SELECT finished_at FROM ebooks ORDER BY id")).map((row) => row.finished_at?.toISOString()),
    ["2026-12-20T10:00:00.000Z", undefined],
  );
  // the name of a file becomes a title, a real title stays
  assert.deepEqual((await query("SELECT title FROM ebooks ORDER BY id")).map((row) => row.title), [title, "Foundations of geometry"]);
  assert.equal((await query("SELECT * FROM ebooks")).length, 2);
  assert.equal((await api("POST", "/api/words", { word: "new" })).status, 201);
  assert.equal(await initDb(), false); // the second time nothing happens
});
