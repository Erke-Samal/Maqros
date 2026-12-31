// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what a text of the reader is made of. the same document is shown by the editor and becomes a book in book.js.
// a text can also come from the folder of the devices, so every value is checked before it is shown
import { Schema } from 'prosemirror-model';

export const SHADES = ['yellow', 'green', 'blue', 'pink'];
const ALIGNS = ['left', 'center', 'right', 'justify'];
const PICTURE = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const LINK = /^(https?:\/\/|mailto:)[^\s"<>]+$/i;
const TEXT = 5000; // letters of a note or a formula

export const isLink = (href) => LINK.test(href);

const only = (good) => (value) => { if (!good(value)) throw new RangeError('a wrong value in the text'); };
const text = (max) => only((value) => typeof value === 'string' && value.length <= max);

const align = { align: { default: null, validate: only((value) => value === null || ALIGNS.includes(value)) } };
const alignOf = (dom) => (ALIGNS.includes(dom.style.textAlign) ? dom.style.textAlign : null);
const aligned = ({ align: side }) => (side ? { style: `text-align: ${side}` } : {});

const nodes = {
  doc: { content: 'block+' },
  paragraph: {
    group: 'block', content: 'inline*', attrs: align,
    parseDOM: [{ tag: 'p', getAttrs: (dom) => ({ align: alignOf(dom) }) }],
    toDOM: (node) => ['p', aligned(node.attrs), 0],
  },
  // plain = without a number in a scientific text
  heading: {
    group: 'block', content: 'inline*', defining: true, marks: 'em underline strike sup sub',
    attrs: { level: { default: 1, validate: only((value) => [1, 2, 3].includes(value)) }, plain: { default: false, validate: 'boolean' }, ...align },
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, getAttrs: (dom) => ({ level: Math.min(level, 3), plain: dom.className === 'plain', align: alignOf(dom) }) })),
    toDOM: (node) => [`h${node.attrs.level}`, { ...aligned(node.attrs), ...(node.attrs.plain && { class: 'plain' }) }, 0],
  },
  blockquote: { group: 'block', content: 'block+', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
  bullet_list: { group: 'block', content: 'list_item+', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
  ordered_list: { group: 'block', content: 'list_item+', parseDOM: [{ tag: 'ol' }], toDOM: () => ['ol', 0] },
  list_item: { content: 'paragraph block*', defining: true, parseDOM: [{ tag: 'li' }], toDOM: () => ['li', 0] },
  divider: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
  picture: {
    group: 'block', draggable: true,
    attrs: { src: { validate: only((value) => PICTURE.test(value)) }, caption: { default: '', validate: text(TEXT) } },
    parseDOM: [{ tag: 'img[src]', getAttrs: (dom) => PICTURE.test(dom.getAttribute('src')) && { src: dom.getAttribute('src'), caption: dom.alt } }],
    toDOM: ({ attrs }) => ['figure', ['img', { src: attrs.src, alt: attrs.caption }], ...(attrs.caption ? [['figcaption', attrs.caption]] : [])],
  },
  formula: {
    group: 'block', attrs: { tex: { validate: text(TEXT) } },
    parseDOM: [{ tag: 'div[data-tex]', getAttrs: (dom) => ({ tex: dom.dataset.tex }) }],
    toDOM: ({ attrs }) => ['div', { 'data-tex': attrs.tex }],
  },
  small_formula: {
    group: 'inline', inline: true, attrs: { tex: { validate: text(TEXT) } },
    parseDOM: [{ tag: 'span[data-tex]', getAttrs: (dom) => ({ tex: dom.dataset.tex }) }],
    toDOM: ({ attrs }) => ['span', { 'data-tex': attrs.tex }],
  },
  footnote: {
    group: 'inline', inline: true, attrs: { text: { validate: text(TEXT) } },
    parseDOM: [{ tag: 'sup[data-note]', priority: 60, getAttrs: (dom) => ({ text: dom.dataset.note }) }],
    toDOM: ({ attrs }) => ['sup', { 'data-note': attrs.text }],
  },
  hard_break: { group: 'inline', inline: true, selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
  text: { group: 'inline' },
};

const simple = (tag, ...rules) => ({ parseDOM: rules, toDOM: () => [tag, 0] });
const marks = {
  link: {
    inclusive: false, attrs: { href: { validate: only(isLink) } },
    parseDOM: [{ tag: 'a[href]', getAttrs: (dom) => isLink(dom.getAttribute('href')) && { href: dom.getAttribute('href') } }],
    toDOM: ({ attrs }) => ['a', { href: attrs.href }, 0],
  },
  strong: simple('strong', { tag: 'strong' }, { tag: 'b', getAttrs: (dom) => dom.style.fontWeight !== 'normal' && null }, { style: 'font-weight', getAttrs: (value) => /^(bold(er)?|[6-9]\d\d)$/.test(value) && null }),
  em: simple('em', { tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }),
  underline: simple('u', { tag: 'u' }, { style: 'text-decoration=underline' }),
  strike: simple('s', { tag: 's' }, { tag: 'del' }, { tag: 'strike' }),
  sup: { ...simple('sup', { tag: 'sup' }), excludes: 'sup sub' },
  sub: { ...simple('sub', { tag: 'sub' }), excludes: 'sup sub' },
  marker: {
    attrs: { shade: { default: SHADES[0], validate: only((value) => SHADES.includes(value)) } },
    parseDOM: [{ tag: 'mark', getAttrs: (dom) => ({ shade: SHADES.includes(dom.className) ? dom.className : SHADES[0] }) }],
    toDOM: ({ attrs }) => ['mark', { class: attrs.shade }, 0],
  },
};

export const schema = new Schema({ nodes, marks });

export function readDoc(body) {
  const doc = schema.nodeFromJSON(JSON.parse(body));
  doc.check();
  return doc;
}

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
export const countWords = (doc) => doc.textBetween(0, doc.content.size, ' ', ' ').match(WORD)?.length ?? 0;

// the first words for the list, without the headings
export function startOf(doc) {
  const parts = [];
  doc.descendants((node) => {
    if (node.isTextblock && node.type.name !== 'heading' && parts.join(' ').length < 300) parts.push(node.textContent);
    return !node.isTextblock;
  });
  return [...parts.join(' ').replace(/\s+/g, ' ').trim()].slice(0, 200).join('');
}

export function headingsOf(doc) {
  const headings = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading' && node.textContent.trim()) headings.push({ pos, level: node.attrs.level, title: node.textContent });
    return !node.isTextblock;
  });
  return headings;
}
