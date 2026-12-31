// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// many comics and manga are saved as a pdf, and nothing in the file says so. this looks at a few pages:
// a drawn page has big dark or colored places, a page of text is light gray everywhere
import { pixels } from './crop.js';

const SAMPLES = 5;
const CELL = 16; // px of a small picture of the page
const STRONG = 70; // how far the color of a cell is from the paper, a cell full of letters has less
const DRAWN = 0.1; // the part of such cells
const TEXT = 500; // letters on a page, a comic has only a few in its balloons
const TALL = 2.2; // height for width, a page of a webtoon

const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

// which part of the page is painted and not written, 0..1
export function paintedPart({ data, width, height }) {
  const count = new Uint32Array(4096);
  const name = (i) => ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
  for (let i = 0; i < data.length; i += 4) count[name(i)]++;
  const usual = count.indexOf(Math.max(...count)); // the paper of a scan can be yellow
  const paper = [usual >> 8, (usual >> 4) & 15, usual & 15].map((part) => part * 16 + 8);
  let cells = 0;
  let strong = 0;
  for (let top = 0; top + CELL <= height; top += CELL) {
    for (let left = 0; left + CELL <= width; left += CELL) {
      const sum = [0, 0, 0];
      for (let y = top; y < top + CELL; y++) for (let x = left; x < left + CELL; x++) for (let c = 0; c < 3; c++) sum[c] += data[(y * width + x) * 4 + c];
      cells++;
      if (sum.some((all, c) => Math.abs(all / CELL ** 2 - paper[c]) > STRONG)) strong++;
    }
  }
  return cells ? strong / cells : 0;
}

// { drawn: is it a comic, tall: is it a webtoon }. comics from archives are only measured
export async function comicLook({ sections, getPicture, getPageText }, isKnown) {
  const all = Array.from({ length: SAMPLES }, (_, i) => Math.floor(((i + 0.5) * sections.length) / SAMPLES));
  const pages = [...new Set(all)];
  if (isKnown) {
    const sizes = await Promise.all(pages.map((index) => sections[index].getPictureSize?.() ?? { width: 1, height: 1 }));
    return { drawn: true, tall: middle(sizes.map(({ width, height }) => (width ? height / width : 1))) > TALL };
  }
  if (!getPicture) return { drawn: false, tall: false };
  const letters = [];
  for (const index of pages) letters.push(((await getPageText?.(index).catch(() => '')) ?? '').replace(/\P{L}/gu, '').length);
  if (middle(letters) > TEXT) return { drawn: false, tall: false };
  const shapes = [];
  const parts = [];
  for (const index of pages) {
    const picture = pixels(await getPicture(index, 400));
    shapes.push(picture.height / picture.width);
    parts.push(paintedPart(picture));
  }
  const shape = middle(shapes);
  if (shape < 1 && middle(letters) > 20) return { drawn: false, tall: false }; // slides of a talk
  const drawn = middle(parts) > DRAWN;
  return { drawn, tall: drawn && shape > TALL };
}
