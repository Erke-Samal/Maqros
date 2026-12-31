// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { derive, readyTheme } from '../src/themes.js';
import { ownFrom, LOOK, themeOf } from '../src/theme.js';
import { contrast, mix, worst } from '../src/utils/colors.js';
import { layerShare, SKIES, skyAt, skyShare } from '../src/utils/sky.js';

test('the hours of the sky', () => {
  assert.deepEqual([0, 4, 5, 9, 10, 16, 17, 21, 22, 23].map(skyAt), ['night', 'night', 'morning', 'morning', 'day', 'day', 'evening', 'evening', 'night', 'night']);
});

test('layers together are not brighter than one cloud', () => {
  assert.ok(Math.abs(1 - (1 - layerShare(0.6, 3)) ** 3 - 0.6) < 1e-9);
});

for (const dark of [false, true]) test(`letters are readable under every sky, ${dark ? 'dark' : 'light'}`, () => {
  const theme = readyTheme('aurora', dark);
  const now = derive(theme);
  for (const [name, glows] of Object.entries(SKIES)) {
    const { backs, vars } = derive({ ...theme, glows, live: undefined });
    for (const key of ['--text', '--muted', '--accent-text', '--danger']) assert.ok(worst(vars[key], backs) >= 4.5, `${name}, ${key}`);
    assert.ok(contrast(vars['--on'], vars['--accent']) >= 4.5, name);
    // the living theme does not change its letters during the day, so they are counted for all the skies
    // the clouds move, so any of them can lie over any other one
    for (const [one, two, three] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1]]) {
      const back = [one, two, three].reduce((under, on, i) => mix(under, glows[i], on * skyShare(name, dark)), theme.bg);
      for (const key of ['--text', '--muted', '--accent-text', '--danger']) assert.ok(contrast(now.vars[key], back) >= 4.5, `now ${name}, ${key}, ${back}: ${contrast(now.vars[key], back)}`);
    }
  }
});

test('a copy of the living theme takes the sky of this hour and stands still', () => {
  const copy = themeOf(ownFrom({ ...LOOK, theme: 'aurora' }, 'Mine'));
  assert.deepEqual(copy.glows, SKIES[skyAt(new Date().getHours())]);
  assert.equal(copy.live, undefined);
  assert.equal(copy.like, 'aurora');
});
