// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the picture behind the pages: how the reader wants it, and the colors in it
import { brightness, mix, reach } from './colors.js';

// blur 0..100, zoom in %, x and y = which part is seen, in %. fit: fill, whole or tiles
export const PHOTO = { blur: 0, gray: false, zoom: 100, x: 50, y: 50, fit: 'fill' };
export const FITS = ['fill', 'whole', 'tiles'];

const between = (value, from, to, usual) => (Number.isFinite(value) ? Math.round(Math.min(to, Math.max(from, value))) : usual);
export const cleanPhoto = (photo) => ({
  blur: between(photo?.blur, 0, 100, PHOTO.blur),
  gray: photo?.gray === true,
  zoom: between(photo?.zoom, 50, 300, PHOTO.zoom),
  x: between(photo?.x, 0, 100, PHOTO.x),
  y: between(photo?.y, 0, 100, PHOTO.y),
  fit: FITS.includes(photo?.fit) ? photo.fit : PHOTO.fit,
});

// the css does the place and the size, only this is painted into the picture. '' = the file as it is
export function recipeOf({ blur, gray, zoom, x, y, fit }) {
  const near = fit === 'fill' && zoom > 100;
  return blur || gray || near ? JSON.stringify([blur, gray, ...(near ? [zoom, x, y] : [])]) : '';
}
export const sizeOf = ({ fit, zoom }) => ({ fill: 'cover', whole: 'contain', tiles: `${Math.round(zoom * 2.4)}px auto` })[fit];

const canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });
function copy(from, width, height) {
  const canvas = canvasOf(width, height);
  const paint = canvas.getContext('2d');
  paint.imageSmoothingQuality = 'high';
  paint.drawImage(from, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// WebKitGTK has no ctx.filter: the picture is made small in steps and then big again, that is a soft blur
function blurred(from, blur) {
  const width = Math.max(6, from.width / (1 + (blur / 100) ** 1.5 * (from.width / 8)));
  let now = from;
  while (now.width / 2 > width) now = copy(now, now.width / 2, now.height / 2);
  now = copy(now, width, (width * from.height) / from.width);
  while (now.width * 2 < from.width) now = copy(now, now.width * 2, now.height * 2);
  return copy(now, from.width, from.height);
}

const MOST_BLURRED = 1280; // nobody sees more in a soft picture

export async function bake(file, { blur, gray, zoom, x, y, fit }) {
  const bitmap = await createImageBitmap(file);
  const near = fit === 'fill' ? Math.max(1, zoom / 100) : 1;
  const [width, height] = [bitmap.width / near, bitmap.height / near];
  const small = Math.min(1, (blur ? MOST_BLURRED : Infinity) / Math.max(width, height));
  let canvas = canvasOf(width * small, height * small);
  canvas.getContext('2d').drawImage(bitmap, ((bitmap.width - width) * x) / 100, ((bitmap.height - height) * y) / 100, width, height, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  if (blur) canvas = blurred(canvas, blur);
  if (gray) {
    const paint = canvas.getContext('2d');
    paint.globalCompositeOperation = 'saturation';
    paint.fillStyle = '#808080';
    paint.fillRect(0, 0, canvas.width, canvas.height);
  }
  return new Promise((resolve, reject) => { canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('this file is not a picture'))), 'image/jpeg', 0.88); });
}

const hex = (values) => `#${values.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

// pixels = r g b a, r g b a … of a small copy. the background is the usual color of the picture, the accent is the brightest group of its colors
export function colorsOfPixels(pixels) {
  const all = [0, 0, 0];
  const groups = Array.from({ length: 12 }, () => ({ weight: 0, sum: [0, 0, 0] })); // 30 degrees of hue each
  let count = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    rgb.forEach((v, k) => { all[k] += v; });
    count += 1;
    const [high, low] = [Math.max(...rgb), Math.min(...rgb)];
    const color = high - low;
    if (color < 24) continue;
    const [r, g, b] = rgb;
    const hue = high === r ? ((g - b) / color + 6) % 6 : high === g ? (b - r) / color + 2 : (r - g) / color + 4;
    const group = groups[Math.floor(hue * 2) % 12];
    const weight = (color / 255) ** 2;
    group.weight += weight;
    rgb.forEach((v, k) => { group.sum[k] += v * weight; });
  }
  if (!count) return null;
  const usual = hex(all.map((v) => v / count));
  const best = groups.reduce((a, b) => (b.weight > a.weight ? b : a));
  const dark = brightness(usual) < 0.2;
  const bg = dark ? mix(usual, '#08080a', 0.72) : mix(usual, '#ffffff', 0.86);
  const text = reach(dark ? mix('#ffffff', usual, 0.08) : mix('#17171a', usual, 0.12), [bg], 9);
  // a gray picture has no bright color, then the accent is as the text, only softer
  const accent = reach(best.weight > count * 0.002 ? hex(best.sum.map((v) => v / best.weight)) : mix(text, bg, 0.3), [bg], 4.5);
  return { bg, text, accent };
}

export async function colorsOfPicture(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = copy(bitmap, 64, 64);
  bitmap.close();
  return colorsOfPixels(canvas.getContext('2d').getImageData(0, 0, 64, 64).data);
}
