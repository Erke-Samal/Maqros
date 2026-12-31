// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/languages.mjs, translation on this device, the files come from a site on this computer.
// LANGUAGES=<folder with enru and ruen, in each model.bin, lex.bin and vocab.spm> also translates with the real models
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { BAR, open, samples, tempDir } from './page.mjs';

const FILES = ['model.bin', 'lex.bin', 'vocab.spm']; // in the order of the requests

const TOOLS = `
  const row = (id) => $('[data-language="' + id + '"]'); // a downloaded one
  const named = (place, name) => $$(place + ' button').find((one) => one.textContent.startsWith(name) && !one.disabled);
  const press = async (place, name) => (await until(() => named(place, name), 30000)).click();
  const pick = (select, value) => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
  const settings = async () => { await click('a[href="/settings"]'); await tab('Languages and voices'); await until(() => $('.language-pair')); };
  const pair = async (from, to) => { pick($('.language-pair [aria-label="From which language"]'), from); pick($('.language-pair [aria-label="Translation language"]'), to); await sleep(50); };
  const mistake = () => $('.missing-language [role=alert]')?.textContent;
  const isRussian = (text) => (text?.match(/[а-яё]/gi)?.length ?? 0) > 3;
  ${BAR}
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
  assert.match(await it.run(`await settings(); await pair('en', 'ru'); await press('.missing-language', 'Download'); return until(mistake);`), /came with mistakes/);
  assert.equal(it.asked.length, 1);
  how = 'missing';
  await it.run(`await press('.missing-language', 'Download'); await until(() => /does not have this file/.test(mistake()));`);
  how = 'slow';
  await it.run(`await press('.missing-language', 'Download'); await until(() => $('.missing-language progress')?.value > 0); // the site is silent after the first letter
   
    if (named('.missing-language', 'Download')) throw new Error('two at once');
    await press('.missing-language', 'Cancel'); await until(() => named('.missing-language', 'Download')); if (mistake()) throw new Error('an error stays');`);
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
  await it.run(`await settings(); for (const [from, to] of [['en', 'ru'], ['ru', 'en']]) { await pair(from, to); await press('.missing-language', 'Download'); await until(() => row(from + '-' + to), 30000); }
    row('en-ru').closest('section').scrollIntoView(); if ($('select[name=translator]')) throw new Error('there is nothing to choose');`);
  await shot('languages.png');
  assert.equal(it.asked.length, 6);

  await it.run(`await click('a[href="/library"]'); await until(() => $('.library'));`);
  await it.app.read(title);
  const first = await it.run(`await view().goTo(4); await openBar(); const from = performance.now(); await language('ru');
    await until(() => shown().length && shown().every(isRussian), 30000); return { whole: performance.now() - from, now: shown() };`);
  t.diagnostic(`${Math.round(first.whole)} ms to the page of ${first.now.join('').length} letters: ${first.now[0]}`);
  await shot('languages-chapter.png');

  // quick turning and another language do not lose a page
  await it.run(`for (let i = 0; i < 4; i++) { await view().next(); await sleep(450); } await until(() => shown().length && shown().every(isRussian), 40000);
    await language('en'); await until(() => bar().textContent.includes('The book is already in this language')); if (shown().length) throw new Error('the translation stays');
    await language('ru'); await until(() => shown().length && shown().every(isRussian), 40000);`);

  // one word
  await it.run(`localStorage.setItem('translate-to', 'ru'); await click('[aria-label="Close translation"]'); await until(() => !bar()); await sleep(600);`);
  const word = await it.app.select();
  const meaning = await it.run(`byText('.selection-menu button', 'Translate').click();
    return (await until(() => $('.lookup-text p:not(.muted)'), 20000)).textContent;`);
  t.diagnostic(`${word} = ${meaning}`);
  assert.match(meaning, /[а-яё]/i);
  assert.equal(it.asked.length, 6, 'the text went nowhere');

  await it.run(`await click('.lookup [aria-label="Close translation"]');`);
  await it.app.toShelf();
  await it.run(`await settings(); await press('[data-language="en-ru"]', 'Delete'); await click('dialog .btn-danger, [role=alertdialog] .btn-danger, [role=dialog] .btn-danger');
    await until(() => !row('en-ru'));`);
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
  await run(`await view().goTo(4); await openBar(); await language('ru'); await until(() => $('.translation-note')?.textContent.startsWith('the translation on this device did not work'), 20000);`);
  assert.deepEqual(sent, []);
  await app.toShelf();
  await run(`await settings(); const who = await until(() => $('select[name=translator]')); who.value = 'deepl'; who.dispatchEvent(new Event('change', { bubbles: true }));
    await click('a[href="/library"]'); await until(() => $('.library'));`);
  await app.read(title);
  await run(`if (!bar()) await openBar(); await until(() => shown()[0]?.startsWith('RU: '));`);
  assert.ok(sent.length > 0);
});
