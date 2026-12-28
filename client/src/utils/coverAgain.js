// SPDX-License-Identifier: AGPL-3.0-or-later
// the covers were 360 px wide before, a big shelf needs more. they are taken from the files again
import { shrinkCover } from '../reader/engine.js';

const OLD_WIDTH = 360;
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

// null = the cover stays: it is big enough, the reader has chosen another one or the file has nothing better.
// open gives the book, a file is not opened for a cover that is already big. saved gives the picture of the shelf
export async function biggerCover(open, saved) {
  try {
    if ((await createImageBitmap(await saved())).width > OLD_WIDTH) return null;
    const jpeg = await shrinkCover(await (await open()).getCover());
    const found = await createImageBitmap(jpeg);
    const old = await createImageBitmap(await saved()); // once more: the reader could change it while the file was opened
    return found.width > old.width && old.width <= OLD_WIDTH && sameCover(brightnessOf(old), brightnessOf(found)) ? jpeg : null;
  } catch {
    return null;
  }
}
