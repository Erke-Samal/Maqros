// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// npm test: starts the real app on a free port with an empty in-memory postgres
process.env.NODE_ENV = "test";
process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = ""; // never touch the real database from .env

import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

const { app } = await import("../src/app.js");
const { resetDb, closeDb, query } = await import("../src/db.js");
const { addSampleBooks } = await import("../src/sampleBooks.js");

let server, base;

before(async () => {
  server = app.listen(0);
  await new Promise((ok) => server.once("listening", ok));
  base = `http://localhost:${server.address().port}`;
});
beforeEach(resetDb);
after(async () => {
  server.closeAllConnections();
  server.close();
  await closeDb();
});

// small client that remembers its cookie, like a browser
function client() {
  let cookie = "";
  return async (method, path, body) => {
    const isFile = Buffer.isBuffer(body);
    const type = isFile ? "application/octet-stream" : "application/json";
    const res = await fetch(base + path, {
      method,
      headers: { cookie, ...(body && { "Content-Type": type }) },
      body: isFile ? body : body && JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    if (res.headers.get("content-type") === "application/octet-stream") {
      return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

async function loggedIn(name) {
  const api = client();
  const res = await api("POST", "/api/auth/login", {
    email: `${name}@maqros.app`,
    password: "maqros123",
  });
  assert.equal(res.status, 200);
  return api;
}

test("register: 201, no hash in the answer, same email 409, bad data 400", async () => {
  const api = client();
  const user = { email: "new@test.kz", password: "secret1", name: "New" };
  const res = await api("POST", "/api/auth/register", user);
  assert.equal(res.status, 201);
  assert.deepEqual(Object.keys(res.body).sort(), ["email", "id", "name"]);
  assert.equal((await api("GET", "/api/auth/me")).status, 200);
  assert.equal((await api("POST", "/api/auth/register", user)).status, 409);
  assert.equal((await api("POST", "/api/auth/register", { email: "x" })).status, 400);
});

test("login: wrong password 401, after logout /me is 401", async () => {
  const email = "demo@maqros.app";
  assert.equal((await client()("POST", "/api/auth/login", { email, password: "nope" })).status, 401);
  const api = await loggedIn("demo");
  assert.equal((await api("POST", "/api/auth/logout")).status, 204);
  assert.equal((await api("GET", "/api/auth/me")).status, 401);
});

const pdf = (size = 100) => Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(size, 0xab)]);

test("library: upload, same bytes back, progress, private for others", async () => {
  const me = await loggedIn("demo");
  const other = await loggedIn("second");
  assert.equal((await client()("GET", "/api/ebooks")).status, 401);
  assert.equal((await me("POST", "/api/ebooks?title=Bad", Buffer.from("just text"))).status, 400);

  const file = pdf(5_000_000);
  const up = await me("POST", `/api/ebooks?title=${encodeURIComponent("Моя книга")}`, file);
  assert.equal(up.status, 201);
  assert.equal(up.body.title, "Моя книга");
  assert.equal(up.body.format, "pdf");
  const url = `/api/ebooks/${up.body.id}`;
  assert.ok((await me("GET", `${url}/file`)).body.equals(file));

  assert.equal((await me("PATCH", url, { position: "epubcfi(/6/4)", progress: 0.5 })).status, 204);
  assert.equal((await me("GET", url)).body.progress, 0.5);
  assert.equal((await me("PATCH", url, { position: "x", progress: 7 })).status, 400);
  assert.equal((await me("PATCH", url, { favorite: true })).body.favorite, true);
  assert.equal((await me("PATCH", url, { favorite: "yes" })).status, 400);
  assert.equal((await me("PATCH", url, { position: "the last page", progress: 1 })).status, 204);
  assert.equal((await me("GET", url)).body.finished, false); // only the reader knows it
  assert.equal((await me("PATCH", url, { finished: true })).body.finished, true);
  assert.equal((await me("PATCH", url, { finished: false })).body.finished, false);
  assert.equal((await me("PATCH", url, { finished: 1 })).status, 400);

  for (const [method, path] of [["GET", url], ["GET", `${url}/file`], ["DELETE", url]]) {
    assert.equal((await other(method, path)).status, 403);
  }
  assert.deepEqual((await other("GET", "/api/ebooks")).body, []);
  assert.equal((await me("DELETE", url)).status, 204);
  assert.equal((await me("GET", url)).status, 404);
  assert.equal((await me("GET", "/api/ebooks/abc")).status, 400);
  assert.equal((await me("GET", "/api/nothing")).status, 404);
});

test("library: more than 150 MB -> 413", async () => {
  const me = await loggedIn("demo");
  assert.equal((await me("POST", "/api/ebooks?title=Big", pdf(151 * 1024 * 1024))).status, 413);
});

test("notes: bookmark, comment, thought; private; deleted with the book", async () => {
  const me = await loggedIn("demo");
  const other = await loggedIn("second");
  const ebookId = (await me("POST", "/api/ebooks?title=A", pdf())).body.id;
  const place = { ebookId, position: "epubcfi(/6/4)" };

  assert.equal((await me("POST", "/api/notes", { kind: "bookmark", ...place })).status, 201);
  const comment = await me("POST", "/api/notes", { kind: "highlight", quote: "a quote", text: "why?", ...place });
  assert.equal(comment.status, 201);
  assert.equal((await me("POST", "/api/notes", { kind: "thought", text: "free thought" })).status, 201);
  assert.equal((await me("POST", "/api/notes", { kind: "thought", text: " " })).status, 400);
  assert.equal((await me("POST", "/api/notes", { kind: "highlight", ...place })).status, 400);
  assert.equal((await other("POST", "/api/notes", { kind: "bookmark", ...place })).status, 403);

  const url = `/api/notes/${comment.body.id}`;
  assert.equal(comment.body.color, "yellow");
  assert.equal((await me("PATCH", url, { text: "now I see" })).body.text, "now I see");
  const green = (await me("PATCH", url, { color: "green" })).body;
  assert.deepEqual([green.color, green.text], ["green", "now I see"]); // the text stays
  assert.equal((await me("PATCH", url, { text: "and now" })).body.color, "green"); // the color stays
  assert.equal((await me("PATCH", url, { color: "black" })).status, 400);
  assert.equal((await me("PATCH", url, {})).status, 400);
  assert.equal((await me("POST", "/api/notes", { kind: "thought", text: "x", color: "black" })).status, 400);
  assert.equal((await other("PATCH", url, { text: "hacked" })).status, 403);
  assert.equal((await other("DELETE", url)).status, 403);

  assert.equal((await me("GET", `/api/notes?ebookId=${ebookId}`)).body.length, 2);
  await me("DELETE", `/api/ebooks/${ebookId}`);
  const left = (await me("GET", "/api/notes")).body;
  assert.deepEqual(left.map((n) => n.kind), ["thought", "thought"]); // the new one and the one from seed.sql
});

test("library: formats, big files in parts, edit title", async () => {
  const me = await loggedIn("demo");
  const send = (name, bytes) => me("POST", `/api/ebooks?title=T&name=${encodeURIComponent(name)}`, bytes);
  const zip = Buffer.from("PK\x03\x04 something", "latin1");
  const files = [
    ["a.djvu", Buffer.from("AT&TFORM...."), "djvu"],
    ["a.fb2", Buffer.from('<?xml version="1.0"?><FictionBook>'), "fb2"],
    ["a.azw3", Buffer.concat([Buffer.alloc(60), Buffer.from("BOOKMOBI")]), "mobi"],
    ["a.fb2.zip", zip, "fbz"],
    ["a.cbz", zip, "cbz"],
    ["a.epub", zip, "epub"],
    ["zip.cbr", Buffer.from("PK\x03\x04 a comic"), "cbz"],
    ["a.cbr", Buffer.from("Rar!\x1a\x07\x01\x00"), "cbr"],
    ["a.cb7", Buffer.from("7z\xbc\xaf\x27\x1c", "latin1"), "cb7"],
    ["a.CBT", Buffer.concat([Buffer.alloc(257, "a"), Buffer.from("ustar\x0000")]), "cbt"],
    ["a.DOCX", zip, "docx"],
    ["a.odt", zip, "odt"],
    ["a.rtf", Buffer.from("{\\rtf1 Words}"), "rtf"],
    ["a.chm", Buffer.from("ITSF\x03"), "chm"],
    ["a.pdb", Buffer.concat([Buffer.alloc(60, "a"), Buffer.from("TEXtREAd")]), "pdb"],
    ["a.TXT", Buffer.from("Just words"), "txt"],
    ["a.markdown", Buffer.from("# Title"), "md"],
    ["a.htm", Buffer.from("<p>Words"), "html"],
    ["b.txt", Buffer.from("\xff\xfeA\x00", "latin1"), "txt"], // utf-16
  ];
  for (const [name, bytes, format] of files) assert.equal((await send(name, bytes)).body.format, format, name);
  assert.equal((await send("virus.epub", Buffer.from("MZ not a book"))).status, 400);
  assert.equal((await send("programs.rar", Buffer.from("Rar!\x1a\x07\x01\x00"))).status, 400);
  assert.equal((await send("virus.txt", Buffer.from("MZ\x00\x00"))).status, 400);

  // 9 MB = three parts, every byte must come back in the right order
  const big = Buffer.concat([Buffer.from("%PDF-"), Buffer.from(Array.from({ length: 9_000_000 }, (_, i) => (i * 7 + (i >> 12)) % 251))]);
  const { id } = (await send("big.pdf", big)).body;
  const back = await me("GET", `/api/ebooks/${id}/file`);
  assert.ok(big.equals(Buffer.from(back.body)));

  const edited = await me("PATCH", `/api/ebooks/${id}`, { title: " Tour of C++ ", author: "" });
  assert.equal(edited.body.title, "Tour of C++");
  assert.equal(edited.body.author, null);
  assert.equal((await me("PATCH", `/api/ebooks/${id}`, { title: "  " })).status, 400);
});

test("sql injection: the text is saved as text", async () => {
  const me = await loggedIn("demo");
  const text = "'); DROP TABLE notes; --";
  assert.equal((await me("POST", "/api/notes", { kind: "thought", text })).body.text, text);
  assert.equal((await me("GET", "/api/notes")).body.length, 2);
  assert.equal((await client()("POST", "/api/auth/login", { email: "' OR 1=1 --", password: "x" })).status, 401);
});

test("library is full -> 409", async () => {
  const me = await loggedIn("demo");
  await query("INSERT INTO ebooks (user_id, title, format, size_bytes) VALUES (1, 'huge', 'pdf', 1048576000)");
  assert.equal((await me("POST", "/api/ebooks?title=A", pdf())).status, 409);
});

test("the first start puts one book of every format into the demo library", async () => {
  await addSampleBooks();
  const me = await loggedIn("demo");
  const books = (await me("GET", "/api/ebooks")).body;
  assert.deepEqual(books.map((b) => b.format), ["epub", "pdf", "djvu", "fb2", "mobi", "cbz"]);
  for (const book of books) {
    assert.equal((await me("GET", `/api/ebooks/${book.id}/file`)).body.length, book.sizeBytes);
  }
});
