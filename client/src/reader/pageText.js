// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// marks in books made of pictures (pdf, djvu). foliate-js draws highlights only in epub-like books,
// so here the text layer of a page is searched for the quote and painted with the CSS Highlight API
import { t } from '../i18n/index.js';
import { COLORS, kindOf, SEARCH_COLOR } from './colors.js';

// a comment has a line under it, a card a dashed one. the same signs as in public/foliate.js
// the letters of a page can be huge and scaled down, so a line is measured in letters, not in pixels
const LINES = { comment: 'underline solid', card: 'underline dashed', line: 'underline solid', wave: 'underline wavy', strike: 'line-through solid' };
const MARKS_CSS = `${Object.entries(COLORS).map(([name, color]) => `::highlight(note-${name}) { background: ${color}66; }
${Object.entries(LINES).map(([kind, line]) => `::highlight(${kind}-${name}) { text-decoration: ${line} ${color} 0.1em; }`).join('\n')}`).join('\n')}
::highlight(search) { background: ${SEARCH_COLOR}80; }`;

const noSpaces = (text) => text.toLowerCase().replace(/\s+/g, '');

// all text of the page without spaces: the quote and the page break lines in different places
function readText(doc, clean) {
  const layer = doc.querySelector('.textLayer');
  const places = []; // places[i] = where the letter number i lives
  let text = '';
  if (!layer) return { text, places };
  const walker = doc.createTreeWalker(layer, 4 /* text nodes */);
  while (walker.nextNode()) {
    const { data } = walker.currentNode;
    for (let i = 0; i < data.length; i++) {
      for (const letter of clean(data[i])) { // "ﬁ" becomes two letters
        text += letter;
        places.push([walker.currentNode, i]);
      }
    }
  }
  return { text, places };
}

function rangeOf(doc, places, [from, to]) {
  const range = doc.createRange();
  const [lastNode, lastOffset] = places[to - 1];
  range.setStart(...places[from]);
  range.setEnd(lastNode, lastOffset + 1);
  return range;
}

function findRanges(doc, { text, places }, quote) {
  const word = noSpaces(quote);
  const ranges = [];
  if (!word) return ranges;
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) ranges.push(rangeOf(doc, places, [at, at + word.length]));
  return ranges;
}

// a place in a pdf: { page, at }. at = letters before it on the page, only notes from the flowing text have it
export function pdfPlace(position) {
  const [, step, at] = position?.match(/^epubcfi\(\/6\/(\d+)(?:!\/4:(\d+))?/) ?? [];
  return step ? { page: step / 2 - 1, at: Number(at ?? 0) } : null;
}

// WebKit asks every piece of text about every highlight, the empty ones too: 60 of them made a djvu page 20 times slower
function setHighlight({ CSS, Highlight }, name, ranges) {
  CSS.highlights.delete(name); // a new one goes to the end, so the search stays above the notes
  if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
}

// notes = highlights on this page, words = what the search looks for
// returns [{ note, range }], so a click can find its note
export function paintPage(doc, notes, words) {
  const win = doc.defaultView;
  if (!win?.Highlight) return []; // an old browser: no marks, everything else works
  if (!doc.getElementById('marks')) {
    const style = doc.createElement('style');
    style.id = 'marks';
    style.textContent = MARKS_CSS;
    doc.documentElement.append(style);
  }
  const { findQuote, letters } = window.foliate;
  const page = notes.length ? readText(doc, letters) : null;
  let pageText;
  const exact = () => (pageText ??= readText(doc, noSpaces));
  const marks = notes.flatMap((note) => {
    const found = findQuote(page.text, note.quote, pdfPlace(note.position)?.at);
    if (found) return [{ note, range: rangeOf(doc, page.places, found) }];
    return findRanges(doc, exact(), note.quote).slice(0, 1).map((range) => ({ note, range })); // a quote of only signs: "+"
  });
  for (const color of Object.keys(COLORS)) {
    const mine = marks.filter((mark) => (mark.note.color in COLORS ? mark.note.color : 'yellow') === color);
    const put = (name, some) => setHighlight(win, `${name}-${color}`, some.map((mark) => mark.range));
    put('note', mine.filter((mark) => !mark.note.style));
    for (const kind of Object.keys(LINES)) put(kind, mine.filter(({ note }) => (note.style || kindOf(note)) === kind));
  }
  setHighlight(win, 'search', words.flatMap((word) => findRanges(doc, exact(), word)));
  return marks;
}

export function hitMark(marks, x, y) {
  const inside = (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  return marks.find(({ range }) => [...range.getClientRects()].some(inside));
}

// search page by page. the result looks like the one from foliate-js: { pre, match, post }
export async function* searchPages(book, query, paper) {
  const word = query.replace(/\s+/g, ' ').toLowerCase();
  const total = book.pageCount ?? book.sections.length;
  for (let index = 0; index < total; index++) {
    const text = ((await book.getPageText(index)) ?? '').replace(/\s+/g, ' ');
    const lower = text.toLowerCase();
    const items = [];
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) {
      const end = at + word.length;
      items.push({ target: book.quoteHref ? `epubcfi(/6/${(index + 1) * 2}!/4:${window.foliate.letters(text.slice(0, at)).length})` : index, excerpt: { pre: text.slice(Math.max(0, at - 45), at), match: text.slice(at, end), post: text.slice(end, end + 45) } });
    }
    yield { progress: (index + 1) / total, label: t('Page {page}', { page: paper?.labelOf(index) || index + 1 }), items };
  }
}
