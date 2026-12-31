// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { HttpError } from "../HttpError.js";
import { makeWordDeck } from "../ankiDeck.js";
import * as ebooks from "../models/ebooks.js";
import * as words from "../models/words.js";
import { findMine } from "./findMine.js";
import { checkWord } from "../validators/checkWord.js";

const myWord = (req) => findMine(words.findById, req.params.id, req.user, "word");
const myBook = (id, user) => findMine(ebooks.findById, id, user, "book");

// GET /api/words            all my words
// GET /api/words?ebookId=3  only from one book
async function findWords(req) {
  const book = req.query.ebookId === undefined ? null : await myBook(req.query.ebookId, req.user);
  return words.findAll(req.user.id, book?.id ?? null);
}

export async function list(req, res) {
  res.json(await findWords(req));
}

export async function create(req, res) {
  const { errors, word } = checkWord(req.body ?? {});
  if (Object.keys(errors).length) throw new HttpError(400, "validation failed", errors);
  if (word.ebookId !== null) word.ebookId = (await myBook(word.ebookId, req.user)).id;
  const saved = await words.create(req.user.id, word);
  if (!saved) throw new HttpError(409, "this word is already in your list");
  res.status(201).json(saved);
}

export async function update(req, res) {
  const old = await myWord(req);
  if (req.body?.translation === undefined) throw new HttpError(400, "validation failed", { translation: "translation required" });
  const { errors, word } = checkWord({ ...old, translation: req.body.translation });
  if (errors.translation) throw new HttpError(400, "validation failed", errors);
  res.json(await words.saveTranslation(old.id, word.translation));
}

export async function remove(req, res) {
  const { id } = await myWord(req);
  await words.remove(id);
  res.status(204).end();
}

export async function anki(req, res) {
  const found = await findWords(req);
  if (!found.length) throw new HttpError(404, "no saved words yet");
  res.type("application/octet-stream").set("Cache-Control", "no-store").send(makeWordDeck(found.reverse()));
}
