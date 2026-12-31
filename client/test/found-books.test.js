// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { aboutOf, addFound, coversOf, findEverywhere, firstRows, genresOf, languageOf, otherCovers, sameOnly, sourcesOf, surestFirst, yearOf } from '../src/utils/foundBooks.js';

const part = (source, id, more = {}) => ({
  id: `${source}:${id}`, source, title: 'Dune', author: 'Frank Herbert', year: null, language: null, genres: [], about: null, hasMore: false, hasCover: false, like: 90, ...more,
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('other books of the same name wait behind the button', () => {
  const books = addFound([], [
    part('fantlab', 1, { author: 'Ray Bradbury', like: 66, hasCover: true }), part('google', 1, { like: 100, hasCover: true }), part('google', 2, { title: 'Dune Messiah', like: 90, hasCover: true }),
  ]);
  const ids = (list) => list.map((book) => book.parts[0].id);
  assert.deepEqual(ids(firstRows(books, 10)), ['google:1', 'google:2']);
  assert.deepEqual(ids(firstRows(books, 1)), ['google:1']);
  assert.deepEqual(ids(surestFirst(books)), ['google:1', 'google:2', 'fantlab:1']);
  assert.deepEqual(ids(firstRows(books.slice(0, 1), 10)), ['fantlab:1']); // better than nothing
  assert.ok(!otherCovers(books, books[1]).includes('fantlab:1'));
});

test('one book of several sites is one row', () => {
  const books = addFound(addFound([], [part('google', 1, { hasCover: true, year: 2003, language: 'en' }), part('google', 2, { title: 'Dune: Messiah' })]), [
    part('apple', 1, { author: 'Herbert, Frank', hasCover: true, year: 1990, genres: ['Science Fiction'] }),
    part('openlibrary', 1, { author: null, year: 1965, genres: ['Deserts'] }),
    part('fantlab', 1, { author: 'Someone Else' }),
  ]);
  assert.deepEqual(books.map((book) => book.parts.map(({ id }) => id)), [['google:1', 'apple:1', 'openlibrary:1'], ['google:2'], ['fantlab:1']]);
  assert.deepEqual(coversOf(books[0]), ['apple:1', 'google:1']);
  assert.deepEqual(sourcesOf(books[0]), ['Google Books', 'Apple Books', 'Open Library']);
  assert.equal(yearOf(books[0]), 1965); // the first publication, not an edition
  assert.deepEqual(genresOf(books[0]), ['Science Fiction']);
  assert.equal(languageOf(books[0]), 'en');
  assert.equal(languageOf({ parts: [part('google', 1, { language: 'en' }), part('google', 2, { language: 'ru' })] }), null);
  assert.equal(yearOf({ parts: [part('google', 1)] }), null);
  assert.deepEqual(sameOnly(books, { title: 'Dune', author: 'F. Herbert' }).parts.length, 2);
  assert.equal(sameOnly(books, { title: 'Emma', author: 'Jane Austen' }), null);
});

test('the description is in the letters of the title', async () => {
  const texts = { 'google:1': 'A long description in English, longer than the other one', 'fantlab:1': 'Роман о пустыне', 'google:2': null };
  const ask = async (id) => texts[id] ?? Promise.reject(new Error('lost'));
  const parts = [part('google', 1, { hasMore: true }), part('google', 2, { hasMore: true }), part('fantlab', 1, { hasMore: true }), part('apple', 1, { about: 'Short' })];
  assert.equal(await aboutOf({ title: 'Дюна', parts }, ask), 'Роман о пустыне');
  assert.equal(await aboutOf({ title: 'Dune', parts }, ask), texts['google:1']);
  assert.equal(await aboutOf({ title: 'Дюна', parts: [part('apple', 1, { about: 'Short' })] }, ask), 'Short');
  assert.equal(await aboutOf({ title: 'Dune', parts: [part('google', 1, { hasMore: true })] }, () => new Promise(() => {}), 20), null);
});

test('later answers do not move the rows', async () => {
  const answers = {
    google: [20, [part('google', 1, { title: 'Dune 2', like: 70 }), part('google', 2, { like: 95 })]],
    fantlab: [120, [part('fantlab', 9, { title: 'Dune again', like: 100, hasCover: true }), part('fantlab', 1)]],
  };
  const seen = [];
  const ask = async (source) => {
    if (!answers[source]) throw new Error('no connection');
    await sleep(answers[source][0]);
    return answers[source][1];
  };
  const books = await findEverywhere(ask, 'Dune', '', { onBooks: (list, waiting) => seen.push([list.map((book) => book.title), waiting]), soon: 50 });
  assert.deepEqual(seen[0], [['Dune', 'Dune 2'], ['FantLab']]);
  assert.deepEqual(seen.at(-1), [['Dune', 'Dune 2', 'Dune again'], []]);
  assert.equal(books[0].parts.length, 2);
});

test('the row has the name as the reader writes it', async () => {
  const answers = {
    google: [part('google', 1, { title: 'Dune (2019 Edition)', author: 'Frank Herbert', like: 100 }), part('google', 2, { author: 'Herbert, Frank', like: 100 })],
    fantlab: [part('fantlab', 1, { author: 'Фрэнк Герберт', like: 93 })],
  };
  const books = await findEverywhere(async (source) => answers[source] ?? [], 'Dune', 'Frank Herbert');
  assert.equal(books.length, 1);
  assert.deepEqual([books[0].title, books[0].author], ['Dune', 'Herbert, Frank']);
  assert.equal(books[0].parts.length, 3);
});

test('the author stays in the letters of the reader', async () => {
  const answers = { fantlab: [0, [part('fantlab', 1, { author: 'Фрэнк Герберт', like: 93 })]], google: [100, [part('google', 1, { author: 'Frank Herbert', like: 100 })]] };
  const ask = async (source) => {
    const [ms, books] = answers[source] ?? [0, []];
    await sleep(ms);
    return books;
  };
  const namesFor = async (author) => {
    const seen = [];
    await findEverywhere(ask, 'Dune', author, { onBooks: (list) => seen.push(list.map((book) => [book.id, book.author])), soon: 30 });
    return seen;
  };
  // the first site knows only the other letters
  assert.deepEqual((await namesFor('Frank Herbert'))[0], [['fantlab:1', 'Frank Herbert']]);
  assert.deepEqual((await namesFor('Герберт'))[0], [['fantlab:1', 'Фрэнк Герберт']]);
  // a later answer can write it better, but the row stays the same
  assert.deepEqual((await namesFor('Herbert')).at(-1), [['fantlab:1', 'Frank Herbert']]);
  assert.deepEqual((await namesFor('Someone Else'))[0], [['fantlab:1', 'Фрэнк Герберт']]);
});

test('a slow site is left out, and no connection is an error', async () => {
  const slow = await findEverywhere((source) => (source === 'google' ? Promise.resolve([part('google', 1)]) : new Promise(() => {})), 'Dune', '', { most: 40 });
  assert.equal(slow.length, 1);
  const seen = [];
  assert.deepEqual(await findEverywhere(async () => [], 'Dune', '', { onBooks: (...now) => seen.push(now) }), []);
  assert.deepEqual(seen, [[[], []]]);
  const errors = (source) => Promise.reject(Object.assign(new Error(source), { status: source === 'google' ? 429 : 502 }));
  await assert.rejects(findEverywhere(errors, 'Dune', ''), /apple/);
});
