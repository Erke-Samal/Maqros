// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatSize, isAudioFile, isBookFile } from '../src/utils/bookFiles.js';
import { coverScale, openTime, pageFrom } from '../src/utils/openBook.js';

test('the page starts exactly on the cover', () => {
  assert.equal(pageFrom({ left: 100, top: 50, width: 150, height: 225 }, 1500, 900), 'translate(100px, 50px) scale(0.1, 0.25)');
});

test('a cover never grows beyond its own pixels', () => {
  const box = { width: 150 };
  assert.equal(coverScale(box, 540, 1), 1.12);
  assert.equal(coverScale(box, 160, 1), 160 / 150);
  assert.equal(coverScale(box, 100, 2), 1);
  assert.equal(coverScale(box, 0, 1), 1.12); // a drawn cover has no picture
});

test('a book opens at the pace of the theme, never too fast or too slow', () => {
  assert.deepEqual([140, 220, 320, NaN].map(openTime), [480, 520, 620, 500]);
});

test('a recording is told from a book by its name', () => {
  assert.deepEqual(['a.m4b', 'B.MP3', 'c.m4a', 'd.epub', 'mp3', 'e.mp3.txt'].filter(isAudioFile), ['a.m4b', 'B.MP3', 'c.m4a']);
  assert.equal(isBookFile('a.m4b'), false); // a recording never goes the way of a book
});

test('a size of a long recording is in gigabytes', () => {
  assert.deepEqual([1, 5 * 1024 ** 2, 1.5 * 1024 ** 3].map(formatSize), ['1 KB', '5.0 MB', '1.5 GB']);
});
