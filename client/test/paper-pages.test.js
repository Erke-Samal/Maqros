// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { pageSpan, paperPages } from '../src/reader/paperPages.js';

const list = ['i', 'xii', '1', '2', '4', '312', 'C1'].map((label) => ({ label, href: `text.xhtml#p${label}` }));

test('a page of the printed book is found by what is written on it', () => {
  const paper = paperPages({ pageList: list });
  assert.equal(paper.find('2'), 'text.xhtml#p2');
  assert.equal(paper.find(' XII '), 'text.xhtml#pxii');
  assert.equal(paper.find('3'), 'text.xhtml#p2', 'an empty page is not in the list');
  assert.equal(paper.find('999'), 'text.xhtml#p312');
  assert.equal(paper.find('0'), null);
  assert.equal(paper.find('nothing'), null);
  assert.equal(paper.find(''), null);
});

test('a phone shows its digits only when all pages are numbers', () => {
  assert.equal(paperPages({ pageList: list }).onlyNumbers, false);
  assert.equal(paperPages({ pageList: list.slice(2, 6) }).onlyNumbers, true);
});

test('the pages of a pdf have their own numbers', () => {
  const paper = paperPages({ pageLabels: ['i', 'ii', '1', '2'] });
  assert.equal(paper.find('1'), 2);
  assert.equal(paper.find('i'), 0);
  assert.equal(paper.labelOf(1), 'ii');
});

test('a book without real numbers of pages has none', () => {
  assert.equal(paperPages({}), null);
  assert.equal(paperPages({ pageList: [], pageLabels: null }), null);
  assert.equal(paperPages({ pageList: [{ label: ' ', href: 'a' }, { label: '1', href: null }] }), null);
  assert.equal(paperPages({ pageLabels: ['1', '2', '3'] }), null, 'the same as the count of the file');
  assert.equal(paperPages({ pageLabels: ['', '', ''] }), null);
});

test('a screen can hold the end of one page and the start of another', () => {
  assert.equal(pageSpan('45', '46'), '45–46');
  assert.equal(pageSpan('45', '45'), '45');
  assert.equal(pageSpan(undefined, '1'), '1', 'the cover stands before the first page');
  assert.equal(pageSpan(undefined, undefined), '');
});
