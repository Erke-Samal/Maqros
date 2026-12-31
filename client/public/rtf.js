// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// .rtf -> { html, title, author }. only what a reader needs: letters, paragraphs, titles, tables, pictures, notes, links.
// the html is not trusted, text-book.js takes only the allowed tags from it
const CODE_PAGES = { 437: 'windows-1252', 850: 'windows-1252', 866: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10007: 'x-mac-cyrillic' };
const CHARSETS = { 77: 'macintosh', 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' };
const SIGNS = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', tab: '\t', cell: '', emspace: '\u2003', enspace: '\u2002', nestcell: ' ', zwj: '\u200D', zwnj: '\u200C' };
const MARKS = { '~': '\u00A0', _: '\u2011', '-': '\u00AD' };
// parts of the file that are not its text. what begins with \* and is not known here is skipped too
const SKIPPED = new Set('colortbl header headerl headerr headerf footer footerl footerr footerf comment nonshppict object objdata operator company category keywords subject doccomm generator listtable listoverridetable revtbl rsidtbl themedata annotation atnid atnauthor xmlnstbl latentstyles datastore filetbl'.split(' '));
const NAMED = new Set(['fonttbl', 'stylesheet', 'title', 'author', 'fldinst', 'bkmkstart', 'pict', 'shppict']);

const escape = (text) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
const codePage = (number) => CODE_PAGES[number] ?? (number >= 1250 && number <= 1258 ? `windows-${number}` : 'windows-1252');

function letters(bytes, encoding) {
  if (encoding === 'symbol') return bytes.map((byte) => (byte === 0xb7 ? '•' : String.fromCharCode(byte))).join('');
  return new TextDecoder(encoding).decode(new Uint8Array(bytes));
}

export const isRtf = (bytes) => String.fromCharCode(...bytes.subarray(0, 5)) === '{\\rtf';

export function rtfToHtml(data) {
  let source = '';
  for (let i = 0; i < data.length; i += 8192) source += String.fromCharCode(...data.subarray(i, i + 8192)); // one sign = one byte

  let encoding = 'windows-1252';
  const fonts = new Map();
  const levels = new Map(); // number of a style -> level of a title
  const info = { title: '', author: '' };
  const notes = [];
  let html = [];
  let runs = [];
  let table = null; // { rows, cells, inside }
  let bytes = [];
  let drop = 0; // signs after \u that are only for old programs
  const start = { to: 'text', uc: 1, run: {}, align: '', level: 0, inTable: false };
  let state = start;
  const stack = [];

  const put = (text) => {
    if (!text) return;
    if (state.to === 'text') {
      if (state.run.hidden) return;
      const last = runs.at(-1);
      if (last?.style === state.run) last.text += text;
      else runs.push({ style: state.run, text });
    } else if (state.box) state.box.text += text;
  };
  const flush = () => {
    if (!bytes.length) return;
    const ready = bytes;
    bytes = [];
    put(letters(ready, fonts.get(state.font) ?? encoding));
  };

  const inline = () => {
    const text = runs.map(({ style, text: words, raw }) => {
      if (raw) return raw;
      let out = escape(words).replace(/\n/g, '<br>');
      for (const [name, tag] of [['bold', 'b'], ['italic', 'i'], ['under', 'u'], ['strike', 's'], ['sup', 'sup'], ['sub', 'sub']]) if (style[name] && words.trim()) out = `<${tag}>${out}</${tag}>`;
      return style.link ? `<a href="${escape(style.link)}">${out}</a>` : out;
    }).join('');
    runs = [];
    return text;
  };
  const endTable = () => {
    if (!table) return;
    if (table.cells.length) table.rows.push(table.cells);
    if (table.rows.length) html.push(`<table>${table.rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</table>`);
    table = null;
  };
  const endParagraph = () => {
    const text = inline();
    if (state.inTable) {
      table ??= { rows: [], cells: [], inside: [] };
      if (text.trim()) table.inside.push(text);
      return;
    }
    endTable();
    if (!text.trim()) return;
    const tag = state.level ? `h${Math.min(state.level, 6)}` : 'p';
    html.push(`<${tag}${state.align === 'center' ? ' align="center"' : ''}>${text}</${tag}>`);
  };
  const endCell = () => {
    table ??= { rows: [], cells: [], inside: [] };
    const text = inline();
    if (text.trim()) table.inside.push(text);
    table.cells.push(table.inside.join('<br>'));
    table.inside = [];
  };

  const style = (change) => {
    state.run = { ...state.run, ...change };
  };
  const words = {
    par: endParagraph, sect: endParagraph, page: endParagraph,
    line: () => put('\n'),
    cell: endCell,
    row: () => {
      if (table?.cells.length) table.rows.push(table.cells);
      if (table) Object.assign(table, { cells: [], inside: [] });
    },
    pard: () => Object.assign(state, { align: '', level: 0, inTable: false }),
    intbl: () => { state.inTable = true; },
    qc: () => { state.align = 'center'; },
    ql: () => { state.align = ''; },
    qj: () => { state.align = ''; },
    plain: () => { state.run = state.run.link ? { link: state.run.link } : {}; },
    b: (n) => style({ bold: n !== 0 }),
    i: (n) => style({ italic: n !== 0 }),
    ul: (n) => style({ under: n !== 0 }),
    ulnone: () => style({ under: false }),
    strike: (n) => style({ strike: n !== 0 }),
    super: (n) => style({ sup: n !== 0, sub: false }),
    sub: (n) => style({ sub: n !== 0, sup: false }),
    nosupersub: () => style({ sup: false, sub: false }),
    v: (n) => style({ hidden: n !== 0 }),
    ansicpg: (n) => { encoding = codePage(n); },
    mac: () => { encoding = 'macintosh'; },
    deff: (n) => { state.font = n; },
    f: (n) => {
      if (state.to === 'fonttbl') state.box = { font: n, text: '' };
      else state.font = n;
    },
    fcharset: (n) => { if (state.to === 'fonttbl' && state.box && n !== 0 && n !== 1) fonts.set(state.box.font, n === 2 ? 'symbol' : CHARSETS[n] ?? encoding); },
    uc: (n) => { state.uc = n ?? 1; },
    s: (n) => {
      if (state.to === 'stylesheet') state.box = { style: n, text: '' };
      else state.level = levels.get(n) ?? 0;
    },
    outlinelevel: (n) => { if (state.to === 'text') state.level = n < 9 ? n + 1 : 0; },
    pngblip: () => { if (state.to === 'pict') state.box.type = 'image/png'; },
    jpegblip: () => { if (state.to === 'pict') state.box.type = 'image/jpeg'; },
  };

  const enter = (name) => {
    if (name === 'shppict') state.to = 'text';
    else if (name === 'title' || name === 'author') Object.assign(state, { to: name, box: { text: '' } });
    else if (name === 'fldinst') Object.assign(state, { to: name, box: { text: '' } });
    else Object.assign(state, { to: name, box: name === 'pict' || name === 'bkmkstart' ? { text: '' } : null });
  };
  const footnote = () => {
    const number = notes.length + 1;
    runs.push({ raw: `<sup><a id="note-back-${number}" href="#note-${number}">[${number}]</a></sup>` });
    notes.push('');
    state.keep = { html, runs, table, number };
    html = [];
    runs = [];
    table = null;
    Object.assign(state, { run: {}, align: '', level: 0, inTable: false });
  };
  const leave = () => {
    const { to, box, keep, owner } = state;
    if (keep) {
      endParagraph();
      endTable();
      notes[keep.number - 1] = html.join('');
      ({ html, runs, table } = keep);
    }
    if (owner && box) {
      const text = box.text.trim();
      if (to === 'title' || to === 'author') info[to] ||= text;
      if (to === 'bkmkstart') runs.push({ raw: `<span id="${escape(text)}"></span>` });
      if (to === 'pict' && box.type) {
        const picture = box.raw ?? (box.text.match(/[\da-f]{2}/gi) ?? []).map((pair) => String.fromCharCode(parseInt(pair, 16))).join('');
        if (picture) runs.push({ raw: `<img src="data:${box.type};base64,${btoa(picture)}">` });
      }
      if (to === 'fldinst') {
        const [, local, url] = text.match(/HYPERLINK\s+(\\l\s+)?"([^"]*)"/i) ?? [];
        if (url && stack.at(-1)) stack.at(-1).link = (local ? '#' : '') + url;
      }
    }
    if (to === 'stylesheet' && box?.style !== undefined) {
      const level = /^\s*(?:heading|заголовок)\s+([1-9])/i.exec(box.text)?.[1] ?? (/^\s*title\s*;/i.test(box.text) ? 1 : 0);
      if (level) levels.set(box.style, Number(level));
    }
  };

  const token = /\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)/gi;
  let star = false;
  let first = false; // the next word is the first one in its group and can say what the group is
  for (let found = token.exec(source); found; found = token.exec(source)) {
    const [, word, digits, hex, sign, brace, text] = found;
    if (brace === '{') {
      flush();
      stack.push(state);
      state = { ...state, keep: undefined, owner: false };
      drop = 0;
      first = true;
      continue;
    }
    if (brace === '}') {
      flush();
      leave();
      state = stack.pop() ?? start;
      drop = 0;
      star = false;
      continue;
    }
    if (sign === '*' && first) {
      star = true;
      continue;
    }
    const opens = first && word;
    first = false;
    if (state.to === 'nothing') {
      if (word === 'bin') token.lastIndex += Number(digits) || 0;
      continue;
    }
    if (word) {
      const number = digits === undefined ? undefined : Number(digits);
      if (word === 'u' && number !== undefined) {
        flush();
        const code = number < 0 ? number + 65536 : number;
        put(code >= 0xf000 && code <= 0xf0ff ? '•' : String.fromCharCode(code)); // a sign of the fonts Symbol and Wingdings, almost always of a list
        drop = state.uc;
        continue;
      }
      if (word === 'bin') {
        const from = token.lastIndex;
        token.lastIndex += number || 0;
        if (state.to === 'pict') state.box.raw = source.slice(from, token.lastIndex);
        continue;
      }
      flush();
      if (opens && NAMED.has(word)) {
        enter(word);
        state.owner = true;
      } else if (opens && (SKIPPED.has(word) || (star && word !== 'footnote' && !Object.hasOwn(words, word)))) {
        state.to = 'nothing';
      } else if (word === 'footnote' && state.to === 'text') footnote();
      else if (word === 'fldrslt') {
        const link = stack.at(-1)?.link;
        if (link) style({ link });
      } else if (Object.hasOwn(words, word)) {
        if (state.to === 'text' || !['par', 'sect', 'page', 'cell', 'row'].includes(word)) words[word](number);
      } else if (Object.hasOwn(SIGNS, word)) put(SIGNS[word]);
      star = false;
      continue;
    }
    if (hex) {
      if (drop) drop--;
      else bytes.push(parseInt(hex, 16));
    } else if (sign) {
      flush();
      if (sign === '\n' || sign === '\r') words.par();
      else put(MARKS[sign] ?? ('\\{}'.includes(sign) ? sign : ''));
    } else if (text) {
      const rest = text.slice(drop);
      drop = Math.max(0, drop - text.length);
      if (/[\x80-\xff]/.test(rest)) bytes.push(...[...rest].map((one) => one.charCodeAt(0)));
      else {
        flush();
        put(rest);
      }
    }
  }
  flush();
  endParagraph();
  endTable();
  if (notes.length) html.push('<hr>', `<ol>${notes.map((note, i) => `<li id="note-${i + 1}">${note} <a href="#note-back-${i + 1}">↑</a></li>`).join('')}</ol>`);
  return { ...info, html: html.join('\n') };
}
