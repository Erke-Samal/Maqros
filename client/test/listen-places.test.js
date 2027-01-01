// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import test from 'node:test';
import assert from 'node:assert/strict';
import { bookGains, bookPlaces } from '../src/listen/places.js';

const kept = new Map();
globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };

test('every book has its own list of places', () => {
  bookPlaces.save('a', [{ place: '0:12', at: 1 }]);
  bookPlaces.save('b', [{ place: '2:7', at: 2 }]);
  assert.deepEqual(bookPlaces.load('a'), [{ place: '0:12', at: 1 }]);
  assert.deepEqual(bookPlaces.load('b'), [{ place: '2:7', at: 2 }]);
  assert.deepEqual(bookPlaces.load('c'), []);
});

test('only the last thirty books are remembered', () => {
  for (let i = 0; i < 31; i += 1) bookPlaces.save(`n${i}`, [{ place: '0:1', at: i }]);
  assert.deepEqual(bookPlaces.load('n0'), []);
  assert.equal(bookPlaces.load('n30').length, 1);
});

test('a broken record is an empty list', () => {
  kept.set('listen-places', '{"a":');
  assert.deepEqual(bookPlaces.load('a'), []);
  kept.set('listen-places', '[{"id":"a","list":5}]');
  assert.deepEqual(bookPlaces.load('a'), []);
});

test('the gain of a book is kept, and 1 takes no room', () => {
  kept.clear();
  bookGains.save('a', 1.5);
  bookGains.save('b', 2);
  bookGains.save('b', 1);
  assert.deepEqual([bookGains.load('a'), bookGains.load('b'), bookGains.load('c')], [1.5, 1, 1]);
  assert.deepEqual(JSON.parse(kept.get('listen-gains')), { a: 1.5 });
  for (const broken of ['{"a":', '{"a":90}', '{"a":"loud"}', 'null', '[]']) {
    kept.set('listen-gains', broken);
    assert.equal(bookGains.load('a'), 1);
  }
});
