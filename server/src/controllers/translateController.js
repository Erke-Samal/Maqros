// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { HttpError } from "../HttpError.js";
import * as translations from "../models/translations.js";
import { hasTranslator, translate } from "../translator.js";
import { isLang } from "../validators/checkWord.js";

const MAX_TEXT = 2000;
const PER_MINUTE = 30;

// user id -> times of the last requests. in memory: after a restart it starts again, that's fine for a limit
const recent = new Map();
function checkLimit(userId) {
  const minuteAgo = Date.now() - 60_000;
  const times = (recent.get(userId) ?? []).filter((time) => time > minuteAgo);
  if (times.length >= PER_MINUTE) throw new HttpError(429, "too many translations, wait a minute");
  recent.set(userId, [...times, Date.now()]);
}

// POST { text, from?, to } -> { text, lang }
export async function create(req, res) {
  const { text: raw, from = "", to } = req.body ?? {};
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  const errors = {};
  if (!text) errors.text = "text required";
  if (text.length > MAX_TEXT) errors.text = `too long (max ${MAX_TEXT})`;
  if (!isLang(to)) errors.to = "language as two letters, like ru";
  if (from && !isLang(from)) errors.from = "language as two letters, like en";
  if (Object.keys(errors).length) throw new HttpError(400, "validation failed", errors);
  // 503: nothing is broken in the request, this server just has no translator in .env
  if (!hasTranslator) throw new HttpError(503, "no translator on this server");

  const saved = await translations.find(text, from, to);
  if (saved) return res.json(saved);
  checkLimit(req.user.id);
  const result = await translate(text, from, to);
  await translations.save(text, from, to, result);
  res.json(result);
}
