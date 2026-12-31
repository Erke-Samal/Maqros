// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { isMark, withoutMark } from '../public/footnote.js';

test('knows the mark of a note', () => {
  for (const mark of ['1', '[12]', ' (iv) ', '*', '**', '†', 'a', '{3}', '7.', 'б)']) assert.ok(isMark(mark), mark);
  for (const text of ['', 'Chapter 2', '1998', 'see', '12, 14', '2.3']) assert.ok(!isMark(text), text);
});

test('the number of the note is not repeated in its text', () => {
  assert.equal(withoutMark('[12] A note.', '12'), 'A note.');
  assert.equal(withoutMark('12\nA note.', '[12]'), 'A note.');
  assert.equal(withoutMark('* A note.', '*'), 'A note.');
  assert.equal(withoutMark('1984 was a novel.', '1'), '1984 was a novel.');
  assert.equal(withoutMark('A note.', 'a'), 'A note.');
  assert.equal(withoutMark('a) A note.', 'a'), 'A note.');
  assert.equal(withoutMark('12.', '12'), '');
});
