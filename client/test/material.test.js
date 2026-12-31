// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanColors, materialTheme, USUAL } from '../src/material.js';
import { derive, readerTheme, STYLES_OF, styleOf } from '../src/themes.js';
import { PAPERS } from '../src/reader/settings.js';
import { contrast, worst } from '../src/utils/colors.js';

// what the program knows about the phone is read once, when the modules start
const store = {};
globalThis.localStorage = { getItem: (key) => store[key] ?? null, setItem: (key, value) => { store[key] = value; } };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' }, configurable: true });
const { allThemes, cleanLook, LOOK, nextTheme, ownFrom, setSystemColors, themeOf } = await import('../src/theme.js');

const look = { ...LOOK, theme: 'material' };
const wall = { light: { bg: '#fffbff', text: '#201a18', accent: '#a03f1f', soft: '#ffdbcf' }, dark: { bg: '#201a18', text: '#ede0dc', accent: '#ffb59c', soft: '#5d4036' } };

test('letters are readable in the colors of any wallpaper', () => {
  const grays = ['#ffffff', '#000000', '#777777'].map((one) => ({ bg: one, text: one, accent: one, soft: one }));
  const kinds = [...Object.values(USUAL), ...Object.values(wall), ...grays];
  for (const colors of kinds) {
    const theme = materialTheme({ light: colors, dark: colors }, false);
    for (const { vars, backs } of [derive(theme), ...Object.values(PAPERS).map((paper) => readerTheme(theme, paper))]) {
      for (const key of ['--text', '--muted', '--accent-text', '--danger']) assert.ok(worst(vars[key], backs) >= 4.5, `${colors.bg} ${key}`);
      assert.ok(contrast(vars['--on'], vars['--accent']) >= 4.5, `${colors.bg}, button`);
      assert.ok(contrast(vars['--soft-text'], vars['--soft']) >= 4.5, `${colors.bg}, soft button`);
    }
  }
});

test('the theme of the phone follows its light and dark mode', () => {
  assert.equal(themeOf(look, false).bg, USUAL.light.bg);
  assert.equal(themeOf(look, true).bg, USUAL.dark.bg);
  assert.deepEqual([themeOf({ ...look, mode: 'dark' }, false).bg, themeOf({ ...look, mode: 'light' }, true).bg], [USUAL.dark.bg, USUAL.light.bg]);
  assert.equal(cleanLook({ theme: 'material', auto: false }).mode, 'auto');
  assert.equal(styleOf(themeOf(look, false)), STYLES_OF.material);
});

test('the colors of the wallpaper come and stay for the next start', () => {
  assert.equal(setSystemColors(wall), true);
  assert.equal(setSystemColors(structuredClone(wall)), false, 'the same ones: nothing to paint');
  assert.equal(themeOf(look, true).accent, '#ffb59c');
  assert.deepEqual(JSON.parse(store['system-colors']), wall);
  assert.equal(setSystemColors(null), true, 'an older phone has none');
  assert.equal(themeOf(look, true).accent, USUAL.dark.accent);
});

test('broken colors are the usual ones', () => {
  for (const bad of [null, 7, {}, { light: wall.light }, { ...wall, dark: { ...wall.dark, soft: 'red' } }]) assert.equal(cleanColors(bad), null);
  assert.deepEqual(cleanColors({ ...wall, more: 1 }), wall);
});

test('on a phone it is in the list, the usual theme stays paper', () => {
  assert.equal(allThemes(LOOK)[0].id, 'material');
  assert.equal(cleanLook({}).theme, 'paper');
  assert.equal(cleanLook({ theme: 'material' }).theme, 'material');
  assert.equal(nextTheme(look).theme, 'paper');
  const own = ownFrom(look, 'Mine');
  assert.equal(themeOf(own, false).like, 'material');
  assert.equal(cleanLook(own).own[0].like, 'material');
});
