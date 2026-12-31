// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { query } from "../db.js";

const SELECT_WORD = `
  SELECT w.id, w.user_id AS "userId", w.word, w.lang, w.translation, w.sentence, w.position,
         w.ebook_id AS "ebookId", e.title AS "bookTitle", w.created_at AS "createdAt"
  FROM words w LEFT JOIN ebooks e ON e.id = w.ebook_id`;

export function findAll(userId, ebookId) {
  return query(
    `${SELECT_WORD} WHERE w.user_id = $1 AND ($2::int IS NULL OR w.ebook_id = $2) ORDER BY w.id DESC`,
    [userId, ebookId],
  );
}

export async function findById(id) {
  const [word] = await query(`${SELECT_WORD} WHERE w.id = $1`, [id]);
  return word;
}

// undefined = this word is saved already (unique index words_once)
export async function create(userId, { ebookId, word, lang, translation, sentence, position }) {
  const [row] = await query(
    `INSERT INTO words (user_id, ebook_id, word, lang, translation, sentence, position)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
    [userId, ebookId, word, lang, translation, sentence, position],
  );
  return row && findById(row.id);
}

export async function saveTranslation(id, translation) {
  await query("UPDATE words SET translation = $1 WHERE id = $2", [translation, id]);
  return findById(id);
}

export function remove(id) {
  return query("DELETE FROM words WHERE id = $1", [id]);
}
