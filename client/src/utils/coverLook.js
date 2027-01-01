// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// is this picture a cover? files from everywhere call a contents page, a blank sheet or a tiny logo a cover
const INK = 48; // how far from the paper a dot has to be, of 255
const CONTENTS = /^[\s\d.–—-]*(table of contents|contents|оглавление|содержание|зміст|мазмұны|inhalt(sverzeichnis)?|table des matières|índice|spis treści|目录|目次)(?=[\s\d.…:]|$)/iu;

// "Chapter one ........ 7" some times, or the word itself on top
export function isContents(text) {
  if (!text) return false;
  return CONTENTS.test(text.trim()) || (text.match(/(?:[.·…]\s?){4,}\s*\d+/gu) ?? []).length >= 4;
}
export const isDense = (text) => (text ?? '').replace(/\P{L}/gu, '').length > 900;

// what a small picture of a page is made of. all parts are from 0 to 1, lines = how many rows of text go one under another
export function marksOf({ data, width, height }) {
  const levels = new Uint32Array(16);
  const gray = new Uint8Array(width * height);
  let colored = 0;
  for (let i = 0; i < gray.length; i += 1) {
    const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    levels[gray[i] >> 4] += 1;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 44) colored += 1;
  }
  const paper = levels.indexOf(Math.max(...levels)) * 16 + 8;
  let ink = 0;
  let lines = 0;
  let solid = 0; // the highest piece without a free row: a picture
  let run = 0;
  let inside = false;
  for (let y = 0; y < height; y += 1) {
    let dots = 0;
    for (let x = 0; x < width; x += 1) if (Math.abs(gray[y * width + x] - paper) > INK) dots += 1;
    ink += dots;
    const full = dots > width * 0.03;
    if (full && !inside) lines += 1;
    inside = full;
    run = full ? run + 1 : 0;
    solid = Math.max(solid, run);
  }
  return { ink: ink / gray.length, colored: colored / gray.length, lines, solid: solid / height };
}

export const isBlank = ({ ink }) => ink < 0.003;
export const isTextPage = ({ ink, colored, lines, solid }) => lines >= 16 && solid < 0.14 && colored < 0.08 && ink > 0.02 && ink < 0.4;
export const isPicture = ({ colored, solid }) => solid > 0.25 || colored > 0.1;

const NOTICE = /project gutenberg|transcriber|isbn|all rights reserved|creative commons|все права защищены|(?<!\p{L})(УДК|ББК)(?!\p{L})/iu;
const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
// a page with a few words: 0 = something about rights, 1 = a line, 3 and more = it names the book
export function titleScore(text, { lines }, title) {
  if (NOTICE.test(text ?? '')) return 0;
  const [names, there] = [words(title), new Set(words(text ?? ''))];
  const named = names.length > 0 && names.filter((word) => there.has(word)).length * 2 >= names.length;
  return 1 + (named ? 2 : 0) + (lines >= 4 ? 1 : 0);
}

// strict = nobody has said that it is a cover, so it has to have the form of a book too
export function isCoverSize({ width, height }, strict = false) {
  const form = height / width;
  return strict ? Math.min(width, height) >= 200 && form >= 1.1 && form <= 2 : Math.min(width, height) >= 90 && form >= 0.6 && form <= 2.6;
}

// every book stands on the shelf as 2:3. a picture of this form fills it. another one is not cut, letters often stand near the edge:
// 'edge' and 'sides' = what is left above and below, or beside it, is narrow and takes the colors of its edge. 'whole' = a square
// one, it stands over its own colors
export function fitOf({ width, height }) {
  const form = (width / height) * 1.5;
  const same = Math.min(form, 1 / form);
  if (same > 0.97) return 'fill';
  if (same <= 0.84) return 'whole';
  return form > 1 ? 'edge' : 'sides';
}

// a whole cover in the middle of a square
export function insideOf({ width, height }, size, margin) {
  const ratio = (size - 2 * margin) / Math.max(width, height);
  const round = (number) => Math.round(number * 100) / 100;
  const [w, h] = [width * ratio, height * ratio];
  return { x: round((size - w) / 2), y: round((size - h) / 2), width: round(w), height: round(h) };
}

// the covers of recordings are square: such a one fills the picture of the player, a book stands on the color of the theme
export const marginOf = ({ width, height }, margin) => (Math.abs(width / height - 1) < 0.05 ? 0 : margin);
