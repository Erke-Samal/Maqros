// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a list whose rows go to their new places when something is deleted, added or sorted. only what is on the screen moves
import { Component, createRef } from 'react';
import { isStill } from '../utils/moves.js';

const TIME = { duration: 260, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', id: 'glide' };

// the rows on the screen with their places. they go from top to bottom, so nothing is read far below
function placesOf(list) {
  const places = new Map();
  for (const row of list.children) {
    const box = row.getBoundingClientRect();
    if (box.top > 2 * window.innerHeight) break;
    if (box.width && box.bottom > 0 && box.top < window.innerHeight) places.set(row, box);
  }
  return places;
}

function glide(list, before) {
  if (!list.isConnected) return;
  const after = placesOf(list);
  // quite another list is shown at once
  if (![...after.keys()].some((row) => before.has(row))) return;
  for (const [row, box] of after) {
    const old = before.get(row);
    if (!old) row.animate([{ opacity: 0 }, { opacity: 1 }], { ...TIME, easing: 'ease-out' });
    else if (Math.abs(old.left - box.left) + Math.abs(old.top - box.top) > 1) row.animate([{ translate: `${old.left - box.left}px ${old.top - box.top}px` }, { translate: '0 0' }], TIME);
  }
}

// order = the ids in a row, a list with the same order stays still. box = a ref to the element
export default class Glide extends Component {
  list = createRef();

  getSnapshotBeforeUpdate(prev) {
    return prev.order === this.props.order || isStill() ? null : placesOf(this.list.current);
  }

  componentDidUpdate(_, __, before) {
    // after the other effects of this change, NoteGrid counts its rows there. it is still before the picture
    if (before?.size) queueMicrotask(() => this.list.current && glide(this.list.current, before));
  }

  render() {
    const { order, box, ...rest } = this.props;
    return <ul {...rest} ref={box ? (node) => { this.list.current = node; box.current = node; } : this.list} />;
  }
}

export const orderOf = (rows) => rows.map((row) => row.id).join(' ');
