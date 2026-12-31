// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// free fonts (OFL) that come with the program. all of them have the Kazakh letters. a font is loaded when it is chosen
import { useEffect, useState } from 'react';

export const FONTS = {
  literata: { name: 'Literata', back: 'serif', files: () => [import('@fontsource-variable/literata/wght.css?inline'), import('@fontsource-variable/literata/wght-italic.css?inline')] },
  lora: { name: 'Lora', back: 'serif', files: () => [import('@fontsource-variable/lora/wght.css?inline'), import('@fontsource-variable/lora/wght-italic.css?inline')] },
  ptserif: {
    name: 'PT Serif',
    back: 'serif',
    files: () => [import('@fontsource/pt-serif/400.css?inline'), import('@fontsource/pt-serif/400-italic.css?inline'), import('@fontsource/pt-serif/700.css?inline'), import('@fontsource/pt-serif/700-italic.css?inline')],
  },
  inter: { name: 'Inter', back: 'sans-serif', files: () => [import('@fontsource-variable/inter/wght.css?inline'), import('@fontsource-variable/inter/wght-italic.css?inline')] },
  golos: { name: 'Golos Text', back: 'sans-serif', files: () => [import('@fontsource-variable/golos-text/wght.css?inline')] },
};

// a book is a page with its own address, so there the files need a full one
export function renamed(css, family, origin) {
  return css.replace(/font-family:[^;}]+/g, `font-family:${family}`).replace(/url\((["']?)\//g, (all, quote) => `url(${quote}${origin}/`);
}

export async function fontCss(id, family) {
  const parts = await Promise.all(FONTS[id].files());
  return parts.map((part) => renamed(part.default, family, window.location.origin)).join('\n');
}

// '' until the font is there
export function useFontCss(id, family) {
  const [loaded, setLoaded] = useState({});
  useEffect(() => {
    if (!FONTS[id]) return;
    let closed = false;
    fontCss(id, family).then((css) => !closed && setLoaded({ id, css })).catch(() => {}); // the font of the system stays
    return () => {
      closed = true;
    };
  }, [id, family]);
  return loaded.id === id ? loaded.css : '';
}

// every font is shown by its own letters. the browser loads only the small files with the letters of the names
let shown = false;
export function showFonts() {
  if (shown) return;
  shown = true;
  Promise.all(Object.keys(FONTS).map((id) => fontCss(id, `Show-${id}`))).then((css) => {
    document.head.append(Object.assign(document.createElement('style'), { textContent: css.join('\n') }));
  }).catch(() => {
    shown = false; // the names stay in the usual letters
  });
}
export const shownFont = (id) => (FONTS[id] ? `Show-${id}, ${FONTS[id].back}` : { serif: 'serif', sans: 'sans-serif' }[id]);
