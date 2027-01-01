// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// documents and comics that are not zip. the small files in the folder "files" are made for this test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { open, tempDir } from './page.mjs';

const file = (name) => path.join(import.meta.dirname, 'files', name);
const shot = (app, name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, `${name}.png`));

test('docx, odt and rtf', { timeout: 90000 }, async (t) => {
  for (const format of ['docx', 'odt', 'rtf']) {
    await t.test(format, async (step) => {
      const app = await open(tempDir(step));
      await app.add(file(`paper.${format}`));
      const book = await app.run(`return (await core('books'))[0]`);
      assert.deepEqual([book.format, book.title, book.author], [format, 'The paper boat', 'Aliya Nur']);
      await app.read('The paper boat');
      const { html, toc } = await app.run(`await sleep(500); const parts = view().book.sections; let html = '';
        for (const part of parts) html += (await part.createDocument()).body.innerHTML;
        return { html: html.replaceAll('\\u00ad', ''), toc: view().book.toc.map((one) => [one.label, ...(one.subitems ?? []).map((sub) => sub.label)]) };`);
      const labels = toc.flat();
      assert.ok(labels.includes('First chapter') && labels.includes('Second chapter'), `${labels}`);
      assert.match(html, /<(b|strong)[^>]*>bold<\//);
      assert.match(html, /<(i|em)[^>]*>oblique<\//);
      assert.match(html, /<img[^>]+src="(data|blob):/);
      assert.match(html, /<table[\s\S]*<td[^>]*>[\s\S]*?1/);
      assert.match(html, /<sup[\s\S]*?The note is here/);
      assert.match(html, /Кітап оқу/);
      if (format !== 'rtf') assert.match(html, /<mfrac/);
      await shot(app, format);
    });
  }
});

test('cbr, cb7 and cbt', { timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  const app = await open(dir);
  for (const ending of ['cbr', 'cb7', 'cbt']) {
    await t.test(ending, async () => {
      const copy = path.join(dir, `${ending} comic.${ending}`);
      fs.copyFileSync(file(`comic.${ending}`), copy);
      await app.add(copy);
      await app.read(`C${ending.slice(1)} comic`);
      const pages = await app.run(`await sleep(300); return view().book.sections.map((one) => one.id);`);
      assert.deepEqual(pages, ['01.png', '02.PNG', '10.png']);
      await app.run(`const range = $('.reader input[type=range]'); await click('[aria-label="Next page"]'); await until(() => Number(range.value) > 0);`);
      await shot(app, ending);
      await app.toShelf();
    });
  }
});

test('chm and pdb', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await t.test('chm', async () => {
    await app.add(file('book.chm'));
    await app.read('Бумажная лодка');
    const book = await app.run(`await sleep(500); const { sections, toc } = view().book;
      const one = await sections[1].createDocument();
      return { linear: sections.map((part) => part.linear), first: (await sections[0].createDocument()).body.textContent.trim().slice(0, 14),
        toc: toc.map((item) => [item.label, ...(item.subitems ?? []).map((sub) => sub.label)]),
        picture: one.querySelector('img')?.getAttribute('src').slice(0, 15), scripts: one.querySelectorAll('script').length };`);
    assert.deepEqual(book, {
      linear: ['yes', 'yes', 'yes', 'no'], first: 'Бумажная лодка',
      toc: [['Бумажная лодка'], ['Главы', 'Первая глава', 'Вторая глава', 'Примечание']],
      picture: 'data:image/png;', scripts: 0,
    });
    await shot(app, 'chm-start');
    // a link in the text, then a title in the contents, then a page that is not in the contents
    const at = `const shown = () => view().renderer.getContents()[0];
      const press = (words) => [...shown().doc.querySelectorAll('a')].find((a) => a.textContent.replaceAll('\u00ad', '') === words).click();`;
    assert.equal(await app.run(`${at} press('Первая глава'); return (await until(() => shown()?.index === 1 && shown().doc?.querySelector('img')?.naturalWidth));`), 80);
    await shot(app, 'chm');
    await app.run(`${at} await view().goTo(view().book.toc[1].subitems[2].href); await until(() => shown().index === 2 && view().lastLocation?.tocItem?.label === 'Примечание');
      press('приложение'); await until(() => shown().index === 3);`);
    await app.toShelf();
  });
  await t.test('pdb', async () => {
    await app.add(file('boat.pdb'));
    await app.read('The paper boat');
    const labels = await app.run(`await sleep(300); return view().book.toc.map((item) => item.label);`);
    assert.deepEqual(labels, ['Глава 1', 'Глава 2']);
    await shot(app, 'pdb');
  });
});

test('a kazakh book gets a font with its letters', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.run(`localStorage.setItem('reader', JSON.stringify({ font: 'serif' }));`);
  await app.add(file('kazakh.txt'));
  await app.read('Kazakh');
  await app.run(`const face = () => view().renderer.getContents()[0]?.doc;
    await until(() => face()?.querySelector('p') && face().defaultView.getComputedStyle(face().querySelector('p')).fontFamily.startsWith('MaqrosOwn'));
    await until(() => [...face().fonts].some((font) => font.status === 'loaded'));`);
  await shot(app, 'kazakh');
});
