// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test desktop/tests/settings.mjs, the look of the program and of the books
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const PICTURE = path.resolve(import.meta.dirname, '../icons/icon.png');
const TOOLS = `
  const field = (name) => $$('.settings fieldset, .settings .field').find((one) => (one.querySelector('legend') ?? one.firstChild).textContent.trim() === name);
  const pick = (name, button) => { const found = [...field(name).querySelectorAll('button, label')].find((one) => one.textContent.trim() === button); if (!found) throw new Error('no ' + button); found.click(); };
  const select = (name, value) => { const list = field(name).querySelector('select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(list, value); list.dispatchEvent(new Event('change', { bubbles: true })); };
  const look = () => { const root = document.documentElement; const style = getComputedStyle(document.body);
    return { mode: root.dataset.mode, back: root.dataset.back, picture: getComputedStyle(document.body, '::before').backgroundImage.includes('blob:'), font: style.fontFamily.split(',')[0].replaceAll(/["']/g, ''),
      zoom: getComputedStyle($('.app')).zoom, button: getComputedStyle(root).getPropertyValue('--accent-hue').trim(), wide: root.scrollWidth <= root.clientWidth }; };
`;

test('the look of the program and of the books', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const shot = (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, name));
  const run = (js, ...args) => app.run(TOOLS + js, ...args);
  const settings = () => run(`await click('a[href="/settings"]'); await until(() => $('.settings .sample'));`);

  let app = await open(dir);
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  await settings();
  await shot('settings.png');
  await run(`pick('Theme', 'Dark'); await sleep(50); $('.look-colors [aria-label=Green]').click(); await sleep(50); pick('Size of the program', '115%'); await sleep(50);
    select('Font of the program', 'golos'); await until(() => [...document.fonts].some((font) => font.status === 'loaded' && font.family.includes('Maqros')));`);
  const bad = await run(`const list = new DataTransfer(); list.items.add(new File(['text'], 'a.png', { type: 'image/png' })); const input = $('.settings-row input'); input.files = list.files;
    input.dispatchEvent(new Event('change', { bubbles: true })); return (await until(() => $('.settings .error'))).textContent;`);
  assert.equal(bad, 'this file is not a picture');
  await run(`const list = new DataTransfer(); list.items.add(new File([bytes(arguments[0])], 'a.png', { type: 'image/png' })); const input = $('.settings-row input'); input.files = list.files;
    input.dispatchEvent(new Event('change', { bubbles: true })); await until(() => look().picture);`, fs.readFileSync(PICTURE).toString('base64'));
  const chosen = await run(`return look()`);
  assert.equal(chosen.mode, 'dark');
  assert.equal(chosen.back, 'picture');
  assert.equal(chosen.zoom, '1.15');
  assert.ok(chosen.wide);
  await shot('settings-picture.png');

  // a style is one press, the font of it really comes into the book
  await run(`pick('Text style', 'Classic'); await sleep(100); byText('.papers button', 'Aa Cream').click(); await sleep(300);
    $('.sample').scrollIntoView({ block: 'center' }); await sleep(300);`);
  await shot('settings-reading.png');
  await run(`await sleep(1500)`); // WebKit writes localStorage to the disk a little later
  await app.close();

  app = await open(dir);
  await run(`await until(() => look().picture)`);
  assert.deepEqual(await run(`return look()`), chosen);
  await shot('library-picture.png');
  const [title] = await app.run(`return titles()`);
  await app.read(title);
  const book = await run(`await view().goTo(3); const doc = () => view().renderer.getContents()[0].doc;
    await until(() => [...doc().fonts].some((font) => font.status === 'loaded')); const p = [...doc().querySelectorAll('p')].at(5); const style = getComputedStyle(p);
    return { font: style.fontFamily, indent: style.textIndent, page: getComputedStyle($('.app')).zoom };`);
  assert.match(book.font, /Maqros/);
  assert.notEqual(book.indent, '0px');
  assert.equal(book.page, '1');
  await shot('book-classic.png');
  await app.toShelf();

  await settings();
  await run(`byText('button', 'Reset the look').click(); (await until(() => byText('dialog button', 'Reset'))).click(); await until(() => look().back === 'plain');
    if (field('Text style').querySelector('[aria-pressed=true]').textContent !== 'As in the book') throw new Error('the style stays');
    await until(() => byText('.settings button', 'Delete the picture'), 3000);`);
  assert.equal((await run(`return look()`)).zoom, '1');
});
