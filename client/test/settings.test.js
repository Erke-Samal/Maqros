// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { bookCss, DEFAULTS, loadSettings, PAPERS, paperOf, saveSettings, upgraded } from '../src/reader/settings.js';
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
