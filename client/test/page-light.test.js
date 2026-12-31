// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { hasLight, lightOf } from '../src/reader/pageLight.js';
import { PAPERS } from '../src/reader/settings.js';
import { paperOfTheme, THEMES } from '../src/themes.js';
import { mix, worst } from '../src/utils/colors.js';

test('letters are easy to read on the light of every theme and every paper', () => {
  for (const [name, theme] of Object.entries(THEMES)) {
    for (const paper of [paperOfTheme(theme), ...Object.values(PAPERS)]) {
      const { glows, power, bg } = lightOf(paper, theme);
      assert.ok(worst(paper.fg, glows.map((glow) => mix(bg, glow, power))) >= 6, `${name} ${paper.bg}`);
      assert.ok(power > 0.05, `${name} ${paper.bg}: nothing is seen, ${power}`);
    }
  }
});

test('the page is glass when the theme is, until the reader says something else', () => {
  assert.equal(hasLight({}, THEMES.glass), true);
  assert.equal(hasLight({}, THEMES.paper), false);
  assert.equal(hasLight({ glass: false }, THEMES.glass), false);
  assert.equal(hasLight({ glass: true }, THEMES.paper), true);
});
