// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// reads from a TTF or OTF file what the css has to know: name of the family, weight, italic
const OPENTYPE = [0x00010000, 0x4f54544f, 0x74727565]; // 1.0, OTTO, true
const FAMILY = [16, 1]; // 16 = without "Light" or "Condensed" in the name, not every font has it
const WINDOWS = 3;
const ENGLISH = 0x409;

function tablesOf(view) {
  if (!OPENTYPE.includes(view.getUint32(0))) throw new Error('not a font');
  const tables = {};
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((k) => view.getUint8(at + k)));
    tables[tag] = view.getUint32(at + 8);
  }
  return tables;
}

function familyOf(view, table) {
  const texts = table + view.getUint16(table + 4);
  const names = [];
  for (let i = 0; i < view.getUint16(table + 2); i++) {
    const at = table + 6 + i * 12;
    const [platform, , language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((k) => view.getUint16(at + k));
    if (platform !== WINDOWS || !FAMILY.includes(id)) continue;
    const text = String.fromCharCode(...Array.from({ length: length / 2 }, (_, k) => view.getUint16(texts + offset + k * 2)));
    names.push({ id, language, text: text.trim() });
  }
  for (const id of FAMILY) {
    const same = names.filter((name) => name.id === id && name.text);
    if (same.length) return (same.find((name) => name.language === ENGLISH) ?? same[0]).text;
  }
  return '';
}

// a variable font has all weights from..to in one file
function weightRange(view, table) {
  const axes = table + view.getUint16(table + 4);
  const size = view.getUint16(table + 10);
  for (let i = 0; i < view.getUint16(table + 8); i++) {
    const at = axes + i * size;
    if (view.getUint32(at) === 0x77676874) return `${view.getInt16(at + 4)} ${view.getInt16(at + 12)}`; // wght
  }
  return null;
}

// is there a drawing for a letter? only the two kinds of unicode tables that fonts of today have
function letterCheck(view, table) {
  const kinds = {};
  for (let i = 0; i < view.getUint16(table + 2); i++) {
    const at = table + view.getUint32(table + 4 + i * 8 + 4);
    const platform = view.getUint16(table + 4 + i * 8);
    const encoding = view.getUint16(table + 4 + i * 8 + 2);
    if (platform === 0 || (platform === WINDOWS && [1, 10].includes(encoding))) kinds[view.getUint16(at)] = at;
  }
  if (kinds[12]) {
    const at = kinds[12];
    return (code) => {
      for (let i = 0; i < view.getUint32(at + 12); i++) {
        const group = at + 16 + i * 12;
        if (code <= view.getUint32(group + 4)) return code >= view.getUint32(group);
      }
      return false;
    };
  }
  if (!kinds[4]) return null;
  const size = view.getUint16(kinds[4] + 6); // two bytes for every segment
  const ends = kinds[4] + 14;
  const [starts, deltas, offsets] = [1, 2, 3].map((k) => ends + 2 + size * k);
  return (code) => {
    for (let i = 0; i < size; i += 2) {
      if (code > view.getUint16(ends + i)) continue;
      const start = view.getUint16(starts + i);
      if (code < start) return false;
      const offset = view.getUint16(offsets + i);
      if (!offset) return ((code + view.getUint16(deltas + i)) & 0xffff) !== 0;
      return view.getUint16(offsets + i + offset + (code - start) * 2) !== 0;
    }
    return false;
  };
}

// Kazakh letters that a font with Cyrillic does not have: inside one word they would come from another font.
// a font without any Cyrillic is fine, there the whole word comes from the other one
export function missingLetters(buffer) {
  try {
    const view = new DataView(buffer);
    const has = letterCheck(view, tablesOf(view).cmap);
    if (!has?.('а'.charCodeAt(0))) return '';
    return [...'әғқңөұүһі'].filter((letter) => !has(letter.charCodeAt(0))).join('');
  } catch {
    return ''; // only a hint, the font itself is read by the browser
  }
}

// { family, weight: '400' or '100 900', italic }. throws an error when it is not a font
export function readFont(buffer) {
  try {
    const view = new DataView(buffer);
    const tables = tablesOf(view);
    const os2 = tables['OS/2'];
    const family = familyOf(view, tables.name);
    if (!family) throw new Error('no name');
    return {
      family,
      weight: (tables.fvar && weightRange(view, tables.fvar)) || String(view.getUint16(os2 + 4)),
      italic: (view.getUint16(os2 + 62) & 1) === 1,
    };
  } catch {
    throw new Error('this is not a TTF or OTF font');
  }
}

export const FONT_BOX = 'maqros-fonts'; // the reader's own fonts, see store.js: { key, family, weight, italic, data }

// a file that is not a font is an error
export function fontRecord(data) {
  const font = readFont(data);
  return { ...font, data, key: `${font.family}/${font.weight}/${font.italic}` };
}
