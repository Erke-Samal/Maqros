// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/writing.mjs, after `npm run build:app` and `cargo build -p maqros --features tauri/custom-protocol`
// the reader writes a text, it is saved by itself and becomes a book that opens
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { open, tempDir } from './page.mjs';

const shot = (app, name) => process.env.SHOTS && sleep(500).then(() => app.screenshot(path.join(process.env.SHOTS, `${name}.png`)));
// the keyboard of the page: letters and Enter come to the sheet like from a person
const WRITE = `
  const go = (to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')); };
  const sheet = () => $('.sheet-text');
  const write = async (...lines) => { sheet().focus(); for (const [i, line] of lines.entries()) { if (i) press('Enter'); if (line) document.execCommand('insertText', false, line); await sleep(40); } };
  const press = (key, more) => sheet().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
  const end = async () => { sheet().focus(); getSelection().selectAllChildren(sheet()); getSelection().collapseToEnd(); await sleep(60); };
  const tool = (name) => click('.write-tools [aria-label="' + name + '"]');
  const chip = (name) => [...document.querySelectorAll('.write-panel .chip')].find((one) => one.textContent === name).click();
  const asked = () => until(() => $$('.write-ask').length === 1 && $('dialog[open] .write-ask')); // the last window has faded away
  const saved = () => until(() => $('.write-status').textContent.includes('Saved'));
`;

test('a scientific text with a formula, a note and a list becomes a book', { timeout: 120000 }, async (t) => {
  const app = await open(tempDir(t));
  const run = (code, ...args) => app.run(WRITE + code, ...args);
  await run(`go('/write'); await until(() => $$('.draft-kinds a').length === 5);`);
  await shot(app, 'write-empty');
  await run(`$$('.draft-kinds a')[2].click(); await until(() => $('.sheet-text h1')); type($('.sheet-title'), 'Light & <matter>'); type($('.sheet-author'), 'A. Reader');`);
  assert.equal(await run(`return $$('.sheet-text h1').length`), 4);
  await run(`await end(); await write('First line of the end', 'second line');
    await tool('Bold'); await write('strong'); await tool('Bold');
    await tool('Put into the text'); chip('Footnote'); await asked(); type($('.write-ask textarea'), 'a note & more'); await click('.write-ask [type=submit]'); await until(() => $('.sheet-text sup'));
    await tool('Put into the text'); chip('Formula'); await asked(); await until(() => $('.write-ask [type=submit]') && !$('.write-ask [type=submit]').disabled); type($('.write-ask textarea'), '\\\\frac{a}{'); await click('.write-ask [type=submit]'); await until(() => $('.write-ask .error'));
    type($('.write-ask textarea'), '\\\\frac{a}{b} < \\\\sqrt{c}');`);
  await shot(app, 'write-formula');
  await run(`await click('.write-ask [type=submit]'); await until(() => $('.sheet-text math mfrac'));
    await write('- '); await write('one', 'two', '', 'after the list'); await until(() => $$('.sheet-text ul li').length === 2); await saved();`);
  await shot(app, 'write-sheet');
  const [draft] = await run(`return core('drafts')`);
  assert.deepEqual([draft.kind, draft.title, draft.author], ['science', 'Light & <matter>', 'A. Reader']);

  // it is there after a restart, a step back works
  await run(`window.old = true; setTimeout(() => location.reload(), 50);`);
  await sleep(400);
  await run(`await until(() => !window.old && $('.sheet-text math mfrac')); if ($('.sheet-title').value !== 'Light & <matter>') throw new Error('the title is lost');
    await end(); await write(' gone'); press('z', { ctrlKey: true }); await until(() => !sheet().textContent.includes('gone'));`);

  await run(`await click('.write-head [aria-label="More"]'); await sleep(300);`);
  await shot(app, 'write-more');
  await run(`$$('.write-head .book-menu button').find((one) => one.textContent.startsWith('Make a book')).click(); await until(() => location.pathname.startsWith('/read/') && view()?.renderer?.getContents?.()[0]?.doc?.querySelector('math'), 20000);`);
  await shot(app, 'write-book');
  const book = await run(`const { doc } = view().renderer.getContents()[0]; return { heads: [...doc.querySelectorAll('h1')].map((one) => one.textContent.replaceAll('\\u00ad', '')), note: doc.querySelector('aside').textContent, list: doc.querySelectorAll('li').length, toc: view().book.toc.map((one) => one.label.trim()), title: view().book.metadata.title }`);
  assert.deepEqual(book.heads, ['Light & <matter>', 'Abstract', '1\u2002Introduction', '2\u2002Conclusion', 'Sources']);
  assert.match(book.note, /a note & more/);
  assert.equal(book.list, 2);
  assert.equal(book.toc.length, 4);

  // the same text again is the same book, a changed one takes its place
  const again = `go('/write/${draft.id}'); await until(() => $('.sheet-text math')); `;
  const make = `await click('.write-head [aria-label="More"]'); $$('.write-head .book-menu button').find((one) => one.textContent.startsWith('Make a book')).click(); await until(() => $('dialog .btn-primary')); await click('dialog .btn-primary'); await until(() => location.pathname.startsWith('/read/'), 20000); return (await core('books')).map(({ id }) => id);`;
  const first = await run(again + make);
  assert.equal(first.length, 1);
  const second = await run(`${again} await end(); await write(' changed'); await saved(); ${make}`);
  assert.equal(second.length, 1);
  assert.notEqual(second[0], first[0]);

  await run(`go('/write'); await until(() => $$('.draft-card').length === 1);`);
  await shot(app, 'write-list');
  await run(`await click('.draft-card > button'); await until(() => !$('.draft-card')); await click('.toast button'); await until(() => $('.draft-card'));`);
});

test('a narrow window: every button is on the screen', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  const run = (code, ...args) => app.run(WRITE + code, ...args);
  await app.resize(392, 788);
  await run(`go('/write/' + crypto.randomUUID() + '?new=story'); await until(() => $('.sheet-text h1')); type($('.sheet-title'), 'The long way home over the hills'); await end(); await write('It was late. '.repeat(12), 'A second paragraph begins with an indent. '.repeat(5)); await tool('How it looks'); await until(() => $('.write-panel'));`);
  await shot(app, 'write-phone-look');
  const out = await run(`return [...document.querySelectorAll('.write-tools button, .write-head button, .write-head a')].filter((one) => one.offsetWidth && (one.getBoundingClientRect().left < 0 || one.getBoundingClientRect().right > innerWidth)).map((one) => one.outerHTML.slice(0, 80))`);
  assert.deepEqual(out, []);
  await run(`await tool('Put into the text');`);
  await shot(app, 'write-phone-put');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await until(() => !$('.write-panel'));`);
  await shot(app, 'write-phone');
});
