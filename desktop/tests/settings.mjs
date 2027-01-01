// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/settings.mjs, the look of the program and of the books
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

const PICTURE = path.resolve(import.meta.dirname, '../icons/icon.png');
const TOOLS = `
  const field = (name) => $$('.settings fieldset, .settings .field, .settings [role=group][aria-label]').find((one) => (one.ariaLabel ?? (one.querySelector('legend') ?? one.firstChild).textContent.trim()) === name);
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
  const settings = () => run(`await click('a[href="/settings"]'); await until(() => $('.settings .theme-card'));`);

  let app = await open(dir);
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  await settings();
  await shot('settings.png');
  await run(`byText('.settings .segmented button', 'Dark').click(); await sleep(50); byText('.theme-card', 'Coral').click(); await until(() => look().mode === 'dark'); await sleep(50); pick('Size of the program', '115%'); await sleep(50);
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
  await run(`await tab('Reading'); await until(() => $('.sample')); pick('Text style', 'Aa Classic'); await sleep(100); byText('.papers button', 'Aa Cream').click(); await sleep(300);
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
    await until(() => byText('.settings button', 'Delete the picture'), 3000); await tab('Reading');
    if ((await until(() => field('Text style'))).querySelector('[aria-pressed=true]').textContent !== 'Aa As in the book') throw new Error('the style stays');`);
  assert.equal((await run(`return look()`)).zoom, '1');
});

test('the ruler, the book that moves by itself and electronic ink', { timeout: 100000 }, async (t) => {
  const app = await open(tempDir(t));
  const shot = (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, name));
  const KEYS = `const key = (code) => document.dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'Escape' ? code : code.at(-1).toLowerCase(), bubbles: true }));
    const habits = (more) => localStorage.setItem('reader-habits', JSON.stringify({ ...JSON.parse(localStorage.getItem('reader-habits') ?? '{}'), ...more }));
    const place = () => view().lastLocation.cfi;`;
  const run = (js) => app.run(TOOLS + KEYS + js);
  await app.add(path.join(samples, BOOKS[0]), path.join(samples, BOOKS[3]));
  const titles = await run(`habits({ pace: 5 }); return (await core('books')).map(({ title, format }) => [format, title])`);
  const { epub, pdf } = Object.fromEntries(titles);

  // the ruler goes to the pointer, and the pointer is over the iframe of the chapter
  await app.read(epub);
  const off = await run(`await view().goTo(3); await sleep(300); key('KeyR'); const ruler = await until(() => $('.ruler'));
    const { doc } = view().renderer.getContents()[0]; const frame = doc.defaultView.frameElement;
    doc.dispatchEvent(new doc.defaultView.PointerEvent('pointermove', { view: doc.defaultView, clientX: 50, clientY: 200, bubbles: true })); await sleep(50);
    const style = getComputedStyle(ruler, '::before'); const middle = ruler.getBoundingClientRect().top + parseFloat(style.top) + parseFloat(style.height) / 2;
    return middle - (frame.getBoundingClientRect().top + 200);`);
  assert.ok(Math.abs(off) < 2, `the ruler is ${off} px away`);
  await run(`await sleep(300)`);
  await shot('ruler.png');

  // pages are turned after the time, Escape stops it
  await run(`key('KeyR'); const before = place(); key('KeyA'); await until(() => $('.auto-bar')); await until(() => place() !== before, 9000);
    key('Escape'); await until(() => !$('.auto-bar')); if (!$('.reader')) throw new Error('Escape closed the book');`);
  // a long text goes smoothly
  const moved = await run(`await click('[aria-label="Text and page settings"]');
    (await until(() => byText('button', 'Scroll'))).click(); await until(() => view().renderer.scrolled); await sleep(500);
    $('.reader-stage').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await sleep(100);
    const { renderer } = view(); const from = renderer.start; key('KeyA'); await sleep(1000); const middle = renderer.start; await sleep(1000); const to = renderer.start;
    key('KeyA'); await sleep(100); const end = renderer.start; await sleep(400); return { size: renderer.size, steps: [middle - from, to - middle], still: renderer.start === end };`);
  for (const step of moved.steps) assert.ok(step > moved.size * 0.1 && step < moved.size * 0.35, JSON.stringify(moved));
  assert.ok(moved.still);
  await app.toShelf();
  await app.read(pdf);
  await run(`await until(() => view()?.lastLocation); const before = place(); key('KeyA'); await until(() => place() !== before, 30000);`);
  await shot('auto-pdf.png');
  await run(`key('KeyA')`);
  await app.toShelf();

  // black on white everywhere, also when the theme is dark
  await run(`await click('a[href="/settings"]'); await until(() => $('.settings .theme-card')); byText('.settings .segmented button', 'Dark').click(); await sleep(50); byText('.theme-card', 'Coral').click(); await until(() => look().mode === 'dark'); await sleep(50);
    byText('.settings label', 'Electronic ink: black and white, bigger buttons, nothing moves').click(); await until(() => document.documentElement.hasAttribute('data-eink')); await sleep(300);`);
  await shot('eink-settings.png');
  const ink = await run(`const style = getComputedStyle(document.body); return { mode: look().mode, color: style.color, small: $$('.settings .btn').filter((one) => one.offsetHeight < 44).length };`);
  assert.deepEqual(ink, { mode: 'light', color: 'rgb(0, 0, 0)', small: 0 });
  await run(`await click('a[href="/library"]')`);
  await app.toShelf();
  await run(`await sleep(300)`);
  await shot('eink-shelf.png');
  await app.read(epub);
  const page = await run(`await until(() => view()?.lastLocation); const { doc } = view().renderer.getContents()[0]; await sleep(300);
    return [getComputedStyle($('.reader')).getPropertyValue('--paper'), getComputedStyle(doc.querySelector('p')).color];`);
  assert.deepEqual(page, ['#ffffff', 'rgb(0, 0, 0)']);
  await shot('eink-book.png');
});

test('the logo, the name and the buttons of “About” stand in the middle', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  const far = await app.run(`await click('a[href="/settings"]'); await until(() => $('.settings .theme-card')); byText('.tabs button', 'About').click(); await until(() => $('.about img')); await sleep(400);
    const middle = (one) => { const box = one.getBoundingClientRect(); return box.x + box.width / 2; };
    return ['img', 'h2', '.settings-row'].map((name) => Math.abs(middle($('.about ' + name)) - middle($('.about'))));`);
  assert.ok(far.every((px) => px < 1.5), String(far));
});
