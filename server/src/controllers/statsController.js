// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { HttpError } from "../HttpError.js";
import * as ebooks from "../models/ebooks.js";
import * as stats from "../models/stats.js";
import { findMine } from "./findMine.js";

const DAY = 24 * 60 * 60 * 1000;

// the reader's own date, "2026-12-26". the server can be in another time zone, so one day of difference is fine
function checkDay(value) {
  const time = /^\d{4}-\d\d-\d\d$/.test(value) ? Date.parse(value) : NaN;
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  return Math.abs(time - today) <= DAY; // NaN gives false
}

// POST { ebookId, seconds, day }: the reader page sends it about every 30 seconds
export async function addTime(req, res) {
  const { ebookId, seconds, day } = req.body ?? {};
  const errors = {};
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 120) errors.seconds = "a whole number from 1 to 120";
  if (!checkDay(day)) errors.day = "today as YYYY-MM-DD";
  if (Object.keys(errors).length) throw new HttpError(400, "validation failed", errors);
  const book = await findMine(ebooks.findById, ebookId, req.user, "book");
  await stats.addTime(req.user.id, book.id, day, seconds);
  res.status(204).end();
}

// GET /api/stats?today=2026-12-26
export async function show(req, res) {
  const { today } = req.query;
  if (!checkDay(today)) throw new HttpError(400, "validation failed", { today: "today as YYYY-MM-DD" });
  const { id } = req.user;
  const [days, streak, books, finished] = await Promise.all([
    stats.lastDays(id, today),
    stats.streak(id, today),
    stats.timePerBook(id),
    stats.countFinished(id),
  ]);
  res.json({ todaySeconds: days.at(-1).seconds, streak, finished, days, books });
}
