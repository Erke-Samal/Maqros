// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHistory } from '../src/reader/inkHistory.js';

// what is on the page after every step
function page() {
  let number = 0;
  const history = createHistory(() => `new${(number += 1)}`);
  let strokes = [];
  const change = (action) => {
    if (!action) return;
    const { added = [], gone = [] } = action;
    for (const { id } of gone) assert.ok(strokes.some((one) => one.id === id), `${id} is on the page`);
    strokes = [...strokes.filter((one) => !gone.some(({ id }) => id === one.id)), ...added];
  };
  return {
    history,
    names: () => strokes.map(({ name }) => name).sort().join(''),
    ids: () => strokes.map(({ id }) => id),
    did: (action) => { history.did(action); change(action); },
    more: (action) => { history.more(action); change(action); },
    undo: () => change(history.undo()),
    redo: () => change(history.redo()),
    find: (name) => strokes.find((one) => one.name === name),
  };
}

test('lines go back and forward, also after the rubber', () => {
  const it = page();
  for (const name of 'abc') it.did({ added: [{ id: name, name }] });
  it.did({ gone: [it.find('a')] });
  it.more({ gone: [it.find('b')] });
  assert.equal(it.names(), 'c');
  it.undo();
  assert.equal(it.names(), 'abc');
  assert.ok(!it.ids().includes('a'), 'a deleted line has a new id');
  it.undo(); it.undo(); it.undo(); it.undo();
  assert.equal(it.names(), '');
  assert.deepEqual(it.history.can(), { undo: false, redo: true });
  for (let i = 0; i < 5; i += 1) it.redo();
  assert.equal(it.names(), 'c');
  it.undo();
  assert.equal(it.names(), 'abc');
});

test('a new line forgets what was taken back', () => {
  const it = page();
  it.did({ added: [{ id: 'a', name: 'a' }] });
  it.undo();
  it.did({ added: [{ id: 'b', name: 'b' }] });
  assert.deepEqual(it.history.can(), { undo: true, redo: false });
  it.redo();
  assert.equal(it.names(), 'b');
});

test('a rubber that cuts a line many times is one step', () => {
  const it = page();
  it.did({ added: [{ id: 'a', name: 'a' }] });
  it.did({ gone: [it.find('a')], added: [{ id: 'x', name: 'x' }, { id: 'y', name: 'y' }] });
  it.more({ gone: [it.find('x')], added: [{ id: 'z', name: 'z' }] });
  assert.equal(it.names(), 'yz');
  assert.deepEqual([it.history.last().gone, it.history.last().added].map((list) => list.map(({ name }) => name).join('')), ['a', 'yz']);
  it.undo();
  assert.equal(it.names(), 'a');
  it.redo();
  assert.equal(it.names(), 'yz');
});
