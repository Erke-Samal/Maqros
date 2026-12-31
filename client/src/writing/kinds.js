// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// five ways a text can look. the same rules draw the sheet of the editor (root = ".sheet") and the pages of the book ("body")
import { t } from '../i18n/index.js';

export const KINDS = [
  { id: 'story', label: 'A story or a book', about: 'Chapters, indents, a title page', icon: 'library' },
  { id: 'article', label: 'An article', about: 'A big title, air between the paragraphs', icon: 'scroll' },
  { id: 'science', label: 'A scientific text', about: 'Numbered sections, formulas, sources', icon: 'ruler' },
  { id: 'poem', label: 'Poems', about: 'Every line is a line of a verse', icon: 'quill' },
  { id: 'note', label: 'A simple text', about: 'An empty sheet for anything', icon: 'note' },
];
export const kindOf = (id) => KINDS.find((kind) => kind.id === id) ?? KINDS.at(-1);

const line = (text) => ({ type: 'paragraph', ...(text && { content: [{ type: 'text', text }] }) });
const head = (text, more) => ({ type: 'heading', attrs: { level: 1, ...more }, content: [{ type: 'text', text }] });

// what a new text begins with
export function firstDoc(kind) {
  const content = {
    story: () => [head(t('Chapter {number}', { number: 1 })), line()],
    science: () => [head(t('Abstract'), { plain: true }), line(), head(t('Introduction')), line(), head(t('Conclusion')), line(), head(t('Sources'), { plain: true }), line()],
  }[kind]?.() ?? [line()];
  return JSON.stringify({ type: 'doc', content });
}

// chapters that begin on a new page
export const hasChapters = (kind) => kind === 'story' || kind === 'poem';

const COMMON = `
:root h1, :root h2, :root h3 { line-height: 1.25; break-after: avoid; hyphens: none; text-indent: 0; }
:root h1 { margin: 1.6em 0 .7em; font-size: 1.6em; }
:root h2 { margin: 1.4em 0 .5em; font-size: 1.25em; }
:root h3 { margin: 1.2em 0 .4em; font-size: 1.05em; }
:root p { margin: 0; }
:root blockquote { margin: 1em 0; padding: 0 0 0 1em; border-left: 3px solid; border-color: color-mix(in srgb, currentColor 30%, transparent); font-style: italic; }
:root ul, :root ol { margin: .8em 0; padding: 0 0 0 1.5em; }
:root ul { list-style: disc; }
:root ol { list-style: decimal; }
:root li p { text-indent: 0; margin: .2em 0; }
:root hr { height: auto; margin: 1.6em 0; border: 0; text-align: center; }
:root hr::before { content: '⁂'; font-size: 1.2em; opacity: .6; }
:root figure { margin: 1.4em 0; text-align: center; break-inside: avoid; }
:root figure img { max-width: 100%; max-height: 80vh; height: auto; border-radius: 4px; }
:root figcaption { margin-top: .5em; font-size: .85em; opacity: .75; text-indent: 0; }
:root mark { color: inherit; border-radius: .2em; background: #ffd83d73; }
:root mark.green { background: #7bd88f73; }
:root mark.blue { background: #7ab8ff73; }
:root mark.pink { background: #ff9ac173; }
:root sup, :root sub { font-size: .72em; line-height: 0; }
:root [data-tex] { text-indent: 0; }
:root math { font-family: 'STIX Two Math', 'Cambria Math', math; }
:root div[data-tex] { margin: 1em 0; overflow-x: auto; overflow-y: hidden; text-align: center; }`;

const OWN = {
  story: `
:root p { text-indent: 1.4em; text-align: justify; }
:root :is(h1, h2, h3, hr, figure, blockquote) + p, :root > p:first-child { text-indent: 0; }
:root h1 { margin: 2.4em 0 1.6em; text-align: center; font-weight: 600; letter-spacing: .02em; }
:root h2, :root h3 { text-align: center; }`,
  article: `
:root p { margin: 0 0 .9em; }
:root h1 { font-size: 1.5em; letter-spacing: -.01em; }
:root blockquote { font-size: 1.15em; }`,
  science: `
:root p { margin: 0 0 .5em; text-align: justify; }
:root h1 { font-size: 1.3em; }
:root h2 { font-size: 1.1em; }
:root h3 { font-size: 1em; font-style: italic; }
:root figcaption { font-size: .8em; }`,
  poem: `
:root p { padding-left: 2em; text-indent: -1em; line-height: 1.7; }
:root h1 { margin: 2em 0 1.2em; padding-left: .8em; font-size: 1.4em; font-style: italic; font-weight: 500; }
:root hr { text-align: left; padding-left: 2em; }`,
  note: `
:root p { margin: 0 0 .7em; }
:root h1 { font-size: 1.4em; }`,
};

export const styleOf = (kind, root) => (COMMON + OWN[kindOf(kind).id]).replaceAll(':root', root);

// the numbers of the sections, only while the text is written. a book gets them as letters
export const numbersOf = (kind, root) => (kind !== 'science' ? '' : `
:root { counter-reset: one two three; }
:root h1:not(.plain) { counter-increment: one; counter-set: two three; }
:root h2:not(.plain) { counter-increment: two; counter-set: three; }
:root h3:not(.plain) { counter-increment: three; }
:root h1:not(.plain)::before { content: counter(one) '  '; }
:root h2:not(.plain)::before { content: counter(one) '.' counter(two) '  '; }
:root h3:not(.plain)::before { content: counter(one) '.' counter(two) '.' counter(three) '  '; }`).replaceAll(':root', root);
