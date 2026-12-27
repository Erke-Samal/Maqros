// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useEffect, useRef, useState } from 'react';
import { addStroke, canDraw, deleteStroke, getInk } from '#api/libraryApi.js';

const NOTHING = [];

// the lines of a pen in this book. they are on the page at once and are saved one after another
export function useInk(ebookId, { onError, onSaved }) {
  const [strokes, setStrokes] = useState(NOTHING);
  const mine = useRef([]); // drawn since the book was opened, for "undo"
  const queue = useRef(Promise.resolve());
  const latest = useRef({});
  latest.current = { onError, onSaved };

  const load = useCallback(() => {
    if (canDraw) queue.current = queue.current.then(() => getInk(ebookId)).then(setStrokes).catch((err) => latest.current.onError(err));
  }, [ebookId]);
  useEffect(() => {
    mine.current = [];
    setStrokes(NOTHING);
    load();
  }, [load]);

  function save(work) {
    queue.current = queue.current.then(work).then(() => latest.current.onSaved()).catch((err) => {
      latest.current.onError(err);
      load(); // the page shows what is really saved
    });
  }

  function add(stroke) {
    const whole = { ...stroke, id: crypto.randomUUID() };
    mine.current.push(whole.id);
    setStrokes((prev) => [...prev, whole]);
    save(() => addStroke(ebookId, whole));
  }

  function erase(ids) {
    const gone = new Set(ids);
    mine.current = mine.current.filter((id) => !gone.has(id));
    setStrokes((prev) => prev.filter(({ id }) => !gone.has(id)));
    save(() => Promise.all(ids.map((id) => deleteStroke(id))));
  }

  const undo = () => mine.current.length && erase([mine.current.at(-1)]);

  return { strokes, add, erase, undo, load };
}
