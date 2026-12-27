// SPDX-License-Identifier: AGPL-3.0-or-later
// how the page looks. saved in the browser, because a phone and a laptop need different sizes
// kind: how pictures look on it. light = as they are, sepia = the paper is seen through, dark = turned to dark
export const PAPERS = {
  light: { kind: 'light', label: 'Light', bg: '#ffffff', fg: '#1d1d20', link: '#1c71d8', code: '#0000000a' },
  sepia: { kind: 'sepia', label: 'Sepia', bg: '#f3e9d2', fg: '#4b3a26', link: '#8a4b08', code: '#5b3a0014' },
  dark: { kind: 'dark', label: 'Dark', bg: '#222226', fg: '#deddda', link: '#99c1f1', code: '#ffffff12' },
};

const HEX = /^#[\da-f]{6}$/i;
const brightness = (color) => [0.299, 0.587, 0.114].reduce((sum, part, i) => sum + part * Number.parseInt(color.slice(1 + i * 2, 3 + i * 2), 16), 0);

// 'own' = two colors that the reader picked, the others are made from them
export function paperOf({ paper, colors }) {
  if (paper !== 'own') return PAPERS[paper];
  const { bg, fg } = colors;
  return { kind: brightness(bg) < brightness(fg) ? 'dark' : 'sepia', bg, fg, link: `color-mix(in srgb, ${fg}, #3584e4)`, code: `${fg}12` };
}

export const OWN_FONT = 'MaqrosOwn'; // settings.font is 'own:' + name of the family
const FONTS = {
  book: '',
  serif: "Literata, 'Source Serif 4', Georgia, 'Noto Serif', serif",
  sans: "'Adwaita Sans', Inter, 'Segoe UI', 'Noto Sans', sans-serif",
};
const MONO = "'JetBrains Mono', 'Adwaita Mono', 'Cascadia Code', Consolas, 'DejaVu Sans Mono', monospace";

const SPACING = { small: 1.35, normal: 1.55, big: 1.85 };
// gap = empty space at the sides, width = the longest line
const MARGINS = { small: { gap: '4%', width: '880px' }, normal: { gap: '7%', width: '720px' }, big: { gap: '12%', width: '580px' } };

// align: 'book' = as in the book, 'left' or 'justify'. even edges without hyphens leave big holes between words
// paper: a name from PAPERS, 'own' (colors) or 'auto' (by the clock)
// zoom: 'fit-page', 'fit-width' or a number (1 = 100%). columns: pages next to each other
// crop: pdf, djvu and cbz without their empty margins. asText: a pdf as text that fits the screen
const DEFAULTS = { paper: 'light', colors: { bg: '#e4eadb', fg: '#26331f' }, size: 100, font: 'book', spacing: 'normal', margins: 'normal', align: 'book', hyphens: true, flow: 'paginated', zoom: 'fit-page', crop: false, asText: false, columns: 2 };

const bookKey = (ebookId) => `reader-book-${ebookId}`;

// a book can have its own settings (own: true), all other books share one set
export function loadSettings(ebookId) {
  try {
    const own = ebookId ? localStorage.getItem(bookKey(ebookId)) : null;
    const saved = { ...DEFAULTS, ...JSON.parse(own ?? localStorage.getItem('reader')), own: Boolean(own) };
    const known = (PAPERS[saved.paper] || ['auto', 'own'].includes(saved.paper)) && HEX.test(saved.colors.bg) && HEX.test(saved.colors.fg) && SPACING[saved.spacing] && MARGINS[saved.margins];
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

// css that goes inside the book. !important, because the book has its own styles
// fontCss = the files of the reader's own font, empty when it is not on this device
export function bookCss({ paper, colors, size, font, fontCss, spacing, align, hyphens }) {
  const { kind, bg, fg, link, code } = paperOf({ paper, colors });
  const family = fontCss ? `${OWN_FONT}, serif` : FONTS[font];
  return `
    ${fontCss ?? ''}
    html { font-size: ${size}% !important; background: ${bg} !important; color: ${fg} !important; }
    body { background: transparent !important; color: inherit !important; }
    ${kind === 'light' ? '' : 'body * { color: inherit !important; background-color: transparent !important; border-color: currentColor; }'}
    ${kind === 'dark' ? 'img { background-color: #fff !important; }' : ''}
    ${kind === 'light' ? '' : `img.cut-ink { background: none !important; ${kind === 'dark' ? 'filter: invert(1) hue-rotate(180deg); mix-blend-mode: screen;' : 'mix-blend-mode: multiply;'} }`}
    ${family ? `body, p, li, dd, td, h1, h2, h3, h4, blockquote { font-family: ${family} !important; }` : ''}
    a:any-link { color: ${link} !important; }
    p, li, blockquote, dd { line-height: ${SPACING[spacing]}${spacing === 'normal' ? '' : ' !important'}; hyphens: auto; }
    ${hyphens || align === 'justify' ? '' : 'body, body * { hyphens: none !important; }'}
    h1, h2, h3, h4, h5, h6 { hyphens: none !important; }
    ${align === 'book' ? '' : `html[data-marked] :is(p, li, blockquote, dd):not([data-centered]) { text-align: ${align === 'left' ? 'start' : 'justify'} !important; }`}
    img, svg, table { max-width: 100%; }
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
    ::selection { background: hsl(206 90% 60% / 0.35); }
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
  set('gap', gap);
  set('max-column-count', settings.columns);
  set('max-inline-size', width);
  set('flow', settings.flow);
  renderer.setStyles(bookCss(settings));
}
