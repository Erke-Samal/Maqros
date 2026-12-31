// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { query } from "../db.js";

// LEFT JOIN: a thought can live without a book
const SELECT_NOTE = `
  SELECT n.id, n.user_id AS "userId", n.kind, n.ebook_id AS "ebookId", e.title AS "bookTitle", e.author AS "bookAuthor",
         n.position, n.chapter, n.quote, n.text, n.color, n.created_at AS "createdAt"
  FROM notes n LEFT JOIN ebooks e ON e.id = n.ebook_id`;

export function findAll(userId, ebookId) {
  return query(
    `${SELECT_NOTE} WHERE n.user_id = $1 AND ($2::int IS NULL OR n.ebook_id = $2) ORDER BY n.id DESC`,
    [userId, ebookId],
  );
}

export async function findById(id) {
  const [note] = await query(`${SELECT_NOTE} WHERE n.id = $1`, [id]);
  return note;
}

export async function create(userId, note) {
  const [row] = await query(
    `INSERT INTO notes (user_id, ebook_id, kind, position, chapter, quote, text, color)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [userId, note.ebookId, note.kind, note.position, note.chapter, note.quote, note.text, note.color],
  );
  return findById(row.id);
}

export async function update(id, { text, color }) {
  await query("UPDATE notes SET text = $1, color = $2 WHERE id = $3", [text, color, id]);
  return findById(id);
}

export function remove(id) {
  return query("DELETE FROM notes WHERE id = $1", [id]);
}
