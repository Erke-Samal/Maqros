// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { paperOfTheme } from '../themes.js';
import { FONTS } from '../utils/fonts.js';

// how the page looks. saved in the browser, because a phone and a laptop need different sizes
// kind: how pictures look on it. light = as they are, sepia = the paper is seen through, dark = turned to dark
// they are shown in this order
export const PAPERS = {
  light: { kind: 'light', label: 'Light', bg: '#ffffff', fg: '#1d1d20', link: '#1c71d8', code: '#0000000a' },
  cream: { kind: 'sepia', label: 'Cream', bg: '#faf5e9', fg: '#33302a', link: '#8a4b08', code: '#5b3a0010' },
  sepia: { kind: 'sepia', label: 'Sepia', bg: '#f3e9d2', fg: '#4b3a26', link: '#8a4b08', code: '#5b3a0014' },
  gray: { kind: 'sepia', label: 'Gray', bg: '#e4e4e1', fg: '#2b2b2b', link: '#1a5fb4', code: '#0000000d' },
  green: { kind: 'sepia', label: 'Green', bg: '#dfe9d9', fg: '#26331f', link: '#1a5fb4', code: '#1f3d0f12' },
  dark: { kind: 'dark', label: 'Dark', bg: '#222226', fg: '#deddda', link: '#99c1f1', code: '#ffffff12' },
  night: { kind: 'dark', label: 'Night', bg: '#1d1a16', fg: '#cbbda6', link: '#dba765', code: '#ffffff0f' },
  black: { kind: 'dark', label: 'Black', bg: '#000000', fg: '#b8b8b8', link: '#99c1f1', code: '#ffffff14' },
};

// a screen of electronic ink has no colors, and gray letters on it are hard to read
const EINK = { kind: 'light', bg: '#ffffff', fg: '#000000', link: '#000000', code: '#00000000' };

const HEX = /^#[\da-f]{6}$/i;
const brightness = (color) => [0.299, 0.587, 0.114].reduce((sum, part, i) => sum + part * Number.parseInt(color.slice(1 + i * 2, 3 + i * 2), 16), 0);

// 'theme' = the colors of the program. 'own' = two colors that the reader picked, the others are made from them
export function paperOf({ paper, colors, theme }) {
  if (paper === 'theme') return theme ? paperOfTheme(theme) : PAPERS.light;
  if (paper === 'eink') return EINK;
  if (paper !== 'own') return PAPERS[paper];
  const { bg, fg } = colors;
  return { kind: brightness(bg) < brightness(fg) ? 'dark' : 'sepia', bg, fg, link: `color-mix(in srgb, ${fg}, #3584e4)`, code: `${fg}12` };
}

// settings.font: a name from here or from utils/fonts.js, or 'own:' + name of the family
export const OWN_FONT = 'MaqrosOwn';
const SYSTEM_FONTS = {
  book: '',
  serif: "Literata, 'Source Serif 4', Georgia, 'Noto Serif', serif",
  sans: "'Adwaita Sans', Inter, 'Segoe UI', 'Noto Sans', sans-serif",
};
const MONO = "'JetBrains Mono', 'Adwaita Mono', 'Cascadia Code', Consolas, 'DejaVu Sans Mono', monospace";

// [gap = empty space at the sides, the same on a phone, width = the longest line]
const MARGINS = [
  ['2%', '2%', '1040px'],
  ['4%', '4%', '880px'],
  ['5.5%', '4.5%', '800px'],
  ['7%', '5%', '720px'],
  ['9.5%', '8%', '650px'],
  ['12%', '12%', '580px'],
  ['15%', '15%', '500px'],
  ['18%', '18%', '420px'],
];
export function sidesOf(margins, phone) {
  const [gap, narrow, width] = MARGINS[margins];
  return { gap: phone ? narrow : gap, width };
}

// what is changed step by step: the height of a line, the place in MARGINS, more space between letters and words in % of a letter
const STEPS = {
  spacing: { from: 1.25, to: 2.15, by: 0.1 },
  margins: { from: 0, to: MARGINS.length - 1, by: 1 },
  letters: { from: -2, to: 16, by: 2 },
  words: { from: -5, to: 50, by: 5 },
};
const fits = (settings) => Object.entries(STEPS).every(([key, { from, to }]) => Number.isFinite(settings[key]) && settings[key] >= from && settings[key] <= to && (key !== 'margins' || MARGINS[settings[key]]));

// the same settings come back when there is no step more
export function stepped(settings, key, way) {
  const { from, to, by } = STEPS[key];
  const value = Number(Math.min(to, Math.max(from, settings[key] + way * by)).toFixed(2));
  return value === settings[key] ? settings : { ...settings, [key]: value };
}

// before there were only three steps, with names
const NAMED = { spacing: { small: 1.35, normal: 1.55, big: 1.85 }, margins: { small: 1, normal: 3, big: 5 } };
const numbered = (saved) => saved && { ...saved, ...Object.fromEntries(Object.entries(NAMED).filter(([key]) => typeof saved[key] === 'string').map(([key, names]) => [key, names[saved[key]]])) };

// ready sets for one press
export const STYLES = {
  original: { label: 'As in the book', font: 'book', spacing: 1.55, margins: 3, letters: 0, words: 0, align: 'book', paragraphs: 'book', bolder: false },
  classic: { label: 'Classic', font: 'literata', spacing: 1.55, margins: 3, letters: 0, words: 0, align: 'justify', paragraphs: 'indent', bolder: false },
  modern: { label: 'Modern', font: 'inter', spacing: 1.55, margins: 3, letters: 0, words: 0, align: 'left', paragraphs: 'space', bolder: false },
  calm: { label: 'Calm', font: 'lora', spacing: 1.85, margins: 5, letters: 0, words: 0, align: 'left', paragraphs: 'space', bolder: false },
  compact: { label: 'Compact', font: 'ptserif', spacing: 1.35, margins: 1, letters: 0, words: 0, align: 'justify', paragraphs: 'indent', bolder: false },
  airy: { label: 'Airy', font: 'golos', spacing: 1.75, margins: 3, letters: 4, words: 15, align: 'left', paragraphs: 'space', bolder: false },
};
export const hasStyle = (settings, id) => Object.entries(STYLES[id]).every(([key, value]) => key === 'label' || settings[key] === value);

// paragraphs: 'book', 'indent' (the first line goes in) or 'space' (an empty line between them)
// align: 'book' = as in the book, 'left' or 'justify'. even edges without hyphens leave big holes between words
// paper: a name from PAPERS, 'theme' (as the program), 'own' (colors) or 'auto' (by the clock)
// zoom: 'fit-page', 'fit-width' or a number (1 = 100%). columns: pages next to each other
// crop: pdf, djvu and cbz without their empty margins, on a phone the letters are too small with them. asText: a pdf as text that fits the screen
export const isNarrow = () => globalThis.innerWidth <= 600;
export const DEFAULTS = { v: 3, paper: 'theme', colors: { bg: '#e4eadb', fg: '#26331f' }, size: 100, font: 'book', spacing: 1.55, margins: 3, letters: 0, words: 0, align: 'book', paragraphs: 'book', bolder: false, hyphens: true, flow: 'paginated', zoom: 'fit-page', crop: isNarrow(), asText: false, columns: 2 };

const bookKey = (ebookId) => `reader-book-${ebookId}`;

// before the paper of the theme (v: 2) the light one was the usual one, almost nobody has chosen it.
// before v: 3 a phone did not cut the margins by itself
export function upgraded(saved) {
  if (!saved || saved.v >= 3) return saved;
  const paper = !saved.v && (!saved.paper || saved.paper === 'light') ? 'theme' : saved.paper;
  return { ...saved, v: 3, paper, crop: saved.crop || isNarrow() };
}

// a book can have its own settings (own: true), all other books share one set
export function loadSettings(ebookId) {
  try {
    const own = ebookId ? localStorage.getItem(bookKey(ebookId)) : null;
    const saved = { ...DEFAULTS, ...numbered(own ? JSON.parse(own) : upgraded(JSON.parse(localStorage.getItem('reader')))), own: Boolean(own) };
    const known = (PAPERS[saved.paper] || ['auto', 'own', 'theme'].includes(saved.paper)) && HEX.test(saved.colors.bg) && HEX.test(saved.colors.fg) && fits(saved);
    return known ? saved : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

// returns the settings to use now: "only for this book" switched off -> the common ones come back
export function saveSettings(settings, ebookId) {
  const text = JSON.stringify({ ...settings, own: undefined });
  if (settings.own) {
    localStorage.setItem(bookKey(ebookId), text);
    return settings;
  }
  if (localStorage.getItem(bookKey(ebookId))) {
    localStorage.removeItem(bookKey(ebookId));
    return loadSettings();
  }
  localStorage.setItem('reader', text);
  return settings;
}

// '' = the font that the book has
export const familyOf = (font, fontCss) => (fontCss ? `${OWN_FONT}, ${FONTS[font]?.back ?? 'serif'}` : SYSTEM_FONTS[font] ?? '');

export const PARAGRAPHS = { indent: 'margin-block: 0 !important; text-indent: 1.5em !important;', space: 'margin-block: 0 0.8em !important; text-indent: 0 !important;' };

// css that goes inside the book. !important, because the book has its own styles
// fontCss = the files of the reader's own font, empty when it is not on this device
export function bookCss({ paper, colors, theme, size, font, fontCss, spacing, letters, words, align, paragraphs, bolder, hyphens }) {
  const { kind, bg, fg, link, code, selection = 'hsl(206 90% 60% / 0.35)' } = paperOf({ paper, colors, theme });
  const family = familyOf(font, fontCss);
  return `
    ${fontCss ?? ''}
    html { font-size: ${size}% !important; background: ${bg} !important; color: ${fg} !important; }
    body { background: transparent !important; color: inherit !important; }
    ${kind === 'light' ? '' : 'body * { color: inherit !important; background-color: transparent !important; border-color: currentColor; }'}
    ${kind === 'dark' ? 'img { background-color: #fff !important; }' : ''}
    ${kind === 'light' ? '' : `img.cut-ink { background: none !important; ${kind === 'dark' ? 'filter: invert(1) hue-rotate(180deg); mix-blend-mode: screen;' : 'mix-blend-mode: multiply;'} }`}
    ${['light', 'dark'].includes(kind) ? '' : 'img { mix-blend-mode: multiply; }'} /* a drawing lies on the paper, not in a white box */
    ${family ? `body, p, li, dd, td, h1, h2, h3, h4, blockquote { font-family: ${family} !important; }` : ''}
    a:any-link { color: ${link} !important; }
    p, li, blockquote, dd { line-height: ${spacing}${spacing === DEFAULTS.spacing ? '' : ' !important'}; hyphens: auto; }
    ${letters || words ? `
    body, p, li, blockquote, dd, td, h1, h2, h3, h4, h5, h6 { letter-spacing: ${letters / 100}em !important; word-spacing: ${words / 100}em !important; }
    :is(p, li, blockquote, dd, td):is(:lang(ar), :lang(fa), :lang(ur)) { letter-spacing: 0 !important; } /* these letters are joined */
    pre, code, kbd, samp, tt { letter-spacing: 0 !important; word-spacing: 0 !important; }` : ''}
    ${hyphens || align === 'justify' ? '' : 'body, body * { hyphens: none !important; }'}
    h1, h2, h3, h4, h5, h6 { hyphens: none !important; }
    ${align === 'book' ? '' : `html[data-marked] :is(p, li, blockquote, dd):not([data-centered]) { text-align: ${align === 'left' ? 'start' : 'justify'} !important; }`}
    ${paragraphs === 'book' ? '' : `html[data-marked] p:not([data-centered]) { ${PARAGRAPHS[paragraphs]} }`}
    ${bolder ? 'body { -webkit-text-stroke: 0.022em; }' : ''}
    img, svg, table { max-width: 100%; }
    figure { break-inside: avoid; }
    table { overflow-wrap: anywhere; }

    /* program code: one font, no hyphens, long lines go to the next line and are not cut */
    pre, code, kbd, samp, tt { font-family: ${MONO} !important; hyphens: none !important; font-variant-ligatures: none; }
    pre {
      padding: 0.7em 0.9em !important;
      border-radius: 6px;
      background-color: ${code} !important;
      font-size: 0.84em !important;
      line-height: 1.45 !important;
      text-align: left !important;
      white-space: pre-wrap !important;
      overflow-wrap: anywhere;
      tab-size: 4;
    }
    pre code { font-size: 1em !important; }
    ::selection { background: ${selection}; }
  `;
}

// a poem or a title in the middle of the line must stay there when the other text gets even edges
export function markCentered(doc) {
  for (const element of doc.querySelectorAll('p, li, blockquote, dd')) {
    if (/center|right|end/.test(doc.defaultView.getComputedStyle(element).textAlign)) element.dataset.centered = '';
  }
  doc.documentElement.dataset.marked = '';
}

// foliate-js has no js properties for this, only attributes
export function applySettings(view, settings) {
  const { renderer, isFixedLayout } = view;
  // the same value again would draw the page again and it would blink
  const set = (name, value) => renderer.getAttribute(name) !== String(value) && renderer.setAttribute(name, value);
  if (isFixedLayout) {
    set('zoom', settings.zoom);
    renderer.crop = (settings.crop && view.book.cropBox) || null;
    return;
  }
  const { gap, width } = sidesOf(settings.margins, isNarrow());
  set('gap', gap);
  set('max-column-count', settings.columns);
  set('max-inline-size', width);
  set('flow', settings.flow);
  renderer.setStyles(bookCss(settings));
}
