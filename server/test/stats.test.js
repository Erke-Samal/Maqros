// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// reading statistics. its own file = its own process and its own empty database
process.env.NODE_ENV = "test";
process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = ""; // never touch the real database from .env

import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

const { app } = await import("../src/app.js");
const { resetDb, closeDb, query } = await import("../src/db.js");

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);

let server, base, cookie;

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { cookie, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, cookie: res.headers.get("set-cookie") };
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
  // books 1 and 2 are mine, book 3 is the second reader's
  await query(`INSERT INTO ebooks (user_id, title, format, size_bytes, progress) VALUES
    (1, 'First', 'epub', 1, 0.5), (1, 'Second', 'pdf', 1, 1), (2, 'Not mine', 'pdf', 1, 1)`);
  await query("UPDATE ebooks SET finished_at = NOW()"); // the first one ends long before its last page
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await closeDb();
});

const send = (ebookId, seconds, day = daysAgo(0)) => api("POST", "/api/stats/time", { ebookId, seconds, day });
const stats = async () => (await api("GET", `/api/stats?today=${daysAgo(0)}`)).body;

test("time: the same day is added up, the answer has all 14 days", async () => {
  assert.equal((await send(1, 30)).status, 204);
  assert.equal((await send(1, 45)).status, 204);
  assert.equal((await send(2, 100)).status, 204);

  const res = await stats();
  assert.equal(res.todaySeconds, 175);
  assert.equal(res.finished, 2);
  assert.equal(res.days.length, 14);
  assert.deepEqual(res.days[0], { day: daysAgo(13), seconds: 0 });
  assert.deepEqual(res.days[13], { day: daysAgo(0), seconds: 175 });
  assert.deepEqual(res.books.map((b) => [b.title, b.seconds]), [["Second", 100], ["First", 75]]);
});

test("time: bad data 400, missing book 404, somebody else's 403, guest 401", async () => {
  for (const seconds of [0, 121, 1.5, "30", undefined]) assert.equal((await send(1, seconds)).status, 400);
  for (const day of [daysAgo(5), daysAgo(-5), "today", "2026-02-31", null]) assert.equal((await send(1, 30, day)).status, 400);
  assert.equal((await send("abc", 30)).status, 400);
  assert.equal((await send(999, 30)).status, 404);
  assert.equal((await send(3, 30)).status, 403);
  assert.equal((await api("GET", "/api/stats")).status, 400);
  cookie = "";
  assert.equal((await send(1, 30)).status, 401);
  assert.equal((await api("GET", `/api/stats?today=${daysAgo(0)}`)).status, 401);
});

test("streak: days in a row, still alive if today is not read yet, a gap ends it", async () => {
  const read = (n, book = 1) => query("INSERT INTO reading_days VALUES (1, $1, $2::date, 60)", [book, daysAgo(n)]);
  assert.equal((await stats()).streak, 0);
  await read(4); // a gap on day 3
  await read(2);
  await read(1);
  await read(1, 2); // two books on one day are still one day
  assert.equal((await stats()).streak, 2);
  await read(0);
  assert.equal((await stats()).streak, 3);
  await query("DELETE FROM reading_days WHERE day >= $1::date", [daysAgo(1)]);
  assert.equal((await stats()).streak, 0);
});

test("a deleted book takes its time with it", async () => {
  await send(1, 60);
  assert.equal((await api("DELETE", "/api/ebooks/1")).status, 204);
  assert.deepEqual((await stats()).books, []);
});
