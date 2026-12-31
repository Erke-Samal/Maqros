// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/translate.mjs, a chapter in another language with a DeepL on this computer
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { BAR, open, samples, tempDir } from './page.mjs';

// translates "text" to "RU: text"
async function serve(t) {
  const state = { asked: [], keys: new Set(), broken: false };
  const server = http.createServer(async (request, answer) => {
    let body = '';
    for await (const part of request) body += part;
    state.keys.add(request.headers.authorization);
    if (!request.headers.authorization?.endsWith(' good:fx')) return answer.writeHead(403).end();
    if (request.url === '/v2/usage') return answer.end(JSON.stringify({ character_count: 1500, character_limit: 500000 }));
    if (state.broken) return answer.writeHead(456).end();
    const question = JSON.parse(body);
    state.asked.push(question);
    answer.end(JSON.stringify({ translations: question.text.map((text) => ({ text: `${question.target_lang}: ${text}`, detected_source_language: 'EN' })) }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return Object.assign(state, { env: { MAQROS_TEST_DEEPL: `http://127.0.0.1:${server.address().port}` } });
}

const TOOLS = BAR;

test('a chapter is translated in its place', { timeout: 100000 }, async (t) => {
  const deepl = await serve(t);
  const app = await open(tempDir(t), { env: deepl.env });
  const run = (js) => app.run(TOOLS + js);
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    await run('await sleep(300)');
    await app.screenshot(path.join(process.env.SHOTS, name));
  };
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  const [title] = await app.run('return titles()');

  // without a key nothing goes out
  await app.read(title);
  await run(`await openBar(); await language('ja'); await until(() => $('.translation-note .btn-primary')); await language('kk'); await until(() => $('.translation-note a'));`);
  await shot('translation-no-key.png');
  assert.equal(deepl.keys.size, 0);

  // a wrong key is not kept, a good one never comes back to the page
  await run(`$('.translation-note a').click(); const field = await until(() => $('input[name="deepl"]')); field.scrollIntoView();
    type(field, 'bad:fx'); await sleep(50); byText('.settings button', 'Save').click(); await until(() => byText('.settings .error', 'DeepL does not know this key'));`);
  assert.equal(await run(`return core('has_translator')`), false);
  await run(`type($('input[name="deepl"]'), 'good:fx'); await sleep(50); byText('.settings button', 'Save').click(); await until(() => byText('.settings span', 'The key is saved'));`);
  assert.match(await run(`return $('.settings [role="status"]').textContent`), /1.?500 of 500.?000/);
  await shot('translation-key.png');
  assert.equal(await run(`return document.documentElement.outerHTML.includes('good:fx')`), false);

  // only a part of the chapter is translated, and the place in the book stays
  await run(`await click('a[href="/"], a[href="/library"]'); await until(() => $('.shelf-grid'));`);
  await app.read(title);
  const first = await run(`await view().goTo(4); await sleep(500); const { fraction } = view().lastLocation; const words = pageDoc().body.textContent;
    await openBar(); await language('ru'); await until(() => shown()[0]?.startsWith('RU: ')); await sleep(300);
    return { now: shown(), words, moved: view().lastLocation.fraction - fraction, height: pageDoc().querySelector('[data-original]').getBoundingClientRect().height };`);
  await shot('translation.png');
  assert.ok(first.now.every((text) => text.startsWith('RU: ')));
  assert.equal(first.moved, 0);
  assert.equal(first.height, 0, 'the words of the book are not seen');
  const sent = deepl.asked.flatMap((one) => one.text);
  assert.equal(new Set(sent).size, sent.length);
  const total = first.words.length;
  assert.ok(sent.join('').length < total, `${sent.join('').length} of ${total}`);
  assert.equal(deepl.asked[0].source_lang, 'EN');

  // the next page is translated too, and a turn is not taken back
  await run(`const { cfi } = view().lastLocation; await view().next(); await until(() => view().lastLocation.cfi !== cfi && shown().length && shown().every((text) => text.startsWith('RU: ')));`);
  const places = await run(`const list = []; for (let i = 0; i < 3; i++) { await view().next(); await sleep(900); list.push(view().lastLocation.fraction); } return list;`);
  assert.ok(places[0] < places[1] && places[1] < places[2], places.join());

  // a selection of the translation knows its place in the book
  const selected = await run(`const paragraph = translated().find((one) => view().lastLocation.range.intersectsNode(one)); const range = pageDoc().createRange(); range.selectNodeContents(paragraph);
    const cfi = view().getCFI(view().lastLocation.section.current, range); return { cfi, back: view().resolveCFI(cfi).anchor(pageDoc()).toString().trim(), text: paragraph.textContent };`);
  assert.ok(selected.back.length > 0 && !selected.back.includes('RU: '), JSON.stringify(selected));

  // the words of the book for a moment, and after closing nothing is left of the translation
  await run(`byText('.translation-bar button', 'Original').click(); await until(() => !translated().length); byText('.translation-bar button', 'Original').click(); await until(() => shown()[0]?.startsWith('RU: '));`);
  await run(`await click('[aria-label="Close translation"]'); await until(() => !bar()); await view().goTo(4); await sleep(500);`);
  assert.equal(await run(`return pageDoc().body.textContent`), first.words);

  // what was translated once is not asked again
  await run(`await openBar(); await until(() => shown()[0]?.startsWith('RU: ')); await sleep(700);`);
  const all = deepl.asked.flatMap((one) => one.text);
  assert.equal(new Set(all).size, all.length);

  // an error says why, and one press tries again
  deepl.broken = true;
  await run(`await language('de'); await until(() => $('.translation-note')?.textContent.startsWith('all letters of your DeepL plan are used'));`);
  deepl.broken = false;
  await run(`byText('.translation-note button', 'Try again').click(); await until(() => shown()[0]?.startsWith('DE: ') && !$('.translation-note'));`);
  await run(`await language('en'); await until(() => bar().textContent.includes('The book is already in this language'));`);

  // one word uses the same key
  assert.deepEqual(await run(`return core('translate', { texts: ['rabbit'], from: 'en', to: 'ru' })`), [{ text: 'RU: rabbit', lang: 'en' }]);
  await app.toShelf();
  await run(`await click('a[href="/settings"]'); await tab('Languages and voices'); (await until(() => byText('.settings button', 'Remove the key'))).click(); await until(() => $('input[name="deepl"]'));`);
  assert.equal(await run(`return core('has_translator')`), false);
  assert.deepEqual([...deepl.keys], ['DeepL-Auth-Key bad:fx', 'DeepL-Auth-Key good:fx']);
});
