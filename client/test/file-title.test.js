// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { titleFromFile, titleOfBook } from '../src/utils/bookFiles.js';

const same = (pairs) => assert.deepEqual(pairs.map(([file]) => titleFromFile(file)), pairs.map(([, title]) => title));

test('a name from an address becomes a title', () => {
  same([
    ['foundations-of-geometry.pdf', 'Foundations of geometry'],
    ['Linear-Algebra-Done-Right.epub', 'Linear Algebra Done Right'],
    ['война-и-мир.fb2', 'Война и мир'],
    ['clean-code.pdf', 'Clean code'],
    ['c++-in-a-nutshell.pdf', 'C++ in a nutshell'],
    ['the_time_machine.epub', 'The time machine'],
  ]);
});

test('a hyphen that belongs to the word stays', () => {
  same([
    ['Catch-22.epub', 'Catch-22'],
    ['spider-man.cbz', 'Spider-man'],
    ['Frank Herbert - Dune.epub', 'Frank Herbert - Dune'],
    ['Алгоритмы, 2-е изд.pdf', 'Алгоритмы, 2-е изд'],
    ['2024-01-15-notes.txt', '2024-01-15 notes'],
    ['978-3-16-148410-0.pdf', '978-3-16-148410-0'],
  ]);
});

test('dots and capital letters of a name are kept', () => {
  same([
    ['Node.js in Action.pdf', 'Node.js in Action'],
    ['Clean.Code.2nd.Edition.pdf', 'Clean Code 2nd Edition'],
    ['iPhone manual.pdf', 'iPhone manual'],
    ['Tour_of_C++_(z-library.sk, 1lib.sk).pdf', 'Tour of C++'],
  ]);
});

test('the title inside the file is taken, but not when it is only the name of a file', () => {
  assert.equal(titleOfBook('Foundations of Geometry'), 'Foundations of Geometry');
  assert.equal(titleOfBook('foundations-of-geometry'), 'Foundations of geometry');
  assert.equal(titleOfBook('Catch-22'), 'Catch-22');
  assert.equal(titleOfBook('untitled'), '');
  assert.equal(titleOfBook(''), '');
});
