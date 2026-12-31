// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// runs inside the library page: when 500 books are on the shelf, how fast the search is, how smooth the scroll is
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cards = () => document.querySelectorAll('.book').length;
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
while (cards() < BOOKS && performance.now() < 20000) await sleep(5);
if (cards() < BOOKS) return JSON.stringify({ error: `only ${cards()} books` });
const result = { open: Math.round(performance.now()) };

const input = document.querySelector('input[type=search], .library input:not([type=file])');
const type = (text) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
let start = performance.now();
type('Book 49');
while (cards() === BOOKS && performance.now() - start < 5000) await sleep(1);
result.search = Math.round(performance.now() - start);
result.found = cards();
type('');
while (cards() < BOOKS) await sleep(1);
await sleep(300);

const frames = [];
let last = performance.now();
for (let i = 0; i < 120; i++) {
  window.scrollBy(0, 120);
  document.querySelector('main')?.scrollBy(0, 120);
  await frame();
  frames.push(performance.now() - last);
  last = performance.now();
}
frames.sort((a, b) => a - b);
result.frame95 = Math.round(frames[Math.floor(frames.length * 0.95)]);
return JSON.stringify(result);
