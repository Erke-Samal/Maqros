// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one picture of a flowing book: which one was pressed, its own file, and how it is moved and zoomed on the whole screen
import { pngOf } from '../utils/png.js';

export const PICTURES = 'img, svg:not(.maqros-ink), canvas';
const SMALL = 40; // a line between two parts or an icon in the text is not worth a whole screen
const DRAWN = 'path, text, rect, circle, ellipse, line, polyline, polygon, use, foreignObject';
const LOOK = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity', 'opacity', 'stop-color', 'stop-opacity', 'color', 'display', 'visibility', 'font-family', 'font-size', 'font-style', 'font-weight', 'text-anchor', 'dominant-baseline', 'marker-start', 'marker-end'];
const MOST_PARTS = 5000; // of a drawing. asking for the look of every part of a map would take seconds

// null = there is nothing to show. a picture inside of a link belongs to the link
export function pictureAt(target) {
  if (target?.closest?.('a')) return null;
  let picture = target?.closest?.(PICTURES);
  for (let outer = picture; (outer = outer?.parentElement?.closest('svg'));) picture = outer;
  if (!picture || (picture.localName === 'img' && !picture.naturalWidth && !/svg/.test(picture.src))) return null;
  const { width, height } = picture.getBoundingClientRect();
  return Math.min(width, height) < SMALL ? null : picture;
}

// a cover is often an svg around one picture
export function innerImage(element) {
  if (element.localName !== 'svg' || element.querySelector(DRAWN)) return null;
  const images = element.querySelectorAll('image');
  return images.length === 1 ? images[0] : null;
}

export const addressOf = (element) => (element.localName === 'img' ? element.currentSrc || element.src : element.href.baseVal);

export async function loadImage(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

// a drawing becomes a file of its own: it leaves the styles and the pictures of the book, so it takes them along
export async function svgFile(element, box, size = box) {
  const copy = element.cloneNode(true);
  const [from, to] = [element, copy].map((svg) => [svg, ...svg.querySelectorAll('*')]);
  if (from.length <= MOST_PARTS) {
    from.forEach((part, i) => {
      const look = part.ownerDocument.defaultView.getComputedStyle(part);
      to[i].setAttribute('style', `${part.getAttribute('style') ?? ''};${LOOK.map((name) => `${name}:${look.getPropertyValue(name)}`).join(';')}`);
    });
  }
  copy.querySelectorAll('script').forEach((script) => script.remove());
  for (const image of copy.querySelectorAll('image')) {
    const picture = await fetch(image.href.baseVal).then((res) => res.blob()).then(toDataUrl).catch(() => null); // the rest can be seen without it
    if (picture) image.setAttribute('href', picture);
  }
  if (!copy.hasAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', size.width);
  copy.setAttribute('height', size.height);
  return new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' });
}

// books often lie about the type, the first bytes don't
export function endingOf(start, type = '') {
  const has = (text, at = 0) => [...text].every((letter, i) => start[at + i] === letter.charCodeAt(0));
  if (start[0] === 0xff && start[1] === 0xd8) return 'jpg';
  if (has('PNG', 1)) return 'png';
  if (has('GIF8')) return 'gif';
  if (has('RIFF') && has('WEBP', 8)) return 'webp';
  if (has('BM')) return 'bmp';
  if (has('ftypavif', 4)) return 'avif';
  return type.includes('svg') || new TextDecoder().decode(start).includes('<') ? 'svg' : 'jpg';
}

// { blob, ending, url, width, height, sharp }, sharp = a drawing that stays sharp at any size. the url is freed by the one who asked
export async function takePicture(element) {
  const { width, height } = element.getBoundingClientRect(); // the page can be turned while the picture is read
  let blob;
  if (element.localName === 'canvas') blob = pngOf(element);
  else {
    const source = element.localName === 'img' ? element : innerImage(element);
    blob = source ? await fetch(addressOf(source)).then((res) => res.blob()) : await svgFile(element, { width, height });
  }
  const ending = endingOf(new Uint8Array(await blob.slice(0, 256).arrayBuffer()), blob.type);
  const sharp = ending === 'svg';
  if (sharp && !blob.type.includes('svg')) blob = new Blob([blob], { type: 'image/svg+xml' }); // without it the browser shows nothing
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImage(url);
    // a drawing can have no size of its own
    const own = image.naturalWidth && image.naturalHeight && !sharp;
    return { blob, ending, url, sharp, width: own ? image.naturalWidth : width, height: own ? image.naturalHeight : height };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

const MOST_PIXELS = 12_000_000; // they go to the clipboard without packing, 4 bytes each

// the picture on a white paper: other programs show a transparent one on black
export async function drawPicture({ url, width, height, sharp }) {
  const scale = Math.min(sharp ? 3 : 1, Math.sqrt(MOST_PIXELS / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(await loadImage(url), 0, 0, canvas.width, canvas.height);
  return canvas;
}

// the place of a picture: zoom = 1 is the whole picture in the window, x and y = how far its middle is from the middle of the window
export const WHOLE = { zoom: 1, x: 0, y: 0 };

// a small picture grows too, but not until it is only big squares
export function fitted(picture, box) {
  const scale = Math.min(box.width / picture.width, box.height / picture.height, picture.sharp ? Infinity : 2);
  return { width: picture.width * scale, height: picture.height * scale };
}

// every pixel of the picture can be seen as four, and a small one at least 6 times bigger
export const mostZoom = (picture, box) => Math.max(6, (picture.width / fitted(picture, box).width) * 4);

// there is never an empty place beside a picture that is bigger than the window
export function keepIn({ zoom, x, y }, size, box) {
  const [right, down] = [Math.max(0, (size.width * zoom - box.width) / 2), Math.max(0, (size.height * zoom - box.height) / 2)];
  return { zoom, x: Math.min(right, Math.max(-right, x)), y: Math.min(down, Math.max(-down, y)) };
}

// the point under the finger or the mouse stays where it is. point is counted from the middle of the window
export function zoomAt(place, zoom, point, most) {
  const next = Math.min(most, Math.max(1, zoom));
  const ratio = next / place.zoom;
  return { zoom: next, x: point.x - (point.x - place.x) * ratio, y: point.y - (point.y - place.y) * ratio };
}
