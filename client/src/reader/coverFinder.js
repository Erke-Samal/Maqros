// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// takes the cover out of an open book. what the file calls a cover is looked at first, and when it is not one, the next pages are
import { cleanTitle } from '../utils/bookFiles.js';
import { isBlank, isContents, isCoverSize, isDense, isPicture, isTextPage, marksOf, titleScore } from '../utils/coverLook.js';

const PAGES = 6; // of a pdf or a comic, farther there is no cover
const CHAPTERS = 5;
const LOOK_WIDTH = 220; // lines of text are still apart
// enough for the cover of the player over the whole screen of a phone: 260 px with three dots in a pixel
export const COVER_WIDTH = 900;

const titleOf = ({ metadata }) => {
  const title = metadata?.title ?? '';
  return cleanTitle(typeof title === 'string' ? title : String(Object.values(title)[0] ?? ''));
};

function marks(image) {
  const canvas = document.createElement('canvas');
  canvas.width = LOOK_WIDTH;
  canvas.height = Math.max(1, Math.min(600, Math.round((image.height / image.width) * LOOK_WIDTH)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return marksOf(ctx.getImageData(0, 0, canvas.width, canvas.height));
}

// a picture that is already on the shelf
export function isCover(image) {
  const seen = marks(image);
  return !isBlank(seen) && !isTextPage(seen);
}

// gives the picture back when it looks like a cover
async function check(blob, strict) {
  const image = await createImageBitmap(blob);
  const seen = isCoverSize(image, strict) && marks(image);
  return seen && !isBlank(seen) && !isTextPage(seen) ? blob : null;
}

// pictures of the first chapters, one after another, and before them the ones whose names say that they are a cover
async function* pictures(book) {
  const items = book.resources?.manifest?.filter(({ mediaType }) => mediaType?.startsWith('image/')) ?? [];
  for (const { id, href } of items.filter((one) => /cover|oblozhka|обложка|titul/i.test(`${one.id} ${one.href}`)).slice(0, 3)) {
    const blob = await Promise.resolve(book.loadBlob?.(href)).catch(() => null);
    if (blob) yield { blob, key: href ?? id };
  }
  for (const section of book.sections.slice(0, CHAPTERS)) {
    try {
      const html = await (await fetch(await section.load())).text();
      const page = new DOMParser().parseFromString(html, 'text/html');
      for (const image of page.querySelectorAll('img, image')) {
        const src = image.getAttribute('src') ?? image.getAttribute('href') ?? image.getAttribute('xlink:href');
        if (/^(blob|data):/.test(src ?? '')) yield { blob: await (await fetch(src)).blob(), key: src };
      }
    } catch {
      // this chapter has no pictures for me
    }
  }
}

// a picture is taken at once. of the pages with words the title page is, a contents page never
async function fromPages(book) {
  let best = null;
  for (let index = 0; index < Math.min(PAGES, book.sections.length); index += 1) {
    const text = await Promise.resolve(book.getPageText?.(index)).catch(() => '');
    if (isContents(text)) continue;
    const picture = await book.getPicture(index, COVER_WIDTH);
    const seen = marks(picture);
    if (isBlank(seen)) continue;
    if (isPicture(seen)) return picture;
    const score = isDense(text) || isTextPage(seen) ? 0 : titleScore(text, seen, titleOf(book));
    if ((score > 0 || index === 0) && score > (best?.score ?? -1)) best = { score, picture };
  }
  return best?.picture ?? null;
}

// null = the file has no cover, the shelf draws one
export async function findCover(book) {
  if (book.getPicture) return fromPages(book);
  const own = await Promise.resolve(book.getCover?.()).catch(() => null);
  if (own && (await check(own, false).catch(() => null))) return own;
  for await (const { blob } of pictures(book)) {
    const found = await check(blob, true).catch(() => null);
    if (found) return found;
  }
  return null;
}

// for a reader who chooses: the first pages, or the pictures from the first chapters
export async function* coverChoices(book, most = 12) {
  if (book.getPicture) {
    for (let index = 0; index < Math.min(most, book.sections.length); index += 1) yield await book.getPicture(index, COVER_WIDTH);
    return;
  }
  const own = await Promise.resolve(book.getCover?.()).catch(() => null);
  if (own) yield own;
  const known = new Set();
  for await (const { blob, key } of pictures(book)) {
    if (known.has(key) || known.size >= most) continue;
    known.add(key);
    const image = await createImageBitmap(blob).catch(() => null);
    if (image && Math.min(image.width, image.height) >= 90 && blob.size !== own?.size) yield blob;
  }
}

const COLORS = [['#24405c', '#f2e6cf'], ['#5a2f36', '#f4e7dc'], ['#2f4a3d', '#efe9d2'], ['#4a3c63', '#efe6f4'], ['#7a4a26', '#fbefdc'], ['#e9dcc3', '#3a2f26']];

function wrap(ctx, text, width) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (lines.at(-1) && ctx.measureText(longer).width > width) lines.push(word);
    else lines[lines.length - 1] = longer;
  }
  return lines;
}

// a calm cover with the title and the author. turn = the next colors
export async function drawCover(title, author, turn = 0) {
  const [width, height] = [540, 810];
  const sharp = COVER_WIDTH / width;
  const canvas = Object.assign(document.createElement('canvas'), { width: COVER_WIDTH, height: height * sharp });
  const ctx = canvas.getContext('2d');
  ctx.scale(sharp, sharp);
  const [paper, ink] = COLORS[turn % COLORS.length];
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, width - 60, height - 60);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  const font = getComputedStyle(document.documentElement).getPropertyValue('--serif') || 'Georgia, serif';
  let size = 64;
  let lines;
  do { // a long title takes smaller letters
    ctx.font = `600 ${size}px ${font}`;
    lines = wrap(ctx, title, width - 160);
    size -= 4;
  } while (size > 24 && (lines.length * size * 1.25 > 400 || lines.some((line) => ctx.measureText(line).width > width - 150)));
  const step = (size + 4) * 1.22;
  lines.slice(0, 12).forEach((line, i) => ctx.fillText(line, width / 2, 190 + i * step, width - 150));
  ctx.globalAlpha = 0.8;
  ctx.font = `400 30px ${font}`;
  wrap(ctx, author ?? '', width - 180).slice(0, 2).forEach((line, i) => ctx.fillText(line, width / 2, height - 120 + i * 38, width - 150));
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}
