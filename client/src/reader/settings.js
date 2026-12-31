// SPDX-License-Identifier: AGPL-3.0-or-later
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

export const LINES = { small: 1.35, normal: 1.55, big: 1.85 };
// gap = empty space at the sides, width = the longest line
const MARGINS = { small: { gap: '4%', width: '880px' }, normal: { gap: '7%', width: '720px' }, big: { gap: '12%', width: '580px' } };

// ready sets for one press
export const STYLES = {
  original: { label: 'As in the book', font: 'book', spacing: 'normal', margins: 'normal', align: 'book', paragraphs: 'book', bolder: false },
  classic: { label: 'Classic', font: 'literata', spacing: 'normal', margins: 'normal', align: 'justify', paragraphs: 'indent', bolder: false },
  modern: { label: 'Modern', font: 'inter', spacing: 'normal', margins: 'normal', align: 'left', paragraphs: 'space', bolder: false },
  calm: { label: 'Calm', font: 'lora', spacing: 'big', margins: 'big', align: 'left', paragraphs: 'space', bolder: false },
  compact: { label: 'Compact', font: 'ptserif', spacing: 'small', margins: 'small', align: 'justify', paragraphs: 'indent', bolder: false },
};
export const hasStyle = (settings, id) => Object.entries(STYLES[id]).every(([key, value]) => key === 'label' || settings[key] === value);

// paragraphs: 'book', 'indent' (the first line goes in) or 'space' (an empty line between them)
// align: 'book' = as in the book, 'left' or 'justify'. even edges without hyphens leave big holes between words
// paper: a name from PAPERS, 'theme' (as the program), 'own' (colors) or 'auto' (by the clock)
// glass: soft light behind the text, see reader/pageLight.js. not there = as the theme of the program
// zoom: 'fit-page', 'fit-width' or a number (1 = 100%). columns: pages next to each other
// crop: pdf, djvu and cbz without their empty margins, on a phone the letters are too small with them. asText: a pdf as text that fits the screen
const isNarrow = () => globalThis.innerWidth <= 600;
export const DEFAULTS = { v: 3, paper: 'theme', colors: { bg: '#e4eadb', fg: '#26331f' }, size: 100, font: 'book', spacing: 'normal', margins: 'normal', align: 'book', paragraphs: 'book', bolder: false, hyphens: true, flow: 'paginated', zoom: 'fit-page', crop: isNarrow(), asText: false, columns: 2 };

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
    const saved = { ...DEFAULTS, ...(own ? JSON.parse(own) : upgraded(JSON.parse(localStorage.getItem('reader')))), own: Boolean(own) };
    const known = (PAPERS[saved.paper] || ['auto', 'own', 'theme'].includes(saved.paper)) && HEX.test(saved.colors.bg) && HEX.test(saved.colors.fg) && LINES[saved.spacing] && MARGINS[saved.margins];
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
export function bookCss({ paper, colors, theme, size, font, fontCss, spacing, align, paragraphs, bolder, hyphens, clear }) {
  const { kind, bg, fg, link, code, selection = 'hsl(206 90% 60% / 0.35)' } = paperOf({ paper, colors, theme });
  const family = familyOf(font, fontCss);
  return `
    ${fontCss ?? ''}
    html { font-size: ${size}% !important; background: ${clear ? 'transparent' : bg} !important; color: ${fg} !important; }
    body { background: transparent !important; color: inherit !important; }
    ${kind === 'light' ? '' : 'body * { color: inherit !important; background-color: transparent !important; border-color: currentColor; }'}
    ${kind === 'dark' ? 'img { background-color: #fff !important; }' : ''}
    ${kind === 'light' ? '' : `img.cut-ink { background: none !important; ${kind === 'dark' ? 'filter: invert(1) hue-rotate(180deg); mix-blend-mode: screen;' : 'mix-blend-mode: multiply;'} }`}
    ${['light', 'dark'].includes(kind) ? '' : 'img { mix-blend-mode: multiply; }'} /* a drawing lies on the paper, not in a white box */
    ${family ? `body, p, li, dd, td, h1, h2, h3, h4, blockquote { font-family: ${family} !important; }` : ''}
    a:any-link { color: ${link} !important; }
    p, li, blockquote, dd { line-height: ${LINES[spacing]}${spacing === 'normal' ? '' : ' !important'}; hyphens: auto; }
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
  const { gap, width } = MARGINS[settings.margins];
  // a phone is narrow, there the sides are a little smaller
  set('gap', settings.margins === 'normal' && window.innerWidth <= 600 ? '5%' : gap);
  set('max-column-count', settings.columns);
  set('max-inline-size', width);
  set('flow', settings.flow);
  renderer.setStyles(bookCss(settings));
}
