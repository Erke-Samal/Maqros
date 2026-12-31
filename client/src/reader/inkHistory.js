// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// steps of a pen back and forward. an action = { added: [stroke], gone: [stroke] }
// a deleted line can not come back under its old id (the sync remembers it as deleted), so it gets a new one
export function createHistory(newId = () => crypto.randomUUID()) {
  let done = [];
  let undone = [];

  function renew(strokes) {
    const names = new Map(strokes.map((stroke) => [stroke.id, newId()]));
    const rename = (list = []) => list.map((stroke) => (names.has(stroke.id) ? { ...stroke, id: names.get(stroke.id) } : stroke));
    const everywhere = (actions) => actions.map(({ added, gone }) => ({ added: rename(added), gone: rename(gone) }));
    done = everywhere(done);
    undone = everywhere(undone);
    return rename(strokes);
  }

  return {
    can: () => ({ undo: done.length > 0, redo: undone.length > 0 }),
    did({ added = [], gone = [] }) {
      done.push({ added, gone });
      undone = [];
    },
    // one move of the rubber is one step, however many lines it takes. a piece that came and went in it was never there
    more({ added = [], gone = [] }) {
      const last = done.at(-1);
      if (!last) return;
      const has = (list, { id }) => list.some((one) => one.id === id);
      done[done.length - 1] = {
        added: [...last.added.filter((one) => !has(gone, one)), ...added],
        gone: [...last.gone, ...gone.filter((one) => !has(last.added, one))],
      };
    },
    last: () => done.at(-1),
    undo() {
      const action = done.pop();
      if (!action) return null;
      undone.push(action);
      const back = renew(action.gone);
      return { added: back, gone: action.added };
    },
    redo() {
      const action = undone.pop();
      if (!action) return null;
      done.push(action);
      const back = renew(action.added);
      return { added: back, gone: action.gone };
    },
  };
}
