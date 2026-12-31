// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the reading engine is not from npm, so it is loaded as a normal browser module (see src/reader/engine.js)
import { makeBook } from './foliate-js/view.js';
import { Overlayer } from './foliate-js/overlayer.js';
import { findMarks, readText } from './book-text.js';
import { comicLook } from './comic-look.js';
import { cropper } from './crop.js';
import { bookLanguage, hyphenateDocument, isRtl, loadHyphenator } from './hyphenate.js';
import { isNoteLink, readNote } from './footnote.js';
import { addWords, isScan, startRecognizer } from './ocr.js';
import { startTranslator } from './translator.js';
import { dropTranslations, originalText, putTranslation, toShown } from './translated.js';
import { pdfPages } from './pdf-pages.js';
import { findQuote, letters } from './quote.js';
import { openZip } from './unpack-limits.js';
import { mustCarry, readFile, scriptUrl } from './worker-files.js';

// a pdf can have broken links in its table of contents. one bad link must not stop the whole book
function fixPdf(book, file) {
  const { resolveHref, splitTOCHref } = book;
  book.resolveHref = (href) => resolveHref(href).catch(() => null);
  book.splitTOCHref = (href) => splitTOCHref(href).catch(() => [null, null]);

  // foliate-js can't search in a pdf, so for the search I open it once more, only for the text
  let pdf;
  book.getPageText = async (index) => {
    pdf ??= openPdf(file);
    const page = await (await pdf).getPage(index + 1);
    const { items } = await page.getTextContent();
    page.cleanup();
    return items.map((item) => item.str + (item.hasEOL ? ' ' : '')).join('');
  };
  const pages = pdfPages(file, book.sections.length);
  book.drawPage = pages.draw;
  const { destroy } = book;
  book.destroy = () => {
    pages.stop();
    destroy();
    pdf?.then((doc) => doc.loadingTask.destroy());
  };
}

// pdf.js reads the whole file in the background, in small pieces one by one. the reader does it better (bookFile.js).
// foliate-js doesn't tell where the decoders are, and scans often have pictures in JPEG 2000 and JBIG2
const PDFJS = new URL('./foliate-js/vendor/pdfjs/', import.meta.url).href;
let pdfReady;
async function preparePdf() {
  await import('./foliate-js/pdf.js');
  const { getDocument, GlobalWorkerOptions } = window.pdfjsLib;
  if (mustCarry) GlobalWorkerOptions.workerSrc = scriptUrl(await readFile(GlobalWorkerOptions.workerSrc, 'text'));
  window.pdfjsLib.getDocument = (options) => getDocument({
    disableAutoFetch: true, useWorkerFetch: !mustCarry, wasmUrl: `${PDFJS}wasm/`, iccUrl: `${PDFJS}iccs/`, ...options,
  });
}

function openPdf(file, options) {
  const range = new window.pdfjsLib.PDFDataRangeTransport(file.size, []);
  range.requestDataRange = async (from, to) => range.onDataRange(from, await file.slice(from, to).arrayBuffer());
  return window.pdfjsLib.getDocument({ range, ...options }).promise;
}

// foliate-js makes one page document from every <section> on the first level. some fb2 files keep the whole
// book in one section of 2 MB and the browser needs half a minute to lay it out, so I move its chapters up
async function splitFb2(file) {
  let blob = file;
  if ((await file.slice(0, 2).text()) === 'PK') {
    const { entries, blob: unpack } = await openZip(file);
    const entry = entries.find(({ filename }) => filename.toLowerCase().endsWith('.fb2')) ?? entries[0];
    blob = await unpack(entry);
  }
  const bytes = await blob.arrayBuffer();
  const encoding = new TextDecoder().decode(bytes.slice(0, 200)).match(/encoding=["']([\w-]+)["']/)?.[1] ?? 'utf-8';
  const xml = new DOMParser().parseFromString(new TextDecoder(encoding).decode(bytes), 'application/xml');
  const body = xml.querySelector('body');
  if (!body || xml.querySelector('parsererror')) return new File([blob], 'book.fb2'); // let foliate-js try

  const parts = (section) => [...section.children].filter((el) => el.localName === 'section');
  let big;
  let moved = false;
  while ((big = parts(body).find((s) => s.textContent.length > 200_000 && parts(s).length > 1))) {
    moved = true;
    const chapters = parts(big);
    const next = big.nextSibling;
    for (const chapter of chapters) body.insertBefore(chapter, next);
    if (!big.textContent.trim()) big.remove(); // only its title is left, and maybe not even that
  }
  if (!moved) return new File([blob], 'book.fb2'); // nothing to change, so no need to write the xml again
  const text = new XMLSerializer().serializeToString(xml).replace(/^<\?xml[^>]*\?>/, '');
  return new File([text], 'book.fb2');
}

// books that are pictures of pages can be shown without the empty margins
function withCrop(book, file) {
  if (book.getPicture) book.cropBox = cropper(book, `crop-${file.size}-${book.sections.length}`);
  return book;
}

async function openBook(file) {
  const start = await file.slice(0, 8).text();
  if (start === 'AT&TFORM') {
    const { makeDjVu } = await import('./djvu-book.js');
    return withCrop(await makeDjVu(file), file);
  }
  if (start.startsWith('ITSF')) return (await import('./chm-book.js')).makeChmBook(file);
  if ((await file.slice(60, 68).text()) === 'TEXtREAd') return (await import('./text-book.js')).makeTextFileBook(file);
  const isZip = start.startsWith('PK');
  // many .cbr are really a zip with another name
  // and a .cbz can be a rar
  if (/\.cb[zr7t]$/i.test(file.name) && !(isZip && /z$/i.test(file.name))) {
    if (isZip) return withCrop(await makeBook(new File([file], 'book.cbz')), file);
    return withCrop(await (await import('./archive-book.js')).makeArchiveBook(file), file);
  }
  if (start.startsWith('{\\rtf') || (isZip && /\.(docx|odt)$/i.test(file.name))) {
    return (await import('./text-book.js')).makeTextFileBook(file);
  }
  if (start.startsWith('%PDF-')) await (pdfReady ??= preparePdf());
  let isFb2 = /\.(fb2|fb2\.zip|fbz)$/i.test(file.name);
  if (/\.(txt|md|markdown|x?html?)$/i.test(file.name) && !start.startsWith('%PDF-')) {
    isFb2 = (await file.slice(0, 2000).text()).includes('<FictionBook');
    if (!isFb2) return (await import('./text-book.js')).makeTextFileBook(file);
  }
  const book = await makeBook(isFb2 ? await splitFb2(file) : file);
  if (start.startsWith('%PDF-')) fixPdf(book, file);
  return withCrop(book, file);
}

// a pdf from openBook as flowing text. null = it is a scan without text
async function openAsText(book, file) {
  const { makeTextBook } = await import('./pdf-text.js');
  const pdf = await openPdf(file, { fontExtraProperties: true }); // with the names of the fonts
  const text = await makeTextBook(book, pdf, window.pdfjsLib.OPS).catch((err) => {
    pdf.loadingTask.destroy();
    throw err;
  });
  if (!text) pdf.loadingTask.destroy();
  return text;
}

// the language of a book. its text is asked too, a small chapter is enough and opens quickly
async function languageOf(book) {
  const tag = [book.metadata?.language].flat()[0];
  const chapters = book.sections.filter(({ size }) => size > 5000).sort((a, b) => a.size - b.size);
  let text = '';
  if (book.sample) return bookLanguage(typeof tag === 'string' ? tag : '', book.sample) ?? ''; // a pdf as text
  for (const chapter of (chapters.length ? chapters : book.sections).slice(0, 5)) {
    text += ((await chapter.createDocument?.())?.body?.textContent ?? '').slice(0, 20_000);
    if (text.length > 2000) break;
  }
  return bookLanguage(typeof tag === 'string' ? tag : '', text) ?? '';
}

// the same for a book that nobody opens now. pages of a pdf or djvu give their text in another way
async function guessLanguage(book) {
  if (!book.getPageText) return languageOf(book);
  const tag = [book.metadata?.language].flat()[0];
  let text = '';
  for (const part of [0.5, 0.3, 0.7, 0.1]) {
    text += (await book.getPageText(Math.floor(book.sections.length * part)).catch(() => '')) ?? '';
    if (text.length > 2000) break;
  }
  return bookLanguage(typeof tag === 'string' ? tag : '', text) ?? '';
}

// call it before the book is shown: the language says from which side the pages go
// returns { lang, prepare(doc) }. a book without rules for its language stays as it is
async function preparePages(book) {
  const lang = await languageOf(book).catch(() => '');
  if (lang) book.metadata = { ...book.metadata, language: lang };
  if (isRtl(lang) && book.dir !== 'ltr') book.dir = 'rtl'; // only an epub can say it itself, and many don't
  const hyphenate = await Promise.resolve(loadHyphenator(lang)).catch(() => null);
  return { lang, prepare: (doc) => hyphenate && hyphenateDocument(doc, hyphenate, lang) };
}

// a highlight. with a comment there is a line under it and a small bubble at its end, with a card a dashed line and a small card
function drawMark(rects, { color, kind, style }) {
  const draw = { line: 'underline', wave: 'squiggly', strike: 'strikethrough' }[style];
  const colored = draw ? Overlayer[draw](rects, { color, width: 2 }) : Overlayer.highlight(rects, { color });
  if (!['comment', 'card'].includes(kind) || !rects.length) return colored;
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  group.append(colored); // it is half clear, the sign on it is not
  const add = (name, values) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(values)) element.setAttribute(key, value);
    group.append(element);
  };
  const vertical = rects[0].height > rects[0].width * 3;
  for (const { left, right, top, bottom } of draw ? [] : rects) {
    const line = vertical ? { x1: right - 1, x2: right - 1, y1: top, y2: bottom } : { x1: left, x2: right, y1: bottom - 1, y2: bottom - 1 };
    add('line', { ...line, stroke: color, 'stroke-width': 2, ...(kind === 'card' && { 'stroke-dasharray': '5 3' }) });
  }
  const { right: x, top: y } = rects[rects.length - 1];
  if (kind === 'comment') add('path', { d: `M${x - 4} ${y - 6}h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-4l-3.5 3.5v-3.5h-1.5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z`, fill: color });
  else add('path', { d: `M${x - 2} ${y - 7}h10v7h-10zM${x - 5} ${y - 4}h10v7h-10z`, fill: color, stroke: '#fff', 'stroke-width': 1, 'stroke-linejoin': 'round' });
  return group;
}

window.foliate = { comicLook, preparePages, guessLanguage, openBook, openAsText, findQuote, letters, readText, findMarks, isNoteLink, readNote, addWords, isScan, startRecognizer, startTranslator, putTranslation, dropTranslations, originalText, toShown, highlight: drawMark };
