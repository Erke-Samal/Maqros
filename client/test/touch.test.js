// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTouch, sideOf } from '../src/reader/touch.js';

globalThis.window = { screenX: 0, screenY: 0 };

function reader({ fixed = true, scrollLeft = 0, scrollWidth = 400, up = false, live = true } = {}) {
  const box = { style: {}, x: 0, drag: async (x) => { box.x = x; }, scrollLeft, scrollWidth, clientWidth: 400, scrollTop: 0, scrollHeight: 600, clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const calls = [];
  const on = {};
  createTouch({
    getBox: () => box, isFixed: () => fixed, isUp: () => up, isLive: () => live, isBusy: () => false,
    onSwipe: async (side) => calls.push(['swipe', side]),
    onPinch: (ratio) => calls.push(['pinch', ratio]),
  }).listen({ style: {}, addEventListener: (name, listener) => { on[name] = listener; } });
  // every step is a list of fingers
  const go = async (...steps) => {
    const last = steps.at(-1);
    const event = (type, points) => ({ type, touches: points.map(([screenX, screenY]) => ({ screenX, screenY })), preventDefault() {} });
    on.touchstart(event('touchstart', steps[0]));
    for (const step of steps.slice(1)) on.touchmove(event('touchmove', step));
    await on.touchend({ ...event('touchend', []), changedTouches: event('', last).touches });
    return calls;
  };
  return { box, go, on, calls };
}

test('a swipe to the left opens the next page, to the right the previous one', async () => {
  assert.deepEqual(await reader().go([[300, 500]], [[280, 502]], [[150, 510]]), [['swipe', 1]]);
  assert.deepEqual(await reader().go([[100, 500]], [[120, 502]], [[250, 510]]), [['swipe', -1]]);
});

test('a swipe can be faster than the first move event', async () => {
  const { on, calls } = reader();
  on.touchstart({ touches: [{ screenX: 300, screenY: 500 }] });
  await on.touchend({ type: 'touchend', touches: [], changedTouches: [{ screenX: 120, screenY: 505 }] });
  assert.deepEqual(calls, [['swipe', 1]]);
});

test('a short move and a move down turn nothing', async () => {
  const { box, go } = reader();
  assert.deepEqual(await go([[300, 500]], [[285, 500]], [[270, 500]]), []);
  assert.equal(box.x, 0);
  assert.deepEqual(await reader().go([[300, 500]], [[295, 400]], [[100, 300]]), []);
});

test('a big page is first moved to its side', async () => {
  assert.deepEqual(await reader({ scrollWidth: 800 }).go([[300, 500]], [[280, 500]], [[100, 500]]), []);
  assert.deepEqual(await reader({ scrollWidth: 800, scrollLeft: 400 }).go([[300, 500]], [[280, 500]], [[100, 500]]), [['swipe', 1]]);
});

test('two fingers change the size', async () => {
  assert.deepEqual(await reader().go([[100, 500], [200, 500]], [[50, 500], [250, 500]]), [['pinch', 2]]);
  assert.deepEqual(await reader({ fixed: false }).go([[100, 500], [200, 500]], [[125, 500], [175, 500]]), [['pinch', 0.5]]);
});

test('the side of a tap is counted from the screen, not from the page', () => {
  const host = { getBoundingClientRect: () => ({ left: 0, width: 400 }) };
  assert.equal(sideOf({ clientX: 50 }, host), -1);
  assert.equal(sideOf({ clientX: 200 }, host), 0);
  // the third screen of a chapter: its iframe begins far on the left
  const frameElement = { offsetWidth: 4000, getBoundingClientRect: () => ({ left: -800, width: 4000 }) };
  assert.equal(sideOf({ clientX: 1150, view: { frameElement } }, host), 1);
});

test('a swipe that starts before the old page is away is not lost', async () => {
  const { on, calls } = reader();
  const swipe = (from, to) => {
    on.touchstart({ touches: [{ screenX: from, screenY: 500 }] });
    on.touchmove({ type: 'touchmove', touches: [{ screenX: to, screenY: 500 }] });
    return on.touchend({ type: 'touchend', touches: [], changedTouches: [{ screenX: to, screenY: 500 }] });
  };
  await Promise.all([swipe(300, 100), swipe(300, 100), swipe(100, 300)]);
  assert.deepEqual(calls, [['swipe', 1], ['swipe', 1], ['swipe', -1]]);
});

test('pages that turn up and down take a swipe up and down, not to the side', async () => {
  assert.deepEqual(await reader({ up: true }).go([[200, 500]], [[202, 470]], [[210, 250]]), [['swipe', 1]]);
  assert.deepEqual(await reader({ up: true }).go([[200, 200]], [[202, 230]], [[210, 450]]), [['swipe', -1]]);
  assert.deepEqual(await reader({ up: true }).go([[300, 500]], [[280, 502]], [[100, 510]]), []);
});

test('a page that turns like a leaf waits for the end of the swipe', async () => {
  const { box, go } = reader({ live: false });
  let moved = false;
  box.drag = async () => { moved = true; };
  assert.deepEqual(await go([[300, 500]], [[280, 502]], [[150, 510]]), [['swipe', 1]]);
  assert.equal(moved, false);
});

test('the upper and the lower part of the screen turn pages that go up and down', () => {
  const host = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 800 }) };
  assert.deepEqual([50, 400, 780].map((clientY) => sideOf({ clientX: 10, clientY }, host, true)), [-1, 0, 1]);
});
