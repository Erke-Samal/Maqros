// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// Finds the empty margins of a page in a pdf, djvu or cbz, so the text can be bigger on the same screen.
// A box is [left, top, right, bottom], parts of the page from 0 to 1.
// All pages of a book get one common box, or the text would change its size on every turn. A page with more on it
// than the others (a cover, a wide table) gets a bigger box, so nothing is ever cut.
const WIDTH = 400; // the page is measured on a small picture of it
const SAMPLES = 5; // left and right pages are measured apart, their margins are different
const AIR = [0.018, 0.012]; // a thin margin stays, letters don't touch the edge of the screen or the other page

// the box around everything that is not paper. null = an empty page
export function contentBox({ data, width, height }) {
  const light = new Uint8Array(width * height);
  const count = new Uint32Array(256);
  for (let i = 0; i < light.length; i++) {
    light[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
    count[light[i]]++;
  }
  const paper = count.indexOf(Math.max(...count)); // the paper of a scan can be yellow, and a cover can be black
  const rows = new Uint32Array(height);
  const columns = new Uint32Array(width);
  for (let i = 0; i < light.length; i++) {
    if (Math.abs(light[i] - paper) < 40) continue;
    rows[Math.floor(i / width)]++;
    columns[i % width]++;
  }
  const used = (n) => n > 1; // one dot is dust
  const [left, top] = [columns.findIndex(used), rows.findIndex(used)];
  if (left < 0 || top < 0) return null;
  return [left / width, top / height, (columns.findLastIndex(used) + 1) / width, (rows.findLastIndex(used) + 1) / height];
}

export const around = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

// the box of most pages: the most distant edge is not taken, it can be a picture or a dirty scan
export function commonBox(boxes) {
  const edge = (side, order) => boxes.map((box) => box[side]).sort(order)[Math.min(1, boxes.length - 1)];
  const small = (a, b) => a - b;
  const big = (a, b) => b - a;
  return [edge(0, small), edge(1, small), edge(2, big), edge(3, big)];
}

const withAir = ([left, top, right, bottom]) => [
  Math.max(0, left - AIR[0]), Math.max(0, top - AIR[1]), Math.min(1, right + AIR[0]), Math.min(1, bottom + AIR[1]),
];

export function pixels(picture) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = Math.max(1, Math.round((WIDTH * picture.height) / picture.width));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close?.();
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

// ten pages take half a second, so the common boxes are measured only when the book is cropped for the first time
function remembered(key) {
  try {
    const boxes = JSON.parse(localStorage.getItem(key));
    return boxes?.length === 2 ? boxes : null;
  } catch {
    return null;
  }
}

// gives a function: number of a page -> promise of its box. getPicture(index, width) = a small picture of the page
// key = the name for the common boxes in the memory of the browser
export function cropper({ sections, getPicture }, key) {
  const measured = new Map();
  const own = (index) => {
    if (!measured.has(index)) measured.set(index, getPicture(index, WIDTH).then(pixels).then(contentBox).catch(() => [0, 0, 1, 1]));
    return measured.get(index);
  };
  let common; // promise of [box of even pages, box of odd pages]

  async function measureCommon(side) {
    const pages = sections.map((_, index) => index).filter((index) => index % 2 === side);
    const step = pages.length / SAMPLES; // from the middle of every part, the first pages are special
    const samples = step < 1 ? pages : Array.from({ length: SAMPLES }, (_, i) => pages[Math.floor((i + 0.5) * step)]);
    const boxes = (await Promise.all(samples.map(own))).filter(Boolean);
    return boxes.length ? commonBox(boxes) : null;
  }

  async function findCommon() {
    const known = remembered(key);
    if (known) return known;
    const boxes = await Promise.all([measureCommon(0), measureCommon(1)]);
    try {
      localStorage.setItem(key, JSON.stringify(boxes));
    } catch {
      // no place for it, next time it is measured again
    }
    return boxes;
  }

  let next;
  return async (index) => {
    common ??= findCommon();
    const [boxes, box] = await Promise.all([common, own(index)]);
    const usual = boxes[index % 2];
    // the next pages are measured while you read this one
    clearTimeout(next);
    next = setTimeout(() => [index + 1, index + 2].forEach((page) => page < sections.length && own(page)), 300);
    if (!usual) return [0, 0, 1, 1];
    return withAir(box ? around(usual, box) : usual);
  };
}
