// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a finger has no "title": a button that is held says its name and what it does, and is not pressed then
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n/index.js';

const HOLD = 420; // ms
const STAY = 1600; // after the finger is up
const EDGE = 16; // px, like the buttons of a book
const MOVED = 10; // px, then it is a scroll

// what the button does, where its name does not say it
export const ABOUT = {
  'Text and page settings': 'Size and kind of the letters, paper, margins, the way pages turn',
  'Bookmark this page': 'The page gets a ribbon and stands in the list of notes',
  Contents: 'Chapters of the book',
  'Contents and notes': 'Chapters, your bookmarks, highlights and thoughts',
  More: 'Reading aloud, translation, search, pen and the rest',
  Menu: 'The library, notes, words and settings',
  'Back to the place before the jump': 'After a link, a search or the list of chapters you come back here',
  Favorite: 'The book stands on the shelf “Favorites”',
  Edit: 'Title, author, cover, series and shelves',
  Delete: 'It can be returned for some time',
  'Find in the book': 'Words and sentences in the whole book',
  'Read aloud': 'A voice reads from this page on',
  'Reading ruler': 'Only a few lines are bright, the others are pale',
  'Draw on the page': 'Pen, marker and rubber. What is drawn stays with the page',
  'Cut out a picture': 'Put a frame around a part of the page and save it as a note',
  'Only the book': 'Hides all buttons. A tap in the middle brings them back',
  'Move the book by itself': 'The text goes on without your hands, the speed can be changed',
  'Translation of the chapter': 'The pages are shown in another language, the book itself is not changed',
  'How much to translate': 'One page, a chapter, up to a page or the whole book',
  'Close translation': 'The text is as before. What is translated stays ready',
  Trash: 'Deleted books, notes, words and texts wait here.',
  Theme: 'Colors of the whole program',
  'To a shelf': 'Put the selected books on one of your shelves',
  'Find covers and descriptions': 'They are looked for on the internet by title and author',
  'Quick jump': 'A book, a page of the program or a setting by its name',
  Review: 'Words and notes that are worth remembering today',
  'Save this search': 'It stands in the menu like a shelf',
};

function hintOf(target) {
  const button = target.closest?.('button, a.btn, a.bottom-tab, .bottom-tab, summary, [role="button"], label[title]');
  if (!button || button.closest('.selection-menu, [data-no-hint]')) return null;
  const clean = (text) => text?.replace(/\s*\([^()]{1,24}\)$/, '').trim() ?? '';
  const title = clean(button.title);
  const label = clean(button.getAttribute('aria-label')) || button.innerText?.trim().split('\n')[0] || title;
  const key = Object.keys(ABOUT).find((one) => [label, title].includes(t(one)));
  const name = button.dataset.hint ?? (key && title === t(key) ? title : label); // "Return" or "Back" alone says nothing
  const about = button.dataset.about ?? (key ? t(ABOUT[key]) : title !== name ? title : '');
  if (!name || (!about && button.innerText?.trim() === name)) return null; // it says all of it already
  return { button, name, about };
}

// over a book it has the colors of the paper, not of the program
function colorsOf(button) {
  const style = getComputedStyle(button);
  return Object.fromEntries(['--solid', '--text', '--muted', '--line'].map((one) => [one, style.getPropertyValue(one)]));
}

export default function Hints() {
  const [hint, setHint] = useState(null); // { name, about, x, y, under }
  const box = useRef(null);
  useEffect(() => {
    let timer;
    let away;
    let from = null;
    let shown = false;
    const stop = () => { clearTimeout(timer); from = null; };
    const down = (e) => {
      stop();
      shown = false;
      clearTimeout(away);
      setHint(null);
      if (e.pointerType === 'mouse' || !e.isPrimary) return;
      const found = hintOf(e.target);
      if (!found) return;
      from = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => {
        const { left, width, top, bottom } = found.button.getBoundingClientRect();
        shown = true;
        setHint({ name: found.name, about: found.about, x: left + width / 2, y: top < 110 ? bottom + 10 : top - 10, under: top < 110, colors: colorsOf(found.button) });
      }, HOLD);
    };
    const move = (e) => {
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > MOVED) stop();
    };
    const up = () => {
      stop();
      if (shown) away = setTimeout(() => setHint(null), STAY);
    };
    // the button was only asked about
    const click = (e) => {
      if (!shown) return;
      shown = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const menu = (e) => shown && e.preventDefault();
    const events = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, click, contextmenu: menu };
    Object.entries(events).forEach(([name, on]) => window.addEventListener(name, on, true));
    return () => {
      stop();
      clearTimeout(away);
      Object.entries(events).forEach(([name, on]) => window.removeEventListener(name, on, true));
    };
  }, []);
  // never over the edge of the screen, and at its place from the first picture on
  useLayoutEffect(() => {
    if (!hint) return;
    const { offsetWidth: width } = box.current;
    const x = Math.max(EDGE, Math.min(hint.x - width / 2, window.innerWidth - width - EDGE));
    box.current.style.left = `${x}px`;
    box.current.style.setProperty('--at', `${hint.x - x}px`);
  }, [hint]);
  if (!hint) return null;
  return (
    <div ref={box} className={`hint${hint.under ? ' hint-below' : ''}`} role="tooltip" style={{ ...hint.colors, top: hint.y }}>
      <strong>{hint.name}</strong>
      {hint.about && <span>{hint.about}</span>}
    </div>
  );
}
