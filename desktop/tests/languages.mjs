// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test desktop/tests/languages.mjs, translation on this device, the files come from a site on this computer.
// LANGUAGES=<folder with enru and ruen, in each model.bin, lex.bin and vocab.spm> also translates with the real models
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const FILES = ['model.bin', 'lex.bin', 'vocab.spm']; // in the order of the requests

const TOOLS = `
  const row = (id) => $('[data-language="' + id + '"]');
  const button = (id, name) => [...(row(id)?.querySelectorAll('button') ?? [])].find((one) => one.textContent === name && !one.disabled);
  const press = async (id, name) => (await until(() => button(id, name), 30000)).click();
  const settings = async () => { await click('a[href="/settings"]'); await until(() => row('en-ru')); };
  const mistake = () => $('.downloads:not(.own-voices) [role=alert]')?.textContent;
  const pane = () => $('.translation');
  const now = () => $$('.translation .now').map((one) => one.textContent);
  const isRussian = (text) => (text?.match(/[а-яё]/gi)?.length ?? 0) > 3;
  const allRussian = () => now().length > 0 && now().every(isRussian);
  const openPane = async () => { await click('[aria-label="Text and page settings"]'); (await until(() => byText('.popover button', 'Translation of the chapter'))).click(); await until(pane); };
  const language = async (code) => { const select = await until(() => $('.translation select')); select.value = code; select.dispatchEvent(new Event('change', { bubbles: true })); };
`;

async function start(t, serve) {
  const dir = tempDir(t);
  const asked = [];
  const server = http.createServer((request, answer) => {
    asked.push(request.url);
    serve(answer, asked.length - 1);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const site = `http://127.0.0.1:${server.address().port}`;
  const app = await open(dir, { env: { MAQROS_TEST_LANGUAGES: `${site}/`, MAQROS_TEST_DEEPL: site } });
  return { app, dir, asked, run: (js) => app.run(TOOLS + js) };
}

test('a wrong file is not taken, a missing one is told, a download can be cancelled', { timeout: 60000 }, async (t) => {
  let how = 'wrong';
  const it = await start(t, (answer) => {
    if (how === 'slow') answer.write('a');
    else answer.writeHead(how === 'missing' ? 404 : 200).end('this is not a model');
  });
  assert.match(await it.run(`await settings(); await press('en-ru', 'Download'); return until(mistake);`), /came with mistakes/);
  assert.equal(it.asked.length, 1);
  how = 'missing';
  await it.run(`await press('en-ru', 'Download'); await until(() => /does not have this file/.test(mistake()));`);
  how = 'slow';
  await it.run(`await press('en-ru', 'Download'); await until(() => row('en-ru').querySelector('progress'));
    if (button('ru-en', 'Download')) throw new Error('two at once');
    await press('en-ru', 'Cancel'); await until(() => button('en-ru', 'Download')); if (mistake()) throw new Error('an error stays');`);
  assert.equal(await it.run(`return (await core('languages')).some((one) => one.has)`), false);
});

test('real models translate a chapter and a word', { skip: !process.env.LANGUAGES && 'no LANGUAGES', timeout: 110000 }, async (t) => {
  const it = await start(t, (answer, count) => {
    const file = path.join(process.env.LANGUAGES, count < 3 ? 'enru' : 'ruen', FILES[count % 3]);
    fs.createReadStream(file).pipe(answer);
  });
  const shot = async (name) => process.env.SHOTS && it.app.screenshot(path.join(process.env.SHOTS, name));
  await it.app.add(path.join(samples, 'alice-in-wonderland.epub'));
  const [title] = await it.app.run('return titles()');
  await it.run(`await settings(); for (const id of ['en-ru', 'ru-en']) { await press(id, 'Download'); await until(() => button(id, 'Delete'), 30000); }
    row('en-ru').closest('section').scrollIntoView(); if ($('select[name=translator]')) throw new Error('there is nothing to choose');`);
  await shot('languages.png');
  assert.equal(it.asked.length, 6);

  await it.run(`await click('a[href="/library"]'); await until(() => $('.library'));`);
  await it.app.read(title);
  const first = await it.run(`await view().goTo(4); await openPane(); await language('ru'); const from = performance.now();
    await until(() => isRussian(now()[0]), 30000); const began = performance.now() - from; await until(allRussian, 30000);
    return { began, whole: performance.now() - from, now: now() };`);
  t.diagnostic(`${Math.round(first.began)} ms to the first paragraph, ${Math.round(first.whole)} ms to the page of ${first.now.join('').length} letters: ${first.now[0]}`);
  await shot('languages-chapter.png');

  // quick turning and another language do not lose a page
  await it.run(`for (let i = 0; i < 4; i++) { await view().next(); await sleep(450); } await until(allRussian, 40000);
    await language('en'); await until(() => byText('.translation-note', 'The book is already in this language'));
    await language('ru'); await until(allRussian, 40000);`);

  // one word
  await it.run(`localStorage.setItem('translate-to', 'ru'); await click('[aria-label="Close translation"]'); await until(() => !pane());
    for (let last, calm = 0; calm < 5; await sleep(100)) { const at = view().lastLocation; calm = at === last ? calm + 1 : 0; last = at; }`); // the book gets wide again, that closes the menu of a selection
  const word = await it.app.select();
  const meaning = await it.run(`byText('.selection-menu button', 'Translate').click();
    return (await until(() => $('.lookup-text p:not(.muted)'), 20000)).textContent;`);
  t.diagnostic(`${word} = ${meaning}`);
  assert.match(meaning, /[а-яё]/i);
  assert.equal(it.asked.length, 6, 'the text went nowhere');

  await it.run(`await click('.lookup [aria-label="Close translation"]');`);
  await it.app.toShelf();
  await it.run(`await settings(); await press('en-ru', 'Delete'); await click('dialog .btn-danger, [role=alertdialog] .btn-danger, [role=dialog] .btn-danger');
    await until(() => button('en-ru', 'Download'));`);
  assert.deepEqual(fs.readdirSync(path.join(it.dir, 'languages')), ['ru-en']);
});

test('with a key the reader chooses who translates', { timeout: 60000 }, async (t) => {
  const sent = [];
  const server = http.createServer(async (request, answer) => {
    let body = '';
    for await (const part of request) body += part;
    if (request.url === '/v2/usage') return answer.end(JSON.stringify({ character_count: 0, character_limit: 500000 }));
    const { text } = JSON.parse(body);
    sent.push(...text);
    answer.end(JSON.stringify({ translations: text.map((one) => ({ text: `RU: ${one}`, detected_source_language: 'EN' })) }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const dir = tempDir(t);
  const broken = path.join(dir, 'languages', 'en-ru'); // a damaged model
  fs.mkdirSync(broken, { recursive: true });
  for (const name of ['model', 'words', 'letters']) fs.writeFileSync(path.join(broken, name), 'x');
  const app = await open(dir, { env: { MAQROS_TEST_DEEPL: `http://127.0.0.1:${server.address().port}` } });
  const run = (js) => app.run(TOOLS + js);
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  const [title] = await app.run('return titles()');
  await run(`await settings(); await core('set_translator_key', { key: 'good:fx' }); await click('a[href="/library"]'); await until(() => $('.library'));
    await settings(); await until(() => $('select[name=translator]')); await click('a[href="/library"]'); await until(() => $('.library'));`);

  // the device comes first, and its mistake doesn't send the text to somebody else
  await app.read(title);
  await run(`await view().goTo(4); await openPane(); await language('ru'); await until(() => $('.translation-note')?.textContent.startsWith('the translation on this device did not work'), 20000);`);
  assert.deepEqual(sent, []);
  await app.toShelf();
  await run(`await settings(); const who = await until(() => $('select[name=translator]')); who.value = 'deepl'; who.dispatchEvent(new Event('change', { bubbles: true }));
    await click('a[href="/library"]'); await until(() => $('.library'));`);
  await app.read(title);
  await run(`if (!pane()) await openPane(); await until(() => now()[0]?.startsWith('RU: '));`);
  assert.ok(sent.length > 0);
});
