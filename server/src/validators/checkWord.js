// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
const LANG = /^[a-z]{2,3}$/;
export const isLang = (value) => typeof value === "string" && LANG.test(value);

const LIMITS = { word: 100, translation: 500, sentence: 1000, position: 2000 };

// POST: everything, PATCH: only the translation can change
export function checkWord(body) {
  const errors = {};
  const word = { ebookId: body.ebookId ?? null, lang: body.lang || "" };
  for (const [key, max] of Object.entries(LIMITS)) {
    word[key] = String(body[key] ?? "").replace(/\s+/g, " ").trim() || null;
    if (word[key]?.length > max) errors[key] = `too long (max ${max})`;
  }
  if (!word.word) errors.word = "word required";
  if (word.lang && !isLang(word.lang)) errors.lang = "language as two letters, like en";
  return { errors, word };
}
