// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { hasStyle, PAPERS, STYLES, DEFAULTS, bookCss } from '../src/reader/settings.js';
import { cleanLook, COLORS, LOOK, withStyle } from '../src/theme.js';
import { FONTS, renamed } from '../src/utils/fonts.js';

const rgb = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min((n + h / 30) % 12 - 3, 9 - (n + h / 30) % 12, 1)));
}
const light = (color) => color.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
function contrast(a, b) {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

test('letters are readable on every paper', () => {
  for (const [name, { bg, fg, link }] of Object.entries(PAPERS)) {
    assert.ok(contrast(rgb(bg), rgb(fg)) >= 7, `${name}: ${contrast(rgb(bg), rgb(fg))}`);
    assert.ok(contrast(rgb(bg), rgb(link)) >= 4.5, `${name}, link: ${contrast(rgb(bg), rgb(link))}`);
  }
});

test('buttons and links are readable in every color', () => {
  for (const [name, { hue, light: l }] of Object.entries(COLORS)) {
    assert.ok(contrast(hsl(hue, 0.78, l / 100), [1, 1, 1]) >= 4.5, `${name}, button`);
    for (const back of ['#f4f4f6', '#f3ecdf']) assert.ok(contrast(hsl(hue, 0.78, (l - 3) / 100), rgb(back)) >= 4.5, `${name}, link on ${back}`);
    for (const back of ['#2a2a2f', '#302a24']) assert.ok(contrast(hsl(hue, 0.6, 0.68), rgb(back)) >= 4.5, `${name}, link on ${back}`);
  }
});

test('a look from an old version or a damaged one is usable', () => {
  assert.deepEqual(cleanLook({}, null), LOOK);
  assert.equal(cleanLook({}, 'dark').mode, 'dark');
  assert.equal(cleanLook({ mode: 'light' }, 'dark').mode, 'light');
  assert.deepEqual(cleanLook({ style: 'x', color: 'constructor', size: 900, font: 'x', back: 1, veil: null, extra: 1 }, null), LOOK);
});

test('the program of an old reader does not change by itself', () => {
  const old = { mode: 'light', color: 'pink', back: 'plain', veil: 'normal', font: 'lora', size: 115, eink: false };
  assert.deepEqual(cleanLook(old, null), { ...old, style: 'strict' });
  assert.deepEqual(cleanLook({ ...old, back: 'warm' }, null), { ...old, style: 'warm' });
  assert.equal(cleanLook({}, 'dark').color, 'blue');
});

test('a color picked by hand stays when the style changes', () => {
  assert.equal(withStyle(LOOK, 'strict').color, 'blue');
  assert.equal(withStyle({ ...LOOK, color: 'pink' }, 'strict').color, 'pink');
  assert.deepEqual(withStyle(withStyle(LOOK, 'strict'), 'warm'), LOOK);
});

test('a style is only a set of the usual settings', () => {
  assert.ok(hasStyle(DEFAULTS, 'original'));
  for (const [id, { font }] of Object.entries(STYLES)) {
    assert.ok(font === 'book' || FONTS[font], id);
    assert.ok(hasStyle({ ...DEFAULTS, ...STYLES[id] }, id));
  }
  assert.match(bookCss({ ...DEFAULTS, ...STYLES.classic, fontCss: 'x' }), /text-indent: 1\.5em/);
  assert.doesNotMatch(bookCss(DEFAULTS), /undefined|text-indent|text-stroke/);
});

test('files of a font get the full address, the name is mine', () => {
  const css = "@font-face{font-family:Lora Variable;src:url(/assets/a.woff2)}@font-face{font-family:'PT Serif';src:url(\"/b.woff2\"),url(data:font/woff2;base64,AA)}";
  assert.equal(renamed(css, 'Mine', 'tauri://localhost'), '@font-face{font-family:Mine;src:url(tauri://localhost/assets/a.woff2)}@font-face{font-family:Mine;src:url("tauri://localhost/b.woff2"),url(data:font/woff2;base64,AA)}');
});
