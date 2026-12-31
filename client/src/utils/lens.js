// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the edge of a piece of glass: rounded like a drop, so it bends the light that lies behind it and shines where it looks
// at the lamp. it is counted once for the size and the place of a window and stays a picture, a frame costs nothing
const GLASS = 1.5; // how much glass bends light
const DEEP = 20; // px, how high the drop is. more = the colors at the edge come from farther away
export const RIM = 13; // px, how wide the bent edge is

// the height of a drop from its edge (0) to its flat middle (1) is a squircle, this is how steep it is there
export const slopeOf = (t) => {
  const rest = 1 - Math.min(1, Math.max(0.004, t));
  return rest ** 3 / (1 - rest ** 4) ** 0.75;
};

// how far a straight ray goes aside inside the glass, px
export function shiftOf(t) {
  const lean = Math.atan(slopeOf(t) * 1.1);
  return DEEP * Math.tan(lean - Math.asin(Math.sin(lean) / GLASS));
}

// how much of the light is mirrored and not let through: glass that is seen from the side is a mirror
export const mirrorOf = (t) => 0.04 + 0.96 * (1 - Math.cos(Math.atan(slopeOf(t) * 1.1))) ** 5;

// how deep a point lies inside a box with round corners, and which way the edge is from there
export function edgeOf(x, y, width, height, r) {
  const [fromX, fromY] = [x - width / 2, y - height / 2];
  const inX = Math.abs(fromX) - width / 2 + r;
  const inY = Math.abs(fromY) - height / 2 + r;
  const [sideX, sideY] = [Math.sign(fromX) || 1, Math.sign(fromY) || 1];
  if (inX > 0 && inY > 0) {
    const far = Math.hypot(inX, inY);
    return { deep: r - far, nx: (sideX * inX) / far, ny: (sideY * inY) / far };
  }
  return inX > inY ? { deep: r - inX, nx: sideX, ny: 0 } : { deep: r - inY, nx: 0, ny: sideY };
}

// box = { left, top, width, height, r } of the window in the view. image = where to paint, density times bigger than the box
// light = { width, height, data } a small picture of what lies behind the page, stretched over the view like css "cover"
export function paintRim(image, box, view, light, { dark = true, density = 1 } = {}) {
  const { width, height, data } = image;
  const rim = Math.min(RIM, box.width / 2, box.height / 2);
  const r = Math.max(box.r, 1);
  const lampX = view.width * 0.28; // over the upper left part of the window
  const lampY = -view.height * 0.12;
  const shine = dark ? 0.36 : 0.6;
  const strong = dark ? 0.5 : 0.42;
  const bright = dark ? 1.35 : 1.03;
  const edge = Math.ceil((Math.max(rim, r) + 1) * density);

  const cover = Math.max(view.width / light.width, view.height / light.height);
  const restX = (view.width - light.width * cover) / 2;
  const restY = (view.height - light.height * cover) / 2;
  const row = light.width * 4;
  // one color of the light at a point of the view. it is asked hundreds of thousands of times, so it makes no objects
  const lightAt = (x, y, color) => {
    const u = Math.min(light.width - 1.001, Math.max(0, (x - restX) / cover));
    const v = Math.min(light.height - 1.001, Math.max(0, (y - restY) / cover));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const at = j * row + i * 4 + color;
    const top = light.data[at] * (1 - u + i) + light.data[at + 4] * (u - i);
    const under = light.data[at + row] * (1 - u + i) + light.data[at + row + 4] * (u - i);
    return top * (1 - v + j) + under * (v - j);
  };
  // what depends only on the depth is counted once
  const steps = Math.ceil(rim * 8);
  const shifts = Float32Array.from({ length: steps + 1 }, (_, i) => shiftOf(i / steps));
  const mirrors = Float32Array.from({ length: steps + 1 }, (_, i) => mirrorOf(i / steps));

  for (let j = 0; j < height; j += 1) {
    const inside = j > edge && j < height - edge;
    for (let i = 0; i < width; i += 1) {
      if (inside && i === edge) i = width - edge; // the middle is flat: nothing to count there
      const x = (i + 0.5) / density;
      const y = (j + 0.5) / density;
      const { deep, nx, ny } = edgeOf(x, y, box.width, box.height, r);
      if (deep <= -0.5 || deep >= rim) continue;
      const t = Math.max(0, deep) / rim;
      const step = Math.round(t * steps);
      const px = box.left + x;
      const py = box.top + y;
      const toX = lampX - px;
      const toY = lampY - py;
      const turned = (nx * toX + ny * toY) / (Math.hypot(toX, toY) || 1);
      // the side that looks at the lamp shines, the opposite one shows the light that went through the whole glass
      const lit = turned > 0 ? turned ** 1.6 : 0.5 * (-turned) ** 2.4;
      const white = Math.min(1, lit * shine * (Math.exp(-Math.max(0, deep) / 0.9) + 0.16 * Math.exp(-deep / 6)));
      const at = (j * width + i) * 4;
      for (let color = 0; color < 3; color += 1) {
        const far = shifts[step] * (3.4 + color * 0.6); // glass bends blue more than red: a thin rainbow
        const through = lightAt(px - nx * far, py - ny * far, color);
        const mirrored = lightAt(px + nx * 160, py + ny * 160, color);
        const seen = Math.min(255, (through * (1 - mirrors[step]) + mirrored * mirrors[step]) * bright);
        data[at + color] = seen + (255 - seen) * white;
      }
      data[at + 3] = 255 * Math.min(1, deep + 0.5) * Math.max(white, (1 - t) ** 2.4 * strong);
    }
  }
  return image;
}

// ---------- the light behind the page ----------
const SMALL = 96; // px, clouds have no small parts
let last = {};

// address = what css shows behind everything
export async function lightFrom(address) {
  if (last.address === address) return last.light;
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: SMALL, height: Math.max(2, Math.round((SMALL * picture.naturalHeight) / picture.naturalWidth)) });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  last = { address, light: context.getImageData(0, 0, canvas.width, canvas.height) };
  return last.light;
}

// ---------- the picture of an edge ----------
export async function drawRim(canvas, { box, view, light, dark, density }) {
  const context = canvas.getContext('2d');
  context.putImageData(paintRim(context.createImageData(canvas.width, canvas.height), box, view, light, { dark, density }), 0, 0);
  return canvas.convertToBlob ? canvas.convertToBlob() : new Promise((resolve) => canvas.toBlob(resolve));
}
export const sizeOf = ({ box, height, density }) => [Math.round(box.width * density), Math.round(height * density)];

const waiting = new Map();
let worker; // the page moves while the edge is painted
let count = 0;

// job = { box, view, light, dark, density, height } -> a file with the picture
export function rimFile(job) {
  const here = () => {
    const [width, height] = sizeOf(job);
    return drawRim(Object.assign(document.createElement('canvas'), { width, height }), job);
  };
  if (worker === null || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return here();
  if (!worker) {
    worker = new Worker(new URL('./lensWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { id, file } }) => { waiting.get(id)?.(file); waiting.delete(id); };
    worker.onerror = () => { worker = null; waiting.forEach((done) => done(null)); waiting.clear(); };
  }
  count += 1;
  const id = count;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker.postMessage({ id, job });
  }).then((file) => file ?? here());
}
