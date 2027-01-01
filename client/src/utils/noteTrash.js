// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a deleted note leaves the screen at once and is really deleted a little later, until then it can come back
const hidden = new Set(); // ids that no page shows, also when the list is loaded again
const waiting = new Map(); // id -> { remove, onError }
const listeners = new Set();

const changed = () => listeners.forEach((listener) => listener());

export const withoutTrash = (notes) => notes.filter((note) => !hidden.has(note.id));

export function trashNote(id, remove, onError) {
  hidden.add(id);
  waiting.set(id, { remove, onError });
}

export function restoreNote(id) {
  if (!waiting.delete(id)) return; // too late
  hidden.delete(id);
  changed();
}

export async function finishTrash(id) {
  const note = waiting.get(id);
  if (!note) return;
  waiting.delete(id);
  try {
    await note.remove();
  } catch (err) {
    hidden.delete(id); // it is still there
    changed();
    note.onError(err);
  }
}

export const finishAllTrash = () => Promise.all([...waiting.keys()].map(finishTrash));

// out of the trash, where the core keeps it
export function cameBack(id) {
  hidden.delete(id);
  changed();
}

// the listener loads the notes again: one of them came back
export function onRestored(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
