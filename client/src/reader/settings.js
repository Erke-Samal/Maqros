// how the page looks. saved in the browser, because a phone and a laptop need different sizes
export const PAPERS = {
  light: { label: 'Light', bg: '#ffffff', fg: '#1d1d20', link: '#1c71d8', code: '#0000000a' },
  sepia: { label: 'Sepia', bg: '#f3e9d2', fg: '#4b3a26', link: '#8a4b08', code: '#5b3a0014' },
  dark: { label: 'Dark', bg: '#222226', fg: '#deddda', link: '#99c1f1', code: '#ffffff12' },
};

const FONTS = {
  book: '',
  serif: "Literata, 'Source Serif 4', Georgia, 'Noto Serif', serif",
  sans: "'Adwaita Sans', Inter, 'Segoe UI', 'Noto Sans', sans-serif",
};
const MONO = "'JetBrains Mono', 'Adwaita Mono', 'Cascadia Code', Consolas, 'DejaVu Sans Mono', monospace";

// zoom: 'fit-page', 'fit-width' or a number (1 = 100%). columns: pages next to each other
const DEFAULTS = { paper: 'light', size: 100, font: 'book', flow: 'paginated', zoom: 'fit-page', columns: 2 };

export function loadSettings() {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('reader')) };
    return PAPERS[saved.paper] ? saved : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(settings) {
  localStorage.setItem('reader', JSON.stringify(settings));
}

// css that goes inside the book. !important, because the book has its own styles
export function bookCss({ paper, size, font }) {
  const { bg, fg, link, code } = PAPERS[paper];
  return `
    html { font-size: ${size}% !important; background: ${bg} !important; color: ${fg} !important; }
    body { background: transparent !important; color: inherit !important; }
    ${paper === 'light' ? '' : 'body * { color: inherit !important; background-color: transparent !important; border-color: currentColor; }'}
    ${paper === 'dark' ? 'img { background-color: #fff !important; }' : ''}
    ${FONTS[font] ? `body, p, li, dd, td, h1, h2, h3, h4, blockquote { font-family: ${FONTS[font]} !important; }` : ''}
    a:any-link { color: ${link} !important; }
    p, li, blockquote, dd { line-height: 1.55; hyphens: auto; }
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

// foliate-js has no js properties for this, only attributes
export function applySettings(view, settings) {
  const { renderer, isFixedLayout } = view;
  if (isFixedLayout) {
    renderer.setAttribute('zoom', settings.zoom);
    return;
  }
  renderer.setAttribute('flow', settings.flow);
  renderer.setAttribute('gap', '7%');
  renderer.setAttribute('max-inline-size', '720px');
  renderer.setAttribute('max-column-count', settings.columns);
  renderer.setStyles(bookCss(settings));
}
