// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a cover from a site. some of them are blank sheets, title pages or strips, so every one is looked at and the next is taken
import { foundCover } from '#api/finderApi.js';
import { isCoverSize } from '../utils/coverLook.js';
import { firstGood } from '../utils/firstGood.js';
import { isCover } from './coverFinder.js';

const SLOW = 2500; // ms, then the next one is asked too

async function load(id, small) {
  const blob = await foundCover(id, small);
  const image = await createImageBitmap(blob);
  const isGood = isCoverSize(image) && isCover(image);
  const isUpright = image.height > image.width * 1.15;
  image.close();
  if (!isGood) throw new Error('not a cover');
  return { blob, isUpright };
}

// gives { id, blob } of the first good one. known = Map of the loaded ones, the same picture is not asked for twice
export function firstCover(ids, small, known = new Map()) {
  const look = async (id) => {
    const key = `${id} ${small}`;
    if (!known.has(key)) known.set(key, load(id, small));
    return { id, ...await known.get(key) };
  };
  // square ones are of recordings and short retellings, they are only for a book that has nothing else
  const upright = async (id) => {
    const cover = await look(id);
    if (!cover.isUpright) throw new Error('not like a book');
    return cover;
  };
  return firstGood(ids, upright, SLOW).catch(() => firstGood(ids, look, SLOW));
}

// a big picture can be missing where the small one is
export const bestCover = (ids, known) => firstCover(ids, false, known).catch(() => firstCover(ids, true, known));
