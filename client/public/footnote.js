// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a click on "[3]" shows the note next to it, without leaving the page
const LONGEST = 3000; // letters. a longer one is a chapter, not a note
const BLOCKS = 'p, div, li, dd, dt, td, tr, aside, section, blockquote, h1, h2, h3, h4, h5, h6';
const EPUB = 'http://www.idpf.org/2007/ops';

// 12, [12], (iv), *, **, †, a). not "Chapter 2" and not a year
const MARK = /^[[({]?\s*(\d{1,3}|[*∗†‡§¶]{1,4}|[ivxlc]{1,6}|\p{L})\s*[\])}.]*$/iu;
export const isMark = (text) => MARK.test(text.trim());
const isWrapped = (text) => /^[[({*∗†‡§¶]/.test(text.trim());

// the note begins with its own number, it is already in the title of the small window
export function withoutMark(text, mark) {
  const own = mark.replace(/[\s[\](){}.]/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const alone = /\p{L}/u.test(own) ? '\\n' : '\\s'; // "a" can also be the first word
  return own ? text.replace(new RegExp(`^\\s*[[({]?${own}(?:[\\])}.:]+\\s*|${alone}+|$)`, 'iu'), '').trim() : text.trim();
}

const kinds = (el) => `${el.getAttributeNS(EPUB, 'type') ?? el.getAttribute('epub:type') ?? ''} ${el.getAttribute('role') ?? ''}`;

function isRaised(a) {
  if (a.closest('sup') || a.querySelector('sup')) return true;
  const { defaultView } = a.ownerDocument;
  return [a, a.parentElement, a.firstElementChild].some((el) => el && /super|top/.test(defaultView.getComputedStyle(el).verticalAlign));
}

// books rarely say what is a note, then it must look like one: a small raised mark after some words.
// numbers in an index and in the contents are not raised, and a way back from the note has no words before it
export function isNoteLink(a) {
  if (/backlink/.test(kinds(a))) return false;
  if (/noteref/.test(kinds(a))) return true;
  const text = a.textContent;
  if (!isMark(text) || !(isWrapped(text) || isRaised(a))) return false;
  const before = a.ownerDocument.createRange();
  before.setStart(a.closest(BLOCKS) ?? a.ownerDocument.body, 0);
  before.setEndBefore(a);
  return /\p{L}/u.test(before.toString());
}

function textOf(root) {
  let text = '';
  const walk = (node) => {
    if (node.nodeType === 3 || node.nodeType === 4) text += node.data.replace(/\s+/g, ' ');
    if (node.nodeType !== 1 || /^(script|style)$/i.test(node.localName)) return;
    if (node.localName === 'a' && (/backlink/.test(kinds(node)) || /^[\s↩↑←⏎^\uFE0E\uFE0F]+$/.test(node.textContent))) return; // the way back
    const isBlock = node.matches(BLOCKS) || node.localName === 'br';
    if (isBlock) text += '\n';
    node.childNodes.forEach(walk);
    if (isBlock) text += '\n';
  };
  walk(root);
  return text.split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
}

// the id of a note can be on the whole note, on its number or on an empty tag before it
function noteText(target, mark) {
  let el = target.closest(BLOCKS);
  for (let i = 0; el && i < 6; i++) {
    if (/^(body|html)$/i.test(el.localName)) return null;
    if (el.localName === 'td') el = el.closest('tr') ?? el;
    if (el.textContent.length > LONGEST * 2) return null;
    const text = withoutMark(textOf(el), mark);
    if (/[\p{L}\p{N}]/u.test(text)) {
      // a picture or a formula can't be shown as text, the reader goes to the note
      return text.length > LONGEST || el.querySelector('img, svg, math, table') ? null : text;
    }
    el = el.nextElementSibling ?? el.parentElement;
  }
  return null;
}

// null = there is no short text at the other end of the link
export async function readNote(book, href, mark) {
  const place = await book.resolveHref(href);
  const doc = await book.sections[place?.index]?.createDocument?.();
  const found = doc && place.anchor?.(doc);
  const target = found?.startContainer ?? found; // a range or an element
  const element = target?.nodeType === 1 ? target : target?.parentElement;
  return element ? noteText(element, mark) : null;
}
