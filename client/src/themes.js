// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a theme is a few numbers, all the other colors of the program are counted from them
import { alpha, brightness, contrast, HEX, hsl, mix, reach, worst } from './utils/colors.js';
import { SKIES, skyBacks } from './utils/sky.js';

// every theme is a light one and a dark one of the same character.
// r = roundness of corners, glass = how clear the panels are, in %. serif = headings in a font of books.
// live = the light behind the glass moves and follows the time of the day
export const THEMES = {
  paper: {
    label: 'Paper', r: 12, glass: 0, serif: true,
    light: { bg: '#f9f4ea', text: '#2d2720', accent: '#1f6b49' },
    dark: { bg: '#1f1b17', text: '#efe7da', accent: '#83cfa3' },
  },
  strict: {
    label: 'Strict', r: 10, glass: 0, serif: false,
    light: { bg: '#ffffff', text: '#232326', accent: '#1264a3' },
    dark: { bg: '#1c1c1f', text: '#f0f0f2', accent: '#82bfea' },
  },
  glass: {
    label: 'Glass', r: 16, glass: 80, serif: false,
    light: { bg: '#e8ecf9', text: '#1a2036', accent: '#3b50c8', glows: ['#5f8dff', '#c07bf5', '#2fc3d6'] },
    dark: { bg: '#0b0d17', text: '#f5f6fa', accent: '#a9c4ff', glows: ['#3f5cff', '#a83ff0', '#0fa6ba'] },
  },
  nebula: {
    label: 'Nebula', r: 20, glass: 90, serif: false,
    light: { bg: '#f7eaf6', text: '#2c1735', accent: '#8a2f9c', glows: ['#ff8fc0', '#a98bff', '#ffc27a'] },
    dark: { bg: '#0e0716', text: '#f8f0fb', accent: '#f09be0', glows: ['#d0308f', '#5a35e0', '#c8642f'] },
  },
  ocean: {
    label: 'Ocean', r: 14, glass: 70, serif: false,
    light: { bg: '#e2f1f6', text: '#0f2a38', accent: '#0a6483', glows: ['#4fb8e0', '#58d0bd', '#5a8fe0'] },
    dark: { bg: '#06131c', text: '#eaf5fa', accent: '#6cc8ec', glows: ['#0f6fa8', '#0f8f86', '#2a4fb0'] },
  },
  night: { // the name from the time when it was only dark
    label: 'Coral', r: 11, glass: 0, serif: false,
    light: { bg: '#fff4f0', text: '#30211e', accent: '#bf3d26' },
    dark: { bg: '#0b0c0e', text: '#f4f4f6', accent: '#ff7a5e' },
  },
  forest: {
    label: 'Forest', r: 12, glass: 0, serif: true,
    light: { bg: '#e9f1e7', text: '#1c2a21', accent: '#28703f' },
    dark: { bg: '#101a15', text: '#e8efe9', accent: '#6fcf97' },
  },
  sunset: {
    label: 'Sunset', r: 14, glass: 55, serif: true,
    light: { bg: '#fdece1', text: '#35201c', accent: '#a9451a', glows: ['#ff8a52', '#e673a4', '#6fa8d6'] },
    dark: { bg: '#1c1016', text: '#fbede6', accent: '#ffa25e', glows: ['#d0552f', '#8f3468', '#2b5a76'] },
  },
  aurora: {
    label: 'Aurora', r: 16, glass: 60, serif: true, live: true,
    light: { bg: '#edf4f6', text: '#172730', accent: '#17695e', glows: SKIES.day },
    dark: { bg: '#0c1220', text: '#f2f5fb', accent: '#8fd9c4', glows: SKIES.night },
  },
  sakura: {
    label: 'Sakura', r: 20, glass: 0, serif: false,
    light: { bg: '#fdebf1', text: '#3a1c29', accent: '#b02c5e' },
    dark: { bg: '#1f1218', text: '#fbebf1', accent: '#ff9dbd' },
  },
  lavender: {
    label: 'Lavender', r: 17, glass: 0, serif: true,
    light: { bg: '#efebfb', text: '#251f38', accent: '#6143b3' },
    dark: { bg: '#161322', text: '#f0ecfa', accent: '#baa6f6' },
  },
  honey: {
    label: 'Honey', r: 16, glass: 0, serif: false,
    light: { bg: '#fff3cf', text: '#322607', accent: '#875700' },
    dark: { bg: '#1a1508', text: '#f9f0d7', accent: '#f2c14e' },
  },
  coffee: {
    label: 'Coffee', r: 8, glass: 0, serif: true,
    light: { bg: '#ecdfcf', text: '#2a1c13', accent: '#874519' },
    dark: { bg: '#231812', text: '#f4e9dd', accent: '#e2aa7a' },
  },
  fjord: {
    label: 'Fjord', r: 6, glass: 0, serif: false,
    light: { bg: '#e3e9f0', text: '#1a222d', accent: '#34598a' },
    dark: { bg: '#1c2430', text: '#f1f5fa', accent: '#8fbcdf' },
  },
  press: {
    label: 'Newspaper', r: 0, glass: 0, serif: true,
    light: { bg: '#f1f0ea', text: '#191918', accent: '#a3161b' },
    dark: { bg: '#151514', text: '#eeeeea', accent: '#ff8b80' },
  },
};

export function readyTheme(id, dark) {
  const { light, dark: night, ...rest } = THEMES[id];
  return { id, ...rest, ...(dark ? night : light) };
}

// what the numbers of a theme do not say. title = the font of headings, time (ms) and ease = how things move, lift (px) =
// how far a book rises under the mouse. covers = the hues of drawn covers: span degrees after from, s = saturation,
// top and bottom = how light the two ends are. white letters must be readable on all of them
export const STYLES_OF = {
  paper: { title: 'literata', time: 220, ease: [0.2, 0.8, 0.2, 1], lift: 4, covers: { from: 15, span: 145, s: 38, top: 34, bottom: 20 } },
  strict: { title: 'inter', time: 140, ease: [0.3, 0, 0.2, 1], lift: 2, covers: { from: 200, span: 60, s: 30, top: 42, bottom: 28 } },
  glass: { title: 'golos', time: 320, ease: [0.3, 1.3, 0.5, 1], lift: 5, covers: { from: 215, span: 90, s: 50, top: 40, bottom: 22 } },
  nebula: { title: 'golos', time: 340, ease: [0.3, 1.2, 0.5, 1], lift: 5, covers: { from: 265, span: 110, s: 54, top: 40, bottom: 22 } },
  ocean: { title: 'golos', time: 300, ease: [0.2, 0.7, 0.2, 1], lift: 4, covers: { from: 175, span: 60, s: 52, top: 31, bottom: 18 } },
  night: { title: 'inter', time: 160, ease: [0.2, 0.8, 0.2, 1], lift: 2, covers: { from: 0, span: 360, s: 18, top: 28, bottom: 16 } },
  forest: { title: 'lora', time: 280, ease: [0.2, 0.7, 0.2, 1], lift: 3, covers: { from: 90, span: 90, s: 34, top: 32, bottom: 18 } },
  sunset: { title: 'lora', time: 300, ease: [0.2, 0.7, 0.2, 1], lift: 4, covers: { from: 330, span: 65, s: 52, top: 38, bottom: 22 } },
  aurora: { title: 'literata', time: 420, ease: [0.2, 0.7, 0.2, 1], lift: 5, covers: { from: 150, span: 150, s: 46, top: 32, bottom: 18 } },
  sakura: { title: 'golos', time: 300, ease: [0.3, 1.2, 0.5, 1], lift: 5, covers: { from: 315, span: 55, s: 44, top: 40, bottom: 25 } },
  lavender: { title: 'lora', time: 280, ease: [0.2, 0.7, 0.2, 1], lift: 4, covers: { from: 235, span: 70, s: 36, top: 40, bottom: 26 } },
  honey: { title: 'golos', time: 220, ease: [0.3, 1.2, 0.5, 1], lift: 4, covers: { from: 18, span: 40, s: 62, top: 29, bottom: 18 } },
  coffee: { title: 'lora', time: 240, ease: [0.2, 0.8, 0.2, 1], lift: 3, covers: { from: 10, span: 45, s: 34, top: 32, bottom: 18 } },
  fjord: { title: 'inter', time: 180, ease: [0.2, 0.8, 0.2, 1], lift: 2, covers: { from: 195, span: 55, s: 28, top: 38, bottom: 24 } },
  press: { title: 'literata', time: 120, ease: [0.3, 0, 0.2, 1], lift: 0, covers: { from: 0, span: 360, s: 6, top: 34, bottom: 18 } },
  material: { title: 'literata', time: 250, ease: [0.2, 0, 0, 1], lift: 2, covers: { from: 0, span: 360, s: 30, top: 36, bottom: 22 } }, // only on Android, see material.js
  fluent: { title: 'inter', time: 167, ease: [0, 0, 0, 1], lift: 2, covers: { from: 190, span: 80, s: 32, top: 38, bottom: 24 } }, // only on a computer, see fluent.js
};
// own themes from the time before the styles do not change by themselves
export const PLAIN_STYLE = { title: 'literata', time: 200, ease: [0.2, 0.8, 0.2, 1], lift: 4, covers: { from: 0, span: 360, s: 42, top: 38, bottom: 22 } };
const isReady = (id) => typeof id === 'string' && Object.hasOwn(STYLES_OF, id);
// the ready theme an own one was made from
export const likeOf = ({ id, like }) => [id, like].find(isReady);
export const styleOf = (theme) => STYLES_OF[likeOf(theme)] ?? PLAIN_STYLE;

export const TITLE_FONT = 'MaqrosTitle';
// the reader can turn the book letters of an own theme on and off, then the font of the style does not fit any more
function titleFont({ title }, serif) {
  const isSerif = title === 'literata' || title === 'lora';
  if (serif) return isSerif && title !== 'literata' ? `'${TITLE_FONT}-${title}', var(--book-font)` : 'var(--book-font)';
  return isSerif ? 'initial' : `'${TITLE_FONT}-${title}', var(--sans)`;
}

export const glowsOf = ({ accent, glows }) => glows ?? [accent, mix(accent, '#b25cff', 0.6), mix(accent, '#0fa3b1', 0.6)];
export const isDarkTheme = (theme) => brightness(theme.bg) < 0.2;
// how strong the colors behind the glass are. bright clouds would eat the letters
export const glowPower = (theme) => (theme.glass / 100) * (isDarkTheme(theme) ? 0.8 : 0.62);

// a thin bright line around a piece of glass, the light comes from above. windows get a real bent edge over it, see
// utils/lens.js. shadows and not a border, because a border would scroll away inside a long menu
const glassEdge = (dark, glass) => [
  `inset 0 1px ${alpha('#ffffff', dark ? 0.06 + 0.08 * glass : 0.7)}`,
  ...(dark ? [`inset 0 0 0 1px ${alpha('#ffffff', 0.045)}`] : []),
  ...(dark ? [] : ['0 0 0 1px #0000000f']),
].join(', ');

// the light that follows the pointer over the glass, see .glass-light. letters are counted for it too
export const SHINE = 0.1;
// how much of a cover is seen under the block about its book, see .cover-tint. less of it when no letters could be read
const TINT = 0.26;

// what a button is made of. how = 'solid', 'glass', 'clear', or nothing: as the theme wants. a glass button has no bright
// line around it: on a small thing that is not an edge any more, it is a glow
const SEEN = { solid: 1, glass: 0.6, clear: 0.28 };
function buttonOf(theme, glass, dark, flat) {
  const how = theme.buttons ?? (glass && !flat ? 'glass' : 'solid');
  const body = dark ? mix(mix(theme.bg, theme.text, 0.13), theme.accent, 0.07) : mix(theme.bg, '#ffffff', 0.7);
  return {
    body,
    vars: {
      '--button': alpha(body, SEEN[how]),
      '--button-blur': how === 'solid' ? 'none' : how === 'glass' ? 'blur(14px) saturate(1.6)' : 'blur(4px) saturate(1.3)',
      '--button-edge': dark ? `inset 0 0 0 1px ${alpha(theme.text, how === 'clear' ? 0.16 : 0.05)}` : `0 0 0 1px ${alpha(theme.text, how === 'clear' ? 0.18 : 0.1)}, 0 2px 8px #00000014`,
    },
  };
}

// flat = the bars of a book: there is no colored background behind them
export function derive(theme, flat = false) {
  const { bg, r } = theme;
  const style = styleOf(theme);
  const dark = isDarkTheme(theme);
  const glass = theme.glass / 100;
  const knob = mix(bg, '#ffffff', dark ? 0.08 : 0.6);
  const solid = flat && !dark ? mix(bg, '#ffffff', 0.15) : knob; // a white window over sepia looks like a foreign one
  const side = mix(bg, theme.text, dark ? 0.045 : 0.04);
  // the letters stay the same all day, so they are counted for every sky
  const skies = theme.live ? Object.keys(SKIES).flatMap((sky) => skyBacks(bg, sky, dark)) : [];
  const clouds = glass && !flat ? [...glowsOf(theme).map((glow) => mix(bg, glow, glowPower(theme))), ...skies] : [];
  const still = [bg, solid, knob, side, ...clouds];
  const button = buttonOf(theme, glass, dark, flat);
  const backs = [...still, ...(glass && !flat ? still.map((back) => mix(back, '#ffffff', SHINE)) : []), button.body];
  const text = reach(theme.text, backs, 4.5);
  const pressed = backs.map((back) => mix(back, text, 0.11));
  const accentText = reach(theme.accent, backs, 4.5);
  // under a block about a book lie the colors of its cover, a white or a black one too. the shine does not come there
  const cards = glass && !flat ? still.map((back) => mix(back, '#ffffff', dark ? 0.075 : 0.5)) : [solid];
  const under = (share) => cards.flatMap((card) => [card, mix(card, '#ffffff', share), mix(card, '#000000', share)]);
  let tint = TINT;
  while (tint > 0.02 && worst(dark ? '#ffffff' : '#000000', under(tint)) < 4.5) tint = Math.round((tint - 0.02) * 100) / 100;
  const tinted = under(tint);
  // around a book the colors of the phone would not suit the paper
  const soft = theme.soft && (flat ? mix(bg, theme.accent, 0.2) : theme.soft);
  return {
    dark,
    backs,
    vars: {
      '--window': bg,
      '--sidebar': side,
      '--solid': solid,
      ...button.vars,
      '--card': glass && !flat ? alpha('#ffffff', dark ? 0.075 : 0.5) : solid,
      '--text': text,
      '--muted': reach(mix(text, bg, 0.38), [...backs, ...pressed], 4.5),
      '--tint': tint,
      '--tint-text': reach(text, tinted, 4.5),
      '--tint-muted': reach(mix(text, bg, 0.38), tinted, 4.5),
      '--tint-accent': reach(theme.accent, tinted, 4.5),
      '--line': alpha(text, 0.11),
      '--hover': alpha(text, 0.055),
      '--pressed': alpha(text, 0.1),
      '--accent': theme.accent,
      '--accent-text': accentText,
      '--on': contrast('#ffffff', theme.accent) >= 4.5 ? '#ffffff' : reach('#111111', [theme.accent], 4.5),
      '--danger': reach(dark ? '#ff938c' : '#b3261e', backs, 4.5),
      '--knob': dark ? alpha('#ffffff', 0.14) : knob,
      '--shadow': dark ? '0 1px 3px #00000080, 0 6px 18px #00000059' : `0 1px 2px ${alpha(mix(text, '#000000', 0.3), 0.14)}, 0 6px 18px ${alpha(mix(text, '#000000', 0.3), 0.11)}`,
      '--r-s': `${Math.min(4, r)}px`,
      '--r-m': `${Math.round(r * 0.8)}px`,
      '--r-l': `${theme.big ?? Math.round(r * 1.3)}px`,
      '--title-font': titleFont(style, theme.serif),
      '--title-weight': theme.serif ? 600 : 700,
      '--time': `${style.time}ms`,
      '--ease': `cubic-bezier(${style.ease.join(', ')})`,
      '--move': 'var(--time) var(--ease)',
      '--lift-by': `${-style.lift}px`,
      '--cover-from': style.covers.from,
      '--cover-span': style.covers.span,
      '--cover-s': `${style.covers.s}%`,
      '--cover-top': `${style.covers.top}%`,
      '--cover-bottom': `${style.covers.bottom}%`,
      // what lies over the page: menus, windows, messages
      '--float': glass ? alpha(mix(bg, '#ffffff', dark ? 0.09 : flat ? 0.15 : 0.75), 1 - 0.45 * glass) : soft ? side : bg,
      '--panel': glass ? alpha(solid, 1 - 0.7 * glass) : side,
      '--blur': glass ? `blur(${Math.round(10 + 20 * glass)}px) saturate(1.8)` : 'none',
      '--shine': SHINE,
      '--edge': glass ? glassEdge(dark, glass) : dark ? 'inset 0 1px #ffffff1f, 0 0 0 1px #ffffff14' : `0 0 0 1px ${alpha(text, 0.11)}`,
      '--lift': dark ? '0 2px 6px #00000059, 0 28px 64px -12px #000000b3' : `0 2px 6px ${alpha(text, 0.1)}, 0 24px 56px -14px ${alpha(text, 0.32)}`,
      '--pill': glass ? alpha('#24262e', 0.74) : '#2e2e32',
      ...(soft && { '--soft': soft, '--soft-text': reach(text, [soft], 4.5) }),
    },
  };
}

// colors of the bars around a book: the paper is from the settings of the book, the rest is from the theme
export const readerTheme = (theme, paper) => derive({ ...theme, bg: paper.bg, text: paper.fg, glows: undefined }, true);

// the paper of a book in the colors of the theme. letters are read for hours, so they need more contrast than the buttons.
// a gray in the middle has no readable letters at all: it goes to its nearer end
export function paperOfTheme({ bg: wanted, text, accent }) {
  const dark = isDarkTheme({ bg: wanted });
  const [page, ink] = dark ? ['#000000', '#ffffff'] : ['#ffffff', '#000000'];
  let bg = wanted;
  const codeOn = (color) => mix(color, ink, 0.05);
  for (let share = 0.04; share < 1 && worst(ink, [bg, codeOn(bg)]) < 7; share += 0.04) bg = mix(wanted, page, share);
  const code = codeOn(bg);
  return {
    kind: dark ? 'dark' : brightness(bg) > 0.97 ? 'light' : 'sepia',
    bg,
    fg: reach(text, [bg, code], 7),
    link: reach(accent, [bg, code], 4.5),
    code,
    selection: alpha(accent, 0.3),
  };
}

// ---------- themes of the reader ----------
export const MOST_OWN = 30;
const areColors = (one) => [one?.bg, one?.text, one?.accent].every((color) => typeof color === 'string' && HEX.test(color));
const colorsOf = ({ bg, text, accent, glows }) => ({
  bg,
  text,
  accent,
  ...(Array.isArray(glows) && glows.length === 3 && glows.every((glow) => typeof glow === 'string' && HEX.test(glow)) && { glows }),
});
const between = (value, low, high, usual) => (Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : usual);

export function cleanOwn(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.filter((one) => {
    const good = typeof one?.id === 'string' && one.id.startsWith('own-') && !seen.has(one.id) && areColors(one);
    if (good) seen.add(one.id);
    return good;
  }).slice(0, MOST_OWN).map((one) => ({
    id: one.id,
    name: typeof one.name === 'string' ? one.name.slice(0, 40) : '',
    ...colorsOf(one),
    r: between(one.r, 0, 24, 12),
    glass: between(one.glass, 0, 100, 0),
    serif: one.serif === true,
    ...(isReady(one.like) && { like: one.like }),
    ...(typeof one.dark === 'boolean' && { dark: one.dark }),
    ...(areColors(one.other) && { other: colorsOf(one.other) }),
  }));
}

// the colors of an own theme are for the light or for the dark mode, other = the ones for the other mode. until the reader
// has chosen them they are counted: the same accent on a paper of the other kind
const isForDark = (own) => own.dark ?? isDarkTheme(own);
function turned({ bg, text, accent }, dark) {
  const back = mix(dark ? '#131316' : '#ffffff', accent, dark ? 0.06 : 0.07);
  const ink = mix(isDarkTheme({ bg }) === dark ? text : bg, dark ? '#ffffff' : '#000000', 0.3);
  return { bg: back, text: reach(ink, [back], 10), accent: reach(accent, [back], 4.5) };
}
export function ownTheme({ other, ...own }, dark) {
  if (isForDark(own) === dark) return own;
  const { glows, ...rest } = own;
  return { ...rest, ...(other ?? turned(own, dark)) };
}
// colors change only in the mode that is seen, the rest is the same for both
export function changedOwn(own, { bg, text, accent, ...rest }, dark) {
  const colors = Object.fromEntries(Object.entries({ bg, text, accent }).filter(([, color]) => color));
  // the clouds of a copied theme belong to its old colors
  const paint = (old) => ({ ...colorsOf(old), ...colors, ...((bg || accent) && { glows: undefined }) });
  const next = { ...own, dark: isForDark(own), ...rest };
  if (!Object.keys(colors).length) return next;
  return next.dark === dark ? { ...next, ...paint(own) } : { ...next, other: paint(ownTheme(own, dark)) };
}

// ---------- before the themes there were two styles, a dark mode and seven colors ----------
const OLD_COLORS = { blue: [206, 36], teal: [178, 25], green: [145, 25], orange: [26, 34], red: [355, 42], pink: [325, 40], purple: [268, 48] };
const OLD_PAGES = {
  warm: { light: ['#fbf7ef', '#2d2720'], dark: ['#1f1b17', '#efe7da'] },
  strict: { light: ['#ffffff', '#232326'], dark: ['#1c1c1f', '#f0f0f2'] },
};

// the same colors under the new names: nobody's program changes by itself
export function fromOldStyle({ style, mode, color }) {
  const usual = style === 'warm' ? 'green' : 'blue';
  const [hue, light] = OLD_COLORS[color] ?? OLD_COLORS[usual];
  const make = (kind) => ({
    name: '', bg: OLD_PAGES[style][kind][0], text: OLD_PAGES[style][kind][1],
    accent: kind === 'dark' ? hsl(hue, 0.6, 0.68) : hsl(hue, 0.78, light / 100), r: style === 'warm' ? 12 : 10, glass: 0, serif: style === 'warm',
  });
  const theme = style === 'warm' ? 'paper' : 'strict';
  const shown = mode === 'dark' || mode === 'light' ? mode : 'auto';
  if ((color ?? usual) === usual) return { theme, mode: shown, own: [] };
  return { theme: 'own-old', mode: shown, own: [{ ...make('light'), id: 'own-old', dark: false, other: make('dark'), like: theme }] };
}
