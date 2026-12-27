// marks in books made of pictures (pdf, djvu). foliate-js draws highlights only in epub-like books,
// so here the text layer of a page is searched for the quote and painted with the CSS Highlight API
import { t } from '../i18n/index.js';
import { COLORS, SEARCH_COLOR } from './colors.js';

const MARKS_CSS = `${Object.entries(COLORS).map(([name, color]) => `::highlight(note-${name}) { background: ${color}66; }`).join('\n')}
::highlight(search) { background: ${SEARCH_COLOR}80; }`;

// all text of the page without spaces: the quote and the page break lines in different places
function readText(doc) {
  const layer = doc.querySelector('.textLayer');
  const places = []; // places[i] = where the letter number i lives
  let text = '';
  if (!layer) return { text, places };
  const walker = doc.createTreeWalker(layer, 4 /* text nodes */);
  while (walker.nextNode()) {
    const { data } = walker.currentNode;
    for (let i = 0; i < data.length; i++) {
      if (/\s/.test(data[i])) continue;
      const letter = data[i].toLowerCase();
      text += letter.length === 1 ? letter : data[i]; // İ becomes two letters and would shift the rest
      places.push([walker.currentNode, i]);
    }
  }
  return { text, places };
}

function findRanges(doc, { text, places }, quote) {
  const word = quote.replace(/\s+/g, '').toLowerCase();
  const ranges = [];
  if (!word) return ranges;
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) {
    const range = doc.createRange();
    const [lastNode, lastOffset] = places[at + word.length - 1];
    range.setStart(...places[at]);
    range.setEnd(lastNode, lastOffset + 1);
    ranges.push(range);
  }
  return ranges;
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
  const page = readText(doc);
  const marks = notes.flatMap((note) => findRanges(doc, page, note.quote).slice(0, 1).map((range) => ({ note, range })));
  for (const color of Object.keys(COLORS)) {
    const ranges = marks.filter((mark) => mark.note.color === color).map((mark) => mark.range);
    win.CSS.highlights.set(`note-${color}`, new win.Highlight(...ranges));
  }
  win.CSS.highlights.set('search', new win.Highlight(...words.flatMap((word) => findRanges(doc, page, word))));
  return marks;
}

export function hitMark(marks, x, y) {
  const inside = (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  return marks.find(({ range }) => [...range.getClientRects()].some(inside))?.note;
}

// search page by page. the result looks like the one from foliate-js: { pre, match, post }
export async function* searchPages(book, query) {
  const word = query.replace(/\s+/g, ' ').toLowerCase();
  const total = book.sections.length;
  for (let index = 0; index < total; index++) {
    const text = ((await book.getPageText(index)) ?? '').replace(/\s+/g, ' ');
    const lower = text.toLowerCase();
    const items = [];
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) {
      const end = at + word.length;
      items.push({ target: index, excerpt: { pre: text.slice(Math.max(0, at - 45), at), match: text.slice(at, end), post: text.slice(end, end + 45) } });
    }
    yield { progress: (index + 1) / total, label: t('Page {page}', { page: index + 1 }), items };
  }
}
