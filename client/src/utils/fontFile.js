// SPDX-License-Identifier: AGPL-3.0-or-later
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
