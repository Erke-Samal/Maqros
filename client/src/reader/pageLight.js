// SPDX-License-Identifier: AGPL-3.0-or-later
// the glass page: soft light in the colors of the theme lies behind the letters of a book
import { glowsOf } from '../themes.js';
import { paintAurora } from '../utils/aurora.js';
import { mix, worst } from '../utils/colors.js';

const NEED = 6; // contrast of the letters on the brightest place of the light

// how strong the light may be, so that the letters stay as easy to read as on plain paper
export function lightOf(paper, theme) {
  const glows = glowsOf(theme);
  let power = paper.kind === 'dark' ? 0.5 : 0.36;
  const letters = () => worst(paper.fg, glows.map((glow) => mix(paper.bg, glow, power)));
  while (power > 0.04 && letters() < NEED) power -= 0.02;
  return { bg: paper.bg, glows, power };
}

// the reader has not said: like the theme of the program
export const hasLight = (settings, theme) => settings.glass ?? theme.glass > 0;

const SIDE = 520; // px, light has no small parts
const hex = (data) => `#${[...data].slice(0, 3).map((part) => part.toString(16).padStart(2, '0')).join('')}`;

// { url, top, foot }: the picture and the colors of its two edges, the bars of a phone take them
export async function paintLight(light) {
  const share = SIDE / Math.max(window.innerWidth, window.innerHeight);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(window.innerWidth * share), height: Math.round(window.innerHeight * share) });
  paintAurora(canvas, light);
  const file = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const row = Object.assign(document.createElement('canvas'), { width: 1, height: canvas.height }).getContext('2d');
  row.drawImage(canvas, 0, 0, 1, canvas.height);
  return { url: URL.createObjectURL(file), top: hex(row.getImageData(0, 0, 1, 1).data), foot: hex(row.getImageData(0, canvas.height - 1, 1, 1).data) };
}
