// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/library.mjs, after `npm run build:app` and `cargo build -p maqros --features tauri/custom-protocol`
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { BOOKS, open, samples, tempDir } from './page.mjs';

test('the library in the window', { timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  let app = await open(dir);
  const shelf = () => app.run(`return core('books')`);

  await app.add(...BOOKS.map((name) => path.join(samples, name)));
  assert.equal((await app.run(`return titles()`)).length, 6);

  // the books that have a cover show it
  const covers = await app.run(`await until(() => $$('.book img').length && $$('.book img').every((img) => img.complete));
    return $$('.book img').map((img) => img.naturalWidth);`);
  assert.ok(covers.length >= 4 && covers.every((width) => width > 0), `covers: ${covers}`);

  // the page of a book shows the cover too, with the sign "read" in its corner
  const sizes = await app.run(`const { id } = (await core('books')).find((one) => one.title.includes('Alice'));
    history.pushState(null, '', '/book/' + id); dispatchEvent(new PopStateEvent('popstate')); await until(() => $('.book-cover .cover'));
    const width = (one) => Math.round(one.getBoundingClientRect().width);
    const sizes = [width($('.book-cover')), width($('.book-cover > .cover')), width($('.book-cover > span:not(.cover)'))];
    history.back(); await until(() => titles().length === 6); return sizes;`);
  assert.deepEqual(sizes, [220, 220, 42]);

  const found = await app.run(`type($('input[type=search]'), 'time mach'); await until(() => titles().length === 1);
    const found = titles(); type($('input[type=search]'), ''); await until(() => titles().length === 6); return found;`);
  assert.match(found[0], /Time Machine/);

  await app.run(`await click('[aria-label^="Favorite: The Time Machine"]'); await until(() => $('.fav-star.on'));`);
  await app.run(`await inMenu('The Time Machine', 'Edit'); await until(() => $('dialog input'));
    type($('dialog input'), 'Уақыт машинасы'); await click('dialog [type=submit]'); await until(() => titles().includes('Уақыт машинасы'));`);
  await app.run(`await inMenu('Calculus', 'Delete'); (await until(() => byText('dialog button', 'Delete'))).click();
    await until(() => titles().length === 5);`);

  // the genres, the year and the language are read a little later
  await app.run(`for (let i = 0; i < 100 && !(await core('books')).some((book) => book.year === 2008); i++) await sleep(100);`);
  const before = await shelf();
  assert.deepEqual(before.filter((book) => book.favorite).map((book) => book.title), ['Уақыт машинасы']);
  await app.close();
  app = await open(dir);
  assert.deepEqual(await shelf(), before);
  assert.equal((await app.run(`await until(() => titles().length); return titles()`)).length, 5);
});

test('books go to their new places and do not jump there', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(...BOOKS.slice(0, 4).map((name) => path.join(samples, name)));
  // what moves in the first frames after a change of the list: [glides, appears]
  const look = `const moving = () => { const own = document.getAnimations().filter((one) => one.id === 'glide' && one.effect.target.matches('.book'));
      return [own.filter((one) => one.effect.getKeyframes()[0].translate).length, own.filter((one) => one.effect.getKeyframes()[0].opacity).length]; };
    const some = () => moving().some(Boolean) && moving();
    await until(() => titles().length === 4); await sleep(900); const still = moving();
    const search = $('input[type=search]');`;
  const seen = await app.run(`${look}
    type(search, 'a'); await sleep(400); type(search, ''); await until(() => titles().length === 4); await sleep(500);
    await inMenu('Time Machine', 'Delete'); (await until(() => byText('dialog button', 'Delete'))).click();
    await until(() => titles().length === 3); const gone = await until(some, 400).catch(() => moving());
    await sleep(700); const rest = moving();
    (await until(() => byText('.toast button', 'Undo'))).click(); await until(() => titles().length === 4); const back = await until(some, 400).catch(() => moving());
    return { still, gone, rest, back };`);
  assert.deepEqual([seen.still, seen.rest], [[0, 0], [0, 0]], JSON.stringify(seen));
  assert.ok(seen.gone[0] + seen.back[0] >= 1, JSON.stringify(seen)); // the neighbours move over
  assert.ok(seen.back[1] >= 1, JSON.stringify(seen)); // and the one that came back appears
  const calm = await app.run(`document.documentElement.setAttribute('data-still', ''); ${look}
    type(search, 'machine'); await until(() => titles().length === 1); type(search, ''); await until(() => titles().length === 4); return moving();`);
  assert.deepEqual(calm, [0, 0]);
});

test('a deleted book comes back from the trash', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(...BOOKS.slice(0, 3).map((name) => path.join(samples, name)));
  const all = await app.run(`await until(() => titles().length === 3); return titles()`);
  const note = await app.run(`const [book] = await core('books'); window.first = book;
    await core('save_progress', { id: book.id, position: 'here', progress: 0.4 }); return book.title;`);
  assert.equal(await app.run(`return $('[aria-label="Trash"]')`), null); // nothing to show yet

  const remove = `await inMenu(first.title, 'Delete'); (await until(() => byText('dialog button', 'Delete'))).click(); await until(() => titles().length === 2);`;
  // the button in the message
  await app.run(`${remove} (await until(() => byText('button', 'Undo'))).click(); await until(() => titles().length === 3);`);
  assert.deepEqual((await app.run(`return titles()`)).sort(), all.sort());
  assert.equal(await app.run(`return (await core('books')).find((book) => book.id === first.id).progress`), 0.4, note);

  // the list
  await app.run(`${remove} await click('[aria-label="Trash"]'); await until(() => $('.trash-items li')); await sleep(500);`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'trash.png'));
  assert.match(await app.run(`return $('.trash-items li').textContent`), /14 days left/);
  await app.run(`byText('.trash-items button', 'Return').click(); await until(() => titles().length === 3);
    await until(() => !$('.trash-items')); byText('dialog button', 'Close').click(); await until(() => !$('dialog'));`);

  // several at once, then forever
  await app.run(`await click('[aria-label="Select"]'); byText('button', 'Select all').click(); await sleep(100); byText('.picked-bar button', 'Delete').click();
    (await until(() => byText('dialog button', 'Delete'))).click(); await until(() => titles().length === 0);
    await click('[aria-label="Trash"]'); await until(() => $$('.trash-items li').length === 3);
    byText('dialog button', 'Empty the trash').click(); (await until(() => byText('dialog button', 'Delete all forever'))).click(); await until(() => !$('.trash-items'));`);
  assert.deepEqual(await app.run(`return [await core('trash'), await core('books')]`), [[], []]);
  await app.close();
});

test('a deleted note and word wait in the trash as long as the reader wants', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[0]));
  await app.run(`const note = await core('add_note', { note: { kind: 'thought', text: 'Lost thought' } }); await core('delete_note', { id: note.id });
    const word = await core('add_word', { word: { word: 'whale', lang: 'en', translation: 'кит' } }); await core('delete_word', { id: word.id });`);
  // the settings: the time, and the way to the trash
  await app.run(`await click('a[href="/settings"]'); (await until(() => byText('.tabs button', 'Books and notes'))).click(); await until(() => $('.trash-settings select'));`);
  assert.equal(await app.run(`return $('.trash-settings select').value`), '14');
  await app.run(`const pick = $('.trash-settings select'); pick.value = '7'; pick.dispatchEvent(new Event('change', { bubbles: true }));
    (await until(() => byText('dialog button', 'Change'))).click(); await until(() => $('.trash-settings select').value === '7' && !$('dialog'));`);
  assert.equal(await app.run(`return core('trash_days')`), 7);
  await app.run(`byText('.trash-settings button', 'Open the trash').click(); await until(() => $$('.trash-items li').length === 2); await sleep(400);`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'trash-things.png'));
  assert.match(await app.run(`return $('.trash-items').textContent`), /7 days left/);
  await app.run(`await click('[aria-label="Return Lost thought"]'); await until(() => $$('.trash-items li').length === 1);
    await click('[aria-label="Delete whale forever"]'); (await until(() => byText('.trash-items button', 'Delete forever'))).click(); await until(() => !$('.trash-items'));`);
  assert.deepEqual(await app.run(`return [(await core('notes', {})).map((note) => note.text), await core('trash_things')]`), [['Lost thought'], []]);
  await app.close();
});

test('own shelves, and a series that the file names', { timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  let app = await open(dir);
  const book = path.join(tempDir(t), 'dune.fb2');
  fs.writeFileSync(book, `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info>
    <book-title>Мессия Дюны</book-title><lang>ru</lang><sequence name="Дюна" number="2"/></title-info></description>
    <body><section><p>${'Пустыня и вода. '.repeat(50)}</p></section></body></FictionBook>`);
  await app.add(book, path.join(samples, BOOKS[1]));
  await app.run(`await until(() => $$('.book-author').some((el) => el.textContent === 'Дюна · 2'), 20000)`);

  const edit = (name, code) => app.run(`await inMenu(arguments[0], 'Edit'); await until(() => $('.shelf-names')); ${code}
    $('dialog [type=submit]').click(); await until(() => !$('dialog'));`, name);
  // a name without Enter is saved too
  await edit('Дюны', `type($('[name=shelf]'), 'Fantasy');`);
  await edit('Machine', `byText('.shelf-names button', 'Fantasy').click(); type($('[name=series]'), 'Wells'); type($('[name=number]'), '1.5');`);
  const show = (value) => app.run(`const select = $('[aria-label="Shelf or category"]'); select.value = arguments[0];
    select.dispatchEvent(new Event('change', { bubbles: true })); await sleep(100); return titles();`, value);
  assert.equal((await show('shelf:Fantasy')).length, 2);
  assert.deepEqual(await show('series:Дюна'), ['Мессия Дюны']);
  if (process.env.SHOTS) {
    await show('shelf:Fantasy');
    await app.screenshot(path.join(process.env.SHOTS, 'shelves.png'));
    await app.run(`await inMenu('Machine', 'Edit'); await until(() => $('.shelf-names'));`);
    await app.screenshot(path.join(process.env.SHOTS, 'edit-book.png'));
    await app.run(`byText('dialog button', 'Cancel').click()`);
    await show('series:Дюна');
  }
  // the same shelf after the book is closed
  await app.read('Мессия Дюны');
  await app.run(`history.back(); await until(() => titles().length === 1 && $('[aria-label="Shelf or category"]').value === 'series:Дюна');`);
  await app.close();
  app = await open(dir);
  const saved = await app.run(`return core('books')`);
  assert.deepEqual(saved.map(({ series, seriesNumber, shelves }) => [series, seriesNumber, ...shelves]).sort(), [['Wells', 1.5, 'Fantasy'], ['Дюна', 2, 'Fantasy']]);
});

test('a calibre library', { timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  const calibre = tempDir(t);
  let app = await open(dir);
  await app.add(path.join(samples, BOOKS[0])); // its cover is a real picture
  await app.close();
  const put = (from, name) => fs.cpSync(from, path.join(calibre, name));
  put(path.join(samples, BOOKS[1]), 'Wells/Machine (1)/Machine.fb2');
  put(path.join(dir, 'covers', fs.readdirSync(path.join(dir, 'covers'))[0]), 'Wells/Machine (1)/cover.jpg');
  put(path.join(samples, BOOKS[0]), 'Carroll/Alice (2)/Alice.epub');
  const db = new DatabaseSync(path.join(calibre, 'metadata.db'));
  db.exec(`CREATE TABLE books (id INTEGER PRIMARY KEY, title, sort, series_index REAL, author_sort, path);
    CREATE TABLE authors (id INTEGER PRIMARY KEY, name); CREATE TABLE books_authors_link (id INTEGER PRIMARY KEY, book, author);
    CREATE TABLE tags (id INTEGER PRIMARY KEY, name); CREATE TABLE books_tags_link (id INTEGER PRIMARY KEY, book, tag);
    CREATE TABLE series (id INTEGER PRIMARY KEY, name); CREATE TABLE books_series_link (id INTEGER PRIMARY KEY, book, series);
    CREATE TABLE data (id INTEGER PRIMARY KEY, book, format, name);
    INSERT INTO books VALUES (1, 'Машина времени', 'М', 3, 'W', 'Wells/Machine (1)'), (2, 'Alice', 'A', 1, 'C', 'Carroll/Alice (2)'), (3, 'Lost', 'L', 1, 'L', 'no');
    INSERT INTO authors VALUES (1, 'Уэллс'); INSERT INTO books_authors_link VALUES (1, 1, 1);
    INSERT INTO tags VALUES (1, 'Classics'); INSERT INTO books_tags_link VALUES (1, 1, 1), (2, 2, 1);
    INSERT INTO series VALUES (1, 'Время'); INSERT INTO books_series_link VALUES (1, 1, 1);
    INSERT INTO data VALUES (1, 1, 'FB2', 'Machine'), (2, 2, 'EPUB', 'Alice'), (3, 3, 'PDF', 'no');`);
  db.close();

  app = await open(dir, { env: { MAQROS_PICK_FOLDER: calibre } });
  await app.run(`await click('[aria-label="Books folder"]'); await until(() => byText('dialog button', 'Import from calibre'));`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'calibre.png'));
  await app.run(`byText('dialog button', 'Import from calibre').click();
    await until(() => !$('dialog') && titles().includes('Машина времени') && $('.failed') && !$('.uploading'), 15000);`);
  assert.match(await app.run(`return $('.failed').innerText`), /Lost/);
  const books = await app.run(`return core('books')`);
  const found = books.map(({ author, series, seriesNumber, shelves, hasCover }) => [author, series, seriesNumber, ...shelves, hasCover]);
  assert.equal(books.length, 2);
  assert.deepEqual(found.find(([author]) => author === 'Уэллс'), ['Уэллс', 'Время', 3, 'Classics', true]);
  assert.ok(books.every((book) => book.shelves[0] === 'Classics'), 'the book that was here gets its tags too');
  await app.read('Машина времени');
});

test('a whole folder, categories and many books at once', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const folder = tempDir(t);
  const fb2 = (title, author, genre, lang, text) => `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info>
    <genre>${genre}</genre><author><first-name>${author}</first-name></author><book-title>${title}</book-title><annotation><p>About ${title}</p></annotation>${lang && `<lang>${lang}</lang>`}</title-info>
    <publish-info><publisher>Наука</publisher><year>1977</year></publish-info></description><body><section><p>${text.repeat(60)}</p></section></body></FictionBook>`;
  fs.mkdirSync(path.join(folder, 'a/b'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'a/b/solaris.fb2'), fb2('Солярис', 'Лем', 'sf_space', 'ru', 'Океан думает о своём. '));
  fs.writeFileSync(path.join(folder, 'a/hound.fb2'), fb2('The Hound', 'Doyle', 'det_classic', '', 'The hound was seen on the moor and it was not a dog. '));
  fs.writeFileSync(path.join(folder, 'a/hound-again.fb2'), fb2('The hound!', 'A. Doyle', 'prose_classic', 'en', 'Another file of the same story, and it is long. '));
  fs.writeFileSync(path.join(folder, 'broken.pdf'), '%PDF-nothing');
  fs.writeFileSync(path.join(folder, 'notes.txt'), 'not a book');

  const app = await open(dir, { env: { MAQROS_PICK_FOLDER: folder } });
  const addFolder = `await click('[aria-label="Books folder"]'); (await until(() => byText('dialog button', 'Add a whole folder'))).click();`;
  await app.run(`${addFolder} await until(() => titles().length === 3 && $('.failed') && !$('.uploading'), 20000);`);
  assert.match(await app.run(`return $('.failed').innerText`), /broken\.pdf/);
  assert.ok(fs.existsSync(path.join(folder, 'a/b/solaris.fb2')), 'the files are copied, not moved');

  // the files are asked in the background
  const waitAsked = `for (let i = 0; i < 100 && (await core('books_to_ask')).length; i++) await sleep(200);`;
  await app.run(waitAsked);
  const books = await app.run(`return core('books')`);
  const solaris = books.find((book) => book.title === 'Солярис');
  assert.deepEqual([solaris.language, solaris.year, solaris.publisher, solaris.genres], ['ru', 1977, 'Наука', ['sf_space']]);
  assert.equal(books.find((book) => book.title === 'The Hound').language, 'en', 'the language of a silent file is guessed');

  const pick = (label, value) => app.run(`const select = $('[aria-label="' + arguments[0] + '"]') ?? $$('.page-icons .field').find((one) => one.firstChild.data === arguments[0]).querySelector('select');
    await until(() => [...select.options].some((option) => option.value === arguments[1]), 10000);
    select.value = arguments[1]; select.dispatchEvent(new Event('change', { bubbles: true })); await sleep(150); return titles();`, label, value);
  assert.deepEqual(await pick('Shelf or category', 'category:sf'), ['Солярис']);
  assert.deepEqual((await pick('Shelf or category', 'language:en')).sort(), ['The Hound', 'The hound!']);
  assert.deepEqual((await pick('Shelf or category', 'doubles:1')).sort(), ['The Hound', 'The hound!']);
  assert.equal((await pick('Shelf or category', '')).length, 3);
  await pick('Groups', 'category');
  const headings = await app.run(`return $$('.shelf-heading').map((el) => el.firstChild.data.trim())`);
  assert.deepEqual(headings, ['Detectives and thrillers', 'Prose and classics', 'Science fiction']);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'groups.png'));

  // the same folder once more adds nothing
  await app.run(`${addFolder} await until(() => $('.toast')?.innerText.includes('here already') && !$('.uploading'), 20000);`);
  assert.equal((await app.run(`return core('books')`)).length, 3);

  // what the reader writes is kept
  await app.run(`await inMenu('Солярис', 'Edit'); await until(() => $('.book-details')); $('.book-details').open = true;
    await until(() => !$('[name=about]').disabled && $('[name=about]').value.includes('About'));`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'details.png'));
  await app.run(`type($('[name=genres]'), 'Philosophy, Space'); type($('[name=year]'), '1961'); $('dialog [type=submit]').click(); await until(() => !$('dialog'));`);
  const edited = (await app.run(`return core('books')`)).find((book) => book.title === 'Солярис');
  assert.deepEqual([edited.year, edited.genres, edited.publisher], [1961, ['Philosophy', 'Space'], 'Наука']);

  // several books: two of them go to a shelf
  await app.run(`await click('.page-icons [aria-label=Select]'); await until(() => $('.picked-bar'));
    for (const book of $$('.book').filter((el) => /hound/i.test(el.textContent))) book.querySelector('.book-link').click();
    await until(() => $('.picked-bar strong').innerText === '2 selected');`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'picked.png'));
  await app.run(`byText('.picked-bar button', 'To a shelf').click(); await until(() => $('dialog [name=shelf]'));
    type($('dialog [name=shelf]'), 'Moor'); $('dialog [type=submit]').click(); await until(() => !$('.picked-bar'));`);
  assert.equal((await app.run(`return core('books')`)).filter((book) => book.shelves.includes('Moor')).length, 2);
});

test('books as files in a folder',{ timeout: 90000 }, async (t) => {
  const dir = tempDir(t);
  const folder = tempDir(t);
  let app = await open(dir);
  await app.add(path.join(samples, BOOKS[1]));
  await app.run(`await click('[aria-label="Books folder"]'); await until(() => /inside Maqros/.test($('dialog').innerText)); byText('dialog button', 'Close').click();`);
  await app.close();

  // the window of the system can't be clicked from a test, so the folder is written into the database
  const db = new DatabaseSync(path.join(dir, 'maqros.db'));
  db.prepare("INSERT INTO settings VALUES ('local.books-folder', ?, 0)").run(fs.realpathSync(folder));
  db.close();
  const old = new Date(Date.now() - 60000);
  const put = (from, name) => {
    fs.cpSync(from, path.join(folder, name));
    fs.utimesSync(path.join(folder, name), old, old);
  };
  put(path.join(samples, BOOKS[0]), 'alice.epub');
  fs.writeFileSync(path.join(folder, 'broken.pdf'), '%PDF-nothing');
  fs.utimesSync(path.join(folder, 'broken.pdf'), old, old);
  app = await open(dir);
  await app.run(`await until(() => titles().length === 2 && $('.failed') && !$('.uploading'), 15000);`);
  assert.match(await app.run(`return $('.failed').innerText`), /broken\.pdf/);

  // one more while the library is open, and it can be read
  fs.mkdirSync(path.join(folder, 'comics'));
  put(path.join(samples, BOOKS[5]), 'comics/pictures.cbz');
  await app.run(`await until(() => titles().length === 3, 15000);`);
  await app.read(await app.run(`return titles().find((title) => title.startsWith('Alice') && !title.includes('llustr'))`));
  await app.toShelf();

  // a book added with the button gets a readable name
  await app.add(path.join(samples, BOOKS[2]));
  const names = fs.readdirSync(folder);
  assert.ok(names.some((name) => /Sherlock Holmes.*\.mobi$/.test(name)), names.join());

  await app.run(`await inMenu('Sherlock', 'Delete'); await until(() => /\\.deleted/.test($('dialog').innerText));
    byText('dialog button', 'Delete').click(); await until(() => titles().length === 3);`);
  assert.equal(fs.readdirSync(path.join(folder, '.deleted')).length, 1);
  await app.run(`await click('[aria-label="Books folder"]'); await until(() => $('.folder-path')); byText('dialog button', 'Keep inside Maqros').click();
    await until(() => /inside Maqros\\. They/.test($('dialog').innerText));`);
  assert.equal(fs.readdirSync(path.join(dir, 'books')).length, 3);
  assert.ok(fs.existsSync(path.join(folder, 'alice.epub')));
});

test('two devices with one folder', { timeout: 120000 }, async (t) => {
  const folder = tempDir(t);
  const [first, second] = [tempDir(t), tempDir(t)];
  // like Syncthing on both computers, only the folder is really the same one
  for (const dir of [first, second]) {
    await (await open(dir)).close();
    const db = new DatabaseSync(path.join(dir, 'maqros.db'));
    db.prepare("INSERT INTO settings VALUES ('local.books-folder', ?, 0)").run(fs.realpathSync(folder));
    db.close();
  }
  const sync = `await click('[aria-label="Books folder"]'); const box = await until(() => $('dialog input[type=checkbox]:not(:disabled)'));`;

  let app = await open(first);
  await app.add(path.join(samples, BOOKS[0]));
  await app.run(`${sync} box.click(); await until(() => /No other device/.test($('dialog').innerText));`);
  const [{ id }] = await app.run(`return core('books')`);
  await app.run(`await core('add_word', { word: { word: 'rabbit', lang: 'en' } })`);
  await app.run(`await core('save_progress', { id: '${id}', position: 'epubcfi(/6/8)', progress: 0.4 })`);
  // the last changes are written while the window closes
  await app.run(`core('close_window')`);
  const written = () => fs.readdirSync(path.join(folder, 'maqros-sync')).some((name) => name.includes('.reading_state.')
    && fs.readFileSync(path.join(folder, 'maqros-sync', name), 'utf8').includes('epubcfi(/6/8)'));
  for (let i = 0; !written() && i < 40; i++) await sleep(100);
  assert.ok(written());
  await app.close();

  app = await open(second);
  await app.run(`${sync} box.click(); await until(() => /Other devices: 1/.test($('dialog').innerText));`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'sync-dialog.png'));
  await app.run(`byText('dialog button', 'Close').click();
    await until(() => titles().length === 1);`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'sync.png'));
  assert.equal((await app.run(`return core('books')`))[0].progress, 0.4);
  assert.deepEqual((await app.run(`return core('words')`)).map((word) => word.word), ['rabbit']);

  // a change from another device comes to the open page by itself
  const books = path.join(folder, 'maqros-sync', fs.readdirSync(path.join(folder, 'maqros-sync')).find((name) =>
    name.startsWith(fs.readFileSync(path.join(first, 'device-id'), 'utf8')) && name.includes('.books.')));
  const [head, row] = fs.readFileSync(books, 'utf8').split('\n');
  fs.writeFileSync(books, `${head}\n${JSON.stringify({ ...JSON.parse(row), title: 'Alice on the phone', updated_at: Date.now() })}\n`);
  await app.run(`await until(() => titles()[0] === 'Alice on the phone', 40000);`);

  // the book is open here, and there somebody has read further
  await app.read('Alice on the phone');
  await app.run(`await sleep(1200)`); // the place is saved
  const state = books.replace('.books.', '.reading_state.');
  const [stateHead, stateRow] = fs.readFileSync(state, 'utf8').split('\n');
  fs.writeFileSync(state, `${stateHead}\n${JSON.stringify({ ...JSON.parse(stateRow), position: 'epubcfi(/6/16!/4/2)', progress: 0.8, updated_at: Date.now() })}\n`);
  // the wait for the next sync was tested above
  assert.match(await app.run(`await core('sync_now'); window.dispatchEvent(new Event('maqros-sync')); return (await until(() => $('.further'))).innerText;`), /80%/);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'further.png'));
  await app.run(`const before = view().lastLocation.fraction; $('.further button').click();
    await until(() => view().lastLocation.fraction > before + 0.05 && !$('.further') && $('.float-return, .to-before'));`);

  // a password: nothing in the shared folder can be read any more, and the first device has to know it
  const readable = () => fs.readdirSync(path.join(folder, 'maqros-sync')).filter((name) => name.endsWith('.jsonl')
    && !fs.readFileSync(path.join(folder, 'maqros-sync', name)).subarray(0, 12).equals(Buffer.from('maqros-lock-')));
  const shot = async (name) => { await app.run('await sleep(300)'); if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, name)); };
  const enter = (password, button) => `type(await until(() => $('.sync-password form input')), '${password}'); await sleep(50); byText('.sync-password button', '${button}').click();`;
  assert.ok(readable().length);
  await app.toShelf();
  await app.run(`${sync} (await until(() => byText('.sync-password button', 'Set a password'))).click(); await until(() => $('.sync-password form'));`);
  await shot('sync-password.png');
  await app.run(`${enter('seven black cats', 'Set the password')} await until(() => byText('.sync-password button', 'Another password'));`);
  assert.deepEqual(readable(), []);
  await app.close();

  app = await open(first);
  await app.run(`${sync} ${enter('seven white cats', 'Set the password')} await until(() => $('dialog .error') && /wrong password/.test($('dialog').innerText));`);
  await shot('sync-wrong.png');
  await app.run(`${enter('seven black cats', 'Set the password')} await until(() => byText('.sync-password button', 'Remove the password') && !$('dialog .error'));`);
  assert.deepEqual(readable(), []);
  assert.equal((await app.run(`return core('books')`))[0].title, 'Alice on the phone');
});

test('a file that is not a book gives a message and changes nothing', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  const text = await app.run(`choose([new File(['hello'], 'letter.docx'), new File(['not a pdf'], 'broken.pdf')]);
    await until(() => document.body.innerText.includes('broken.pdf') && !$('.uploading')); return document.body.innerText;`);
  assert.match(text, /letter\.docx/);
  assert.deepEqual(await app.run(`return core('books')`), []);
});

test('search in the text of all books', { timeout: 120000 }, async (t) => {
  const dir = tempDir(t);
  const app = await open(dir);
  await app.add(...BOOKS.map((name) => path.join(samples, name)));
  await app.run(`await until(async () => (await core('books_to_index')).length === 0, 40000)`);

  // another form of the word, another format of the book. the comic has only pictures
  for (const [title, query, word] of [
    ['Alice', 'rabbits', 'rabbit'], ['Time Machine', 'machines', 'machine'], ['Sherlock', 'detective', 'detective'],
    ['Calculus', 'differential', 'differenti'], ['geometry', 'axiom', 'axiom'],
  ]) {
    const excerpt = await app.run(`type($('input[type=search]'), arguments[1]);
      const article = await until(() => $$('.in-text article').find((el) => el.querySelector('h3').textContent.includes(arguments[0]) && el.querySelector('mark').textContent.toLowerCase().includes(arguments[2])));
      const text = article.querySelector('a').textContent;
      article.querySelector('a').click();
      await until(() => $('.reader input[type=range]:not(:disabled)'));
      return text;`, title, query, word);
    assert.match(excerpt.toLowerCase(), new RegExp(word));
    const marked = await app.run(`return until(() => {
      const pages = view().renderer.getContents();
      const words = pages.flatMap(({ doc }) => [...(doc?.defaultView?.CSS.highlights?.get('search') ?? [])].map(String));
      if (view().isFixedLayout) return words.length && words.join(' ').toLowerCase();
      const drawn = pages.some(({ overlayer }) => overlayer?.element.querySelector('rect, path'));
      return drawn && view().lastLocation?.range.toString().replaceAll('\\u00AD', '').toLowerCase();
    }, 5000)`);
    assert.ok(marked.includes(word), `${title}: ${marked.slice(0, 200)}`);
    await app.toShelf();
  }

  // the search is still there after the book. "Return" goes from the found place to the page that was open before
  assert.equal(await app.run(`return $('input[type=search]').value`), 'axiom');
  await app.run(`type($('input[type=search]'), ''); await until(() => titles().length === 6);`);
  await app.read(await app.run(`return titles().find((title) => title.startsWith('Alice’s') || title.startsWith("Alice's"))`));
  const before = await app.run(`await view().goToFraction(0.8); await sleep(1200); return view().lastLocation.fraction;`);
  await app.toShelf();
  const [jumped, returned] = await app.run(`type($('input[type=search]'), 'rabbit'); (await until(() => $('.in-text article a'))).click();
    await until(() => $('.reader input[type=range]:not(:disabled)'));
    const jumped = view().lastLocation.fraction;
    (await until(() => $('.reader-bar button[title^="Back to the place"]'))).click();
    await until(() => view().lastLocation.fraction !== jumped);
    await sleep(300);
    return [jumped, view().lastLocation.fraction];`);
  assert.ok(Math.abs(jumped - before) > 0.05 && Math.abs(returned - before) < 0.02, `${before} → ${jumped} → ${returned}`);
  await app.toShelf();

  // the marks go away together with the page
  await app.run(`type($('input[type=search]'), 'rabbit'); (await until(() => $('.in-text article a'))).click();
    const drawn = () => view()?.renderer?.getContents().some(({ overlayer }) => overlayer?.element.querySelector('rect, path'));
    await until(drawn);
    await until(() => $('.reader input[type=range]:not(:disabled)'));
    for (let i = 0; i < 3; i++) { await view().next(); await sleep(300); }
    await until(() => !drawn());`);
  await app.toShelf();

  // a deleted book is not found
  await app.run(`type($('input[type=search]'), ''); await inMenu('Alice', 'Delete');
    (await until(() => byText('dialog button', 'Delete'))).click(); await until(() => titles().length === 5);`);
  assert.deepEqual((await app.run(`return core('find_in_books', { text: 'dormouse', bookId: null, limit: 3 })`)), []);
});

test('the words come again', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.run(`await core('add_word', { word: { word: 'rabbit', lang: 'en', translation: 'қоян', sentence: 'A white rabbit ran by.' } });
    await core('add_word', { word: { word: 'dormouse', lang: 'en' } });
    await click('a[href="/words"]'); (await until(() => byText('a', 'Review 2'))).click(); await until(() => $('.review'));
    window.press = (key) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));`);
  const title = () => app.run(`return $('.review h2')?.textContent ?? null`);
  assert.equal(await title(), 'rabbit');
  assert.equal(await app.run(`return $('.review-answer')`), null);
  await app.run(`press(' '); await until(() => $('.review-answer'));`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'review.png'));
  assert.equal(await app.run(`return $('.review-answer p').textContent`), 'қоян');
  await app.run(`press('4'); press('4'); await until(() => $('.review h2').textContent === 'dormouse');`); // two presses, one answer
  await app.run(`byText('button', 'Show the answer').click(); (await until(() => $('.review-buttons button'))).click(); await until(() => !$('.review-answer'));`);
  assert.equal(await title(), 'dormouse'); // "Again" = once more today
  await app.run(`press('Enter'); await until(() => $('.review-answer')); press('4'); await until(() => $('.empty'));`);
  assert.equal(await app.run(`return $('.empty h2').textContent`), 'Done for today');
  await app.run(`byText('a', 'All words').click(); await until(() => $$('.word').length === 2 && !byText('a', 'Review 2'));`);
});

test('the window speaks the language of the system, then the one I pick', { timeout: 60000 }, async (t) => {
  const dir = tempDir(t);
  const russian = { env: { LC_ALL: 'ru_RU.UTF-8', LANGUAGE: 'ru' } };
  let app = await open(dir, russian);
  const heading = () => app.run(`await until(() => $('h1')); return [document.documentElement.lang, $('h1').firstChild.textContent.trim()]`);
  const shot = (name) => process.env.SHOTS && app.screenshot(path.join(process.env.SHOTS, name));
  assert.deepEqual(await heading(), ['ru', 'Все книги']);
  await app.add(path.join(samples, BOOKS[0]));
  await shot('ru.png');
  await app.run(`await click('a[href="/settings"]'); await click('.tabs button:nth-child(4)'); const list = await until(() => $$('.settings select').find((one) => [...one.options].some(({ value }) => value === 'kk')));
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(list, 'kk');
    list.dispatchEvent(new Event('change', { bubbles: true })); await until(() => document.documentElement.lang === 'kk');`);
  assert.deepEqual(await heading(), ['kk', 'Баптаулар']);
  assert.ok(await app.run(`return $('.side-bottom').scrollWidth <= $('.side-bottom').clientWidth`)); // long words fit
  await app.run(`await sleep(1500)`); // WebKit writes localStorage to the disk a little later
  await app.close();
  app = await open(dir, russian);
  assert.deepEqual(await heading(), ['kk', 'Барлық кітаптар']);
  await app.run(`await click('a[href="/words"]'); await until(() => byText('.empty h2', 'Әзірге сөз жоқ'));`);
  await shot('kk.png');
});
