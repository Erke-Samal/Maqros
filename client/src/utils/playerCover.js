// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the picture for the player of the system. Android and the desktop take the colors of their panel from it, so the cover
// stands whole on the color of the theme. a book without a picture gets the same drawn cover as on the shelf
import { coverUrl, getCover } from '#api/libraryApi.js';
import { FORMATS } from './bookFiles.js';
import { insideOf, marginOf } from './coverLook.js';
import { linesOf, titleSize } from './coverTitle.js';
import { textHue } from './format.js';

const SIZE = 512; // px
const MARGIN = 24;
const PATTERNS = 8; // as in BookCover.jsx
const [WIDE, HIGH] = [100, 150]; // a drawn cover. its sizes are those of .cover-drawn in index.css, in cqw
const SIDE = 15;
const TEXT = 74;

const white = (part) => `rgb(255 255 255 / ${part})`;

// the same eight as .cover-drawn-0 and the others
function pattern(ctx, number) {
  const disc = (x, y, rx, ry, part) => {
    ctx.fillStyle = white(part);
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    ctx.fill();
  };
  const ring = (x, y, r, width, part) => {
    ctx.strokeStyle = white(part);
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.stroke();
  };
  [
    () => { disc(105, 117, 53, 53, 0.12); disc(80, 156, 52, 52, 0.09); },
    () => {
      const sky = ctx.createLinearGradient(-1.6, 1.2, 101.6, 148.8);
      for (const [from, to, part] of [[0.583, 0.7, 0.08], [0.763, 0.84, 0.12]]) {
        for (const [at, color] of [[from, 0], [from, part], [to, part], [to, 0]]) sky.addColorStop(at, white(color));
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, WIDE, HIGH);
    },
    () => { ctx.strokeStyle = white(0.28); ctx.lineWidth = 0.5; ctx.strokeRect(10, 5, 85, 140); },
    () => [[29, 0.12], [39, 0.1], [49.5, 0.07]].forEach(([r, part]) => ring(104, 75, r, 0.9, part)),
    () => { disc(74, 93, 10.7, 10.7, 0.19); disc(90, 150, 90, 48, 0.11); disc(25, 162, 90, 45, 0.18); },
    () => {
      ctx.fillStyle = white(0.09);
      for (let i = 0; i < 20; i += 1) {
        ctx.beginPath();
        ctx.moveTo(72, 111);
        ctx.arc(72, 111, 200, (i * Math.PI) / 10, ((i + 0.5) * Math.PI) / 10);
        ctx.fill();
      }
    },
    () => [[30, 0.17], [46, 0.14], [62, 0.11], [77, 0.08]].forEach(([r, part]) => ring(50, 150, r, 2.8, part)),
    () => { ctx.fillStyle = white(0.18); ctx.fillRect(0, 108, WIDE, 0.75); ctx.fillStyle = 'rgb(0 0 0 / 0.14)'; ctx.fillRect(0, 111, WIDE, 39); },
  ][number]();
}

async function drawn({ title, author, format }, style, scale) {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(WIDE * scale), height: Math.round(HIGH * scale) });
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const number = (name) => Number.parseFloat(style.getPropertyValue(name)) || 0;
  const tone = number('--cover-from') + (textHue(title) % (number('--cover-span') || 360));
  const ground = ctx.createLinearGradient(20, -7.3, 80, 157.3); // 160deg
  ground.addColorStop(0, `hsl(${tone} ${number('--cover-s')}% ${number('--cover-top')}%)`);
  ground.addColorStop(1, `hsl(${tone + 25} ${number('--cover-s') + 6}% ${number('--cover-bottom')}%)`);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, WIDE, HIGH);
  pattern(ctx, textHue(`${title}${author ?? ''}`) % PATTERNS);
  ctx.fillStyle = 'rgb(0 0 0 / 0.2)'; // the spine
  ctx.fillRect(0, 0, 5.4, HIGH);
  ctx.fillStyle = white(0.2);
  ctx.fillRect(5.4, 0, 0.6, HIGH);

  const size = titleSize(title);
  const [letters, plain] = [`700 ${size}px ${style.getPropertyValue('--book-font') || 'serif'}`, getComputedStyle(document.body).fontFamily];
  await document.fonts.load(letters, title).catch(() => {}); // another font is better than no cover
  const measure = (text) => ctx.measureText(text).width;
  ctx.textBaseline = 'top';
  ctx.font = `600 6.5px ${plain}`;
  ctx.fillStyle = white(0.75);
  ctx.fillText(FORMATS[format] ?? '', SIDE, 14);
  ctx.fillStyle = white(0.55);
  ctx.fillRect(SIDE, 29, 14, 0.4);
  ctx.font = letters;
  ctx.fillStyle = '#fff';
  linesOf(title, measure, TEXT, 7).forEach((line, i) => ctx.fillText(line, SIDE, 36 + i * size * 1.2));
  ctx.font = `7px ${plain}`;
  ctx.fillStyle = white(0.85);
  const names = linesOf(author ?? '', measure, TEXT, 2);
  names.forEach((line, i) => ctx.fillText(line, SIDE, 138 - (names.length - i) * 9.5));
  return canvas;
}

async function draw(book, style) {
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = style.getPropertyValue('--window').trim() || '#fff';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const photo = book.hasCover ? await getCover(book.id).then(createImageBitmap).catch(() => null) : null;
  const cover = photo ?? (await drawn(book, style, (SIZE - 2 * MARGIN) / HIGH));
  const margin = marginOf(cover, MARGIN);
  const { x, y, width, height } = insideOf(cover, SIZE, margin);
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, margin && 12);
  ctx.save();
  ctx.shadowColor = 'rgb(0 0 0 / 0.35)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  ctx.fill();
  ctx.restore();
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cover, x, y, width, height);
  photo?.close();
  return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
}

let last = { key: null, art: null };

// { color, art }, the art is base64 of a jpeg. the same book in the same theme is drawn once
export function playerLook(book) {
  const style = getComputedStyle(document.documentElement);
  const color = style.getPropertyValue('--accent').trim();
  const key = JSON.stringify([book.title, book.author, book.hasCover && coverUrl(book.id), ...['--window', '--cover-from', '--cover-s', '--cover-top'].map((name) => style.getPropertyValue(name)), book.id]);
  if (last.key !== key) {
    last = { key, art: null };
    const mine = last;
    mine.ready = draw(book, style).then((art) => { mine.art = art; });
  }
  return { color, art: last.art, ready: last.ready };
}
