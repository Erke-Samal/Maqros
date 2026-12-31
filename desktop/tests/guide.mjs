// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the first start: the setup, the lesson, and both again from the settings
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { open, tempDir } from './page.mjs';

const TOOLS = `const title = () => $('.guide:not(.ghost) h2')?.textContent;
  const press = (text) => byText('.guide:not(.ghost) button', text).click();
  const next = async (text = 'Next') => { const old = title(); press(text); await until(() => title() !== old); };
  const wide = () => $('.guide .guide-step').scrollWidth - $('.guide .guide-step').clientWidth;`;

async function start(t, phone) {
  const app = await open(tempDir(t), { firstSteps: true });
  if (phone) {
    await app.resize(400, 860);
    await app.run(`await until(() => innerWidth < 500)`);
  }
  const run = (js, ...args) => app.run(TOOLS + js, ...args);
  await run(`await until(title)`);
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    await run('await sleep(500)');
    await app.screenshot(path.join(process.env.SHOTS, `guide-${phone ? 'phone' : 'pc'}-${name}.png`));
  };
  return { ...app, run, shot };
}

for (const phone of [false, true]) {
  test(`the setup changes the program, the lesson follows it (${phone ? 'phone' : 'computer'})`, { timeout: 90000 }, async (t) => {
    const { run, shot } = await start(t, phone);
    await shot('0');
    // Escape does not close the very first step
    await run(`$('.guide').dispatchEvent(new Event('cancel', { cancelable: true })); await sleep(100); if (!title()) throw new Error('closed');`);
    await run(`press('Қазақша'); await until(() => document.documentElement.lang === 'kk'); press('English'); await until(() => document.documentElement.lang === 'en'); await next();`);
    await run(`byText('.guide .segmented button', 'Dark').click(); await until(() => document.documentElement.dataset.mode === 'dark');`);
    await shot('1');
    await run(`await next();`);
    if (phone) {
      await shot('hand');
      await run(`press('Left'); await until(() => JSON.parse(localStorage.look).hand === 'left'); await next();`);
    }
    await shot('2');
    await run(`press('Catalog'); await until(() => JSON.parse(localStorage.look).shelfLook === 'catalog'); await next();`);
    await shot('3');
    await run(`await next();`);
    await shot('4');
    // one step back and forth keeps the answers
    await run(`await next('Back'); await next(); const size = $('.guide input[type=range]'); type(size, '130'); await until(() => JSON.parse(localStorage.reader).size === 130);`);
    await run(`await next('Done');`);
    assert.equal(await run(`return localStorage.getItem('first-steps')`), 'lesson');

    await run(`await next('Show me')`);
    for (let i = 1; i <= 6; i += 1) {
      assert.ok(await run(`return Boolean($('.guide .scene')) && wide() <= 0`), `picture ${i}`);
      await shot(`lesson-${i}`);
      await run(`await next()`);
    }
    // the words about the settings stay for 5 seconds
    assert.equal(await run(`return $('.guide .btn-primary').disabled`), true);
    await run(`await sleep(3000); $('.guide').dispatchEvent(new Event('cancel', { cancelable: true })); await sleep(100); if (!$('.guide .btn-primary').disabled) throw new Error('too early');`);
    await shot('last');
    // no other button comes under the finger that waits
    const place = `return $('.guide .btn-primary').getBoundingClientRect().left`;
    const waited = await run(place);
    await run(`await until(() => !$('.guide .btn-primary').disabled)`);
    if (phone) assert.equal(await run(place), waited);
    await run(`press('To the books'); await until(() => !$('.guide'));`);
    assert.equal(await run(`return localStorage.getItem('first-steps')`), 'done');
  });
}

test('who knows the program skips both, and finds them in the settings', { timeout: 90000 }, async (t) => {
  const { run, shot } = await start(t);
  await run(`press('Skip'); await until(() => title() === 'How to use Maqros'); press('I know it already'); await until(() => title() === 'You can watch it again');`);
  assert.equal(await run(`return $('.guide .btn-primary').disabled`), true);
  await run(`await until(() => !$('.guide .btn-primary').disabled); press('To the books'); await until(() => !$('.guide')); history.pushState(null, '', '/settings?tab=about'); dispatchEvent(new PopStateEvent('popstate'));
    (await until(() => byText('.settings button', 'Watch the lesson again'))).click(); await until(() => title() === 'How to use Maqros');`);
  await shot('again');
  await run(`press('Show me'); await until(() => title() === 'Turn the pages'); press('Close'); await until(() => !$('.guide'));
    byText('.settings button', 'Set up the program again').click(); await until(() => title() === 'Welcome to Maqros');
    $('.guide').dispatchEvent(new Event('cancel', { cancelable: true })); await until(() => !$('.guide'));`);
  assert.equal(await run(`return localStorage.getItem('first-steps')`), 'done');
});
