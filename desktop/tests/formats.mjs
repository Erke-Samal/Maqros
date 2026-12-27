// SPDX-License-Identifier: AGPL-3.0-or-later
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
      await app.read(`${ending} comic`);
      const pages = await app.run(`await sleep(300); return view().book.sections.map((one) => one.id);`);
      assert.deepEqual(pages, ['01.png', '02.PNG', '10.png']);
      await app.run(`const range = $('.reader input[type=range]'); await click('[aria-label="Next page"]'); await until(() => Number(range.value) > 0);`);
      await shot(app, ending);
      await app.toShelf();
    });
  }
});
