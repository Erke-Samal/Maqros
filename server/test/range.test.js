// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the file of a book by pieces (Range), caching and compression
process.env.NODE_ENV = "test";
process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = ""; // never touch the real database from .env

import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { app } = await import("../src/app.js");
const { resetDb, closeDb } = await import("../src/db.js");

const MB = 1024 * 1024;
// 9 MB = three parts in the database (4 + 4 + 1). the bytes are different everywhere, so a wrong place is noticed
const book = Buffer.alloc(9 * MB, "%PDF-1.7 ");
for (let i = 16; i < book.length; i += 4) book.writeUInt32LE(i, i);

let server, base, cookie, url;

async function login(name) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `${name}@maqros.app`, password: "maqros123" }),
  });
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie").split(";")[0];
}

const get = (headers = {}, address = url) => fetch(address, { headers: { cookie, ...headers } });

before(async () => {
  await resetDb();
  server = app.listen(0);
  await new Promise((ok) => server.once("listening", ok));
  base = `http://localhost:${server.address().port}`;
  cookie = await login("demo");
  const res = await fetch(`${base}/api/ebooks?name=a.pdf&title=Big`, {
    method: "POST",
    headers: { cookie, "Content-Type": "application/octet-stream" },
    body: book,
  });
  assert.equal(res.status, 201);
  url = `${base}/api/ebooks/${(await res.json()).id}/file`;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await closeDb();
});

test("without Range: 200 and the whole file, not compressed", async () => {
  const res = await get({ "Accept-Encoding": "gzip, br" });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("accept-ranges"), "bytes");
  assert.equal(res.headers.get("content-encoding"), null);
  assert.equal(res.headers.get("content-length"), String(book.length));
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(book));
});

test("one range: 206 with exactly these bytes", async () => {
  const last = book.length - 1;
  const cases = [
    ["bytes=0-0", 0, 0],
    ["bytes=100-65635", 100, 65635],
    [`bytes=${4 * MB - 10}-${4 * MB + 9}`, 4 * MB - 10, 4 * MB + 9], // on the border of two parts
    [`bytes=${4 * MB}-${8 * MB - 1}`, 4 * MB, 8 * MB - 1], // exactly one part
    [`bytes=${4 * MB - 1}-${8 * MB}`, 4 * MB - 1, 8 * MB], // all three parts
    [`bytes=${8 * MB + 5}-`, 8 * MB + 5, last],
    ["bytes=-7", last - 6, last],
    [`bytes=${last}-999999999`, last, last], // more than the file has
  ];
  for (const [range, from, to] of cases) {
    const res = await get({ range });
    assert.equal(res.status, 206, range);
    assert.equal(res.headers.get("content-range"), `bytes ${from}-${to}/${book.length}`);
    assert.equal(res.headers.get("content-length"), String(to - from + 1));
    assert.match(res.headers.get("cache-control"), /private/);
    assert.equal(res.headers.get("content-disposition"), "attachment");
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(book.subarray(from, to + 1)), range);
  }
});

test("bad range: 416, several ranges: the whole file", async () => {
  for (const range of [`bytes=${book.length}-`, "bytes=9-5", "bytes=abc", "nonsense"]) {
    const res = await get({ range });
    assert.equal(res.status, 416, range);
    assert.equal(res.headers.get("content-range"), `bytes */${book.length}`);
    assert.equal(res.headers.get("cache-control"), null);
    assert.ok((await res.json()).error);
  }
  const res = await get({ range: "bytes=0-1,10-11" });
  assert.equal(res.status, 200);
  await res.arrayBuffer();
});

test("a piece of somebody else's book is not given", async () => {
  const other = await login("second");
  assert.equal((await fetch(url, { headers: { range: "bytes=0-9" } })).status, 401);
  assert.equal((await fetch(url, { headers: { range: "bytes=0-9", cookie: other } })).status, 403);
});

test("json is compressed", async () => {
  for (const type of ["gzip", "br"]) {
    const res = await get({ "Accept-Encoding": type }, `${base}/api/ebooks`);
    const books = await res.json();
    assert.ok(books.some((b) => b.title === "Big"));
    if (JSON.stringify(books).length > 1024) assert.equal(res.headers.get("content-encoding"), type);
  }
});
