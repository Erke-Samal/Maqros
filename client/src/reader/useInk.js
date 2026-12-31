// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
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

  function show({ added = [], gone = [] }) {
    const ids = new Set(gone.map(({ id }) => id));
    setStrokes((prev) => [...prev.filter(({ id }) => !ids.has(id)), ...added]);
    setCan(history.current.can());
  }

  function keep({ added = [], gone = [] }) {
    if (added.length || gone.length) save(() => Promise.all([...added.map((one) => addStroke(ebookId, one)), ...gone.map(({ id }) => deleteStroke(id))]));
  }

  const change = (action) => { show(action); keep(action); };
  const withIds = (list) => list.map((stroke) => ({ ...stroke, id: crypto.randomUUID() }));

  const did = (action) => { history.current.did(action); change(action); };
  const step = (action) => action && change(action);

  return {
    strokes,
    load,
    can,
    // other lines in the place of these ones. gives them back with their new ids
    change: (gone, instead = []) => {
      const added = withIds(instead);
      if (gone.length || added.length) did({ added, gone });
      return added;
    },
    // the same, but it is saved only when the rubber is lifted. together = this belongs to the same move of it
    rub: (gone, left, together) => {
      const action = { added: withIds(left), gone };
      if (together) history.current.more(action);
      else history.current.did(action);
      show(action);
      return action.added;
    },
    lift: () => keep(history.current.last()),
    undo: () => step(history.current.undo()),
    redo: () => step(history.current.redo()),
  };
}
