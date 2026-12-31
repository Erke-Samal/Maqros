// SPDX-License-Identifier: AGPL-3.0-or-later
// a piece of a book that looks as the settings say
import { useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { useFontCss } from '../utils/fonts.js';
import { paperNow } from './habits.js';
import { familyOf, LINES, OWN_FONT, paperOf, PARAGRAPHS } from './settings.js';

const SIDES = { small: 12, normal: 20, big: 34 };

// the font of the open book, for "As in the book"
function fontOfBook() {
  const view = [...document.querySelectorAll('foliate-view')].find((one) => one.offsetParent);
  const text = view?.renderer?.getContents?.()[0]?.doc?.querySelector('p');
  return text && getComputedStyle(text).fontFamily;
}

// fonts = family -> css of my own ones. short = one language, for the window over an open book
export default function Sample({ settings, habits, fonts, eink, short }) {
  const { theme } = useApp();
  const [bookFont] = useState(() => (short && settings.font === 'book' ? fontOfBook() : null));
  const free = useFontCss(settings.font, OWN_FONT);
  const css = settings.font.startsWith('own:') ? fonts?.get?.(settings.font.slice(4)) : free;
  const { bg, fg } = paperOf({ ...settings, theme, paper: eink ? 'eink' : settings.paper === 'auto' ? paperNow(habits) : settings.paper });
  const paragraph = PARAGRAPHS[settings.paragraphs]?.replaceAll(' !important', '') ?? 'margin-block: 0 0.4em;';
  return (
    <div className={`sample${short ? ' sample-short' : ''}`} lang="ru" style={{ background: bg, color: fg, paddingInline: SIDES[settings.margins], fontFamily: familyOf(settings.font, css) || bookFont || 'serif', fontSize: `${settings.size * 0.16}px`, lineHeight: LINES[settings.spacing], textAlign: settings.align === 'justify' ? 'justify' : 'start', hyphens: settings.hyphens && settings.align !== 'justify' ? 'auto' : undefined, WebkitTextStroke: settings.bolder ? '0.022em' : undefined }}>
      <style>{`${css ?? ''}\n.sample p { ${paragraph} }`}</style>
      {/* three alphabets, so it is seen at once that a font has the letters */}
      {!short && <p lang="en">Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.</p>}
      <p>Алисе наскучило сидеть с сестрой без дела на берегу реки: разок-другой она заглянула в книжку.</p>
      {short ? <p>Но там не было ни картинок, ни разговоров.</p> : <p lang="kk">Әліс өзен жағасында әпкесінің қасында бос отырудан қатты жалыға бастады, ұйқысы да келіп тұрған.</p>}
    </div>
  );
}
