// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// cuts a piece out of the open page: a formula, a drawing. rect = what the reader has drawn, in pixels of the window
import { PICTURES, addressOf, innerImage, loadImage, svgFile } from './picture.js';

const LONGEST = 1600; // pixels of the picture
const PAGE = 3200; // a page is not drawn bigger than this, it takes too much memory

const areaOf = (box) => Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);

export const common = (a, b) => ({
  left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom),
});

// the one that has most of the drawn rectangle, items = [{ box }]
export function biggest(items, rect) {
  const best = items.map((item) => ({ ...item, cut: common(item.box, rect) })).sort((a, b) => areaOf(b.cut) - areaOf(a.cut))[0];
  return best && areaOf(best.cut) > 0 ? best : null;
}

// the rectangle as parts of the page, from 0 to 1
export function partOf(box, cut) {
  const [width, height] = [box.right - box.left, box.bottom - box.top];
  return { x: (cut.left - box.left) / width, y: (cut.top - box.top) / height, width: (cut.right - cut.left) / width, height: (cut.bottom - cut.top) / height };
}

// a transparent picture must not get a black paper
async function toJpeg(source, part, size) {
  const [x, y, width, height] = [part.x * size.width, part.y * size.height, part.width * size.width, part.height * size.height];
  const scale = Math.min(1, LONGEST / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  source.close?.();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), 'image/jpeg', 0.92);
  });
}

// the clipboard of a computer wants the points of the picture
export async function toCanvas(jpeg) {
  const image = await createImageBitmap(jpeg);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.width, image.height];
  canvas.getContext('2d').drawImage(image, 0, 0);
  image.close();
  return canvas;
}

// a picture inside of a text is taken whole
async function drawElement(element, box) {
  const whole = { x: 0, y: 0, width: 1, height: 1 };
  if (element.localName === 'canvas') return toJpeg(element, whole, element);
  const source = element.localName === 'img' ? element : innerImage(element);
  if (source) {
    const image = await loadImage(addressOf(source));
    const [width, height] = [image.naturalWidth || box.width, image.naturalHeight || box.height];
    return toJpeg(image, whole, { width, height });
  }
  const scale = Math.max(1, Math.min(3, LONGEST / Math.max(box.width, box.height)));
  const size = { width: box.width * scale, height: box.height * scale };
  const url = URL.createObjectURL(await svgFile(element, box, size));
  try {
    return await toJpeg(await loadImage(url), whole, size);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// where a box inside of an iframe is in the window
function inWindow(box, doc) {
  const iframe = doc.defaultView.frameElement;
  const frame = iframe.getBoundingClientRect();
  const scale = frame.width / iframe.offsetWidth || 1;
  return {
    left: frame.left + box.left * scale, top: frame.top + box.top * scale, right: frame.left + box.right * scale, bottom: frame.top + box.bottom * scale,
    width: box.width, height: box.height,
  };
}

// a page that is a picture gives exactly the drawn piece. gives { index, jpeg } or null
export async function cutPage(book, pages, rect) {
  const page = biggest(pages.map(({ doc, index }) => ({ index, box: doc.defaultView.frameElement.getBoundingClientRect() })), rect);
  if (!page) return null;
  const part = partOf(page.box, page.cut);
  const width = Math.round(Math.min(PAGE, Math.max(1200, LONGEST / part.width)));
  const picture = await book.getPicture(page.index, width);
  return { index: page.index, jpeg: await toJpeg(picture, part, picture) };
}

// where the page under the rectangle is in the window, or null
export const pageBox = (pages, rect) => biggest(pages.map(({ doc }) => ({ box: doc.defaultView.frameElement.getBoundingClientRect() })), rect)?.box ?? null;

function pictureUnder(contents, rect) {
  const found = contents.flatMap(({ doc, index }) => (doc ? [...doc.querySelectorAll(PICTURES)] : [])
    .filter((element) => !element.parentElement?.closest('svg'))
    .map((element) => ({ index, element, box: inWindow(element.getBoundingClientRect(), doc) })));
  return biggest(found, rect);
}
export const pictureBox = (contents, rect) => pictureUnder(contents, rect)?.box ?? null;

// in a flowing text: the picture under the rectangle. gives { index, element, jpeg } or null
export async function cutElement(contents, rect) {
  const best = pictureUnder(contents, rect);
  return best && { index: best.index, element: best.element, jpeg: await drawElement(best.element, best.box) };
}
