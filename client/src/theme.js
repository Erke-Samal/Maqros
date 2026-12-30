// SPDX-License-Identifier: AGPL-3.0-or-later
// how the program looks on this device. the themes themselves are in themes.js
import { fluentTheme } from './fluent.js';
import { cleanColors, materialTheme } from './material.js';
import { cleanOwn, derive, fromOldStyle, glowPower, glowsOf, likeOf, MOST_OWN, THEMES, TITLE_FONT } from './themes.js';
import { auroraPicture } from './utils/aurora.js';
import { isAndroid, isComputer } from './utils/device.js';
import { fontCss, FONTS } from './utils/fonts.js';
import { SKIES, skyNow } from './utils/sky.js';
import { finished, withStore } from './utils/store.js';

export const SIZES = [90, 100, 115, 130];
export const VEILS = { faint: 94, normal: 88, clear: 80 }; // how much of the picture the color of the window hides, in %

// theme = the usual one, night = the one for the dark mode of the system when auto is on. own = themes made by the reader
// eink = a screen of electronic ink: black and white, nothing moves. back: 'plain' or 'picture'
// shelfLook, pageLook = how the library and an open book are laid out, hide = what the reader does not want to see
export const LOOK = { theme: 'paper', night: 'night', auto: false, own: [], motion: true, back: 'plain', veil: 'normal', font: 'system', size: 100, eink: false, shelfLook: 'auto', pageLook: 'auto', hide: ['names'] };

// the first is for a computer, the second for a phone, while the reader has not chosen
const SHELF_LOOKS = ['calm', 'showcase', 'catalog'];
const PAGE_LOOKS = ['empty', 'floating', 'desk'];
export const HIDABLE = ['side', 'now', 'names', 'read', 'info'];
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
  night: isTheme,
  auto: yesOrNo,
  own: Array.isArray,
  motion: yesOrNo,
  back: (value) => ['plain', 'picture'].includes(value),
  veil: (value) => Object.hasOwn(VEILS, value),
  font: (value) => value === 'system' || Object.hasOwn(FONTS, value),
  size: (value) => SIZES.includes(value),
  eink: yesOrNo,
  shelfLook: (value) => value === 'auto' || SHELF_LOOKS.includes(value),
  pageLook: (value) => value === 'auto' || PAGE_LOOKS.includes(value),
  hide: (value) => Array.isArray(value) && value.every((one) => HIDABLE.includes(one)),
};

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

// the theme of the system is light and dark in one
export function themeById(look, id, dark = isDark()) {
  if (SYSTEM.includes(id)) return id === 'material' ? materialTheme(systemColors, dark) : fluentTheme(dark);
  return (Object.hasOwn(THEMES, id) ? { id, ...THEMES[id] } : look.own.find((one) => one.id === id)) ?? { id: 'paper', ...THEMES.paper };
}
export const allThemes = (look) => [...SYSTEM, ...Object.keys(THEMES), ...look.own.map(({ id }) => id)].map((id) => themeById(look, id));
export const shownId = (look, dark = isDark()) => (look.auto && dark ? look.night : look.theme);
// the theme that is on now
export const themeOf = (look, dark) => themeById(look, shownId(look, dark), dark);
// picking a theme changes the one that is seen now
export const withTheme = (look, id) => ({ ...look, [shownId(look) === look.night && look.auto && isDark() ? 'night' : 'theme']: id });

// the next one in the list, the themes of the reader are after the ready ones
export function nextTheme(look) {
  const all = allThemes(look).map(({ id }) => id);
  return withTheme(look, all[(all.indexOf(shownId(look)) + 1) % all.length]);
}

// a copy of the theme that is on now, the reader changes the copy
export function ownFrom(look, name) {
  if (look.own.length >= MOST_OWN) return look;
  const { bg, text, accent, r, glass, serif, glows, live } = themeOf(look);
  const like = likeOf(themeOf(look));
  const id = `own-${Date.now().toString(36)}`;
  return withTheme({ ...look, own: [...look.own, { id, name, bg, text, accent, r, glass, serif, glows: live ? SKIES[skyNow()] : glows, ...(like && { like }) }] }, id);
}

export function removeOwn(look, id) {
  const next = { ...look, own: look.own.filter((one) => one.id !== id) };
  if (next.theme === id) next.theme = LOOK.theme;
  if (next.night === id) next.night = LOOK.night;
  return next;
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
  style.textContent = css;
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

let paintTimer;
let aurora; // address of the painted picture
let painted; // for which theme the clouds were painted

async function applyAurora(theme, wanted) {
  const glows = theme.live ? SKIES[skyNow()] : glowsOf(theme);
  const key = wanted ? JSON.stringify([theme.bg, glows, theme.glass]) : '';
  if (key === painted) return;
  painted = key;
  clearTimeout(paintTimer);
  // the colors are being moved in the editor: not a new picture for every step
  if (wanted && document.documentElement.style.getPropertyValue('--aurora')) await new Promise((resolve) => { paintTimer = setTimeout(resolve, 90); });
  if (key !== painted) return;
  const url = wanted ? await auroraPicture({ bg: theme.bg, glows, power: glowPower(theme) }).catch(() => null) : null;
  if (key !== painted) return; // another theme was picked meanwhile
  if (aurora) URL.revokeObjectURL(aurora);
  aurora = url;
  document.documentElement.style.setProperty('--aurora', url ? `url(${url})` : '');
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
  // not in the style of the element: electronic ink has its own colors in index.css
  addStyle('theme', look.eink ? '' : `html:root { ${Object.entries(vars).map(([key, value]) => `${key}: ${value};`).join(' ')} }`);
  // the font that the reader has chosen is more important than the one of the theme. book letters of an own theme were chosen too
  root.style.setProperty('--title-font', look.font !== 'system' && (theme.label || !theme.serif) ? 'var(--sans)' : '');
  root.style.setProperty('--veil', `${VEILS[look.veil]}%`);
  root.style.setProperty('--zoom', look.size / 100);
  loadBookFont();
  loadTitleFonts();
  applyFont(look.font);
  applyPicture(root.dataset.back === 'picture');
  applyAurora(theme, theme.glass > 0 && !look.eink && look.back !== 'picture');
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
