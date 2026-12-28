// SPDX-License-Identifier: AGPL-3.0-or-later
// colored folds of light behind the glass. they are painted once and stay a picture: a blur that is counted
// again for every frame is too much for a weak graphics card
const rgb = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// each fold: which color, place across, width, how it bends
const FOLDS = [
  [0, 0.12, 0.62, 0.16, 0.4], [1, 0.55, 0.5, 0.2, 2.1], [2, 0.98, 0.56, 0.17, 3.7], [0, 1.32, 0.46, 0.14, 5.2],
];

const lightOf = ([, place, wide, bend, phase], along, across) => {
  const d = (across - place + bend * Math.sin(along * 3.1 + phase)) / wide;
  // a fold of silk: one edge is sharp, the other one melts away
  return smooth((d + 0.12) / 0.2) * smooth(1 - d) * (0.62 + 0.38 * Math.sin(along * 2.3 + phase * 1.7));
};
const alongOf = (u, v) => u * 0.55 - v * 0.85;
const acrossOf = (u, v) => u * 0.95 + v * 0.62;

// power = share of the brightest color over the background, never more: letters are counted for it
export function paintAurora(canvas, { bg, glows, power }) {
  const { width, height } = canvas;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  const back = rgb(bg);
  const colors = glows.map(rgb);
  let at = 0;
  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const along = alongOf(u, v);
      const across = acrossOf(u, v);
      let sum = 0;
      let [r, g, b] = [0, 0, 0];
      for (const fold of FOLDS) {
        const [color] = fold;
        const light = lightOf(fold, along, across);
        sum += light;
        r += colors[color][0] * light;
        g += colors[color][1] * light;
        b += colors[color][2] * light;
      }
      const share = sum && (Math.min(1, sum) * power) / sum;
      const rest = 1 - Math.min(1, sum) * power;
      const grain = Math.random() - 0.5; // without it a slow change of color is seen as stripes
      image.data[at] = back[0] * rest + r * share + grain;
      image.data[at + 1] = back[1] * rest + g * share + grain;
      image.data[at + 2] = back[2] * rest + b * share + grain;
      image.data[at + 3] = 255;
      at += 4;
    }
  }
  context.putImageData(image, 0, 0);
}

// the light that moves is made of wider folds: they are weaker, and a part of them is always behind the window
const WIDE = [[0, 0.04, 0.95, 0.16, 0.4], [1, 0.5, 0.95, 0.2, 2.1], [2, 0.92, 0.9, 0.17, 3.7], [0, 1.3, 0.8, 0.14, 5.2]];

// the folds of one color on a clear picture. share = the most it may hide of what is behind it
export function paintLayer(canvas, { color, layer, share }) {
  const { width, height } = canvas;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  const folds = WIDE.filter(([one]) => one === layer);
  const [r, g, b] = rgb(color);
  let at = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const along = alongOf(x / width, y / height);
      const across = acrossOf(x / width, y / height);
      let sum = 0;
      for (const fold of folds) sum += lightOf(fold, along, across);
      image.data[at] = r;
      image.data[at + 1] = g;
      image.data[at + 2] = b;
      image.data[at + 3] = Math.min(1, sum * 1.6) * share * 255 - Math.random(); // the noise only takes light away
      at += 4;
    }
  }
  context.putImageData(image, 0, 0);
}

let last;

export async function auroraPicture(colors) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 960, height: 600 });
  paintAurora(canvas, colors);
  const file = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const old = last;
  last = URL.createObjectURL(file);
  if (old) setTimeout(() => URL.revokeObjectURL(old), 2000); // the page may still show it
  return last;
}
