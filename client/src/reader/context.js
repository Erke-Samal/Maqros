// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
export const withoutHyphens = (text) => text.replaceAll('\u00AD', ''); // see public/hyphenate.js

const BLOCKS = 'p, li, blockquote, dd, dt, td, th, h1, h2, h3, h4, h5, h6, figcaption, pre';
const LONGEST = 20000; // a "paragraph" of a badly made book can be the whole chapter
const oneLine = (text) => withoutHyphens(text).replace(/\s+/g, ' ').trim();

// the paragraph where this text stands. many books have only <div>, then it is the nearest block
export function blockOf(node, doc) {
  const element = node.nodeType === 3 ? node.parentElement : node;
  const known = element?.closest(BLOCKS);
  if (known) return known;
  const look = doc.defaultView;
  for (let one = element; one && one !== doc.body; one = one.parentElement) {
    if (!/^(inline|contents|ruby)/.test(look.getComputedStyle(one).display)) return one;
  }
  return null;
}

// a page of a pdf is only lines. a paragraph ends where the gap is bigger, a line begins further in or the line before is short
export function linesAround(lines, from, to) {
  const gaps = lines.slice(1).map((line, i) => line.top - lines[i].top).filter((gap) => gap > 0).sort((a, b) => a - b);
  const usual = gaps[gaps.length >> 1] ?? 0;
  const width = Math.max(...lines.map((line) => line.right - line.left));
  const isNew = (i) => {
    const [before, line] = [lines[i - 1], lines[i]];
    const gap = line.top - before.top;
    return gap <= 0 || gap > usual * 1.35 || Math.abs(line.height - before.height) > before.height * 0.25
      || (line.left - before.left > line.height * 0.8 && line.left - before.left < width / 3) || before.right < line.right - width * 0.2;
  };
  while (from > 0 && !isNew(from)) from--;
  while (to < lines.length - 1 && !isNew(to + 1)) to++;
  return [from, to];
}

function linesOf(box) {
  const lines = [];
  for (const span of box.querySelectorAll('span')) {
    if (!span.textContent.trim() || span.querySelector('span')) continue;
    const { top, left, right, height } = span.getBoundingClientRect();
    const last = lines.at(-1);
    if (last && Math.abs(top - last.top) < last.height / 2 && left >= last.left) {
      last.spans.push(span);
      last.right = Math.max(last.right, right);
    } else lines.push({ top, left, right, height, spans: [span] });
  }
  return lines;
}

function paragraphOfPage(range, box) {
  const lines = linesOf(box);
  const has = (line) => line.spans.some((span) => range.intersectsNode(span));
  const from = lines.findIndex(has);
  if (from < 0) return '';
  const [first, last] = linesAround(lines, from, lines.findLastIndex(has));
  const text = lines.slice(first, last + 1).map((line) => line.spans.map((span) => span.textContent).join(' ')).join('\n');
  return oneLine(text.replace(/(\p{L})-\n(?=\p{Ll})/gu, '$1')); // a word divided at the end of the line
}

// every paragraph that the selection touches, whole
function paragraphsOf(range, doc) {
  const first = blockOf(range.startContainer, doc);
  const last = blockOf(range.endContainer, doc);
  if (!first || first === last || first.contains(last)) return first ? [first] : [];
  const blocks = [first];
  const walker = doc.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  walker.currentNode = range.startContainer;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const { startContainer, startOffset } = range;
    if (range.comparePoint(node, 0) > 0 || (node === range.endContainer && range.endOffset === 0)) break;
    if (node === startContainer && startOffset > 0) continue;
    if (!node.data.trim()) continue;
    const block = blockOf(node, doc);
    if (block && !blocks.some((one) => one.contains(block))) blocks.push(block);
  }
  return blocks;
}

function textOfBlock(box, doc, start, offset) {
  // my own way from node to node: toString() glues two lines of a pdf together
  let text = '';
  let at = -1;
  const walker = doc.createTreeWalker(box, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) {
      if (node === start) at = text.length + offset;
      text += node.data;
    } else if (node.localName === 'br') text += ' ';
  }
  return { text, at };
}

// the paragraph and the sentence around the selected text
export function contextOf(range, doc, fixed) {
  const start = range.startContainer;
  const layer = fixed ? doc.querySelector('.textLayer') : null;
  const blocks = fixed ? [layer].filter(Boolean) : paragraphsOf(range, doc);
  if (!blocks.length) return { paragraph: '', sentence: '' };

  let { text, at } = textOfBlock(blocks[0], doc, start, range.startOffset);
  if (at >= 0) at = withoutHyphens(text.slice(0, at)).length;
  text = withoutHyphens(text);
  if (at < 0) at = Math.max(0, text.indexOf(oneLine(range.toString())));

  const parts = new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text.replace(/\s/g, ' ')); // a new line in the html is not the end of a sentence
  const sentence = parts.containing(Math.min(at, text.length - 1))?.segment.replace(/\s+/g, ' ').trim() ?? '';
  return {
    paragraph: fixed ? paragraphOfPage(range, layer) : blocks.map((block) => oneLine(textOfBlock(block, doc).text)).join('\n').slice(0, LONGEST),
    // a page without dots can be one "sentence" of 2000 letters, that's useless on a card
    sentence: sentence.length <= 600 ? sentence : '',
  };
}
