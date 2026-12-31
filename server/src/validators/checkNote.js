// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
const KINDS = ["bookmark", "highlight", "thought"];
const COLORS = ["yellow", "green", "blue", "pink"];
const BAD_COLOR = `color must be one of ${COLORS.join(", ")}`;
const MAX_TEXT = 5000;

function checkNoteText(kind, raw) {
  const text = String(raw ?? "").trim() || null;
  if (kind === "thought" && !text) return { error: "write something first" };
  if (text && text.length > MAX_TEXT) return { error: `text too long (max ${MAX_TEXT})` };
  return { text };
}

// PATCH: only the fields that came are changed, the others stay as in the old note
export function checkNoteChange(old, body) {
  const errors = {};
  const { text, color } = { ...old, ...body };
  const checked = checkNoteText(old.kind, text);
  if (checked.error) errors.text = checked.error;
  if (!COLORS.includes(color)) errors.color = BAD_COLOR;
  if (body.text === undefined && body.color === undefined) errors.text = "send text or color";
  return { errors, change: { text: checked.text, color } };
}

// same rules as the CHECKs in schema.sql, but with messages for people
export function checkNote(body) {
  const errors = {};
  const str = (key) => String(body[key] ?? "").trim() || null;
  const note = {
    kind: body.kind,
    ebookId: body.ebookId ?? null,
    position: str("position"),
    chapter: str("chapter")?.slice(0, 300) ?? null,
    quote: str("quote"),
    color: body.color ?? "yellow",
  };

  if (!KINDS.includes(note.kind)) errors.kind = "kind must be bookmark, highlight or thought";
  if (note.ebookId !== null && (!Number.isInteger(note.ebookId) || note.ebookId < 1 || note.ebookId > 2147483647)) {
    errors.ebookId = "ebookId must be a number";
  }
  if (note.kind !== "thought" && (!note.ebookId || !note.position)) errors.position = "ebookId and position required";
  if (note.position?.length > 2000) errors.position = "position too long";
  if (note.kind === "highlight" && !note.quote) errors.quote = "quote required";
  if (note.quote?.length > MAX_TEXT) errors.quote = `quote too long (max ${MAX_TEXT})`;

  if (!COLORS.includes(note.color)) errors.color = BAD_COLOR;

  const { error, text } = checkNoteText(note.kind, body.text);
  if (error) errors.text = error;
  note.text = text;
  return { errors, note };
}
