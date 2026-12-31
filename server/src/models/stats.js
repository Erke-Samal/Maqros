// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { query } from "../db.js";

// one row = one book on one day. the first call of the day makes the row, the next ones add to it
export function addTime(userId, ebookId, day, seconds) {
  return query(
    `INSERT INTO reading_days (user_id, ebook_id, day, seconds) VALUES ($1, $2, $3::date, $4)
     ON CONFLICT (user_id, ebook_id, day) DO UPDATE SET seconds = reading_days.seconds + EXCLUDED.seconds`,
    [userId, ebookId, day, seconds],
  );
}

// generate_series makes all 14 days, LEFT JOIN keeps the days without reading
export function lastDays(userId, today) {
  return query(
    `SELECT to_char(d.day, 'YYYY-MM-DD') AS day, COALESCE(SUM(r.seconds), 0)::int AS seconds
     FROM generate_series($2::date - 13, $2::date, interval '1 day') AS d(day)
     LEFT JOIN reading_days r ON r.day = d.day::date AND r.user_id = $1
     GROUP BY d.day ORDER BY d.day`,
    [userId, today],
  );
}

// newest day + 1, the day before it + 2 ... gives the same date while there are no gaps.
// a streak is alive if I read today or yesterday
export async function streak(userId, today) {
  const [row] = await query(
    `WITH days AS (
       SELECT DISTINCT day FROM reading_days WHERE user_id = $1 AND day <= $2::date
     ), numbered AS (
       SELECT day + ROW_NUMBER() OVER (ORDER BY day DESC)::int AS same FROM days
     )
     SELECT COUNT(*)::int AS streak FROM numbered
     WHERE same = (SELECT MAX(day) + 1 FROM days) AND (SELECT MAX(day) FROM days) >= $2::date - 1`,
    [userId, today],
  );
  return row.streak;
}

export function timePerBook(userId) {
  return query(
    `SELECT e.id, e.title, e.author, e.progress, SUM(r.seconds)::int AS seconds
     FROM reading_days r JOIN ebooks e ON e.id = r.ebook_id
     WHERE r.user_id = $1
     GROUP BY e.id ORDER BY seconds DESC, e.id`,
    [userId],
  );
}

// the same rule as the "Finished" shelf
export async function countFinished(userId) {
  const [row] = await query("SELECT COUNT(*)::int AS finished FROM ebooks WHERE user_id = $1 AND progress >= 0.99::real", [userId]);
  return row.finished;
}
