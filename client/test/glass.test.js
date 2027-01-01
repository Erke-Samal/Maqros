// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { isEnough, isWeak } from '../src/utils/glass.js';
import { derive, readerTheme, readyTheme, SHINE, THEMES } from '../src/themes.js';
import { PAPERS } from '../src/reader/settings.js';
import { contrast, mix } from '../src/utils/colors.js';

test('a cap of 30 frames is not a weak computer', () => assert.equal(isWeak(Array(60).fill(33.4)), false));
test('long frames are', () => assert.equal(isWeak([...Array(50).fill(17), ...Array(10).fill(80)]), true));
test('a few frames say nothing', () => assert.equal(isWeak([200, 200]), false));
test('one long frame is an accident', () => assert.equal(isWeak([...Array(100).fill(17), 400]), false));

test('a very slow computer is measured until there are enough frames', () => {
  assert.equal(isEnough(Array(20).fill(100)), false, '2 seconds, but only 20 frames');
  assert.equal(isEnough(Array(30).fill(100)), true);
  assert.equal(isEnough(Array(60).fill(17)), false, 'a second');
  assert.equal(isEnough(Array(120).fill(17)), true);
});

test('letters are readable under the shine', () => {
  const own = { bg: '#202020', text: '#777777', accent: '#5555aa', r: 8, glass: 90 };
  for (const theme of [...Object.keys(THEMES).filter((id) => THEMES[id].glass).flatMap((id) => [readyTheme(id, false), readyTheme(id, true)]), own]) {
    const { backs, vars } = derive(theme);
    for (const back of [theme.bg, vars['--solid'], vars['--sidebar']].map((color) => mix(color, '#ffffff', SHINE))) {
      assert.ok(backs.includes(back));
      for (const name of ['--text', '--muted', '--accent-text', '--danger']) assert.ok(contrast(back, vars[name]) >= 4.5, `${name} on ${back}`);
    }
  }
});

// the glass of a phone is painted with --solid, and white windows over sepia look like a foreign program
test('the windows of a book have the color of its paper', () => {
  const parts = (color) => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
  for (const id of Object.keys(THEMES)) {
    for (const [name, paper] of Object.entries(PAPERS).filter(([, { kind }]) => kind !== 'dark')) {
      const { vars } = readerTheme(readyTheme(id, false), paper);
      const [window, page] = [parts(vars['--solid']), parts(paper.bg)];
      assert.ok(window.every((part, i) => Math.abs(part - page[i]) <= 10), `${id}: ${vars['--solid']} over ${name} ${paper.bg}`);
    }
  }
});
