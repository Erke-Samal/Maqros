// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { HttpError } from "../HttpError.js";
import * as notes from "../models/notes.js";
import * as ebooks from "../models/ebooks.js";
import { findMine } from "./findMine.js";
import { parseId } from "../validators/parseId.js";
import { checkNote, checkNoteChange } from "../validators/checkNote.js";

const myNote = (req) => findMine(notes.findById, req.params.id, req.user, "note");

// GET /api/notes            all my notes
// GET /api/notes?ebookId=3  only from one book
export async function list(req, res) {
  const ebookId = req.query.ebookId === undefined ? null : parseId(req.query.ebookId);
  res.json(await notes.findAll(req.user.id, ebookId));
}

export async function create(req, res) {
  const { errors, note } = checkNote(req.body ?? {});
  if (Object.keys(errors).length) throw new HttpError(400, "validation failed", errors);
  if (note.ebookId) await findMine(ebooks.findById, note.ebookId, req.user, "book");
  res.status(201).json(await notes.create(req.user.id, note));
}

// PATCH { text } or { color } or both: the quote and the place never change
export async function update(req, res) {
  const note = await myNote(req);
  const { errors, change } = checkNoteChange(note, req.body ?? {});
  if (Object.keys(errors).length) throw new HttpError(400, "validation failed", errors);
  res.json(await notes.update(note.id, change));
}

export async function remove(req, res) {
  const { id } = await myNote(req);
  await notes.remove(id);
  res.status(204).end();
}
