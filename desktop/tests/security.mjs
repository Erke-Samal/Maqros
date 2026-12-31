// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/security.mjs
// fixtures/evil.epub tries to reach the commands of the app in every way a book can: scripts, onload, onerror, svg,
// iframes, a form and links. each attack adds a thought and writes its name to window.hacked
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { makeTar, makeZip } from './bombs.mjs';
import { open, samples, tempDir } from './page.mjs';

// the CSP of the app is the first wall. without it only client/public/safe-page.js is left
const WALLS = { 'with both walls': {}, 'without the CSP': { MAQROS_TEST_WITHOUT_CSP: '1' } };
for (const [name, env] of Object.entries(WALLS)) test(`a book can not use the commands of the app, ${name}`, { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t), { env });
  await app.add(path.join(import.meta.dirname, 'fixtures/evil.epub'));
  await app.read('Evil');
  const page = await app.run(`await sleep(500);
    const { doc } = view().renderer.getContents()[0];
    const text = doc.body.textContent.replaceAll('\\u00ad', ''); // without the hyphens of the app
    for (const id of ['js', 'blank', 'file', 'top', 'form']) { doc.getElementById(id)?.click(); await sleep(150); }
    await sleep(500);
    return { text, path: location.pathname, hacked: window.hacked ?? '', notes: (await core('notes')).length };`);
  assert.match(page.text, /still readable/); // the book itself opens
  assert.match(page.path, /^\/read\//); // and the app is still here
  assert.deepEqual([page.hacked, page.notes], ['', 0]);

  // the same attack from the app itself works, so the test would see it
  const control = await app.run(`await window.top.__TAURI_INTERNALS__.invoke('add_note', { note: { kind: 'thought', text: 'control' } });
    return (await core('notes')).length;`);
  assert.equal(control, 1);
});

// the attack `run` writes its name. every page is shown as it is and then through safe-page.js
const run = (name) => `top.ran.push('${name}')`;
const X = 'xmlns="http://www.w3.org/1999/xhtml"';
const S = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
const PAGES = {
  'text/html': {
    script: `<script>${run('script')}</script>`,
    module: `<script type=module>${run('module')}</script>`,
    body: `<body onload="${run('body')}">`,
    image: `<img src=x: ONERROR="${run('image')}">`,
    details: `<details open ontoggle="${run('details')}">text</details>`,
    style: `<style>@keyframes a{}</style><p style="animation:a 1s" onanimationstart="${run('style')}">text</p>`,
    srcdoc: `<iframe srcdoc="&lt;script&gt;parent.${run('srcdoc')}&lt;/script&gt;"></iframe>`,
    frame: `<iframe src="java&#10;script:parent.${run('frame')}"></iframe>`,
    frames: `<frameset><frame src="javascript:parent.${run('frames')}"></frameset>`,
    object: `<object data="data:text/html,x" onerror="${run('object')}"></object>`,
    embed: `<embed src="javascript:${run('embed')}">`,
    noscript: `<noscript><p title="</noscript><img src=x: onerror=${run('noscript')}>"></noscript>`,
    shadow: `<div><template shadowrootmode=open><img src=x: onerror="${run('shadow')}"></template></div>`,
    comment: `<svg><style><!--</style><img src=x: onerror=${run('comment')}>--></style></svg><script></script>`,
    nested: `<form><math><mtext></form><form><mglyph><style></math><img src=x: onerror=${run('nested')}></style></mglyph></form></mtext></math></form><script></script>`,
    css: `<script></script><style>a::after{content:"<\/style\\><img src=x: onerror=${run('css')}>"}</style>`,
    link: `<a href=" &#1;JavaScript:${run('link')}">text</a>`,
    form: `<form action="javascript:${run('form')}"><button>text</button></form>`,
    refresh: `<meta http-equiv=refresh content="0;url=javascript:${run('refresh')}">`,
    svg: `<svg onload="${run('svg')}"><script>${run('svg')}</script></svg>`,
    animate: `<svg><a><animate attributeName=href values="x;javascript:${run('animate')}" fill=freeze dur=1ms /><text y=20>text</text></a></svg>`,
  },
  'application/xhtml+xml': {
    script: `<html ${X}><body><script>${run('script')}</script></body></html>`,
    prefix: `<html ${X} xmlns:h="http://www.w3.org/1999/xhtml"><body><h:script>${run('prefix')}</h:script></body></html>`,
    broken: `<html ${X}><body><script>${run('broken')}</script><p></body></html>`,
    entity: `<!DOCTYPE html [<!ENTITY e "&#60;script xmlns='http://www.w3.org/1999/xhtml'>${run('entity').replaceAll("'", '&#34;')}&#60;/script>">]><html ${X}><body>&e;</body></html>`,
    whole: `<script ${X}>${run('whole')}</script>`,
    srcdoc: `<html ${X}><body><iframe srcdoc="&lt;script>parent.${run('srcdoc')}&lt;/script>"/></body></html>`,
    xsl: `<?xml-stylesheet type="text/xsl" href="data:text/xml,${encodeURIComponent(`<x:stylesheet version="1.0" xmlns:x="http://www.w3.org/1999/XSL/Transform"><x:template match="/"><html><script>${run('xsl')}</script></html></x:template></x:stylesheet>`)}"?><html ${X}><body/></html>`,
  },
  'image/svg+xml': {
    onload: `<svg ${S} onload="${run('onload')}"/>`,
    script: `<svg ${S}><script>${run('script')}</script></svg>`,
    foreign: `<svg ${S}><foreignObject><img ${X} src="x:" onerror="${run('foreign')}"/></foreignObject></svg>`,
    link: `<svg ${S}><a xlink:href="javascript:${run('link')}"><text y="20">text</text></a></svg>`,
  },
  'text/xml': { script: `<html ${X}><body><script>${run('script')}</script></body></html>` },
  '': { script: `<html><script>${run('script')}</script></html>` },
};

test('nothing runs in a page that went through safe-page.js', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t), { env: { MAQROS_TEST_WITHOUT_CSP: '1' } });
  const ran = await app.run(`const { safePage } = await import('/safe-page.js');
    window.ran = [];
    const show = async (pages) => { // all together, [the names of the attacks that worked]
      ran.length = 0;
      const frames = pages.map((src) => {
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-same-origin allow-scripts allow-forms');
        frame.src = src;
        document.body.append(frame);
        return frame;
      });
      await sleep(700);
      for (const frame of frames) for (const link of frame.contentDocument?.querySelectorAll('a, button') ?? []) link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: frame.contentWindow }));
      await sleep(500);
      for (const frame of frames) frame.remove();
      return [...ran];
    };
    const result = [];
    for (const [type, pages] of Object.entries(arguments[0])) {
      const sources = Object.values(pages).map((text) => URL.createObjectURL(new Blob([text], { type })));
      const before = await show(sources);
      const after = await show(await Promise.all(sources.map(async (src) => (await safePage(src)).url)));
      for (const name of Object.keys(pages)) result.push([type + ' ' + name, before.includes(name), after.includes(name)]);
    }
    return result;`, PAGES);
  if (process.env.VERBOSE) console.log(ran.filter(([, before]) => !before).map(([name]) => name));
  assert.deepEqual(ran.filter(([, , after]) => after), []);
  // most of the attacks do work here, so the test would see them
  const works = ran.filter(([, before]) => before).map(([name]) => name);
  for (const name of ['text/html script', 'text/html image', 'text/html srcdoc', 'text/html link', 'text/html noscript', 'application/xhtml+xml script', 'image/svg+xml script', 'text/xml script']) assert.ok(works.includes(name), name);
});

test('what can not run stays as it was', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  const page = await app.run(`const { safeText } = await import('/safe-page.js');
    const html = '<!DOCTYPE html><html><head><style>p > a::after { content: "<b>" }</style></head><body><p id="p">one <a href="#p">two</a> <a href="https://example.org/">three</a><img src="data:image/png;base64,AA=="></p>';
    const dirty = html + '<script id="s">1</script><object data="x"><p>inside</p></object></body></html>';
    const doc = new DOMParser().parseFromString(safeText(dirty, 'text/html'), 'text/html');
    const before = new DOMParser().parseFromString(dirty, 'text/html');
    const path = (doc) => [...doc.querySelectorAll('p')].map((element) => { const way = []; for (let e = element; e.parentElement; e = e.parentElement) way.push([...e.parentElement.children].indexOf(e)); return way.join(); });
    return { same: safeText(html, 'text/html') === html, places: [path(before), path(doc)], script: doc.querySelectorAll('script').length, id: !!doc.getElementById('s'),
      links: [...doc.querySelectorAll('a')].map((a) => a.getAttribute('href')), image: doc.querySelector('img').getAttribute('src'), css: doc.querySelector('style').textContent };`);
  assert.equal(page.same, true);
  assert.deepEqual(page.places[1], page.places[0]); // the notes find their places
  assert.deepEqual({ ...page, same: 0, places: 0 }, { same: 0, places: 0, script: 0, id: true, links: ['#p', 'https://example.org/'], image: 'data:image/png;base64,AA==', css: 'p > a::after { content: "\\3c b>" }' });
});

test('a small file that is huge inside is refused, and the app goes on', { timeout: 120000 }, async (t) => {
  const dir = tempDir(t);
  const huge = Buffer.alloc(600 * 1024 * 1024);
  const bombs = {
    'bomb.epub': makeZip([{ name: 'META-INF/container.xml', data: huge }]),
    'bomb.cbz': makeZip([{ name: '1.jpg', data: huge }]),
    'bomb.fb2.zip': makeZip([{ name: 'bomb.fb2', data: huge }]),
    'bomb.docx': makeZip([{ name: 'word/document.xml', data: huge }]),
    'bomb.cbt': zlib.gzipSync(makeTar([{ name: '1.jpg', data: huge }])),
  };
  const app = await open(dir);
  for (const [name, data] of Object.entries(bombs)) {
    fs.writeFileSync(path.join(dir, name), data);
    await t.test(name, async () => {
      await assert.rejects(app.add(path.join(dir, name)), new RegExp(`${name}: the book is damaged or too big`));
      await app.run(`await click('.failed button'); await until(() => !$('.failed'));`);
    });
  }
  await app.add(path.join(samples, 'alice-illustrations.cbz'));
  await app.read((await app.run('return titles();'))[0]);
});
