// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test desktop/tests/translate.mjs, a chapter in two languages with a DeepL on this computer
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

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

const TOOLS = `
  const pane = () => $('.translation');
  const now = () => $$('.translation .now').map((one) => one.textContent);
  const openPane = async () => { await click('[aria-label="Text and page settings"]'); (await until(() => byText('.popover button', 'Translation of the chapter'))).click(); await until(pane); };
  const language = async (code) => { const select = await until(() => $('.translation select')); select.value = code; select.dispatchEvent(new Event('change', { bubbles: true })); };
`;

test('a chapter and its translation side by side', { timeout: 100000 }, async (t) => {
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
  await run(`await openPane(); await language('ru'); await until(() => $('.translation-note a'));`);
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

  // only a part of the chapter is translated, and the pane follows the book
  await run(`await click('a[href="/"], a[href="/library"]'); await until(() => $('.shelf-grid'));`);
  await app.read(title);
  const first = await run(`await view().goTo(4); await openPane(); await language('ru'); await until(() => now()[0]?.startsWith('RU: ')); return now();`);
  await shot('translation.png');
  assert.ok(first.every((text) => text.startsWith('RU: ')));
  const sent = deepl.asked.flatMap((one) => one.text);
  assert.equal(new Set(sent).size, sent.length);
  const total = await run(`return view().renderer.getContents()[0].doc.body.textContent.length`);
  assert.ok(sent.join('').length < total, `${sent.join('').length} of ${total}`);
  assert.equal(deepl.asked[0].source_lang, 'EN');
  const second = await run(`await view().next(); await until(() => now()[0] && now()[0] !== ${JSON.stringify(first[0])} && now()[0].startsWith('RU: '));
    const list = $('.translation-text').getBoundingClientRect(); const box = $('.translation .now').getBoundingClientRect(); return { top: box.top - list.top, now: now() };`);
  assert.ok(second.top >= 0 && second.top < 60, `${second.top}`);

  // a press on a paragraph shows it in the book
  await run(`const before = view().lastLocation.fraction; $('.translation-text p').click(); await until(() => view().lastLocation.fraction < before);`);

  // what was translated once is not asked again, also after another language
  await run(`await click('[aria-label="Close translation"]'); await until(() => !pane()); await view().goTo(4); await openPane(); await until(() => now()[0]?.startsWith('RU: ')); await sleep(700);`);
  const all = deepl.asked.flatMap((one) => one.text);
  assert.equal(new Set(all).size, all.length);

  // an error says why, and one press tries again
  deepl.broken = true;
  await run(`await language('de'); await until(() => $('.translation-note')?.textContent.startsWith('all letters of your DeepL plan are used'));`);
  deepl.broken = false;
  await run(`byText('.translation-note button', 'Try again').click(); await until(() => now()[0]?.startsWith('DE: ') && !$('.translation-note'));`);
  await run(`await language('en'); await until(() => byText('.translation-note', 'The book is already in this language'));`);

  // one word uses the same key
  assert.deepEqual(await run(`return core('translate', { texts: ['rabbit'], from: 'en', to: 'ru' })`), [{ text: 'RU: rabbit', lang: 'en' }]);
  await app.toShelf();
  await run(`await click('a[href="/settings"]'); (await until(() => byText('.settings button', 'Remove the key'))).click(); await until(() => $('input[name="deepl"]'));`);
  assert.equal(await run(`return core('has_translator')`), false);
  assert.deepEqual([...deepl.keys], ['DeepL-Auth-Key bad:fx', 'DeepL-Auth-Key good:fx']);
});
