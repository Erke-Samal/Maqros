// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// covers of the time before are taken from the files again: they were 360 and then 540 px wide, and some of them are not covers at all
import { findCover, isCover } from '../reader/coverFinder.js';
import { shrinkCover } from '../reader/engine.js';

const OLD_WIDTH = 540;
const [WIDTH, HEIGHT] = [16, 24];

// two lists of brightness. another jpeg changes a picture a little, another cover changes it a lot
export function sameCover(a, b) {
  if (!a.length || a.length !== b.length) return false;
  return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length <= 12;
}

// every dot counts: a browser that makes a picture small by itself loses thin lines, and a drawing looks like another one
function brightnessOf(image) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.width, image.height];
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, image.width, image.height);
  const [sums, counts] = [new Float64Array(WIDTH * HEIGHT), new Uint32Array(WIDTH * HEIGHT)];
  for (let i = 0; i < data.length; i += 4) {
    const [x, y] = [(i / 4) % image.width, Math.floor(i / 4 / image.width)];
    const cell = Math.floor((y * HEIGHT) / image.height) * WIDTH + Math.floor((x * WIDTH) / image.width);
    sums[cell] += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    counts[cell] += 1;
  }
  return Uint8Array.from(sums, (sum, cell) => sum / counts[cell]);
}

const isSame = (a, b) => sameCover(brightnessOf(a), brightnessOf(b));

// null = the cover stays: it is good enough, the reader has chosen another one or the file has nothing better.
// open gives the book. saved gives the picture of the shelf, null = there is none
export async function betterCover(open, saved) {
  try {
    if (!saved) {
      const found = await findCover(await open());
      return found && await shrinkCover(found);
    }
    const old = await createImageBitmap(await saved());
    const small = old.width <= OLD_WIDTH;
    if (!small && isCover(old)) return null; // the file is not opened for it
    const book = await open();
    const [first, best] = [await shrinkCover(await book.getCover()), await findCover(book)];
    const now = await createImageBitmap(await saved()); // once more: the reader could change it while the file was opened
    if (now.width !== old.width || !isSame(old, now) || !isSame(now, await createImageBitmap(first))) return null; // it is not from the file
    const jpeg = best ? await shrinkCover(best) : first;
    const found = await createImageBitmap(jpeg);
    return !isSame(now, found) || found.width > now.width ? jpeg : null;
  } catch {
    return null;
  }
}
