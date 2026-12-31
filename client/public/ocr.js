// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// words of a scan. they are read from the pictures of the pages by Tesseract (ocr/worker.js), on this device.
// lines of a page = [[[x, y, width, height, word], ...], ...], 10000 = the whole side of the page
import { mustCarry, readFile, scriptUrl, startWorker } from './worker-files.js';

const FULL = 10000;
const LANGS = ['rus', 'kaz', 'eng'];
const TAGS = { rus: 'ru', kaz: 'kk', eng: 'en' };
const WIDTH = 1700; // of a picture for the recognition. smaller and bigger ones both had more mistakes
const READABLE = 50; // of 100. a page in another language or a drawing gives less
const FEW = 40; // letters. a stamp of the scanner is not the text of a page

const median = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];

// ---------- the words in a book ----------

// "кни-" and "га" on two lines are one word for the search
export function textOf(lines) {
  return lines.map((line) => line.map((word) => word[4]).join(' ')).join('\n').replace(/(\p{L})[-¬]\n(?=\p{Ll})/gu, '$1').replaceAll('\n', ' ');
}

// { x0, x1, top, bottom } of the letters in a line. one big letter at the beginning of a chapter doesn't count
export function lineBox(line) {
  const usual = median(line.map(([, , , height]) => height));
  const words = line.filter(([, , , height]) => height < usual * 1.8);
  return {
    x0: Math.min(...line.map(([x]) => x)), x1: Math.max(...line.map(([x, , width]) => x + width)),
    top: Math.min(...words.map(([, y]) => y)), bottom: Math.max(...words.map(([, y, , height]) => y + height)),
  };
}

let ruler;
const widthOf = (text) => {
  ruler ??= Object.assign(document.createElement('canvas').getContext('2d'), { font: '100px sans-serif' });
  return ruler.measureText(text).width / 100 || 1;
};

// invisible letters over the picture. everything is a part of the page, so they fit any zoom
function wordsLayer(doc, lines, ratio) {
  const layer = doc.createElement('div');
  layer.className = 'words';
  layer.style.cssText = 'position:absolute;inset:0;transform:none;container-type:size;line-height:1;font-family:sans-serif';
  for (const line of lines) {
    const { top, bottom } = lineBox(line);
    for (const [x, , width, , word] of line) {
      const span = doc.createElement('span');
      const height = bottom - top;
      const stretch = (width / FULL) * ratio / (widthOf(word) * (height / FULL));
      span.style.cssText = `position:absolute;white-space:pre;color:transparent;transform-origin:0 0;left:${x / 100}%;top:${top / 100}%;font-size:${height / 100}cqh;transform:scaleX(${stretch})`;
      span.textContent = `${word} `;
      layer.append(span);
    }
  }
  return layer;
}

// gives the book its recognized pages. later ones are added with book.words.set(page, { lang, lines })
export function addWords(book, pages) {
  const { getPageText } = book;
  book.words = new Map(pages.map(({ page, lang, lines }) => [page, { lang, lines }]));
  book.getPageText = async (index) => {
    const lines = book.words.get(index)?.lines;
    return lines?.length ? textOf(lines) : getPageText(index);
  };
  book.hasOwnText = async (index) => ((await getPageText(index).catch(() => '')) ?? '').replace(/\P{L}/gu, '').length > FEW;
  book.drawWords = (doc, index) => {
    const lines = book.words.get(index)?.lines;
    const layer = doc.querySelector('.textLayer');
    const [width, height] = doc.querySelector('meta[name=viewport]')?.content.match(/[\d.]+/g).map(Number) ?? [];
    if (!lines?.length || !layer || layer.querySelector('.words')) return;
    layer.append(wordsLayer(doc, lines, width / height));
  };
  // the language of most pages
  book.wordsLang = () => {
    const langs = [...book.words.values()].map(({ lang }) => lang).filter(Boolean).sort();
    return TAGS[langs[Math.floor(langs.length / 2)]] ?? '';
  };
}

// a book of pictures: a few pages from all its parts have no text
export async function isScan(book) {
  const total = book.sections.length;
  const pages = new Set([0.5, 0.3, 0.7, 0.1, 0.9].map((part) => Math.floor(total * part)));
  for (const page of pages) if (await book.hasOwnText(page)) return false;
  return true;
}

// ---------- the recognition ----------

const files = new Map();
const once = (url, how) => {
  if (!files.has(url)) files.set(url, readFile(url, how).catch((error) => { files.delete(url); throw error; }));
  return files.get(url);
};

async function workerUrl() {
  if (!mustCarry) return '/ocr/worker.js';
  const [glue, script] = await Promise.all([once('/ocr/tesseract.js', 'text'), once('/ocr/worker.js', 'text')]);
  return scriptUrl(`${glue}\n${script.replace(/^importScripts.*$/m, '')}`);
}

async function pixelsOf(book, index) {
  let picture = await book.getPicture(index, WIDTH);
  // two pages of a book in one picture
  const wide = picture.width > picture.height;
  if (wide && picture.width < WIDTH * 2) {
    picture.close?.();
    picture = await book.getPicture(index, WIDTH * 2);
  }
  const canvas = document.createElement('canvas');
  canvas.width = wide ? WIDTH * 2 : WIDTH;
  canvas.height = Math.min(Math.round((picture.height / picture.width) * canvas.width), WIDTH * 3);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  if (picture.close) picture.close();
  else picture.width = 0;
  const { width, height } = canvas;
  const { data } = context.getImageData(0, 0, width, height);
  canvas.width = 0; // gives the memory back at once
  return { pixels: data.buffer, width, height };
}

// one reader of pages in its own thread. it finds the language itself: with a wrong one Tesseract is not sure of its words
export async function startRecognizer() {
  const [url, wasm] = await Promise.all([workerUrl(), once('/ocr/tesseract.wasm', 'arrayBuffer')]);
  const worker = startWorker(url);
  const ready = new Set();
  let current; // the language that is loaded now
  let last; // the language of the page before
  let usual = 0; // how sure it was there
  await worker.ask('open', { wasm }).catch((error) => {
    worker.stop();
    throw error;
  });

  async function setLanguage(lang) {
    if (lang === current) return;
    const bytes = ready.has(lang) ? null : await once(`/ocr/${lang}.traineddata.gz`, 'arrayBuffer');
    await worker.ask('language', { lang, bytes });
    ready.add(lang);
    current = lang;
  }

  return {
    async read(book, index) {
      const page = await pixelsOf(book, index);
      let best = { sure: 0, letters: 0, lines: [], lang: '' };
      for (const lang of last ? [last, ...LANGS.filter((other) => other !== last)] : LANGS) {
        await setLanguage(lang);
        const found = { ...await worker.ask('read', page), lang };
        if (found.sure > best.sure) best = found;
        if (found.letters < 10) break; // an empty page
        if (lang === last && found.sure > Math.min(90, usual - 5)) break;
      }
      if (best.sure < READABLE) return { lang: '', lines: [] };
      if (best.letters > FEW) [last, usual] = [best.lang, best.sure];
      return { lang: best.lang, lines: best.lines };
    },
    stop: worker.stop,
  };
}
