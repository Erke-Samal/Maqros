// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Children, useLayoutEffect, useRef } from 'react';
import Glide from './Glide.jsx';
import { cardRows } from '../utils/cardRows.js';

const GAP = 14; // px between the cards, the same as in .notes-wide

// cards in columns. a short card leaves no hole: the next one goes up to it.
// the order stays the same for the eye and for the Tab key
export default function NoteGrid({ children }) {
  const list = useRef(null);

  useLayoutEffect(() => {
    const cards = [...list.current.children];
    const fit = (changed) => {
      const heights = changed.map((card) => card.offsetHeight); // first read all, then write
      changed.forEach((card, i) => { card.style.gridRowEnd = `span ${cardRows(heights[i], GAP)}`; });
    };
    fit(cards);
    // a card grows: an open form, the whole quote, a picture that came later
    const watch = new ResizeObserver((entries) => fit(entries.map(({ target }) => target)));
    cards.forEach((card) => watch.observe(card));
    return () => watch.disconnect();
  }, [children]);

  return <Glide className="notes notes-wide" box={list} order={Children.map(children, (card) => card?.key)?.join(' ')}>{children}</Glide>;
}
