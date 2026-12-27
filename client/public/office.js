// SPDX-License-Identifier: AGPL-3.0-or-later
// .docx and .odt -> { html, title, author, language }. both are a zip with xml inside.
// the html is not trusted, text-book.js takes only the allowed tags from it
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const SHOWN = /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml)$/; // the browser has no decoder for wmf and emf
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };

const escape = (text) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
const parse = (text) => new DOMParser().parseFromString(text, 'application/xml');
const all = (root, name) => [...root.getElementsByTagName(name)];
const textOf = (doc, name) => (doc && all(doc, name)[0]?.textContent.trim()) || '';

async function unzip(file) {
  const { BlobReader, BlobWriter, TextWriter, ZipReader, configure } = await import('./foliate-js/vendor/zip.js');
  configure({ useWebWorkers: false });
  const entries = new Map((await new ZipReader(new BlobReader(file)).getEntries()).map((entry) => [entry.filename, entry]));
  return {
    names: [...entries.keys()],
    text: async (name) => entries.get(name)?.getData(new TextWriter()) ?? '',
    xml: async (name) => (entries.has(name) ? parse(await entries.get(name).getData(new TextWriter())) : null),
    blob: async (name) => entries.get(name)?.getData(new BlobWriter()) ?? null,
  };
}

function toDataUrl(blob, type) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([blob], { type }));
  });
}

// ---------- formulas of Word -> MathML ----------

const OPERATOR = /^[^\p{L}\p{N}\s]$/u;

function mathText(text) {
  return [...text.matchAll(/(\d+(?:[.,]\d+)*)|(\p{L}+)|(\s+)|(.)/gu)].map(([, number, word, space, sign]) => {
    if (number) return `<mn>${number}</mn>`;
    // letters that stand together are different variables, a name of a function comes in its own element
    if (word) return [...word].map((letter) => `<mi>${escape(letter)}</mi>`).join('');
    if (space) return '<mspace width="0.25em"/>';
    return `<mo${OPERATOR.test(sign) ? '' : ' stretchy="false"'}>${escape(sign)}</mo>`;
  }).join('');
}

export function wordMath(element) {
  const part = (parent, name) => [...parent.children].find((child) => child.localName === name);
  const inside = (parent) => (parent ? [...parent.children].map(convert).join('') : '');
  const row = (parent) => `<mrow>${inside(parent)}</mrow>`;
  const setting = (parent, group, name, missing) => {
    const found = part(parent, group) && part(part(parent, group), name);
    return found ? found.getAttribute('m:val') ?? '' : missing;
  };
  const isOn = (value) => value !== undefined && value !== '0' && value !== 'off' && value !== 'false';
  function convert(node) {
    const get = (name) => row(part(node, name));
    switch (node.localName) {
      case 'r': {
        const text = all(node, 'm:t').map((one) => one.textContent).join('');
        const plain = setting(node, 'rPr', 'sty') === 'p' || part(node, 'rPr') && part(part(node, 'rPr'), 'nor');
        return plain && /^\p{L}{2,}$/u.test(text.trim()) ? `<mi mathvariant="normal">${escape(text.trim())}</mi>` : mathText(text);
      }
      case 'f': return `<mfrac${setting(node, 'fPr', 'type') === 'noBar' ? ' linethickness="0"' : ''}>${get('num')}${get('den')}</mfrac>`;
      case 'sSup': return `<msup>${get('e')}${get('sup')}</msup>`;
      case 'sSub': return `<msub>${get('e')}${get('sub')}</msub>`;
      case 'sSubSup': return `<msubsup>${get('e')}${get('sub')}${get('sup')}</msubsup>`;
      case 'sPre': return `<mrow><msubsup><mrow></mrow>${get('sub')}${get('sup')}</msubsup>${get('e')}</mrow>`;
      case 'rad': return part(node, 'deg')?.textContent.trim() && !isOn(setting(node, 'radPr', 'degHide')) ? `<mroot>${get('e')}${get('deg')}</mroot>` : `<msqrt>${inside(part(node, 'e'))}</msqrt>`;
      case 'nary': {
        const sign = `<mo largeop="true">${escape(setting(node, 'naryPr', 'chr', '∫'))}</mo>`;
        const beside = setting(node, 'naryPr', 'limLoc') !== 'undOvr';
        const below = !isOn(setting(node, 'naryPr', 'subHide')) && part(node, 'sub')?.textContent.trim();
        const above = !isOn(setting(node, 'naryPr', 'supHide')) && part(node, 'sup')?.textContent.trim();
        const tag = below && above ? (beside ? 'msubsup' : 'munderover') : below ? (beside ? 'msub' : 'munder') : beside ? 'msup' : 'mover';
        return `<mrow>${below || above ? `<${tag}>${sign}${below ? get('sub') : ''}${above ? get('sup') : ''}</${tag}>` : sign}${get('e')}</mrow>`;
      }
      case 'd': {
        const between = `<mo>${escape(setting(node, 'dPr', 'sepChr', '|'))}</mo>`;
        const items = [...node.children].filter((child) => child.localName === 'e').map(row).join(between);
        return `<mrow><mo>${escape(setting(node, 'dPr', 'begChr', '('))}</mo>${items}<mo>${escape(setting(node, 'dPr', 'endChr', ')'))}</mo></mrow>`;
      }
      case 'func': return `<mrow>${get('fName')}<mspace width="0.17em"/>${get('e')}</mrow>`;
      case 'limLow': return `<munder>${get('e')}${get('lim')}</munder>`;
      case 'limUpp': return `<mover>${get('e')}${get('lim')}</mover>`;
      case 'acc': return `<mover accent="true">${get('e')}<mo>${escape(setting(node, 'accPr', 'chr', '^'))}</mo></mover>`;
      case 'bar': return setting(node, 'barPr', 'pos') === 'top' ? `<mover>${get('e')}<mo>¯</mo></mover>` : `<munder>${get('e')}<mo>_</mo></munder>`;
      case 'groupChr': return `<munder>${get('e')}<mo>${escape(setting(node, 'groupChrPr', 'chr', '⏟'))}</mo></munder>`;
      case 'm': return `<mtable>${[...node.children].filter((child) => child.localName === 'mr').map((line) => `<mtr>${[...line.children].map((cell) => `<mtd>${inside(cell)}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
      case 'eqArr': return `<mtable>${[...node.children].filter((child) => child.localName === 'e').map((line) => `<mtr><mtd>${inside(line)}</mtd></mtr>`).join('')}</mtable>`;
      case 'oMathPara': case 'oMath': case 'box': case 'borderBox': case 'phant': case 'e': return inside(node);
      default: return /Pr$/.test(node.localName) ? '' : inside(node);
    }
  }
  return `<math${element.localName === 'oMathPara' ? ' display="block"' : ''}><mrow>${inside(element)}</mrow></math>`;
}

// ---------- docx ----------

// a zip without compression, only for mammoth, it doesn't look at the sums
function storeZip(files) {
  const parts = [];
  const list = [];
  let offset = 0;
  for (const [name, data] of files) {
    const path = new TextEncoder().encode(name);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x800, true); // the names are utf-8
    head.setUint32(18, data.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, path.length, true);
    const row = new DataView(new ArrayBuffer(46));
    row.setUint32(0, 0x02014b50, true);
    row.setUint16(4, 20, true);
    row.setUint16(6, 20, true);
    row.setUint16(8, 0x800, true);
    row.setUint32(20, data.length, true);
    row.setUint32(24, data.length, true);
    row.setUint16(28, path.length, true);
    row.setUint32(42, offset, true);
    parts.push(head, path, data);
    list.push(row, path);
    offset += 30 + path.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, list.reduce((sum, part) => sum + part.byteLength, 0), true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...list, end]).arrayBuffer();
}

// mammoth throws formulas away. every formula becomes a small sign in the text, and after mammoth the sign becomes MathML
async function takeFormulas(zip, file) {
  const main = 'word/document.xml';
  const text = await zip.text(main);
  if (!text.includes('<m:oMath')) return { input: await file.arrayBuffer(), formulas: [] };
  const doc = parse(text);
  const formulas = [];
  for (const formula of [...all(doc, 'm:oMathPara'), ...all(doc, 'm:oMath')]) {
    if (!formula.isConnected) continue; // it was inside of another one
    const run = doc.createElementNS(WORD, 'w:r');
    const words = doc.createElementNS(WORD, 'w:t');
    words.textContent = `\uE000${formulas.length}\uE001`;
    run.append(words);
    formulas.push(wordMath(formula));
    formula.replaceWith(run);
  }
  const files = await Promise.all(zip.names.filter((name) => !name.endsWith('/') && name !== main).map(async (name) => [name, new Uint8Array(await (await zip.blob(name)).arrayBuffer())]));
  files.push([main, new TextEncoder().encode(new XMLSerializer().serializeToString(doc))]);
  return { input: await storeZip(files), formulas };
}

const CENTER = 'maqros center';

export async function readDocx(file) {
  const zip = await unzip(file);
  if (!window.mammoth) await import('./mammoth/mammoth.js');
  const { mammoth } = window;
  const { input, formulas } = await takeFormulas(zip, file);
  const { value } = await mammoth.convertToHtml({ arrayBuffer: input }, {
    includeEmbeddedStyleMap: false,
    styleMap: ["p[style-name='Title'] => h1:fresh", `p[style-name='${CENTER}'] => p.center:fresh`, 'u => u'],
    transformDocument: mammoth.transforms.paragraph((p) => (
      p.alignment === 'center' && !p.numbering && !/^(heading \d|title)$/i.test(p.styleName ?? '') ? { ...p, styleId: CENTER, styleName: CENTER } : p
    )),
    convertImage: mammoth.images.imgElement(async (image) => ({
      src: SHOWN.test(image.contentType) ? `data:${image.contentType};base64,${await image.read('base64')}` : '',
    })),
  });
  const core = await zip.xml('docProps/core.xml');
  return {
    html: value.replace(/\uE000(\d+)\uE001/g, (all, number) => formulas[number] ?? ''),
    title: textOf(core, 'dc:title'),
    author: textOf(core, 'dc:creator'),
    language: textOf(core, 'dc:language'),
  };
}

// ---------- odt ----------

// name of a style -> what of it a reader sees. a style takes the rest from its parent
function readStyles(docs) {
  const styles = new Map();
  for (const doc of docs) {
    for (const style of doc ? all(doc, 'style:style') : []) {
      const look = {};
      const text = [...style.children].find((child) => child.localName === 'text-properties');
      const weight = text?.getAttribute('fo:font-weight');
      if (weight) look.b = weight === 'bold' || Number(weight) >= 600;
      const slope = text?.getAttribute('fo:font-style');
      if (slope) look.i = slope !== 'normal';
      const under = text?.getAttribute('style:text-underline-style');
      if (under) look.u = under !== 'none';
      const strike = text?.getAttribute('style:text-line-through-style');
      if (strike) look.s = strike !== 'none';
      const place = text?.getAttribute('style:text-position') ?? '';
      const height = place.startsWith('super') ? 1 : place.startsWith('sub') ? -1 : parseFloat(place);
      if (height > 0) look.sup = true;
      if (height < 0) look.sub = true;
      const align = [...style.children].find((child) => child.localName === 'paragraph-properties')?.getAttribute('fo:text-align');
      if (align) look.center = align === 'center';
      styles.set(style.getAttribute('style:name'), { look, parent: style.getAttribute('style:parent-style-name') });
    }
  }
  const lookOf = (name, depth = 0) => {
    const style = styles.get(name);
    return style && depth < 20 ? { ...lookOf(style.parent, depth + 1), ...style.look } : {};
  };
  const isTitle = (name, depth = 0) => name === 'Title' || Boolean(styles.get(name)?.parent && depth < 20 && isTitle(styles.get(name).parent, depth + 1));
  const numbered = new Set();
  for (const doc of docs) {
    for (const list of doc ? all(doc, 'text:list-style') : []) if (list.firstElementChild?.localName === 'list-level-style-number') numbered.add(list.getAttribute('style:name'));
  }
  return { lookOf, isTitle, numbered };
}

export async function readOdt(file) {
  const zip = await unzip(file);
  const content = await zip.xml('content.xml');
  const body = content && all(content, 'office:text')[0];
  if (!body) throw new Error('there is no text in this file');
  const meta = await zip.xml('meta.xml');
  const { lookOf, isTitle, numbered } = readStyles([await zip.xml('styles.xml'), content]);

  // pictures and formulas are other files of the zip, they are read before the text
  const pictures = new Map();
  const formulas = new Map();
  for (const image of all(body, 'draw:image')) {
    const href = image.getAttribute('xlink:href') ?? '';
    const type = TYPES[href.split('.').pop().toLowerCase()];
    if (type && !pictures.has(href)) {
      const blob = await zip.blob(href.replace(/^\.\//, ''));
      if (blob) pictures.set(href, await toDataUrl(blob, type));
    }
  }
  for (const object of all(body, 'draw:object')) {
    const href = object.getAttribute('xlink:href') ?? '';
    const math = object.getElementsByTagNameNS('http://www.w3.org/1998/Math/MathML', 'math')[0]
      ?? (await zip.xml(`${href.replace(/^\.\/|\/$/g, '')}/content.xml`).catch(() => null))?.documentElement;
    if (math?.localName === 'math') formulas.set(object, new XMLSerializer().serializeToString(math).replace(/<(\/?)\w+:/g, '<$1'));
  }

  const notes = [];
  const inside = (node) => [...node.childNodes].map(convert).join('');
  const number = (node, name) => Number(node.getAttribute(name)) || 1;
  // an empty cell at the end of a table can be repeated a thousand times
  const repeated = (node, name, html, empty) => html.repeat(empty ? 1 : Math.min(number(node, name), 100));
  const styled = (look, html) => ['b', 'i', 'u', 's', 'sup', 'sub'].reduce((text, tag) => (look[tag] && text.trim() ? `<${tag}>${text}</${tag}>` : text), html);
  function convert(node) {
    if (node.nodeType === 3) return escape(node.data.replace(/\s+/g, ' '));
    if (node.nodeType !== 1) return '';
    const style = node.getAttribute('text:style-name');
    switch (node.nodeName) {
      case 'text:h': {
        const level = Math.min(number(node, 'text:outline-level'), 6);
        return `<h${level}>${inside(node)}</h${level}>`;
      }
      case 'text:p': {
        if (isTitle(style)) return `<h1>${inside(node)}</h1>`;
        const { center, ...look } = lookOf(style);
        return `<p${center ? ' align="center"' : ''}>${styled(look, inside(node))}</p>`;
      }
      case 'text:span': return styled(lookOf(style), inside(node));
      case 'text:s': return '\u00A0'.repeat(Math.min(number(node, 'text:c'), 50));
      case 'text:tab': return ' ';
      case 'text:line-break': return '<br>';
      case 'text:a': return `<a href="${escape((node.getAttribute('xlink:href') ?? '').replace(/\|outline$/, ''))}">${inside(node)}</a>`;
      case 'text:bookmark': case 'text:bookmark-start': return `<span id="${escape(node.getAttribute('text:name') ?? '')}"></span>`;
      case 'text:list': {
        const outer = node.parentElement.closest('*|list');
        const tag = numbered.has(style ?? outer?.getAttribute('text:style-name')) ? 'ol' : 'ul';
        return `<${tag}>${inside(node)}</${tag}>`;
      }
      case 'text:list-item': case 'text:list-header': return `<li>${inside(node)}</li>`;
      case 'text:note': {
        const id = notes.length + 1;
        notes.push('');
        notes[id - 1] = inside([...node.children].find((child) => child.localName === 'note-body') ?? node);
        return `<sup><a id="note-back-${id}" href="#note-${id}">[${id}]</a></sup>`;
      }
      case 'table:table': return `<table>${inside(node)}</table>`;
      case 'table:table-row': return repeated(node, 'table:number-rows-repeated', `<tr>${inside(node)}</tr>`, !node.textContent.trim());
      case 'table:table-cell': {
        const span = ['col', 'row'].map((kind) => [kind, number(node, `table:number-${kind === 'col' ? 'columns' : 'rows'}-spanned`)]).filter(([, count]) => count > 1);
        return repeated(node, 'table:number-columns-repeated', `<td${span.map(([kind, count]) => ` ${kind}span="${count}"`).join('')}>${inside(node)}</td>`, !node.textContent.trim());
      }
      case 'draw:frame': {
        const object = [...node.children].find((child) => formulas.has(child));
        if (object) return formulas.get(object);
        const image = [...node.children].find((child) => pictures.has(child.getAttribute('xlink:href')));
        const words = [...node.children].find((child) => /^(title|desc)$/.test(child.localName))?.textContent ?? '';
        return image ? `<img src="${pictures.get(image.getAttribute('xlink:href'))}" alt="${escape(words)}">` : inside(node);
      }
      case 'draw:object': case 'draw:image': case 'svg:title': case 'svg:desc': case 'table:covered-table-cell': case 'text:tracked-changes':
      case 'text:sequence-decls': case 'office:annotation': case 'office:forms': case 'text:table-of-content': return '';
      default: return inside(node);
    }
  }
  let html = inside(body);
  if (notes.length) html += `<hr><ol>${notes.map((note, i) => `<li id="note-${i + 1}">${note} <a href="#note-back-${i + 1}">↑</a></li>`).join('')}</ol>`;
  return { html, title: textOf(meta, 'dc:title'), author: textOf(meta, 'meta:initial-creator') || textOf(meta, 'dc:creator'), language: textOf(meta, 'dc:language') };
}
