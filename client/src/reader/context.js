// SPDX-License-Identifier: AGPL-3.0-or-later
export const withoutHyphens = (text) => text.replaceAll('\u00AD', ''); // see public/hyphenate.js

const BLOCKS = 'p, li, blockquote, dd, dt, td, th, h1, h2, h3, h4, h5, h6, figcaption, pre';

// the paragraph and the sentence around the selected text
// a pdf or djvu page has no paragraphs, there the whole page is one long text
export function contextOf(range, doc, fixed) {
  const start = range.startContainer;
  const element = start.nodeType === Node.TEXT_NODE ? start.parentElement : start;
  const box = fixed ? doc.querySelector('.textLayer') : element?.closest(BLOCKS);
  const quote = withoutHyphens(range.toString()).replace(/\s+/g, ' ').trim();
  if (!box) return { paragraph: '', sentence: '' };

  // my own way from node to node: toString() glues two lines of a pdf together
  let text = '';
  let at = -1;
  const walker = doc.createTreeWalker(box, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) {
      if (node === start) at = text.length + range.startOffset;
      text += node.data;
    } else if (node.localName === 'br') text += ' ';
  }
  if (at >= 0) at = withoutHyphens(text.slice(0, at)).length;
  text = withoutHyphens(text);
  if (at < 0) at = Math.max(0, text.indexOf(quote));

  const parts = new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text.replace(/\s/g, ' ')); // a new line in the html is not the end of a sentence
  const sentence = parts.containing(Math.min(at, text.length - 1))?.segment.replace(/\s+/g, ' ').trim() ?? '';
  return {
    paragraph: fixed ? '' : text.replace(/\s+/g, ' ').trim().slice(0, 2000),
    // a page without dots can be one "sentence" of 2000 letters, that's useless on a card
    sentence: sentence.length <= 600 ? sentence : '',
  };
}
