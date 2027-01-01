// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { bookCss, DEFAULTS, hasStyle, loadSettings, PAPERS, paperOf, saveSettings, sidesOf, stepped, STYLES, upgraded } from '../src/reader/settings.js';
import { readyTheme } from '../src/themes.js';

const saved = new Map();
globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) };
test.beforeEach(() => saved.clear());

const FOREST = readyTheme('forest', true);

test('the usual paper of an old reader follows the theme, a chosen one stays', () => {
  assert.equal(upgraded({ paper: 'light' }).paper, 'theme');
  assert.equal(upgraded({ paper: 'sepia' }).paper, 'sepia');
  assert.equal(upgraded({ paper: 'light', v: 2 }).paper, 'light');
  assert.equal(loadSettings().paper, 'theme', 'nothing is saved');
  saved.set('reader', JSON.stringify({ font: 'serif' }));
  assert.deepEqual([loadSettings().paper, loadSettings().font], ['theme', 'serif']);
});

test('the light paper that is chosen after the update stays', () => {
  saved.set('reader', JSON.stringify({ ...DEFAULTS, v: undefined, paper: 'light', size: 120 }));
  const now = loadSettings();
  assert.deepEqual([now.paper, now.size], ['theme', 120]);
  saveSettings({ ...now, paper: 'light' });
  assert.equal(loadSettings().paper, 'light');
});

test('the own settings of one book are not touched', () => {
  saved.set('reader-book-7', JSON.stringify({ ...DEFAULTS, v: undefined, paper: 'light' }));
  assert.equal(loadSettings(7).paper, 'light');
  assert.equal(loadSettings(8).paper, 'theme');
  saveSettings(loadSettings(7), 7);
  assert.equal(loadSettings(7).paper, 'light');
});

test('a book takes the colors of the theme', () => {
  const css = bookCss({ ...DEFAULTS, theme: FOREST });
  assert.match(css, new RegExp(`background: ${FOREST.bg} !important`));
  assert.match(css, /::selection \{ background: rgba\(111, 207, 151, 0\.3\)/);
  assert.match(bookCss({ ...DEFAULTS, paper: 'sepia', theme: FOREST }), /::selection \{ background: hsl\(206/);
  assert.equal(paperOf({ paper: 'sepia', theme: FOREST }).bg, PAPERS.sepia.bg);
  assert.equal(paperOf({ paper: 'eink', theme: FOREST }).bg, '#ffffff');
});

test('lines and margins with the old names look as before', () => {
  for (const [name, spacing, gap, width] of [['small', 1.35, '4%', '880px'], ['normal', 1.55, '7%', '720px'], ['big', 1.85, '12%', '580px']]) {
    saved.set('reader', JSON.stringify({ ...DEFAULTS, spacing: name, margins: name, letters: undefined, words: undefined, size: 120 }));
    saved.set('reader-book-7', JSON.stringify({ ...DEFAULTS, spacing: name, margins: name, size: 130 }));
    for (const [id, size] of [[8, 120], [7, 130]]) {
      const now = loadSettings(id);
      assert.deepEqual([now.spacing, now.size, now.letters, now.words], [spacing, size, 0, 0]);
      const { gap: seen, width: line } = sidesOf(now.margins, false);
      assert.deepEqual([seen, line], [gap, width]);
    }
  }
  assert.equal(sidesOf(DEFAULTS.margins, true).gap, '5%', 'a phone is narrow');
});

test('every step of the margins is wider than the one before', () => {
  for (const phone of [true, false]) {
    let now = { ...DEFAULTS, margins: 0 };
    const gaps = [];
    for (let i = 0; i < 20; i++) {
      gaps.push(Number.parseFloat(sidesOf(now.margins, phone).gap));
      const next = stepped(now, 'margins', 1);
      if (next === now) break;
      now = next;
    }
    assert.ok(gaps.length > 5, `${gaps.length} steps`);
    assert.deepEqual(gaps, [...new Set(gaps)].sort((a, b) => a - b));
  }
});

test('the steps stop at the ends and are not broken by the counting', () => {
  let now = DEFAULTS;
  for (let i = 0; i < 30; i++) now = stepped(now, 'spacing', 1);
  assert.equal(now.spacing, 2.15);
  assert.equal(stepped(now, 'spacing', 1), now, 'the last step gives the same settings');
  for (let i = 0; i < 6; i++) now = stepped(now, 'spacing', -1);
  assert.equal(now.spacing, 1.55, 'the way back comes to the usual step');
  now = stepped(stepped(DEFAULTS, 'letters', 1), 'words', 1);
  assert.deepEqual([now.letters, now.words], [2, 5]);
  saveSettings(now);
  assert.deepEqual([loadSettings().letters, loadSettings().words], [2, 5]);
});

test('letters and words stand apart in the text, not in the code of programs', () => {
  assert.doesNotMatch(bookCss(DEFAULTS), /(letter|word)-spacing/, 'the book decides');
  const css = bookCss({ ...DEFAULTS, letters: 4, words: 10 });
  assert.match(css, /p,[^{]*\{[^}]*letter-spacing: 0\.04em !important; word-spacing: 0\.1em !important/);
  assert.match(css, /pre, code[^{]*\{[^}]*letter-spacing: 0 !important; word-spacing: 0 !important/);
  assert.match(css, /:lang\(ar\)[^{]*\{ letter-spacing: 0 !important/, 'letters that are joined stay joined');
});

test('broken numbers do not break the reader', () => {
  for (const bad of [{ spacing: 9 }, { spacing: 'wide' }, { margins: 40 }, { margins: null }, { letters: 'a' }, { words: 9000 }]) {
    saved.set('reader', JSON.stringify({ ...DEFAULTS, ...bad }));
    assert.deepEqual(loadSettings(), DEFAULTS, JSON.stringify(bad));
  }
});

test('a ready style puts the letters back', () => {
  const wide = { ...DEFAULTS, letters: 6 };
  assert.equal(hasStyle(DEFAULTS, 'original'), true);
  assert.equal(hasStyle(wide, 'original'), false);
  for (const id of Object.keys(STYLES)) assert.equal(hasStyle({ ...wide, ...STYLES[id] }, id), true);
});

test('six ready styles, and no two of them are the same', () => {
  const sets = Object.values(STYLES).map(({ label, ...style }) => JSON.stringify(style));
  assert.equal(new Set(sets).size, 6);
  assert.equal(new Set(Object.values(STYLES).map(({ label }) => label)).size, 6);
});

test('the style for tired eyes gives more space to letters, words and lines', () => {
  const { letters, words, spacing, align } = STYLES.airy;
  assert.ok(letters > 0 && words > 0 && spacing > STYLES.original.spacing);
  assert.equal(align, 'left'); // even edges would make the spaces different again
});
