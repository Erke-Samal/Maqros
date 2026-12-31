// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// runs inside the page of a book as the body of an async function. TURNS is put here by run.mjs
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const view = () => document.querySelector('foliate-view');
const docs = () => (view()?.renderer?.getContents?.() ?? []).map((c) => c?.doc)
  .filter((doc) => doc?.body?.childNodes.length); // the first page has an empty one on the left

function isDrawn(doc) {
  const canvas = doc.querySelector('canvas');
  if (canvas) return canvas.width > 0;
  if (doc.querySelector('#canvas')) return false; // pdf.js did not draw it yet
  const image = doc.querySelector('img');
  if (image && doc.querySelector('.textLayer, body > img:only-child')) return image.complete && image.naturalWidth > 0;
  return true;
}
const ready = () => docs().length > 0 && docs().every(isDrawn);
async function waitFor(check, ms) {
  for (const end = performance.now() + ms; performance.now() < end; await sleep(5)) if (check()) return true;
  return false;
}

if (!(await waitFor(ready, 15000))) return JSON.stringify({ error: `not opened: ${document.body.innerText.slice(0, 100)}` });
const result = { open: Math.round(performance.now()), turns: [] };
await sleep(700);
for (let i = 0; i < TURNS; i++) {
  const start = performance.now();
  await Promise.race([view().next(), sleep(15000)]);
  if (!(await waitFor(ready, 15000))) return JSON.stringify({ ...result, error: `page ${i + 1} is empty` });
  result.turns.push(Math.round(performance.now() - start));
  await sleep(150);
}
return JSON.stringify(result);
