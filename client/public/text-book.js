// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// .txt, .md, .html, .docx, .odt, .rtf and .pdb as a book with chapters. such a file can come from anywhere, so only the tags and attributes
// from the lists below get into the page: no scripts, no styles, nothing from the internet
import { isPalm, readPalm } from './palm.js';
import { decode, frontMatter, gutenbergInfo, textToHtml, titleLevel } from './plain-text.js';
import { isRtf, rtfToHtml } from './rtf.js';

const LIMIT = 100_000; // letters in one part. the browser lays out a longer one too slowly
const SHORT = 3000; // a smaller chapter stays on the same page with the next one

const TAGS = new Set(('a abbr b bdi bdo big blockquote br caption cite code col colgroup dd del dfn dl dt em figcaption figure h1 h2 h3 h4 h5 h6 '
  + 'hr i img ins kbd li mark ol p pre q rb rp rt ruby s samp small span strike strong sub sup table tbody td tfoot th thead tr tt u ul var wbr '
  + 'details summary div').split(' '));
const DROPPED = new Set(('script style iframe frame frameset object embed applet noscript template svg canvas audio video form input button select '
  + 'textarea dialog head title link meta base').split(' '));
const ATTRIBUTES = new Set(['title', 'lang', 'dir', 'colspan', 'rowspan', 'alt', 'width', 'height', 'start', 'type']);
// formulas. a picture of a formula for other programs, <annotation>, is not needed
const MATH = 'http://www.w3.org/1998/Math/MathML';
const MATH_TAGS = new Set(('math mrow mi mn mo ms mtext mspace mfrac msqrt mroot mstyle mpadded menclose mfenced msub msup msubsup munder mover munderover '
  + 'mmultiscripts mprescripts none mtable mtr mtd semantics').split(' '));
const MATH_ATTRIBUTES = new Set(('display displaystyle mathvariant stretchy largeop movablelimits accent accentunder linethickness width form fence separator '
  + 'columnalign rowalign columnspan rowspan lspace rspace minsize maxsize dir').split(' '));
const BLOCKS = 'h1, h2, h3, h4, h5, h6, p, div, ul, ol, dl, table, pre, blockquote, figure, hr, details';
const HEADINGS = 'h1, h2, h3';

const CSS = `
p { margin: 0 0 .7em; }
.txt p { margin: 0; text-indent: 1.3em; }
.txt h1 + p, .txt h2 + p, .txt p.lines { text-indent: 0; }
.txt p.lines { margin: .8em 0; text-align: start; }
h1, h2, h3 { line-height: 1.25; text-indent: 0; }
.txt h1, .txt h2 { margin: 2em 0 1.2em; text-align: center; }
img { max-width: 100%; height: auto; }
math[display=block] { margin: .8em 0; overflow-x: auto; }
.doc td p, .doc li p { margin: 0; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: .85em; }
code, kbd, samp, tt { font-size: .9em; overflow-wrap: anywhere; }
pre code { font-size: 1em; }
blockquote { margin: 1em 0; padding-inline-start: 1em; border-inline-start: 2px solid; }
table { border-collapse: collapse; margin: 1em 0; }
td, th { padding: .3em .6em; border: 1px solid; text-align: start; }
hr { margin: 1.5em 20%; }
.center { text-align: center; text-indent: 0; }
.chm table:not(.lines) > * > tr > * { border: 0; }
`;

function safeLink(href) {
  const link = href.trim();
  return /^(https?:|mailto:|#.)/i.test(link) ? link : null; // other files are not here
}

function copyMath(to, from, doc) {
  for (const node of from.childNodes) {
    if (node.nodeType === 3) to.append(node.data);
    if (node.nodeType !== 1 || !MATH_TAGS.has(node.localName)) continue;
    const copy = doc.createElementNS(MATH, node.localName);
    for (const { name, value } of node.attributes) if (MATH_ATTRIBUTES.has(name)) copy.setAttribute(name, value);
    copyMath(copy, node, doc);
    to.append(copy);
  }
}

// a copy with only what is allowed
function copyInto(to, from, doc) {
  for (const node of from.childNodes) {
    if (node.nodeType === 3) to.append(node.data);
    if (node.nodeType !== 1 || DROPPED.has(node.localName)) continue;
    const name = node.localName;
    if (name === 'math') {
      const holder = doc.createElement('div');
      holder.append(node.cloneNode(true));
      copyMath(to, holder, doc);
      continue;
    }
    const src = name === 'img' ? node.getAttribute('src') ?? '' : '';
    if (name === 'img' && !/^data:image\//i.test(src.trim())) { // a picture in another file, only its words are here
      to.append(node.getAttribute('alt') ?? '');
      continue;
    }
    const isBox = ['section', 'article', 'main', 'header', 'footer', 'nav', 'aside', 'center', 'address'].includes(name);
    const id = node.id || (name === 'a' && node.getAttribute('name')) || '';
    if (!isBox && !TAGS.has(name)) {
      copyInto(to, node, doc);
      continue;
    }
    const copy = doc.createElement(isBox ? 'div' : name);
    if (id) copy.id = id;
    if (src) copy.setAttribute('src', src.trim());
    const link = name === 'a' && safeLink(node.getAttribute('href') ?? '');
    if (link) copy.setAttribute('href', link);
    for (const { name: attribute, value } of node.attributes) if (ATTRIBUTES.has(attribute)) copy.setAttribute(attribute, value);
    if (name === 'center' || node.className === 'center' || /^center$/i.test(node.getAttribute('align') ?? '') || /text-align:\s*center/i.test(node.getAttribute('style') ?? '')) copy.className = 'center';
    if (name === 'table' && Number(node.getAttribute('border')) > 0) copy.className = 'lines';
    copyInto(copy, node, doc);
    to.append(copy);
  }
}

// the encoding that a page names itself
export function encodingTag(bytes) {
  const start = new TextDecoder('windows-1252').decode(bytes.subarray(0, 4096));
  return start.match(/<(?:meta|\?xml)[^>]*(?:charset|encoding)\s*=\s*["']?\s*([\w-]+)/i)?.[1];
}

// one page of a book made of web pages. picture and link say what an address inside the book leads to, null = nowhere
export async function cleanPage(html, { kind, picture, link }) {
  const source = new DOMParser().parseFromString(html, 'text/html');
  await Promise.all([...source.querySelectorAll('img[src]')].map(async (img) => {
    const url = await picture(img.getAttribute('src'));
    if (url) img.setAttribute('src', url);
    else img.removeAttribute('src');
  }));
  for (const a of source.querySelectorAll('a[href]')) {
    const href = link(a.getAttribute('href'));
    if (href) a.setAttribute('href', `#${href}`);
    else if (!/^(https?|mailto):/i.test(a.getAttribute('href').trim())) a.removeAttribute('href');
  }
  const doc = document.implementation.createHTMLDocument('');
  copyInto(doc.body, source.body, doc);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body class="${kind}">${doc.body.innerHTML}</body></html>`;
}

// the boxes of a site around the text are taken away, so the text can be divided anywhere
function flatten(root, doc) {
  const blocks = [];
  let loose = null; // words that are in no paragraph
  const visit = (parent, center) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType !== 1 || !node.matches(BLOCKS)) {
        if (!loose && node.nodeType === 3 && !node.data.trim()) continue;
        if (!loose) {
          loose = doc.createElement('p');
          if (center) loose.className = 'center';
          blocks.push(loose);
        }
        loose.append(node);
        continue;
      }
      loose = null;
      if (node.localName !== 'div') {
        if (center && !node.className) node.className = 'center';
        blocks.push(node);
        continue;
      }
      if (node.id) {
        const mark = doc.createElement('span');
        mark.id = node.id;
        node.prepend(mark);
      }
      visit(node, center || node.className === 'center');
      loose = null;
    }
  };
  visit(root, false);
  return blocks;
}

const slug = (text) => text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

function nameHeadings(headings, taken) {
  for (const [i, heading] of headings.entries()) {
    if (heading.id) continue;
    const name = slug(heading.textContent) || `part-${i + 1}`; // the same names as on GitHub, links in the text need them
    let id = name;
    for (let n = 1; taken.has(id); n++) id = `${name}-${n}`;
    heading.id = id;
    taken.add(id);
  }
}

function divide(blocks) {
  const parts = [];
  let size = Infinity;
  for (const block of blocks) {
    const length = block.textContent.length;
    const chapter = (block.localName === 'h1' && size > 300) || (block.localName === 'h2' && size > SHORT);
    if (chapter || size + length > LIMIT) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1).push(block);
    size += length;
  }
  return parts;
}

function contents(headings) {
  const toc = [];
  const open = []; // the headings above this one
  for (const heading of headings) {
    const label = heading.textContent.replace(/\s+/g, ' ').trim();
    if (!label) continue;
    const level = Number(heading.localName[1]);
    const item = { label, href: `#${heading.id}`, subitems: null };
    while (open.length && open.at(-1).level >= level) open.pop();
    if (open.length) (open.at(-1).item.subitems ??= []).push(item);
    else toc.push(item);
    open.push({ level, item });
  }
  return toc;
}

const wordsOf = (element) => element?.textContent.replace(/\s+/g, ' ').trim() ?? '';

// many documents have no real titles, only big or bold lines
function findTitles(root, doc) {
  if (root.querySelector(HEADINGS)) return;
  for (const p of [...root.querySelectorAll('p')]) {
    const text = wordsOf(p);
    if (!text || text.length > 90 || p.closest('table, li, blockquote')) continue;
    const bold = [...p.querySelectorAll('b, strong')].reduce((sum, part) => sum + wordsOf(part).length, 0) >= text.length - 1;
    const level = titleLevel(text) || (bold && p.className === 'center' ? 2 : 0);
    if (!level) continue;
    const title = doc.createElement(`h${level}`);
    title.append(...p.childNodes);
    p.replaceWith(title);
  }
}

async function read(file, kind) {
  if (kind === 'doc' && /\.docx$/i.test(file.name)) return (await import('./office.js')).readDocx(file);
  if (kind === 'doc' && /\.odt$/i.test(file.name)) return (await import('./office.js')).readOdt(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === 'doc') return rtfToHtml(bytes);
  if (kind === 'txt') {
    const text = decode(bytes);
    return { ...gutenbergInfo(text), html: textToHtml(text) };
  }
  if (kind === 'md') {
    const { marked } = await import('./marked/marked.js');
    const { text, ...info } = frontMatter(decode(bytes));
    return { ...info, html: marked.parse(text, { gfm: true }) };
  }
  if (kind === 'palm') {
    const palm = readPalm(bytes);
    const text = decode(palm.text);
    const title = decode(palm.name).replaceAll('_', ' ').trim(); // at most 31 letters
    return { title, html: /<(p|br|div|h\d)\b[^>]*>/i.test(text) ? text : textToHtml(text) };
  }
  return { html: decode(bytes, encodingTag(bytes)) };
}

export async function makeTextFileBook(file) {
  const ending = file.name.toLowerCase().split('.').pop();
  const start = new Uint8Array(await file.slice(0, 68).arrayBuffer());
  const isDocument = /^(docx|odt)$/.test(ending) || isRtf(start);
  const kind = isPalm(start) ? 'palm' : isDocument ? 'doc' : /^(md|markdown)$/.test(ending) ? 'md' : /^(html?|xhtml)$/.test(ending) ? 'html' : 'txt';
  const { html, title, author, language } = await read(file, kind);
  const source = new DOMParser().parseFromString(html, 'text/html'); // scripts don't run in such a document

  const doc = document.implementation.createHTMLDocument('');
  const root = doc.createElement('div');
  copyInto(root, source.body, doc);
  if (kind === 'txt' || kind === 'palm') root.querySelectorAll('p:has(br)').forEach((p) => p.classList.add('lines'));
  if (kind === 'doc') findTitles(root, doc);
  const blocks = flatten(root, doc);
  if (!blocks.some((block) => block.textContent.trim() || block.matches('img, :has(img)'))) throw new Error('there is no text in this file');

  const top = doc.createElement('div');
  top.append(...blocks);
  const headings = [...top.querySelectorAll(HEADINGS)];
  nameHeadings(headings, new Set([...top.querySelectorAll('[id]')].map((element) => element.id)));

  const lang = source.documentElement.getAttribute('lang') ?? language ?? '';
  const holder = doc.createElement('html');
  if (lang) holder.lang = lang;
  const opening = holder.outerHTML.split('>', 1)[0];
  const places = new Map(); // id -> number of the part
  const urls = new Map();
  const sections = divide(blocks).map((part, index) => {
    for (const block of part) {
      for (const element of [block, ...block.querySelectorAll('[id]')]) if (element.id && !places.has(element.id)) places.set(element.id, index);
    }
    const page = `<!DOCTYPE html>${opening}><head><meta charset="utf-8"><style>${CSS}</style></head><body class="${kind === 'palm' ? 'txt' : kind}">${part.map((block) => block.outerHTML).join('\n')}</body></html>`;
    return {
      id: index,
      size: part.reduce((sum, block) => sum + block.textContent.length, 0) + 1,
      load: () => {
        if (!urls.has(index)) urls.set(index, URL.createObjectURL(new Blob([page], { type: 'text/html' })));
        return urls.get(index);
      },
      createDocument: () => new DOMParser().parseFromString(page, 'text/html'),
    };
  });

  const idOf = (href) => {
    const id = href.slice(1);
    if (places.has(id)) return id;
    try {
      return decodeURIComponent(id);
    } catch {
      return id;
    }
  };
  const first = top.querySelectorAll('h1');
  const meta = (name) => source.querySelector(`meta[name="${name}" i]`)?.getAttribute('content')?.trim();
  return {
    metadata: {
      title: title || (kind === 'html' && wordsOf(source.querySelector('title'))) || (kind !== 'txt' && first.length === 1 && wordsOf(first[0])) || '',
      author: author || (kind === 'html' && meta('author')) || '',
      language: lang,
    },
    sections,
    toc: contents(headings),
    resolveHref: (href) => {
      const id = idOf(href);
      return places.has(id) ? { index: places.get(id), anchor: (page) => page.getElementById(id) } : null;
    },
    splitTOCHref: (href) => [places.get(idOf(href)), idOf(href)],
    getTOCFragment: (page, id) => page.getElementById(id),
    isExternal: (href) => /^\w+:/.test(href),
    getCover: () => null,
    destroy: () => urls.forEach((url) => URL.revokeObjectURL(url)),
  };
}
