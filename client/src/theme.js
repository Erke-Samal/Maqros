// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// how the program looks on this device. the themes themselves are in themes.js
import { fluentTheme } from './fluent.js';
import { cleanColors, materialTheme } from './material.js';
import { bake, cleanPhoto, colorsOfPicture, PHOTO, recipeOf, sizeOf } from './utils/backPicture.js';
import { changedOwn, cleanOwn, derive, fromOldStyle, glowPower, glowsOf, isDarkTheme, likeOf, MOST_OWN, ownTheme, readyTheme, THEMES, TITLE_FONT } from './themes.js';
import { auroraPicture } from './utils/aurora.js';
import { isAndroid, isComputer } from './utils/device.js';
import { contrast, HEX } from './utils/colors.js';
import { fontCss, FONTS } from './utils/fonts.js';
import { SKIES, skyNow } from './utils/sky.js';
import { finished, withStore } from './utils/store.js';

export const SIZES = [90, 100, 115, 130];
const OLD_VEILS = { faint: 94, normal: 88, clear: 80 }; // three words of the versions before
export const MOST_VEIL = 96;

// every theme is a light and a dark one. mode: 'light', 'dark' or 'auto' = like the system. own = themes made by the reader
// themeBefore = what was there before, a deleted theme gives its place back to it. veil = how much of the picture the
// color of the window hides, in %. photo = how the picture is shown, see utils/backPicture.js
// eink = a screen of electronic ink: black and white, nothing moves. back: 'plain' or 'picture'
// shelfLook, pageLook = how the library and an open book are laid out, hide = what the reader does not want to see
export const LOOK = { theme: 'paper', mode: 'auto', themeBefore: '', own: [], motion: true, back: 'plain', veil: 88, photo: PHOTO, font: 'system', size: 100, eink: false, shelfLook: 'auto', pageLook: 'auto', hide: [], shape: 'round', tone: 'paper', board: 'quiet', buttons: 'auto', panels: 'auto', hand: '' };

// shape = the corners of the buttons. tone = the color of the round buttons and the messages: like the paper, the accent, or an own one
export const SHAPES = ['round', 'soft', 'square'];
// how much is seen through the buttons, and apart from them through the windows and panels. auto = as the theme wants
export const CLEAR = ['auto', 'solid', 'glass', 'clear'];
const PANELS = { solid: 0, glass: 55, clear: 90 };
export const BOARDS = ['none', 'quiet', 'wood']; // what the books stand on
export const MODES = ['light', 'dark', 'auto'];
export const HANDS = ['', 'right', 'left']; // which hand holds the phone, '' = the reader has not said
export const isTone = (value) => ['paper', 'accent'].includes(value) || (typeof value === 'string' && HEX.test(value));

// the first is for a computer, the second for a phone, while the reader has not chosen
const SHELF_LOOKS = ['calm', 'showcase', 'catalog'];
const PAGE_LOOKS = ['empty', 'floating', 'desk'];
export const HIDABLE = ['side', 'now', 'titles', 'read', 'info'];
const lookOf = (choices, chosen, phone) => (chosen === 'auto' ? choices[phone ? 1 : 0] : chosen);
export const shelfLookOf = (look, phone) => lookOf(SHELF_LOOKS, look.shelfLook, phone);
export const pageLookOf = (look, phone) => lookOf(PAGE_LOOKS, look.pageLook, phone);
export const isHidden = (look, name) => look.hide.includes(name);
export const withHidden = (look, name, hidden) => ({ ...look, hide: HIDABLE.filter((one) => (one === name ? hidden : isHidden(look, one))) });

// the look of the system the program runs on
const SYSTEM = [...(isAndroid ? ['material'] : []), ...(isComputer ? ['fluent'] : [])];
const isTheme = (value, { own }) => typeof value === 'string' && (Object.hasOwn(THEMES, value) || SYSTEM.includes(value) || own.some(({ id }) => id === value));
const yesOrNo = (value) => typeof value === 'boolean';
const known = {
  theme: isTheme,
  mode: (value) => MODES.includes(value),
  themeBefore: (value, look) => value === '' || isTheme(value, look),
  own: Array.isArray,
  motion: yesOrNo,
  back: (value) => ['plain', 'picture'].includes(value),
  veil: (value) => Number.isInteger(value) && value >= 0 && value <= MOST_VEIL,
  photo: () => true, // cleaned before
  font: (value) => value === 'system' || Object.hasOwn(FONTS, value),
  size: (value) => SIZES.includes(value),
  eink: yesOrNo,
  shelfLook: (value) => value === 'auto' || SHELF_LOOKS.includes(value),
  pageLook: (value) => value === 'auto' || PAGE_LOOKS.includes(value),
  shape: (value) => SHAPES.includes(value),
  tone: isTone,
  board: (value) => BOARDS.includes(value),
  buttons: (value) => CLEAR.includes(value),
  panels: (value) => CLEAR.includes(value),
  hand: (value) => HANDS.includes(value),
  hide: (value) => Array.isArray(value) && value.every((one) => HIDABLE.includes(one)),
};

// before every theme had two sides, a theme was only light or only dark, and auto had another one for the night:
// the program looks the same after the update
const WERE_DARK = ['glass', 'night', 'forest', 'sunset', 'aurora'];
function fromOneMode(look) {
  const { theme, night = 'night', auto, own } = look;
  const mine = (id) => own.find((one) => one.id === id);
  const isDarkOne = (id) => (mine(id) ? isDarkTheme(mine(id)) : WERE_DARK.includes(id));
  if (SYSTEM.includes(theme) && (auto !== true || night === theme)) return { ...look, mode: 'auto' };
  if (auto !== true || !isTheme(theme, look) || !isTheme(night, look)) return { ...look, mode: isTheme(theme, look) ? (isDarkOne(theme) ? 'dark' : 'light') : 'auto' };
  // two themes become the two sides of an own one
  const sideOf = (id, dark) => (mine(id) || SYSTEM.includes(id) ? themeById(look, id, mine(id) ? isDarkOne(id) : dark) : readyTheme(id, isDarkOne(id)));
  const [day, dusk] = [sideOf(theme, false), sideOf(night, true)];
  const both = { id: 'own-both', name: '', bg: day.bg, text: day.text, accent: day.accent, glows: day.glows, r: day.r, glass: day.glass, serif: day.serif, dark: false, other: dusk, like: likeOf(day) };
  return { ...look, mode: 'auto', theme: 'own-both', own: cleanOwn([both, ...own.filter(({ id }) => id !== 'own-both')]) };
}

// anything unknown goes back to the usual value. oldMode = from the versions before the settings page
export function cleanLook(saved, oldMode) {
  let wanted = { ...saved };
  const old = { ...(oldMode && { mode: oldMode }), ...saved };
  // before the themes there were two styles, and before them one, where "warm" was a background
  if (!saved?.theme && ['style', 'mode', 'color', 'back'].some((key) => typeof old[key] === 'string')) {
    const style = ['warm', 'strict'].includes(old.style) ? old.style : old.back === 'warm' ? 'warm' : 'strict';
    wanted = { ...wanted, ...fromOldStyle({ style, mode: old.mode, color: old.style ? old.color : old.color ?? 'blue' }) };
  }
  wanted.own = cleanOwn(wanted.own);
  if (saved?.theme && saved.mode === undefined) wanted = fromOneMode(wanted);
  wanted.photo = cleanPhoto(wanted.photo);
  // "names" were the titles, hidden from the start: they are shown once, and the reader may hide them again
  if (Array.isArray(wanted.hide)) wanted.hide = wanted.hide.filter((one) => one !== 'names');
  if (typeof wanted.veil === 'string' && Object.hasOwn(OLD_VEILS, wanted.veil)) wanted.veil = OLD_VEILS[wanted.veil];
  return Object.fromEntries(Object.entries(LOOK).map(([key, usual]) => [key, known[key](wanted[key], wanted) ? wanted[key] : usual]));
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

const darkSystem = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
const isDark = () => Boolean(darkSystem?.matches);

// the colors of the wallpaper. they are kept, so the next start has them before the phone answers
const COLORS = 'system-colors';
let systemColors = null;
try {
  systemColors = cleanColors(JSON.parse(localStorage.getItem(COLORS)));
} catch { /* the usual ones */ }

// true = they have changed. null = this phone has none
export function setSystemColors(colors) {
  const next = cleanColors(colors);
  if (JSON.stringify(next) === JSON.stringify(systemColors)) return false;
  systemColors = next;
  localStorage.setItem(COLORS, JSON.stringify(next));
  return true;
}

// system = the system is dark now
export const isDarkMode = ({ mode }, system = isDark()) => (mode === 'auto' ? system : mode === 'dark');

export function themeById(look, id, dark = isDarkMode(look)) {
  if (SYSTEM.includes(id)) return id === 'material' ? materialTheme(systemColors, dark) : fluentTheme(dark);
  const own = look.own.find((one) => one.id === id);
  return own ? ownTheme(own, dark) : readyTheme(Object.hasOwn(THEMES, id) ? id : 'paper', dark);
}
export const allThemes = (look) => [...SYSTEM, ...Object.keys(THEMES), ...look.own.map(({ id }) => id)].map((id) => themeById(look, id));
// the theme that is on now
export const themeOf = (look, system) => ({
  ...themeById(look, look.theme, isDarkMode(look, system)),
  ...(CLEAR.indexOf(look.buttons) > 0 && { buttons: look.buttons }),
  ...(CLEAR.indexOf(look.panels) > 0 && { glass: PANELS[look.panels] }),
});
export const withTheme = (look, id) => ({ ...look, theme: id });
export const withOwn = (look, id, more) => ({ ...look, own: look.own.map((one) => (one.id === id ? changedOwn(one, more, isDarkMode(look)) : one)) });

// the next one in the list, the themes of the reader are after the ready ones
export function nextTheme(look) {
  const all = allThemes(look).map(({ id }) => id);
  return withTheme(look, all[(all.indexOf(look.theme) + 1) % all.length]);
}

const newId = () => `own-${Date.now().toString(36)}`;

// a copy of the theme that is on now, the reader changes the copy
export function ownFrom(look, name) {
  if (look.own.length >= MOST_OWN) return look;
  const { r, glass, serif } = themeOf(look);
  const dark = isDarkMode(look);
  const colors = (kind) => {
    const { bg, text, accent, glows, live } = themeById(look, look.theme, kind);
    return { bg, text, accent, glows: live ? SKIES[skyNow()] : glows };
  };
  const like = likeOf(themeOf(look));
  const id = newId();
  return withTheme({ ...look, own: [...look.own, { id, name, ...colors(dark), r, glass, serif, dark, other: colors(!dark), ...(like && { like }) }] }, id);
}

// a theme in the colors of the picture behind the pages
export async function ownFromPicture(look, name) {
  const file = await loadPicture();
  const colors = file && await colorsOfPicture(file);
  if (!colors || look.own.length >= MOST_OWN) return look;
  const { r, serif } = themeOf(look);
  const id = newId();
  return withTheme({ ...look, own: [...look.own, { id, name, ...colors, r, glass: 0, serif, dark: isDarkMode(look) }] }, id);
}

// remembers what was on before another theme was picked
export function withBefore(next, last) {
  return next.theme !== last.theme && isTheme(last.theme, next) ? { ...next, themeBefore: last.theme } : next;
}

export function removeOwn(look, id) {
  const gone = look.own.find((one) => one.id === id);
  const next = { ...look, own: look.own.filter((one) => one.id !== id) };
  // the one from before, or the ready one that it was made from
  if (next.theme === id) next.theme = [next.themeBefore, gone?.like, LOOK.theme].find((one) => one !== id && isTheme(one, next));
  if (next.themeBefore === id) next.themeBefore = '';
  return next;
}

// "Undo": the theme comes back to its place, what was changed after it stays. old = the look before the theme was deleted
export function returnOwn(look, old, id) {
  if (look.own.some((one) => one.id === id) || look.own.length >= MOST_OWN) return look;
  const own = [...look.own];
  const at = old.own.findIndex((one) => one.id === id);
  own.splice(at, 0, old.own[at]);
  return { ...look, own, ...(old.theme === id && { theme: id }) };
}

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
  if (style.textContent !== css) style.textContent = css; // the same css again would count the whole page again
}

let bookFont;
function loadBookFont() {
  bookFont ??= fontCss('literata', BOOK_FONT).then((css) => addStyle('book-font', css)).catch(() => {
    bookFont = undefined; // Georgia until the next time
  });
}

// the fonts of headings of all themes: the cards in the settings show them too. a browser loads only the files that it needs
let titleFonts;
function loadTitleFonts() {
  titleFonts ??= Promise.all(['inter', 'golos', 'lora'].map((id) => fontCss(id, `${TITLE_FONT}-${id}`))).then((css) => addStyle('title-fonts', css.join('\n'))).catch(() => {
    titleFonts = undefined;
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
let made; // how it was painted, see recipeOf
let pictureTimer;

function dropPicture() {
  if (picture) URL.revokeObjectURL(picture);
  picture = undefined;
  made = undefined;
}

// the file as the reader wants it. the painted one is kept, so the next start does not paint it again
async function pictureFor(photo) {
  const recipe = recipeOf(photo);
  if (!recipe) return loadPicture();
  const kept = await withStore(PICTURE, 'readonly', (store) => finished(store.get('painted')));
  if (kept?.recipe === recipe) return kept.file;
  const file = await loadPicture();
  if (!file) return null;
  const painted = await bake(file, photo);
  await withStore(PICTURE, 'readwrite', (store) => finished(store.put({ key: 'painted', recipe, file: painted })));
  return painted;
}

let wantedPicture = 0;
async function applyPicture(wanted, photo) {
  const root = document.documentElement;
  root.style.setProperty('--picture-place', `${photo.x}% ${photo.y}%`);
  root.style.setProperty('--picture-size', sizeOf(photo));
  root.style.setProperty('--picture-repeat', photo.fit === 'tiles' ? 'repeat' : 'no-repeat');
  const recipe = recipeOf(photo);
  wantedPicture += 1;
  const mine = wantedPicture;
  if (wanted && (!picture || made !== recipe)) {
    // a slider is being moved: not a new picture for every step
    clearTimeout(pictureTimer);
    if (picture) await new Promise((resolve) => { pictureTimer = setTimeout(resolve, 120); });
    if (mine !== wantedPicture) return;
    const file = await pictureFor(photo).catch(() => null);
    if (mine !== wantedPicture) return;
    const last = picture;
    picture = file ? URL.createObjectURL(file) : undefined;
    made = recipe;
    if (last) setTimeout(() => URL.revokeObjectURL(last), 1000);
  }
  // an own function, because the reader could go back to "plain" while the file was being read
  const shown = root.dataset.back === 'picture' && picture;
  root.style.setProperty('--picture', shown ? `url(${picture})` : '');
}

let paintTimer;
let aurora; // address of the painted picture
const CLOUDS = isAndroid ? 480 : 640; // px, the folds of light are soft, a bigger picture only takes time
const MOST_KEPT = 14; // pictures of the themes that were seen, a theme that comes back is there at once
const kept = new Map(); // key → promise of an address
let painted; // for which theme the clouds were painted
let painting; // who asks for the same clouds again waits for them too, the bars of a phone take their colors

function cloudsOf(theme) {
  const glows = theme.live ? SKIES[skyNow()] : glowsOf(theme);
  const power = glowPower(theme);
  return { key: JSON.stringify([theme.bg, glows, power]), colors: { bg: theme.bg, glows, power } };
}

function pictureOf({ key, colors }) {
  let address = kept.get(key);
  if (address) kept.delete(key); // the last one used is the last one thrown away
  else {
    const made = auroraPicture(colors, CLOUDS);
    // it is unpacked before it is shown, or the window would be empty for a moment
    address = Object.assign(new Image(), { src: made }).decode().catch(() => {}).then(() => made);
  }
  kept.set(key, address);
  for (const [old, its] of kept) {
    if (kept.size <= MOST_KEPT) break;
    if (old === painted) continue;
    kept.delete(old);
    its.then((url) => setTimeout(() => URL.revokeObjectURL(url), 2000)); // the page may still show it
  }
  return address;
}

function applyAurora(theme, wanted) {
  const clouds = wanted ? cloudsOf(theme) : { key: '' };
  if (clouds.key !== painted) {
    painted = clouds.key;
    painting = paintClouds(clouds, wanted, !theme.label);
  }
  return painting;
}

async function paintClouds(clouds, wanted, slowly) {
  clearTimeout(paintTimer);
  // the colors are being moved in the editor: not a new picture for every step
  if (slowly && wanted && aurora && !kept.has(clouds.key)) await new Promise((resolve) => { paintTimer = setTimeout(resolve, 90); });
  if (clouds.key !== painted) return;
  const next = wanted ? await pictureOf(clouds) : null;
  if (clouds.key !== painted) return;
  aurora = next;
  document.documentElement.style.setProperty('--aurora', aurora ? `url(${aurora})` : '');
}

// the reader looks at the themes: the clouds of the glass ones are painted while nothing else happens, one at a time
export function prepareClouds(look) {
  const waiting = allThemes(look).filter((theme) => theme.glass > 0 && !kept.has(cloudsOf(theme).key));
  let timer;
  const next = () => {
    const theme = waiting.shift();
    if (!theme) return;
    timer = setTimeout(() => {
      pictureOf(cloudsOf(theme)).then(next);
    }, 120);
  };
  if (!look.eink && look.back !== 'picture') next();
  return () => clearTimeout(timer);
}

export function applyLook(look) {
  const root = document.documentElement;
  const theme = themeOf(look);
  const { dark, vars } = derive(theme);
  root.dataset.mode = dark && !look.eink ? 'dark' : 'light';
  root.dataset.back = look.eink ? 'plain' : look.back;
  root.toggleAttribute('data-eink', look.eink);
  root.toggleAttribute('data-glass', theme.glass > 0 && !look.eink);
  // a phone has no strength for a blur that is counted for every frame: its glass is painted, see index.css
  root.toggleAttribute('data-frosted', isAndroid && theme.glass > 0 && !look.eink);
  root.toggleAttribute('data-material', theme.id === 'material' && !look.eink);
  root.toggleAttribute('data-fluent', theme.id === 'fluent' && !look.eink);
  root.toggleAttribute('data-still', !look.motion);
  root.dataset.shape = look.shape;
  root.toggleAttribute('data-left', look.hand === 'left');
  root.dataset.board = look.eink ? 'none' : look.board;
  const bubble = look.eink || look.tone === 'paper' ? '' : look.tone === 'accent' ? theme.accent : look.tone;
  const seen = { glass: 65, clear: 40 }[look.buttons];
  root.style.setProperty('--bubble', bubble && seen ? `color-mix(in srgb, ${bubble} ${seen}%, transparent)` : bubble);
  root.style.setProperty('--bubble-text', bubble && (contrast(bubble, '#ffffff') >= 4 ? '#ffffff' : '#16161a'));
  // not in the style of the element: electronic ink has its own colors in index.css
  addStyle('theme', look.eink ? '' : `html:root { ${Object.entries(vars).map(([key, value]) => `${key}: ${value};`).join(' ')} }`);
  // the font that the reader has chosen is more important than the one of the theme. book letters of an own theme were chosen too
  root.style.setProperty('--title-font', look.font !== 'system' && (theme.label || !theme.serif) ? 'var(--sans)' : '');
  root.style.setProperty('--veil', `${look.veil}%`);
  root.style.setProperty('--zoom', look.size / 100);
  loadBookFont();
  loadTitleFonts();
  applyFont(look.font);
  return Promise.all([ // the pictures come a little later
    applyPicture(root.dataset.back === 'picture', look.photo),
    applyAurora(theme, theme.glass > 0 && !look.eink && look.back !== 'picture'),
  ]);
}

// the bars of a phone are not a part of the page. they get the colors of its upper and lower edge, so nothing is cut off there
export async function edgesOf(look) {
  const plain = getComputedStyle(document.documentElement).getPropertyValue('--window').trim();
  const back = document.documentElement.dataset.back === 'picture' ? picture : aurora;
  if (!back) return [plain, plain];
  try {
    const image = new Image();
    image.src = back;
    await image.decode();
    const brush = Object.assign(document.createElement('canvas'), { width: 1, height: 24 }).getContext('2d');
    // like "cover" on an upright screen: the middle of the picture in its whole height
    const width = Math.min(image.width, image.height * (window.innerWidth / window.innerHeight));
    brush.drawImage(image, (image.width - width) / 2, 0, width, image.height, 0, 0, 1, 24);
    if (back === picture) {
      brush.globalAlpha = look.veil / 100;
      brush.fillStyle = plain;
      brush.fillRect(0, 0, 1, 24);
    }
    return [0, 23].map((y) => `#${[...brush.getImageData(0, y, 1, 1).data].slice(0, 3).map((part) => part.toString(16).padStart(2, '0')).join('')}`);
  } catch {
    return [plain, plain];
  }
}

// ---------- the picture behind the pages ----------
const PICTURE = 'maqros-picture';
const BIGGEST = 2560; // a photo of a phone would only take memory

export const loadPicture = async () => (await withStore(PICTURE, 'readonly', (store) => finished(store.get('back'))))?.file;

export async function savePicture(file) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('this file is not a picture');
  });
  const scale = Math.min(1, BIGGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const small = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  await withStore(PICTURE, 'readwrite', (store) => (store.delete('painted'), finished(store.put({ key: 'back', file: small }))));
  dropPicture();
}

export const hasPicture = async () => Boolean(await loadPicture().catch(() => null));

export async function deletePicture() {
  await withStore(PICTURE, 'readwrite', (store) => (store.delete('painted'), finished(store.delete('back'))));
  dropPicture();
}
