// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useEffect, useRef, useState } from 'react';
import { addStroke, canDraw, deleteStroke, getInk } from '#api/libraryApi.js';
import { createHistory } from './inkHistory.js';

const NOTHING = [];

// the lines of a pen in this book. they are on the page at once and are saved one after another
export function useInk(ebookId, { onError, onSaved }) {
  const [strokes, setStrokes] = useState(NOTHING);
  const history = useRef(null); // what was done since the book was opened
  const [can, setCan] = useState({ undo: false, redo: false });
  const queue = useRef(Promise.resolve());
  const latest = useRef({});
  latest.current = { onError, onSaved };

  const load = useCallback(() => {
    if (canDraw) queue.current = queue.current.then(() => getInk(ebookId)).then(setStrokes).catch((err) => latest.current.onError(err));
  }, [ebookId]);
  useEffect(() => {
    history.current = createHistory();
    setCan(history.current.can());
    setStrokes(NOTHING);
    load();
  }, [load]);

  function save(work) {
    queue.current = queue.current.then(work).then(() => latest.current.onSaved()).catch((err) => {
      latest.current.onError(err);
      load(); // the page shows what is really saved
    });
  }

  function change({ added = [], gone = [] }) {
    const ids = new Set(gone.map(({ id }) => id));
    setStrokes((prev) => [...prev.filter(({ id }) => !ids.has(id)), ...added]);
    save(() => Promise.all([...added.map((one) => addStroke(ebookId, one)), ...gone.map(({ id }) => deleteStroke(id))]));
    setCan(history.current.can());
  }

  const did = (action) => { history.current.did(action); change(action); };
  const step = (action) => action && change(action);

  return {
    strokes,
    load,
    can,
    add: (stroke) => did({ added: [{ ...stroke, id: crypto.randomUUID() }] }),
    // together = this belongs to the same move of the rubber
    erase: (gone, together) => {
      if (!gone.length) return;
      if (together) history.current.more(gone);
      else history.current.did({ gone });
      change({ gone });
    },
    undo: () => step(history.current.undo()),
    redo: () => step(history.current.redo()),
  };
}
