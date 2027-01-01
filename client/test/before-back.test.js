// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('a page hears "Back" before the router throws it away', async () => {
  globalThis.window = new EventTarget(); // like the WebView of Android it calls the listeners in the order they came
  const { beforeBack } = await import('../src/utils/beforeBack.js');
  const heard = [];
  window.addEventListener('popstate', () => heard.push('router'));
  const stop = beforeBack(() => heard.push('page'));
  window.dispatchEvent(new Event('popstate'));
  assert.deepEqual(heard, ['page', 'router']);
  stop();
  window.dispatchEvent(new Event('popstate'));
  assert.deepEqual(heard, ['page', 'router', 'router']);
});
