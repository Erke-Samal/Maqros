// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a text of the reader becomes an EPUB or one web page
import { hasChapters, styleOf } from './kinds.js';
import { zip } from './zip.js';

const SIGNS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
// signs that XML forbids can come with a paste
export const escape = (text) => text.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '').replace(/[&<>"]/g, (sign) => SIGNS[sign]);

const TAGS = { strong: 'strong', em: 'em', underline: 'u', strike: 's', sup: 'sup', sub: 'sub' };

function marked(html, marks) {
  return marks.reduceRight((inner, { type, attrs }) => {
    if (type.name === 'link') return `<a href="${escape(attrs.href)}">${inner}</a>`;
    if (type.name === 'marker') return `<mark class="${attrs.shade}">${inner}</mark>`;
    return `<${TAGS[type.name]}>${inner}</${TAGS[type.name]}>`;
  }, html);
}

// { chapters: [{ html, heads }], pictures }. a chapter is one page of the book, math(tex, big) makes MathML
export function makeChapters(doc, { kind, math, splits, pictureName }) {
  const chapters = [];
  const pictures = [];
  const counts = [0, 0, 0];
  let notes = 0;
  let chapter;
  const open = () => { chapters.push(chapter = { html: '', heads: [], notes: [] }); };

  const side = ({ align }) => (align ? ` style="text-align: ${align}"` : '');
  const inside = (node) => { let html = ''; node.forEach((child) => { html += write(child); }); return html; };

  function heading(node) {
    const { level, plain } = node.attrs;
    let number = '';
    if (kind === 'science' && !plain) {
      counts[level - 1]++;
      counts.fill(0, level);
      number = `${counts.slice(0, level).join('.')}\u2002`;
    }
    const id = `head-${chapters.reduce((all, { heads }) => all + heads.length, 0) + 1}`;
    if (node.textContent.trim()) chapter.heads.push({ id, level, title: number + node.textContent.trim() });
    return `<h${level} id="${id}"${side(node.attrs)}>${number}${inside(node)}</h${level}>\n`;
  }

  function write(node) {
    const { attrs } = node;
    switch (node.type.name) {
      case 'text': return marked(escape(node.text), node.marks);
      case 'hard_break': return '<br/>';
      case 'heading': return heading(node);
      case 'paragraph': return `<p${side(attrs)}>${inside(node) || '<br/>'}</p>\n`;
      case 'blockquote': return `<blockquote>${inside(node)}</blockquote>\n`;
      case 'bullet_list': return `<ul>${inside(node)}</ul>\n`;
      case 'ordered_list': return `<ol>${inside(node)}</ol>\n`;
      case 'list_item': return `<li>${inside(node)}</li>`;
      case 'divider': return '<hr/>\n';
      case 'picture': {
        const same = pictures.indexOf(attrs.src);
        const number = same < 0 ? pictures.push(attrs.src) : same + 1;
        const caption = escape(attrs.caption);
        return `<figure><img src="${pictureName(attrs.src, number)}" alt="${caption}"/>${caption && `<figcaption>${caption}</figcaption>`}</figure>\n`;
      }
      case 'formula': return `<div data-tex="${escape(attrs.tex)}">${math(attrs.tex, true)}</div>\n`;
      case 'small_formula': return `<span data-tex="${escape(attrs.tex)}">${math(attrs.tex, false)}</span>`;
      case 'footnote':
        chapter.notes.push([++notes, attrs.text]);
        return `<sup><a id="from-${notes}" href="#note-${notes}" epub:type="noteref" role="doc-noteref">${notes}</a></sup>`;
      default: return '';
    }
  }

  open();
  doc.forEach((node) => {
    if (splits && node.type.name === 'heading' && node.attrs.level === 1 && chapter.html) open();
    chapter.html += write(node);
  });
  for (const one of chapters) {
    if (one.notes.length) one.html += `<section class="notes">${one.notes.map(([number, text]) => `<aside id="note-${number}" epub:type="footnote" role="doc-footnote"><p><a href="#from-${number}" role="doc-backlink">${number}.</a> ${escape(text)}</p></aside>`).join('\n')}</section>\n`;
  }
  // the empty line above the first chapter is not a page
  if (chapters.length > 1 && !chapters[0].html.replace(/<p[^>]*><br\/><\/p>|\s/g, '')) chapters.shift();
  return { chapters, pictures };
}

const TITLE = `
.title { text-align: center; padding-top: 28vh; }
.title h1 { margin: 0; font-size: 2em; text-align: center; font-style: normal; padding: 0; }
.title p { margin-top: 1.2em; padding: 0; text-align: center; text-indent: 0; opacity: .75; }
.top { margin: 0 0 2em; }
.top h1 { margin: 0; padding: 0; font-size: 2em; line-height: 1.15; text-align: left; font-style: normal; }
.top p { margin: .6em 0 0; padding: 0; text-align: left; text-indent: 0; opacity: .75; }
.notes { margin-top: 2em; padding-top: .8em; border-top: 1px solid; border-color: color-mix(in srgb, currentColor 25%, transparent); font-size: .85em; }
.notes p { text-indent: 0; padding: 0; margin: .3em 0; }`;

// enough for the pauses and the breaks in words. a book with both languages is mostly in the first one
export function languageOf(text) {
  const count = (letters) => text.match(letters)?.length ?? 0;
  const cyrillic = count(/[а-яё]/gi);
  if (cyrillic <= count(/[a-z]/gi)) return 'en';
  return count(/[әғқңөұүһі]/gi) > cyrillic / 50 ? 'kk' : 'ru';
}

const page = (lang, title, body, more = '') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><meta charset="UTF-8"/><title>${escape(title)}</title>${more}</head>
<body>
${body}</body>
</html>
`;

const titleOf = (title, author, name) => `<header class="${name}"><h1>${escape(title)}</h1>${author ? `<p>${escape(author)}</p>` : ''}</header>\n`;

const bytesOf = (src) => Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (letter) => letter.charCodeAt(0));
const typeOf = (src) => src.slice(5, src.indexOf(';'));

// the contents: a list in a list for every level
function nest(heads) {
  let html = '';
  let depth = 0;
  for (const { href, level, title } of heads) {
    const to = Math.min(level, depth + 1);
    if (to > depth) html += '<ol><li>';
    else html += `${'</li></ol>'.repeat(depth - to)}</li><li>`;
    depth = to;
    html += `<a href="${href}">${escape(title)}</a>`;
  }
  return html + '</li></ol>'.repeat(depth);
}

// day = "2026-12-31", so a text that did not change is the same book again
export function epubFiles({ id, kind, title, author, day }, doc, math, mathFont) {
  const splits = hasChapters(kind);
  const pictureName = (src, number) => `pictures/${number}.${typeOf(src).slice(6)}`;
  const { chapters, pictures } = makeChapters(doc, { kind, math, splits, pictureName });
  const lang = languageOf(`${title} ${doc.textContent}`);
  const style = '<link rel="stylesheet" href="style.css"/>';

  const pages = chapters.map(({ html, heads }, i) => [`text-${i + 1}.xhtml`, heads[0]?.title ?? title, (i || splits ? '' : titleOf(title, author, 'top')) + html]);
  if (splits) pages.unshift(['title.xhtml', title, titleOf(title, author, 'title')]);
  const heads = chapters.flatMap(({ heads: own }, i) => own.map((head) => ({ ...head, href: `text-${i + 1}.xhtml#${head.id}` })));
  const contents = nest(heads.length ? heads : [{ href: pages[0][0], level: 1, title }]);

  const font = mathFont && chapters.some(({ html }) => html.includes('<math')) && mathFont;
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="style" href="style.css" media-type="text/css"/>',
    ...pages.map(([name, , html]) => `<item id="${name.replace('.xhtml', '')}" href="${name}" media-type="application/xhtml+xml"${html.includes('<math') ? ' properties="mathml"' : ''}/>`),
    ...pictures.map((src, i) => `<item id="picture-${i + 1}" href="${pictureName(src, i + 1)}" media-type="${typeOf(src)}"/>`),
    ...(font ? ['<item id="math-font" href="math.woff2" media-type="font/woff2"/>'] : []),
  ];
  return [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n'],
    ['book/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:uuid:${id}</dc:identifier>
<dc:title>${escape(title)}</dc:title>
<dc:language>${lang}</dc:language>${author ? `\n<dc:creator>${escape(author)}</dc:creator>` : ''}
<meta property="dcterms:modified">${day}T00:00:00Z</meta>
</metadata>
<manifest>
${items.join('\n')}
</manifest>
<spine>${pages.map(([name]) => `<itemref idref="${name.replace('.xhtml', '')}"/>`).join('')}</spine>
</package>
`],
    ['book/nav.xhtml', page(lang, title, `<nav epub:type="toc"><h1>${escape(title)}</h1>${contents}</nav>\n`)],
    ['book/style.css', (font ? "@font-face { font-family: 'STIX Two Math'; src: url(math.woff2) format('woff2'); }" : '') + styleOf(kind, 'body') + TITLE],
    ...(font ? [['book/math.woff2', font]] : []),
    ...pages.map(([name, own, html]) => [`book/${name}`, page(lang, own, html, style)]),
    ...pictures.map((src, i) => [`book/${pictureName(src, i + 1)}`, bytesOf(src)]),
  ];
}

export const makeEpub = (draft, doc, math, mathFont) => new Blob(zip(epubFiles(draft, doc, math, mathFont)), { type: 'application/epub+zip' });

// everything in one file, a browser and an office program open it
export function makeWebPage({ kind, title, author }, doc, math) {
  const { chapters } = makeChapters(doc, { kind, math, splits: false, pictureName: (src) => src });
  const lang = languageOf(`${title} ${doc.textContent}`);
  const html = chapters.map((chapter) => chapter.html).join('').replaceAll(/ epub:type="\w+"/g, '');
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width">
<title>${escape(title)}</title>
<style>
html { color-scheme: light dark; }
body { max-width: 38em; margin: 0 auto; padding: 3em 1.2em; font: 18px/1.6 Literata, Georgia, serif; overflow-wrap: anywhere; }
${styleOf(kind, 'body')}${TITLE}
</style>
</head>
<body>
${titleOf(title, author, 'top')}${html}</body>
</html>
`;
}

export const fileName = (title) => title.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Maqros';
