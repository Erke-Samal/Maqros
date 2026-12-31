// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the only file that knows which database is used
// DATABASE_URL set -> real postgres (local or Neon) through a pg Pool
// not set -> PGlite (postgres compiled to wasm), saved in server/.data, nothing to install
import "dotenv/config";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

const sqlFile = (name) => fs.readFileSync(new URL(`../db/${name}`, import.meta.url), "utf8");

let db; // Pool or PGlite, both have .query(text, params) -> { rows }
export let dbKind;

if (process.env.DATABASE_URL) {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  // an idle connection can be closed by the host (Neon sleeps), without this the server would crash
  db.on("error", (err) => console.error("db connection lost:", err.message));
  dbKind = "postgres";
} else {
  // the tests set PGLITE_DIR=memory:// so they never touch the demo data
  const dir = process.env.PGLITE_DIR || fileURLToPath(new URL("../.data", import.meta.url));
  db = await PGlite.create(dir);
  dbKind = "pglite";
}

// text has $1, $2 ... and the values go separately in params
// that's the sql injection protection: user input is never glued into the sql string
export async function query(text, params = []) {
  const res = await db.query(text, params);
  return res.rows;
}

// several queries that must all work or all be cancelled
// fn gets its own query(), because in pg a transaction lives on one connection
export async function transaction(fn) {
  const wrap = (client) => async (text, params = []) => (await client.query(text, params)).rows;

  if (!process.env.DATABASE_URL) return db.transaction((tx) => fn(wrap(tx)));

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(wrap(client));
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// tables that were added after the first version are in db/migrations, one file = one step.
// an old database gets only the new steps, so the books in it stay
async function migrate() {
  await query("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  const done = (await query("SELECT name FROM migrations")).map((row) => row.name);
  const files = fs.readdirSync(new URL("../db/migrations", import.meta.url)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of files) {
    if (done.includes(name)) continue;
    await transaction(async (q) => {
      // one query can hold only one command. so no ";" inside a command in these files
      const commands = sqlFile(`migrations/${name}`).replace(/--.*$/gm, "").split(";").filter((command) => command.trim());
      for (const command of commands) await q(command);
      await q("INSERT INTO migrations (name) VALUES ($1)", [name]);
    });
  }
}

const run = (sql) => (process.env.DATABASE_URL ? db.query(sql) : db.exec(sql));

// schema.sql + migrations + seed.sql. deletes everything that was there before!
export async function resetDb() {
  await run(sqlFile("schema.sql"));
  await migrate();
  await run(sqlFile("seed.sql"));
}

// first start = empty database -> create the tables and the demo data. later starts add only new tables
// returns true on the first start
export async function initDb() {
  const [row] = await query("SELECT to_regclass('public.ebook_parts') IS NOT NULL AS ready");
  if (row.ready) await migrate();
  else await resetDb();
  return !row.ready;
}

export async function closeDb() {
  await (process.env.DATABASE_URL ? db.end() : db.close());
}
