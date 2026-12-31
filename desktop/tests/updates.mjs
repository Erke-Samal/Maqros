// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a new version, from a site on this computer. the "AppImage" that is replaced is a copy of a small program
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { open, tempDir } from './page.mjs';

const PLATFORM = `linux-${{ x64: 'x86_64', arm64: 'aarch64' }[process.arch]}`;
const NEW = fs.readFileSync('/bin/true');

async function serve(t, news) {
  const asked = [];
  const server = http.createServer((request, answer) => {
    asked.push(request.url);
    if (request.url === '/latest.json' && news.version) answer.end(JSON.stringify(news));
    else if (request.url === '/new.AppImage') answer.writeHead(200, { 'Content-Length': NEW.length }).end(NEW);
    else answer.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const site = `http://127.0.0.1:${server.address().port}`;
  return { asked, site, env: { MAQROS_UPDATES: `${site}/latest.json` } };
}

function sign(dir, version) {
  const [key, file] = [path.join(dir, 'test.key'), path.join(dir, 'new.AppImage')];
  const signer = (...args) => execFileSync('cargo', ['tauri', 'signer', ...args], { stdio: 'pipe' });
  if (!fs.existsSync(key)) signer('generate', '--ci', '-p', 'test', '-w', key);
  fs.writeFileSync(file, NEW);
  signer('sign', '-f', key, '-p', 'test', '--app-version', version, file);
  return { signature: fs.readFileSync(`${file}.sig`, 'utf8'), key: fs.readFileSync(`${key}.pub`, 'utf8') };
}

const shot = async (app, name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, name));
const about = `(await until(() => $('.side-bottom a[href^="/settings"]'))).click(); await tab('About');`;

test('a new version is shown quietly, and the check can be switched off', async (t) => {
  const news = { version: '9.0.0', changes: { en: ['Books open faster'], ru: ['Книги открываются быстрее'] } };
  const { asked, site, env } = await serve(t, news);
  news.page = `${site}/all`;
  const dir = tempDir(t);
  let app = await open(dir, { env });
  await app.run(`await until(() => $('.side-bottom .news-dot'), 15000)`); // by itself, after the start
  assert.equal(await app.run(`return $$('dialog[open], .toast.show').length`), 0);
  const text = await app.run(`${about.replace("await tab('About');", '')}
    await until(() => $('.news')); return $('.news').innerText`); // the dot leads to the right page
  assert.match(text, /9\.0\.0[\s\S]*Books open faster[\s\S]*Download/);
  await shot(app, 'update-open.png');
  await app.run(`$('.settings .switch input').click(); await until(() => !$('.settings .switch input').checked);
    await sleep(1500);`); // WebKit writes its storage a moment later
  await app.close();
  assert.deepEqual(asked, ['/latest.json']);

  app = await open(dir, { env });
  await app.run(`await until(() => $('.side-bottom .news-dot')); `); // still known
  assert.equal(asked.length, 1);
  await app.run(`await sleep(6000)`); // and not asked again
  assert.equal(asked.length, 1);
  news.version = '0.0.1';
  await app.run(`${about} (await until(() => byText('.settings button', 'Check for a new version'))).click();
    await until(() => document.body.innerText.includes('This is the newest version.') && !$('.news-dot'))`);
  news.version = '';
  await app.run(`byText('.settings button', 'Check for a new version').click(); await until(() => $('.settings [role=alert]'))`);
});

test('a build without an address never asks', async (t) => {
  const app = await open(tempDir(t));
  assert.equal(await app.run(`${about} await until(() => document.body.innerText.includes('Version 0.'));
    return $$('.settings-row button').length && $$('.settings .switch').length + (byText('.settings button', 'Check for a new version') ? 1 : 0)`), 0);
});

test('the program replaces itself only with a signed file', async (t) => {
  const dir = tempDir(t);
  const signed = sign(dir, '9.0.0');
  const news = { version: '9.0.0', platforms: {} };
  const { site, env } = await serve(t, news);
  const old = path.join(dir, 'Maqros.AppImage');
  fs.writeFileSync(old, 'the old one', { mode: 0o755 });
  const app = await open(dir, { env: { ...env, MAQROS_UPDATES_KEY: signed.key, APPIMAGE: old } });
  const update = (done) => app.run(`if (!$('.settings')) { ${about} } else await tab('About');
    (await until(() => byText('.settings button', 'Check for a new version'))).click();
    await sleep(300); (await until(() => byText('.news button', 'Update'))).click(); await until(() => ${done}, 20000);`);

  news.platforms[PLATFORM] = { url: `${site}/new.AppImage`, signature: sign(dir, '8.0.0').signature }; // an old file under a new number
  await update(`$('.settings [role=alert]')?.textContent.includes('not signed')`);
  assert.equal(fs.readFileSync(old, 'utf8'), 'the old one');

  news.platforms[PLATFORM].signature = signed.signature;
  await update(`byText('.news button', 'Restart')`);
  await shot(app, 'update-ready.png');
  assert.ok(fs.readFileSync(old).equals(NEW));
  assert.ok(fs.statSync(old).mode & 0o100);

  // a moment later, or the program is gone before it answers the test
  await app.run(`setTimeout(() => byText('.news button', 'Restart').click(), 200)`);
  const closed = async () => app.run('return 1').then(() => false, () => true);
  for (let i = 0; i < 50 && !(await closed()); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(await closed(), 'the old window is gone');
});
