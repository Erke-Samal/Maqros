// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a finger cannot hit a letter: the selected text gets whole words, without spaces at its ends
import { blockOf } from './context.js';

const NO_SPACES = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u; // there a word is only a guess
const isText = (node) => node.nodeType === 3;

export function wholeWords(range) {
  const words = new Intl.Segmenter(undefined, { granularity: 'word' });
  const best = range.cloneRange();
  const { startContainer: a, endContainer: b } = range;
  let from = range.startOffset;
  let to = range.endOffset;
  if (isText(a)) {
    const last = a === b ? to : a.length;
    while (from < last && /\s/.test(a.data[from])) from++;
    const part = from < last && words.segment(a.data).containing(from);
    if (part?.isWordLike && !NO_SPACES.test(part.segment)) from = part.index;
  }
  if (isText(b)) {
    const first = a === b ? from : 0;
    while (to > first && /\s/.test(b.data[to - 1])) to--;
    const part = to > first && words.segment(b.data).containing(to - 1);
    if (part?.isWordLike && !NO_SPACES.test(part.segment)) to = part.index + part.segment.length;
  }
  if (isText(a)) best.setStart(a, from);
  if (isText(b)) best.setEnd(b, to);
  return best.collapsed ? range : best;
}

// the text as it is copied: a new line between two paragraphs
export function textOf(range, selected) {
  const now = selected.getRangeAt(0);
  const more = (node, start, end) => (isText(node) && end > start ? node.data.slice(start, end) : '');
  const before = range.startContainer === now.startContainer ? more(now.startContainer, range.startOffset, now.startOffset) : '';
  const after = range.endContainer === now.endContainer ? more(now.endContainer, now.endOffset, range.endOffset) : '';
  return before + selected.toString() + after;
}

// the sentence around the selected text, then its whole paragraph. null = there is nothing more
export function widerRange(range, doc) {
  const box = blockOf(range.startContainer, doc);
  if (!box) return null;
  const nodes = [];
  let text = '';
  let from = 0;
  let to = 0;
  const walker = doc.createTreeWalker(box, 4 /* text nodes */);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node === range.startContainer) from = text.length + range.startOffset;
    if (node === range.endContainer) to = text.length + range.endOffset;
    nodes.push({ node, at: text.length });
    text += node.data;
  }
  if (!nodes.length) return null;
  if (!box.contains(range.endContainer)) to = text.length;
  const parts = [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text.replace(/\s/g, ' '))];
  const first = parts.findLast(({ index }) => index <= from);
  const last = parts.find(({ index, segment }) => index + segment.trimEnd().length >= to) ?? parts.at(-1);
  let begin = first.index;
  let end = last.index + last.segment.trimEnd().length;
  if (from <= begin && to >= end) [begin, end] = [0, text.trimEnd().length];
  if (begin >= from && end <= to) return null;
  const wide = doc.createRange();
  const at = (place) => nodes.findLast((one) => one.at <= place);
  const start = at(begin);
  const stop = nodes.findLast((one) => one.at < end) ?? nodes[0];
  wide.setStart(start.node, begin - start.at);
  wide.setEnd(stop.node, end - stop.at);
  return wide;
}
