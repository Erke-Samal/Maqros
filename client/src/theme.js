// SPDX-License-Identifier: AGPL-3.0-or-later
// how the program looks on this device. the colors themselves are in index.css
import { fontCss, FONTS } from './utils/fonts.js';
import { finished, withStore } from './utils/store.js';

// light = lightness of the buttons: white letters on them must stay readable, a green needs to be darker than a blue
export const COLORS = {
  blue: { label: 'Blue', hue: 206, light: 36 },
  teal: { label: 'Teal', hue: 178, light: 25 },
  green: { label: 'Green', hue: 145, light: 25 },
  orange: { label: 'Orange', hue: 26, light: 34 },
  red: { label: 'Red', hue: 355, light: 42 },
  pink: { label: 'Pink', hue: 325, light: 40 },
  purple: { label: 'Purple', hue: 268, light: 48 },
};
export const SIZES = [90, 100, 115, 130];
export const VEILS = { faint: 94, normal: 88, clear: 80 }; // how much of the picture the color of the window hides, in %

// warm = paper colors and headings in a font of books, strict = like the other programs of the system. color = its usual one
export const APP_STYLES = {
  warm: { label: 'Warm', about: 'Paper, ink and a book font in headings', color: 'green' },
  strict: { label: 'Strict', about: 'Plain colors and the font of the system', color: 'blue' },
};

// eink = a screen of electronic ink: black and white, nothing moves
// mode: 'auto' = like the system. back: 'plain' or 'picture'
export const LOOK = { style: 'warm', mode: 'auto', color: 'green', back: 'plain', veil: 'normal', font: 'system', size: 100, eink: false };

const known = {
  style: (value) => Object.hasOwn(APP_STYLES, value),
  mode: (value) => ['auto', 'light', 'dark'].includes(value),
  color: (value) => Object.hasOwn(COLORS, value),
  back: (value) => ['plain', 'picture'].includes(value),
  veil: (value) => Object.hasOwn(VEILS, value),
  font: (value) => value === 'system' || Object.hasOwn(FONTS, value),
  size: (value) => SIZES.includes(value),
  eink: (value) => typeof value === 'boolean',
};

// anything unknown goes back to the usual value. oldMode = from the versions before the settings page
export function cleanLook(saved, oldMode) {
  const wanted = { ...(oldMode && { mode: oldMode }), ...saved };
  // before the two styles there was one, and "warm" was a background. nobody's program changes by itself
  if (!wanted.style && Object.keys(wanted).length) {
    wanted.style = wanted.back === 'warm' ? 'warm' : 'strict';
    wanted.color ??= 'blue';
  }
  return Object.fromEntries(Object.entries(LOOK).map(([key, usual]) => [key, known[key](wanted[key]) ? wanted[key] : usual]));
}

export function loadLook() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('look')) ?? {};
  } catch { /* not mine, the usual look */ }
  return cleanLook(saved, localStorage.getItem('mode'));
}

export function saveLook(look) {
  localStorage.setItem('look', JSON.stringify(look));
}

// a color that was picked by hand stays, the usual one changes together with the style
export function withStyle(look, style) {
  return { ...look, style, color: look.color === APP_STYLES[look.style].color ? APP_STYLES[style].color : look.color };
}

const darkSystem = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
export const isDark = (look) => !look.eink && (look.mode === 'auto' ? Boolean(darkSystem?.matches) : look.mode === 'dark');

// the system can change it in the evening while the window is open
export function onSystemMode(listener) {
  darkSystem?.addEventListener('change', listener);
  return () => darkSystem?.removeEventListener('change', listener);
}

const UI_FONT = 'MaqrosUi';
const BOOK_FONT = 'MaqrosBook'; // titles, quotes and drawn covers, see --book-font in index.css
let shownFont = 'system';

function addStyle(id, css) {
  let style = document.getElementById(id);
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    document.head.append(style);
  }
  style.textContent = css;
}

let bookFont;
function loadBookFont() {
  bookFont ??= fontCss('literata', BOOK_FONT).then((css) => addStyle('book-font', css)).catch(() => {
    bookFont = undefined; // Georgia until the next time
  });
}

async function applyFont(id) {
  if (id === shownFont) return;
  shownFont = id;
  const css = id === 'system' ? '' : await fontCss(id, UI_FONT).catch(() => '');
  if (id !== shownFont) return; // another one was picked meanwhile
  addStyle('ui-font', css);
  document.documentElement.style.setProperty('--ui-font', css ? UI_FONT : '');
}

let picture; // address of the picture that is shown

async function applyPicture(wanted) {
  const root = document.documentElement;
  if (wanted && !picture) {
    const file = await loadPicture().catch(() => null);
    if (file && !picture) picture = URL.createObjectURL(file);
  }
  // an own function, because the reader could go back to "plain" while the file was being read
  const shown = root.dataset.back === 'picture' && picture;
  root.style.setProperty('--picture', shown ? `url(${picture})` : '');
}

export function applyLook(look) {
  const root = document.documentElement;
  root.dataset.style = look.style;
  root.dataset.mode = isDark(look) ? 'dark' : 'light';
  root.dataset.back = look.eink ? 'plain' : look.back;
  root.toggleAttribute('data-eink', look.eink);
  const { hue, light } = COLORS[look.color];
  root.style.setProperty('--accent-hue', hue);
  root.style.setProperty('--accent-light', `${light}%`);
  root.style.setProperty('--veil', `${VEILS[look.veil]}%`);
  root.style.setProperty('--zoom', look.size / 100);
  loadBookFont();
  applyFont(look.font);
  applyPicture(root.dataset.back === 'picture');
}

// ---------- the picture behind the pages ----------
const PICTURE = 'maqros-picture';
const BIGGEST = 2560; // a photo of a phone would only take memory

const loadPicture = async () => (await withStore(PICTURE, 'readonly', (store) => finished(store.get('back'))))?.file;

export async function savePicture(file) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('this file is not a picture');
  });
  const scale = Math.min(1, BIGGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const small = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  await withStore(PICTURE, 'readwrite', (store) => finished(store.put({ key: 'back', file: small })));
  if (picture) URL.revokeObjectURL(picture);
  picture = URL.createObjectURL(small);
}

export const hasPicture = async () => Boolean(await loadPicture().catch(() => null));

export async function deletePicture() {
  await withStore(PICTURE, 'readwrite', (store) => finished(store.delete('back')));
  if (picture) URL.revokeObjectURL(picture);
  picture = undefined;
}
