// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the plain text of a book for the search in all books. the same way of counting letters is used twice:
// here for the index, and later to find the place of a result in the opened book
import { bookLanguage } from './hyphenate.js';

const SKIP = new Set(['script', 'style', 'template', 'svg', 'rt', 'rp', 'title']); // rt = small letters over japanese words
const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'br', 'caption', 'dd', 'div', 'dl', 'dt', 'figcaption',
  'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table',
  'td', 'th', 'tr', 'ul']);

// { text, nodes: [{ node, start }] }. paragraphs are divided by a new line
export function documentText(doc) {
  let text = '';
  const nodes = [];
  const newLine = () => {
    if (text && !text.endsWith('\n')) text += '\n';
  };
  const visit = (parent) => {
    for (const node of parent.childNodes) {
      if (node.nodeType === 3 || node.nodeType === 4) { // text and cdata
        if (!node.data) continue;
        nodes.push({ node, start: text.length });
        text += node.data.replace(/\s/g, ' '); // a new line in the html is not a paragraph
      } else if (node.nodeType === 1 && !SKIP.has(node.localName)) {
        const block = BLOCKS.has(node.localName);
        if (block) newLine();
        visit(node);
        if (block) newLine();
      }
    }
  };
  if (doc?.body) visit(doc.body);
  return { text, nodes };
}

async function sectionText(book, index) {
  if (book.getPageText) return ((await book.getPageText(index)) ?? '').replace(/\s/g, ' ');
  return documentText(await book.sections[index].createDocument?.()).text;
}

// calm() lets the reader work first, it is asked before every chapter or page
export async function readText(book, calm = () => {}) {
  const sections = [];
  for (let index = 0; index < book.sections.length; index++) {
    await calm();
    sections.push(await sectionText(book, index).catch(() => '')); // one broken page, the others are fine
  }
  const all = sections.join('\n');
  const tag = [book.metadata?.language].flat()[0];
  const middle = Math.max(0, all.length / 2 - 10_000); // the beginning is often about the edition
  const lang = bookLanguage(typeof tag === 'string' ? tag : '', all.slice(middle, middle + 20_000)) ?? '';
  return { lang, sections };
}

// marks = [[from, to], ...] in the text of a section. gives ranges of the document, or the words themselves for
// a page that is a picture
export async function findMarks(book, index, marks) {
  if (book.getPageText) {
    const text = await sectionText(book, index);
    return { words: marks.map(([from, to]) => text.slice(from, to)).filter((word) => word.trim()) };
  }
  const doc = await book.sections[index].createDocument();
  const { text, nodes } = documentText(doc);
  const place = (at, isEnd) => {
    const { node, start } = nodes.findLast((item) => (isEnd ? item.start < at : item.start <= at));
    return [node, Math.min(at - start, node.data.length)];
  };
  const ranges = marks.filter(([from, to]) => from < to && to <= text.length).map(([from, to]) => {
    const range = doc.createRange();
    range.setStart(...place(from, false));
    range.setEnd(...place(to, true));
    return range;
  });
  return { ranges };
}
