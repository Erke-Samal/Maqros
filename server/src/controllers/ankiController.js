// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { HttpError } from "../HttpError.js";
import { makeDeck } from "../ankiDeck.js";
import * as ebooks from "../models/ebooks.js";
import * as notes from "../models/notes.js";
import { findMine } from "./findMine.js";

// GET /api/notes/anki            cards from all my quotes, a deck for every book
// GET /api/notes/anki?ebookId=3  only from one book
export async function download(req, res) {
  const book = req.query.ebookId === undefined ? null : await findMine(ebooks.findById, req.query.ebookId, req.user, "book");
  const all = await notes.findAll(req.user.id, book?.id ?? null);
  const quotes = all.filter((note) => note.kind === "highlight").reverse(); // oldest first, like in the book
  if (!quotes.length) throw new HttpError(404, "no highlighted quotes yet, select some text in a book first");
  res.type("application/octet-stream").set("Cache-Control", "no-store").send(makeDeck(quotes));
}
