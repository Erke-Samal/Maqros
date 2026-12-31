// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the translation of a paragraph stands in its place in the book. the words of the book stay in the page, only hidden:
// every place in the book is counted by them, so notes and bookmarks don't know about the translation

const ORIGINAL = 'data-original';
const TRANSLATION = 'data-translation';
const BLOCKS = 'p, li, blockquote, dd, dt, td, th, h1, h2, h3, h4, h5, h6, figcaption, pre, div, section, article, aside, header, footer, table, ul, ol, dl, hr';
const NOTE_MARK = /^[\s[(]*[\d*†‡]{1,4}[\])\s]*$/; // the same as in src/reader/sentences.js
const { FILTER_ACCEPT, FILTER_REJECT, FILTER_SKIP } = globalThis.NodeFilter ?? {};

const elementOf = (node) => (node?.nodeType === 1 ? node : node?.parentElement);
const has = (doc) => Boolean(doc?.querySelector?.(`[${ORIGINAL}]`));

// for epubcfi.js: the page as it is in the file
const filter = (node) => (node.nodeType !== 1 ? FILTER_ACCEPT
  : node.hasAttribute(TRANSLATION) ? FILTER_REJECT
    : node.hasAttribute(ORIGINAL) ? FILTER_SKIP : FILTER_ACCEPT);
export const cfiFilter = (doc) => (has(doc) ? filter : undefined);

const textsOf = (box) => {
  const walker = box.ownerDocument.createTreeWalker(box, 4 /* text */);
  const nodes = [];
  while (walker.nextNode()) if (walker.currentNode.length) nodes.push(walker.currentNode);
  return nodes;
};

// how far the place is in the text of the box, from 0 to 1
function partOf(box, node, offset) {
  const before = box.ownerDocument.createRange();
  before.setStart(box, 0);
  before.setEnd(node, offset);
  return before.toString().length / (box.textContent.length || 1);
}

function placeAt(box, part) {
  const nodes = textsOf(box);
  let rest = Math.round(part * box.textContent.length);
  for (const node of nodes) {
    if (rest < node.length || node === nodes.at(-1)) return [node, Math.min(rest, node.length)];
    rest -= node.length;
  }
  return [box, 0];
}

// the same place in the other text, for both ends of the range
function moveRange(range, from, twin) {
  const doc = range.startContainer?.ownerDocument;
  if (!has(doc)) return range;
  const move = (node, offset) => {
    const box = elementOf(node)?.closest(`[${from}]`);
    const other = box && twin(box);
    return other ? placeAt(other, partOf(box, node, offset)) : [node, offset];
  };
  const moved = doc.createRange();
  const start = move(range.startContainer, range.startOffset);
  const end = range.collapsed ? start : move(range.endContainer, range.endOffset);
  moved.setStart(...start);
  moved.setEnd(...end);
  return moved;
}

// a place in the translation -> in the words of the book
export const toOriginal = (range) => moveRange(range, TRANSLATION, (box) => box.previousElementSibling);
// a place in the hidden words -> where it is on the screen. anchor = a range, an element or a number
export function toShown(anchor) {
  if (anchor?.startContainer) return moveRange(anchor, ORIGINAL, (box) => box.nextElementSibling);
  return elementOf(anchor)?.closest?.(`[${ORIGINAL}]`)?.nextElementSibling ?? anchor;
}
// the words of the book that stand behind the pressed translation
export const originalText = (node) => elementOf(node)?.closest(`[${TRANSLATION}]`)?.previousElementSibling.textContent.replaceAll('\u00AD', '').replace(/\s+/g, ' ').trim() ?? '';
export const isHidden = (node) => node.nodeType === 1 && node.hasAttribute(ORIGINAL);

const withoutIds = (node) => {
  node.removeAttribute('id');
  node.querySelectorAll('[id]').forEach((one) => one.removeAttribute('id'));
  return node;
};

// paragraph = { block, first, last } of readParagraphs(). gives the texts { first, last } on the screen, or null when it cannot be replaced
export function putTranslation({ block, first, last }, text, lang) {
  const doc = block.ownerDocument;
  const topOf = (node) => {
    let top = node;
    while (top && top.parentNode !== block) top = top.parentNode;
    return top;
  };
  const [from, to] = [topOf(first), topOf(last)];
  if (!from || !to || !text) return null;
  const nodes = [from];
  while (nodes.at(-1) !== to) {
    const next = nodes.at(-1).nextSibling;
    if (!next) return null;
    nodes.push(next);
  }
  if (nodes.some((node) => node.nodeType === 1 && (node.matches(BLOCKS) || node.querySelector(BLOCKS) || node.closest(`[${ORIGINAL}], [${TRANSLATION}]`)))) return null;

  const original = doc.createElement('span');
  original.setAttribute(ORIGINAL, '');
  const shown = doc.createElement('span');
  shown.setAttribute(TRANSLATION, '');
  shown.lang = lang;
  shown.dir = 'auto';

  // the whole paragraph in italics or in a link stays so
  let inside = shown;
  for (let one = nodes; ;) {
    const real = one.filter((node) => node.nodeType === 1 || node.data?.trim());
    if (real.length !== 1 || real[0].nodeType !== 1 || /^(img|svg|br|ruby)$/.test(real[0].localName)) break;
    const copy = real[0].cloneNode(false);
    copy.removeAttribute('id');
    inside.append(copy);
    inside = copy;
    one = [...real[0].childNodes];
  }
  text.split('\n').forEach((line, i) => inside.append(...(i ? [doc.createElement('br')] : []), line));
  for (const node of nodes) {
    if (node.nodeType !== 1) continue;
    const all = [node, ...node.querySelectorAll('*')];
    let begun = false; // a picture before the text stays before it
    for (const one of all) {
      if (!begun && one.compareDocumentPosition(first) & 2 /* before */) begun = true;
      if (/^(img|svg)$/.test(one.localName)) shown[begun || nodes[0] !== node ? 'append' : 'prepend'](withoutIds(one.cloneNode(true)));
      else if (one.matches('sup, a') && NOTE_MARK.test(one.textContent) && one.textContent.trim() && !one.parentElement.closest('sup, a')) inside.append(withoutIds(one.cloneNode(true)));
    }
  }

  if (!doc.getElementById('translated-style')) {
    const style = doc.createElement('style');
    style.id = 'translated-style';
    style.textContent = `[${ORIGINAL}] { display: none !important; }`;
    doc.documentElement.append(style);
  }
  from.before(original);
  original.append(...nodes);
  original.after(shown);
  const texts = textsOf(shown);
  return { first: texts[0], last: texts.at(-1) };
}

// the words of the book are back, as if nothing was here
export function dropTranslations(doc) {
  for (const box of doc.querySelectorAll(`[${TRANSLATION}]`)) box.remove();
  for (const box of doc.querySelectorAll(`[${ORIGINAL}]`)) box.replaceWith(...box.childNodes);
  doc.getElementById('translated-style')?.remove();
}
