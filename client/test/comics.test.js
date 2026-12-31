// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { findInfo, parseInfo, readInfo } from '../public/comic-info.js';
import * as CFI from '../public/foliate-js/epubcfi.js';
import { loadComicMode, saveComicMode } from '../src/reader/comicMode.js';

const saved = new Map();
globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
globalThis.HTMLElement = class {};
globalThis.customElements = { define() {} };
const { placeAt } = await import('../public/comic-strip.js');
test.beforeEach(() => saved.clear());

const info = (tags, pages) => readInfo((name) => tags[name], pages);

test('ComicInfo.xml is found in any folder and with any letters', () => {
  assert.equal(findInfo(['a/01.png', 'a/comicinfo.xml', 'ComicInfo.xml']), 'ComicInfo.xml');
  assert.equal(findInfo(['a/COMICINFO.XML']), 'a/COMICINFO.XML');
  assert.equal(findInfo(['MyComicInfo.xml', '01.png']), undefined);
});

test('what a manga says about itself', () => {
  const { metadata, dir, wide } = info(
    { Manga: 'YesAndRightToLeft', Series: ' Berserk ', Number: '3', Title: 'The Brand', Writer: 'Kentaro Miura', LanguageISO: 'ja', Genre: 'Drama, Fantasy', Year: '1990' },
    [{ Image: '0' }, { Image: '4', DoublePage: 'True' }, { Image: '6', ImageWidth: '2000', ImageHeight: '1400' }],
  );
  assert.equal(dir, 'rtl');
  assert.deepEqual([...wide], [4, 6]);
  assert.deepEqual(metadata, {
    title: 'Berserk 3: The Brand', author: 'Kentaro Miura', language: 'ja', subject: ['Drama', 'Fantasy'], published: '1990',
    belongsTo: { series: { name: 'Berserk', position: '3' } },
  });
});

test('a comic that says little', () => {
  assert.deepEqual(info({}), { metadata: {}, dir: undefined, wide: new Set() });
  assert.equal(info({ Manga: 'Yes' }).dir, undefined, 'a manga can be printed from left to right');
  assert.equal(info({ Series: 'Saga', Volume: '2' }).metadata.title, 'Saga 2');
  assert.equal(info({ Series: 'Batman', Volume: '2016' }).metadata.title, 'Batman', 'it is a year');
});

test('a broken or huge ComicInfo.xml is as if there was none', async () => {
  const nothing = { metadata: {}, dir: undefined, wide: new Set() };
  assert.deepEqual(await parseInfo(new Blob(['<ComicInfo><Series>'])), nothing);
  assert.deepEqual(await parseInfo({ size: 3e6, text: () => assert.fail('it was read') }), nothing);
});

test('a series remembers how it is read, a book without a series only for itself', () => {
  saveComicMode({ id: 1, series: 'Berserk' }, { dir: 'rtl' });
  saveComicMode({ id: 2, series: 'berserk ' }, { strip: true });
  assert.deepEqual(loadComicMode({ id: 3, series: 'BERSERK' }), { dir: 'rtl', strip: true });
  assert.deepEqual(loadComicMode({ id: 1, series: 'Saga' }), {});
  saveComicMode({ id: 5 }, { strip: true });
  assert.deepEqual(loadComicMode({ id: 6 }), {});
  assert.deepEqual(loadComicMode({ id: 5, series: 'Saga' }), { strip: true }, 'it got its series later');
  saved.set('comic-book-7', '{"dir":"up","strip":1}');
  assert.deepEqual(loadComicMode({ id: 7 }), {});
});

test('the place in a strip', () => {
  const [tops, heights] = [[0, 100, 400], [100, 300, 50]];
  assert.deepEqual(placeAt(tops, heights, 0), { index: 0, fraction: 0 });
  assert.deepEqual(placeAt(tops, heights, 100), { index: 1, fraction: 0 });
  assert.deepEqual(placeAt(tops, heights, 250), { index: 1, fraction: 0.5 });
  assert.deepEqual(placeAt(tops, heights, 9999), { index: 2, fraction: 1 });
  // the rest of the program still reads the page from it
  const place = CFI.joinIndir('epubcfi(/6/8)', 'epubcfi(/4/2@0:37.5)');
  assert.equal(place, 'epubcfi(/6/8!/4/2@0:37.5)');
  const parts = CFI.parse(place);
  assert.equal(CFI.fake.toIndex((parts.parent ?? parts).shift()), 3);
});
