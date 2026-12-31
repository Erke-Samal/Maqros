// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { findFree } from '../src/utils/freeBooks.js';

// answers = { 'library text': [titles] or { titles, meant } or an error }
function site(answers) {
  const asked = [];
  const search = async (library, text) => {
    asked.push(`${library} ${text}`);
    const answer = answers[`${library} ${text}`] ?? [];
    if (answer instanceof Error) throw answer;
    const { titles = answer, meant = null } = answer;
    return { entries: titles.map((title) => ({ title, author: null })), meant };
  };
  return { asked, search };
}

test('the libraries are chosen by the letters, the same title goes first', async () => {
  const { asked, search } = site({ 'gutenberg emma': ['Emma and I', 'Lady Hamilton'], 'wikisource-en emma': ['Emma'] });
  const { entries } = await findFree('emma', search);
  assert.deepEqual(entries.map(({ title, library }) => [title, library]), [['Emma', 'wikisource-en'], ['Emma and I', 'gutenberg'], ['Lady Hamilton', 'gutenberg']]);
  assert.deepEqual(asked, ['gutenberg emma', 'wikisource-en emma']);
});

test('the right words from Wikisource are asked in Gutenberg', async () => {
  const { search } = site({ 'wikisource-en sherlok holms': { titles: ['Sherlock Holmes'], meant: 'sherlock holmes' }, 'gutenberg sherlock holmes': ['The Adventures of Sherlock Holmes'] });
  const { entries, meant } = await findFree('sherlok holms', search);
  assert.equal(meant, 'sherlock holmes');
  assert.equal(entries.length, 2);
});

test('the other keyboard is tried when nothing was found', async () => {
  const { search } = site({ 'wikisource-ru нос': ['Нос'] });
  const { entries, meant } = await findFree('yjc', search);
  assert.deepEqual([entries[0].title, meant], ['Нос', 'нос']);
});

test('one library can be silent, all of them are an error', async () => {
  const no = new Error('no internet');
  const { search } = site({ 'wikisource-ru абай': no, 'wikisource-mul абай': ['Абай'] });
  const { entries, silent } = await findFree('абай', search);
  assert.deepEqual([entries.length, silent], [1, ['Викитека']]);
  await assert.rejects(findFree('x', site({ 'gutenberg x': no, 'wikisource-en x': no }).search), /no internet/);
});
