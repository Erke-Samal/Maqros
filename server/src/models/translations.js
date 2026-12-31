// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { createHash } from "node:crypto";
import { query } from "../db.js";

const idOf = (text, from, to) => createHash("sha256").update(`${from}|${to}|${text}`).digest("hex");

export async function find(text, from, to) {
  const [row] = await query("SELECT text, lang FROM translations WHERE id = $1", [idOf(text, from, to)]);
  return row;
}

export function save(text, from, to, result) {
  return query("INSERT INTO translations (id, text, lang) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [idOf(text, from, to), result.text, result.lang]);
}
