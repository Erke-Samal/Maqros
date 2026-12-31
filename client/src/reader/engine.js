// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { t } from '../i18n/index.js';
import { authorAndTitle, cleanAuthor, cleanTitle, isRealTitle, titleFromFile } from '../utils/bookFiles.js';
import { findCover } from './coverFinder.js';

// loads public/foliate.js once, only when somebody opens or uploads a book
let loading;

export function loadEngine() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = '/foliate.js';
    script.onload = () => resolve(window.foliate);
    script.onerror = () => {
      loading = undefined; // next click tries again
      reject(new Error(t('Could not load the reader')));
    };
    document.head.append(script);
  });
  return loading;
}

// titles in books can be "text" or { en: "text" }, authors also { name } or a list of them
function toText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join(', ');
  return toText(value.name ?? Object.values(value)[0]);
}

// enough for the biggest shelf (210 px) on a screen with two dots in a pixel
export const COVER_WIDTH = 540;

// a cover can be a huge photo, the shelf needs a small jpeg
export async function shrinkCover(blob) {
  const image = await createImageBitmap(blob);
  const width = Math.min(COVER_WIDTH, image.width);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.min(Math.round((image.height / image.width) * width), width * 2);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // jpeg has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

// what to tell the reader when inspectBook failed
export const whyNot = ({ message }) => new Error(
  message === 'the book is damaged or too big' ? t('the book is damaged or too big') : t('the file is broken or protected'), // public/unpack-limits.js
);

// opens the file in the browser before uploading: takes title, author, cover and finds broken files
export async function inspectBook(file) {
  const { openBook } = await loadEngine();
  const book = await openBook(file);
  if (!book.sections?.length) throw new Error(t('no pages'));
  const title = cleanTitle(toText(book.metadata?.title));
  const author = cleanAuthor(toText(book.metadata?.author));
  const fromName = authorAndTitle(titleFromFile(file.name));
  const info = {
    title: isRealTitle(title) ? title : fromName.title,
    author: author || (isRealTitle(title) ? '' : fromName.author),
    cover: null,
  };
  try {
    const cover = await findCover(book);
    if (cover) info.cover = await shrinkCover(cover);
  } catch {
    // no cover is not a problem, the shelf draws one
  }
  book.destroy?.();
  return info;
}
