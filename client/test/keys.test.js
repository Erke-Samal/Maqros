// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTIONS, actionOf, cleanKeys, comboOf, combosOf, giveKey, isFixed, nameOf, ownerOf, setKeys } from '../src/utils/keys.js';

const press = (code, more) => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });

test('two actions never have the same usual key', () => {
  const all = Object.values(ACTIONS).flatMap(({ usual }) => usual);
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.every((combo) => !isFixed(combo)));
});

test('a key is known by its place, not by its letter', () => {
  assert.equal(comboOf(press('KeyK', { ctrlKey: true })), 'Ctrl+KeyK');
  assert.equal(comboOf(press('KeyK', { metaKey: true })), 'Ctrl+KeyK');
  assert.equal(comboOf(press('ShiftLeft', { shiftKey: true })), '');
  assert.equal(comboOf({ key: 'a' }), '');
  assert.equal(actionOf(press('KeyB')), 'bookmark');
  assert.equal(actionOf(press('KeyB', { ctrlKey: true })), undefined);
});

test('keys are written as on the keyboard', () => {
  assert.deepEqual(['Ctrl+KeyK', 'Shift+Slash', 'ArrowLeft', 'Ctrl+Equal', 'Alt+Digit1', 'F1', ''].map(nameOf), ['Ctrl K', '?', '←', 'Ctrl +', 'Alt 1', 'F1', '']);
});

test('a taken key moves to the new action', () => {
  const keys = giveKey('bookmark', 'KeyR', {});
  assert.equal(ownerOf('KeyR', keys), 'bookmark');
  assert.deepEqual(combosOf('ruler', keys), []);
  assert.equal(ownerOf('KeyB', keys), undefined);
  // back again: nothing is left of the change
  const back = giveKey('bookmark', 'KeyB', keys);
  assert.deepEqual(back, { ruler: '' });
  assert.deepEqual(giveKey('ruler', 'KeyR', back), {});
  // an action with several keys keeps another one
  assert.deepEqual(combosOf('bigger', giveKey('bookmark', 'Equal', {})), ['Shift+Equal']);
});

test('no key belongs to two actions after any change', () => {
  let keys = giveKey('bookmark', 'Ctrl+Equal', {});
  keys = giveKey('bigger', 'Equal', keys);
  const all = Object.keys(ACTIONS).flatMap((id) => combosOf(id, keys));
  assert.equal(new Set(all).size, all.length);
});

test('foreign values are thrown away', () => {
  assert.deepEqual(cleanKeys({ bookmark: 'KeyM', ruler: '', nothing: 'KeyA', focus: 5, draw: 'Escape', aloud: 'x y' }), { bookmark: 'KeyM', ruler: '' });
  assert.deepEqual(cleanKeys(null), {});
});

test('changed keys work at once', () => {
  setKeys({ bookmark: 'KeyM' });
  assert.equal(actionOf(press('KeyM')), 'bookmark');
  assert.equal(actionOf(press('KeyB')), undefined);
  setKeys({});
});
