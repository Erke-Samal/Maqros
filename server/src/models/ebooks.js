// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { query, transaction } from "../db.js";

const MB = 1024 * 1024;
export const MAX_FILE_BYTES = 150 * MB; // textbooks with pictures are big
// per user. a free Neon database is only 0.5 GB, so there I set LIBRARY_MB lower
export const LIBRARY_MB = Number(process.env.LIBRARY_MB) || 1000;
export const MAX_LIBRARY_BYTES = LIBRARY_MB * MB;
const PART_BYTES = 4 * MB;

const SELECT_EBOOK = `
  SELECT e.id, e.user_id AS "userId", e.title, e.author, e.format, e.size_bytes AS "sizeBytes",
         e.position, e.progress, e.favorite, e.finished_at IS NOT NULL AS finished, e.created_at AS "createdAt",
         e.cover IS NOT NULL AS "hasCover"
  FROM ebooks e`;

// last opened first
export function findAll(userId) {
  return query(`${SELECT_EBOOK} WHERE e.user_id = $1 ORDER BY e.opened_at DESC, e.id DESC`, [userId]);
}

export async function findById(id) {
  const [ebook] = await query(`${SELECT_EBOOK} WHERE e.id = $1`, [id]);
  return ebook;
}

export async function usedBytes(userId) {
  const [row] = await query("SELECT COALESCE(SUM(size_bytes), 0)::float8 AS used FROM ebooks WHERE user_id = $1", [userId]);
  return row.used;
}

// two tables, so a transaction: no book without a file
export function create(userId, { title, author, format, data }) {
  return transaction(async (q) => {
    const [row] = await q(
      "INSERT INTO ebooks (user_id, title, author, format, size_bytes) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [userId, title, author, format, data.length],
    );
    for (let part = 0; part * PART_BYTES < data.length; part++) {
      // base64 on the way: PGlite is about 10 times slower with raw bytes. in the table it is still BYTEA
      const piece = data.subarray(part * PART_BYTES, (part + 1) * PART_BYTES).toString("base64");
      await q("INSERT INTO ebook_parts (ebook_id, part, data) VALUES ($1, $2, decode($3, 'base64'))", [row.id, part, piece]);
    }
    return row.id;
  });
}

export function saveProgress(id, position, progress) {
  return query("UPDATE ebooks SET position = $1, progress = $2, opened_at = NOW() WHERE id = $3", [position, progress, id]);
}

export function saveDetails(id, title, author) {
  return query("UPDATE ebooks SET title = $1, author = $2 WHERE id = $3", [title, author, id]);
}

export function saveFavorite(id, favorite) {
  return query("UPDATE ebooks SET favorite = $1 WHERE id = $2", [favorite, id]);
}

// the first day stays
export function saveFinished(id, finished) {
  return query("UPDATE ebooks SET finished_at = CASE WHEN $1 THEN COALESCE(finished_at, NOW()) END WHERE id = $2", [finished, id]);
}

export function remove(id) {
  return query("DELETE FROM ebooks WHERE id = $1", [id]);
}

// gives the bytes from..to (both included) part by part: `for await (const piece of readFile(id, 0, 99))`
// only the parts with these bytes are read, and only the needed piece of them
export async function* readFile(id, from, to) {
  for (let part = Math.floor(from / PART_BYTES); part * PART_BYTES <= to; part++) {
    const start = Math.max(from - part * PART_BYTES, 0);
    const end = Math.min(to - part * PART_BYTES + 1, PART_BYTES);
    const [row] = await query(
      // substring counts from 1
      "SELECT encode(substring(data FROM $3::int FOR $4::int), 'base64') AS data FROM ebook_parts WHERE ebook_id = $1 AND part = $2",
      [id, part, start + 1, end - start],
    );
    if (!row) return;
    yield Buffer.from(row.data, "base64");
  }
}

export async function readCover(id) {
  const [row] = await query("SELECT cover FROM ebooks WHERE id = $1", [id]);
  return row.cover;
}

export function saveCover(id, cover) {
  return query("UPDATE ebooks SET cover = $1 WHERE id = $2", [cover, id]);
}
