// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test desktop/tests/beside.mjs, two books in one window
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const TOOLS = `
  const side = (n) => $$('.reader')[n];
  const place = (n) => side(n).querySelector('foliate-view')?.lastLocation?.fraction;
  const key = (name) => document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const press = (n) => side(n).querySelector('.reader-title').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  const beside = async (name) => {
    press(0); await sleep(50);
    side(0).querySelector('[aria-label="Text and page settings"]').click();
    (await until(() => byText('.popover button', 'Another book beside'))).click();
    (await until(() => $$('.pick-book button').find((one) => one.textContent.includes(name)))).click();
    await until(() => $$('.reader').length === 2 && place(1) !== undefined);
  };
`;

test('two books side by side', { timeout: 100000 }, async (t) => {
  const app = await open(tempDir(t));
  const run = (js) => app.run(TOOLS + js);
  const shot = (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, name));
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  await app.add(path.join(samples, 'time-machine.fb2'));
  const titles = await app.run(`return titles()`);
  const alice = titles.find((title) => title.startsWith('Alice'));
  const other = titles.find((title) => title !== alice);
  await app.read(alice);
  await run(`await beside(${JSON.stringify(other)});`);

  // the keys go only to the active book
  const turned = await run(`
    await sleep(300); const before = [place(0), place(1)];
    key('ArrowRight'); await until(() => place(1) > before[1]); await sleep(200); const second = [place(0), place(1)];
    press(0); await sleep(50); key('ArrowRight'); await until(() => place(0) > second[0]); await sleep(200);
    return { before, second, last: [place(0), place(1)], title: document.title };`);
  assert.equal(turned.second[0], turned.before[0]);
  assert.equal(turned.last[1], turned.second[1]);
  assert.ok(turned.title.startsWith(alice));
  await run('await sleep(300)');
  await shot('beside.png');

  // the panel covers only its own half
  const panel = await run(`side(0).querySelector('[aria-label="Contents and notes"]').click(); const box = (await until(() => side(0).querySelector('.reader-panel'))).getBoundingClientRect();
    const half = side(0).getBoundingClientRect(); side(0).querySelector('[aria-label="Close panel"]').click(); return [box.left >= half.left, box.right <= half.right];`);
  assert.deepEqual(panel, [true, true]);

  // both places are saved, and the first book stays where it was when the other one closes
  await run(`await sleep(1200); const at = place(0); side(1).querySelector('[aria-label="Close this book"]').click();
    await until(() => $$('.reader').length === 1); await sleep(300); if (Math.abs(place(0) - at) > 0.01) throw new Error('moved');`);
  const saved = await app.run(`return core('books')`);
  assert.ok(saved.every((book) => book.progress > 0));

  // the same book twice: the end of it can be read without losing the place, a new bookmark is on both sides
  const progress = saved.find((book) => book.title === alice).progress;
  await run(`await beside(${JSON.stringify(alice)}); side(1).querySelector('foliate-view').goToFraction(0.8); await until(() => place(1) > 0.7); await sleep(1300);
    side(1).querySelector('[aria-label="Bookmark this page"]').click();
    side(0).querySelector('[aria-label="Contents and notes"]').click(); (await until(() => byText('.reader-panel button', 'Marks'))).click();
    await until(() => side(0).querySelector('.reader-panel .notes li'));`);
  await run('await sleep(300)');
  await shot('beside-same.png');
  const after = (await app.run(`return core('books')`)).find((book) => book.title === alice).progress;
  assert.ok(Math.abs(after - progress) < 0.05, `${progress} -> ${after}`);
});
