// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { FLUENT, fluentTheme } from '../src/fluent.js';
import { PAPERS } from '../src/reader/settings.js';
import { derive, readerTheme } from '../src/themes.js';
import { contrast, worst } from '../src/utils/colors.js';

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, configurable: true });
const { allThemes, cleanLook, LOOK, themeOf } = await import('../src/theme.js');

test('letters are readable in the light and in the dark one', () => {
  for (const dark of [false, true]) {
    const theme = fluentTheme(dark);
    const panel = dark ? '#1f1f1f' : '#f0f0f0'; // --panel in fluent.css
    for (const { vars, backs } of [derive(theme), ...Object.values(PAPERS).map((paper) => readerTheme(theme, paper))]) {
      for (const key of ['--text', '--muted', '--accent-text', '--danger']) assert.ok(worst(vars[key], backs) >= 4.5, `${dark} ${key}`);
      assert.ok(contrast(vars['--on'], vars['--accent']) >= 4.5);
    }
    for (const key of ['--text', '--muted', '--accent-text']) assert.ok(contrast(derive(theme).vars[key], panel) >= 4.5, `${dark} ${key} on the panel`);
  }
});

test('on a computer it is in the list and follows the mode of the system', () => {
  assert.equal(allThemes(LOOK)[0].id, 'fluent');
  assert.equal(cleanLook({}).theme, 'paper');
  assert.equal(cleanLook({ theme: 'material' }).theme, 'paper', 'that one is only for a phone');
  const look = cleanLook({ theme: 'fluent' });
  assert.equal(themeOf(look, false).bg, FLUENT.light.bg);
  assert.equal(themeOf(look, true).bg, FLUENT.dark.bg);
});
