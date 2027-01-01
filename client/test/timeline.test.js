// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chapterAt, clock, goBack, left, parsePlace, placeAt, placeText, progressAt, pushPlace, rewindAfter, totalAt,
} from '../src/listen/timeline.js';

const parts = [{ seconds: 100 }, { seconds: 200 }, { seconds: 300 }];
const chapters = [
  { title: 'One', part: 0, start: 0 },
  { title: 'Two', part: 1, start: 0 },
  { title: 'Three', part: 1, start: 120 },
  { title: 'Four', part: 2, start: 0 },
];
const book = { parts, chapters };
const start = { part: 0, seconds: 0 };

test('a place is a part and seconds, and anything strange is the beginning', () => {
  assert.deepEqual(parsePlace('3:125.4'), { part: 3, seconds: 125.4 });
  assert.equal(placeText({ part: 3, seconds: 125.4 }), '3:125.4');
  assert.equal(placeText({ part: 3, seconds: 125.4321 }), '3:125.4');
  for (const text of ['epubcfi(/6/4)', '9:NaN', '-1:5', '1:-5', '1:1e999', '', null, undefined]) {
    assert.deepEqual(parsePlace(text), start, String(text));
  }
});

test('seconds of the whole book and back', () => {
  assert.equal(totalAt(book, { part: 2, seconds: 50 }), 350);
  assert.deepEqual(placeAt(book, 350), { part: 2, seconds: 50 });
  assert.deepEqual(placeAt(book, 100), { part: 1, seconds: 0 });
  assert.deepEqual(placeAt(book, 9999), { part: 2, seconds: 300 });
  assert.deepEqual(placeAt(book, -5), start);
  assert.equal(totalAt(book, { part: 0, seconds: 500 }), 100); // the file turned out shorter
});

test('a part that is not there is the beginning of the last one', () => {
  assert.equal(totalAt(book, { part: 7, seconds: 50 }), 300);
  assert.equal(chapterAt(book, { part: 7, seconds: 50 }).title, 'Four');
});

test('the chapter of a place, with its borders in the whole book', () => {
  assert.deepEqual(chapterAt(book, { part: 1, seconds: 119 }), { index: 1, title: 'Two', from: 100, to: 220 });
  assert.deepEqual(chapterAt(book, { part: 1, seconds: 120 }), { index: 2, title: 'Three', from: 220, to: 300 });
  assert.deepEqual(chapterAt(book, { part: 2, seconds: 300 }), { index: 3, title: 'Four', from: 300, to: 600 });
});

test('a book without chapters is one chapter, words before the first one belong to it', () => {
  assert.deepEqual(chapterAt({ parts, chapters: [] }, { part: 1, seconds: 5 }), { index: 0, title: '', from: 0, to: 600 });
  const late = { parts, chapters: [{ title: 'One', part: 0, start: 30 }] };
  assert.deepEqual(chapterAt(late, start), { index: 0, title: 'One', from: 0, to: 600 });
});

test('how much is heard', () => {
  assert.equal(progressAt(book, { part: 1, seconds: 200 }), 0.5);
  assert.equal(progressAt(book, { part: 2, seconds: 300 }), 1);
  assert.equal(progressAt({ parts: [{ seconds: 0 }], chapters: [] }, start), 0);
});

test('a longer pause goes back further', () => {
  const pauses = [[59_000, 0], [61_000, 5], [3_601_000, 15], [86_401_000, 30], [-1000, 0]];
  for (const [ms, seconds] of pauses) assert.equal(rewindAfter(ms), seconds, String(ms));
});

test('back never leaves the chapter', () => {
  assert.deepEqual(goBack(book, { part: 1, seconds: 122 }, 30), { part: 1, seconds: 120 });
  assert.deepEqual(goBack(book, { part: 1, seconds: 160 }, 30), { part: 1, seconds: 130 });
});

test('time in words', () => {
  assert.deepEqual([3725, 760, 0, 59.9, -3].map(clock), ['1:02:05', '12:40', '0:00', '0:59', '0:00']);
  assert.equal(left(51_600), '14 h 20 min left');
  assert.equal(left(1200), '20 min left');
  assert.equal(left(7200), '2 h left');
  assert.equal(left(59), 'Less than a minute left');
  assert.equal(left(21_600, 1.5), '4 h left'); // what the clock on the wall will show
});

test('the history keeps the last 20 places, the newest first', () => {
  let list = [];
  for (let i = 0; i < 25; i += 1) list = pushPlace(list, { place: `0:${i * 100}`, at: i });
  assert.equal(list.length, 20);
  assert.equal(list[0].place, '0:2400');
  // stopped and started again at once: one line, not two
  const again = pushPlace(list, { place: '0:2410', at: 99 });
  assert.equal(again.length, 20);
  assert.deepEqual(again[0], { place: '0:2410', at: 99 });
  assert.equal(again[1].place, '0:2300');
});
