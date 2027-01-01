// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/listen.mjs, audiobooks: the page of listening, the bar under the other pages and the shelf.
// ffmpeg makes the recordings, MAQROS_PICK_FOLDER stands for the window of the system
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const TOOLS = `
  const seconds = (text) => text.split(':').reduce((sum, one) => sum * 60 + Number(one), 0);
  const listen = () => $('.listen h1'); // the book is loaded
  const passed = () => seconds($('.listen-times span').textContent); // of the chapter
  const heading = () => $('.listen-chapter').textContent;
  const isPlaying = () => $('.listen-play').getAttribute('aria-label') === 'Pause';
  const key = (code) => document.body.dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true }));
  const shelf = async () => { await click('.listen-top a'); await until(() => $('.shelf-grid') && !$('.lowering') && !$('.under')); };
  const openIt = async () => { (await until(() => bookLink((title) => title === 'The Storm'))).click(); await until(listen); };
  const addFrom = async (name) => { await click('.add-books'); (await until(() => byText('.popover:not([hidden]) button', name))).click(); await until(() => $('.add-audio input[type=checkbox]')); };
  const addThem = () => byText('.add-audio button', 'Add to the library').click();
  const fields = () => $$('.add-audio input:not([type=checkbox])').map((input) => input.value);
  const box = (name) => $$('.switch').find((one) => one.textContent.includes(name));
`;

const PARTS = ['Beginning', 'Middle', 'End'];

function recording(dir, name, seconds) {
  const folder = path.join(dir, name);
  fs.mkdirSync(folder);
  PARTS.forEach((title, i) => {
    const tags = { title, album: name, artist: 'Anna Writer', track: i + 1 };
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${300 + i * 200}:duration=${seconds}`,
      ...Object.entries(tags).flatMap(([key, value]) => ['-metadata', `${key}=${value}`]), '-b:a', '64k', path.join(folder, `${i + 1}.mp3`),
    ]);
  });
  return folder;
}

// every part has so many seconds
async function start(t, seconds) {
  const dir = tempDir(t);
  const app = await open(dir, { env: { MAQROS_PICK_FOLDER: recording(dir, 'The Storm', seconds) } });
  const run = (js, ...args) => app.run(TOOLS + js, ...args);
  const id = await run(`const [found] = await core('choose_audio', { folder: true });
    const book = await core('add_audio', { number: found.number, title: found.title, author: found.author });
    await click('a[href="/notes"]'); await until(() => !$('main').innerText.startsWith('All books'));
    await click('a[href="/library"]'); await until(() => titles().includes('The Storm'));
    return book.id;`);
  return { app, run, dir, id };
}

test('a book is listened to, and the sound goes on without its page', { timeout: 100000 }, async (t) => {
  const { app, run, id } = await start(t, 8);
  await app.add(path.join(samples, 'alice-in-wonderland.epub'));
  const first = await run(`await openIt(); return [$('.listen h1').textContent, heading(), isPlaying(), Boolean($('.listen-bar'))]`);
  assert.deepEqual(first, ['The Storm', 'Chapter 1 of 3 · Beginning', false, false]);

  await run(`await click('.listen-play'); await until(() => passed() >= 1); await shelf(); await until(() => $('.listen-bar'));`);
  await new Promise((done) => setTimeout(done, 9000));
  await run(`await click('.listen-bar [aria-label="Pause"]'); await sleep(300);`);
  const { position } = await run(`return core('book', { id: arguments[0] })`, id);
  assert.match(position, /^1:[0-9.]+$/); // the second file

  const [name, seconds, hasBar] = await run(`await click('.listen-bar a'); await until(listen); return [heading(), passed(), Boolean($('.listen-bar:not(.ghost)'))]`);
  assert.equal(name, 'Chapter 2 of 3 · Middle');
  assert.ok(Math.abs(seconds - Number(position.slice(2))) <= 1, `${seconds} for ${position}`);
  assert.equal(hasBar, false);

  // a book with text opens as before, without the bar
  const alice = await run(`await shelf(); return titles().find((title) => title !== 'The Storm')`);
  await app.read(alice);
  assert.equal(await run(`return Boolean($('.listen-bar:not(.ghost)') || listen())`), false);
  await app.toShelf();
  // the bar goes down where it came from
  const leaves = await run(`await sleep(600); await click('.listen-bar [aria-label="Close"]'); await until(() => !$('.listen-bar:not(.ghost)'));
    const ghost = $('.listen-bar.ghost'); const moves = Boolean(ghost?.getAnimations().length); await until(() => !$('.listen-bar')); return moves;`);
  assert.equal(leaves, true);
});

test('chapters, keys, speed and a bookmark that leads back', { timeout: 100000 }, async (t) => {
  const { run, id } = await start(t, 90);
  const seen = await run(`await openIt();
    key('BracketRight'); await until(() => heading().startsWith('Chapter 2'));
    const back = $('.listen-back')?.textContent.trim(); // it was a jump of 90 seconds
    key('ArrowRight'); await until(() => passed() === 30);
    key('ArrowLeft'); await until(() => passed() === 15);
    key('ArrowUp'); await until(() => $('.listen-speed').textContent.includes('1.1'));
    key('KeyB'); await until(() => $('.toast.show'));
    key('BracketLeft'); await until(() => passed() === 0);
    key('Space'); await until(isPlaying); key('Space'); await until(() => !isPlaying());
    const notes = await core('notes', { bookId: arguments[0] });
    return { back, notes: notes.map(({ kind, position, chapter }) => [kind, position, chapter]) };`, id);
  assert.deepEqual(seen, { back: 'Back to 0:00', notes: [['bookmark', '1:15', 'Middle · 1:45']] });

  const after = await run(`await shelf(); await click('a[href="/notes"]');
    await until(() => document.body.innerText.includes('Middle · 1:45'));
    (await until(() => $$('main button').find((one) => (one.getAttribute('aria-label') ?? one.textContent).includes('Middle · 1:45')) ?? $('main [aria-label="Listen from here"]'))).click();
    await until(listen); await until(() => heading().startsWith('Chapter 2')); return passed();`);
  assert.equal(after, 15);
});

test('the page goes down by a finger and by Back, and the library is under it', { timeout: 100000 }, async (t) => {
  const { app, run } = await start(t, 100);
  const touch = `
    const touch = (type, y) => { const e = new Event(type, { bubbles: true, cancelable: true }); e.touches = type === 'touchend' ? [] : [{ clientX: 150, clientY: y }]; $('.listen h1').dispatchEvent(e); return e; };
    const pull = async (till) => { touch('touchstart', 200); for (let y = 200; y <= till; y += 20) { touch('touchmove', y); await sleep(16); } await sleep(150); };`;
  const short = await run(`${touch} await openIt(); await sleep(500); await pull(250);
    const moved = $('.lowering').getBoundingClientRect().top; const under = $('.under .shelf-grid')?.getBoundingClientRect().height ?? 0; touch('touchend'); await until(() => !$('.lowering') && !$('.under'));
    return { moved, under, page: location.pathname.startsWith('/read/'), shown: getComputedStyle($('main .listen')).visibility };`);
  assert.ok(short.moved > 10, `${short.moved}`);
  assert.ok(short.under > 100, `the library lies under the page: ${short.under}`);
  assert.deepEqual([short.page, short.shown], [true, 'visible']);
  await run(`${touch} await pull(460); touch('touchend'); await until(() => $('.shelf-grid')); await until(() => !$('.lowering')); await until(() => $('.listen-bar') && !$('main .listen'));`);
  const back = await run(`await openIt(); await sleep(600); history.back(); await until(() => $('.lowering')); if (!$('.under .shelf-grid')) throw new Error('nothing under the page'); const veil = $('.opening'); await until(() => $('.shelf-grid') && !$('.lowering')); return Boolean(veil);`);
  assert.equal(back, false);
  await app.close();
});

test('the way back after a jump stands between the times', { timeout: 100000 }, async (t) => {
  const { app, run } = await start(t, 200);
  await run('await openIt();');
  await app.resize(400, 860);
  const where = await run(`const range = $('.listen-range');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(range, 150); range.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => $('.listen-back')); await sleep(500);
    const rect = (name) => { const { left, right, top, bottom } = $(name).getBoundingClientRect(); return { left, right, top, bottom }; };
    return { button: rect('.listen-back'), line: rect('.listen-times'), play: rect('.listen-play') };`);
  const middle = ({ left, right }) => (left + right) / 2;
  assert.ok(Math.abs(middle(where.button) - middle(where.play)) < 1, JSON.stringify(where));
  assert.ok(where.button.top >= where.line.top - 1 && where.button.bottom <= where.play.top, JSON.stringify(where));
  await app.close();
});

test('a list of chapters and a place on the slider', { timeout: 100000 }, async (t) => {
  const { run } = await start(t, 90);
  const seen = await run(`await openIt(); await click('.listen [aria-label="Chapters"]');
    const rows = $$('.listen-chapters button').map((row) => [...row.querySelectorAll('span')].map((one) => one.textContent));
    $$('.listen-chapters button')[2].click(); await until(() => heading().startsWith('Chapter 3'));
    type($('.listen-range'), 40); await until(() => passed() === 40);
    return { rows, left: $('.listen-times span:last-child').textContent };`);
  assert.deepEqual(seen, { rows: [['Beginning', '1:30'], ['Middle', '1:30'], ['End', '1:30']], left: '−0:50' });
});

test('the shelf says how much is left, and without the files there is nothing to play', { timeout: 100000 }, async (t) => {
  const { run, dir } = await start(t, 90);
  const card = await run(`await openIt(); key('BracketRight'); await until(() => heading().startsWith('Chapter 2')); await sleep(300); await shelf();
    const book = bookLink((title) => title === 'The Storm').closest('.book');
    await until(() => book.querySelector('.book-progress'));
    return [book.querySelector('.book-progress').textContent, Boolean(book.querySelector('.cover-audio')), await core('books_to_index'), await core('books_to_ask')];`);
  assert.deepEqual(card, ['3 min left', true, [], []]);

  await run(`if ($('.listen-bar')) await click('.listen-bar [aria-label="Close"]');`);
  fs.renameSync(path.join(dir, 'audio'), path.join(dir, 'away'));
  const gone = await run(`await openIt(); return [$('.listen').innerText.includes('The files of this book are not on this device'), Boolean($('.listen-play'))]`);
  assert.deepEqual(gone, [true, false]);

  // the same files bring it back, with its place
  const back = await run(`byText('.listen button', 'Add the files').click(); await until(() => $('.add-audio input[type=checkbox]')); addThem();
    await until(() => $('.listen-play') && !$('.add-audio')); return [heading(), (await core('books')).length]`);
  assert.deepEqual(back, ['Chapter 2 of 3 · Middle', 1]);
});

test('the sound stops under another page, and the bar says why', { timeout: 100000 }, async (t) => {
  const { run, dir } = await start(t, 90);
  await run(`await openIt(); key('BracketRight'); await until(() => heading().startsWith('Chapter 2'));
    await click('.listen-play'); await until(() => passed() >= 1); await shelf(); await until(() => $('.listen-bar'));`);
  fs.renameSync(path.join(dir, 'audio'), path.join(dir, 'away'));
  const said = await run(`await click('.listen-bar [aria-label="Back 15 seconds"]');
    await until(() => $('.listen-bar [role=alert]')); return $('.listen-bar').innerText`);
  assert.match(said, /The files were not found/);
  // the files are back, for example with a cloud
  fs.renameSync(path.join(dir, 'away'), path.join(dir, 'audio'));
  await run(`await click('.listen-bar a'); await until(() => $('.listen-play'));`);
});

test('a place from another device comes to an open page', { timeout: 100000 }, async (t) => {
  const { run, id } = await start(t, 90);
  const shown = await run(`await openIt(); key('BracketRight'); await until(() => heading().startsWith('Chapter 2')); await sleep(300);
    await core('save_progress', { id: arguments[0], position: '2:40', progress: 0.8 });
    window.dispatchEvent(new Event('maqros-sync')); await until(() => heading().startsWith('Chapter 3')); return passed();`, id);
  assert.equal(shown, 40);
});

test('a damaged recording does not stop the others of its folder', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const folder = path.join(dir, 'Shelf');
  fs.mkdirSync(folder);
  recording(folder, 'The Storm', 2);
  fs.writeFileSync(path.join(folder, 'Broken.m4b'), 'not a sound');
  const app = await open(dir, { env: { MAQROS_PICK_FOLDER: folder } });
  const rows = await app.run(`${TOOLS} await addFrom('Audiobook: a folder');
    const rows = $$('.add-audio li').map((row) => [row.querySelector('input').checked, row.querySelector('input').disabled, row.querySelector('[role=alert]')?.textContent ?? '']);
    addThem(); await until(() => titles().includes('The Storm') && !$('.add-audio')); return rows;`);
  assert.deepEqual(rows.map(([checked, disabled]) => [checked, disabled]), [[false, true], [true, false]]);
  assert.match(rows[0][2], /damaged.*Broken\.m4b/);
});

test('a folder becomes one book with its cover, and the second time it is known', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const folder = recording(dir, 'The Storm', 5);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=teal:s=1400x1400', '-frames:v', '1', path.join(folder, 'cover.jpg')]);
  const { run } = await open(dir, { env: { MAQROS_PICK_FOLDER: folder } });
  const offered = await run(`${TOOLS} await addFrom('Audiobook: a folder'); return [fields(), $('.add-audio li').innerText.includes('0:15')]`);
  assert.deepEqual(offered, [['The Storm', 'Anna Writer'], true]);

  const book = await run(`${TOOLS} type($('.add-audio input:not([type=checkbox])'), 'My Storm'); addThem();
    await until(() => !$('.add-audio')); await until(() => titles().includes('My Storm'));
    const [{ id, title, author, hasCover }] = await core('books');
    await until(() => $('.book img')?.naturalWidth);
    return { title, author, hasCover, chapters: (await core('audio', { id })).chapters.length, width: $('.book img').naturalWidth };`);
  assert.deepEqual({ ...book, width: book.width < 1400 }, { title: 'My Storm', author: 'Anna Writer', hasCover: true, chapters: 3, width: true });

  const again = await run(`${TOOLS} await addFrom('Audiobook: a folder'); addThem();
    await until(() => $('.add-audio .error')); return [$('.add-audio .error').textContent, (await core('books')).length]`);
  assert.deepEqual(again, ['this book is already in your library', 1]);
  assert.equal(fs.readdirSync(path.join(dir, 'audio')).length, 1);
});

test('a copy that is stopped leaves neither a book nor files', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const folder = recording(dir, 'The Storm', 5);
  fs.truncateSync(path.join(folder, '3.mp3'), 300_000_000); // empty space at the end, it only makes the copy long
  const { run } = await open(dir, { env: { MAQROS_PICK_FOLDER: folder } });
  const seen = await run(`${TOOLS} let bar = false;
    addEventListener('maqros-audio', () => setTimeout(() => { bar = Boolean($('.add-audio progress')); byText('.add-audio button', 'Cancel')?.click(); }), { once: true });
    await addFrom('Audiobook: a folder'); addThem(); await until(() => !$('.add-audio')); await sleep(500);
    return [bar, (await core('books')).length]`);
  assert.deepEqual(seen, [true, 0]);
  assert.deepEqual(fs.existsSync(path.join(dir, 'audio')) ? fs.readdirSync(path.join(dir, 'audio')) : [], []);
});

test('dropped recordings show the way, and the books between them are added', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const { run } = await open(dir, { env: { MAQROS_PICK_FOLDER: recording(dir, 'The Storm', 5) } });
  const book = fs.readFileSync(path.join(samples, 'alice-in-wonderland.epub')).toString('base64');
  const seen = await run(`${TOOLS} const data = new DataTransfer();
    data.items.add(new File(['x'], '1.mp3')); data.items.add(new File([bytes(arguments[0])], 'alice.epub'));
    const event = new DragEvent('drop', { bubbles: true, cancelable: true }); Object.defineProperty(event, 'dataTransfer', { value: data });
    $('.library').dispatchEvent(event);
    await until(() => titles().length === 1, 20000); await until(() => $('.audio-hint'));
    return [Boolean($('.failed[role=alert]')), $('.audio-hint').innerText.includes('Audiobooks are added from here')];`, book);
  assert.deepEqual(seen, [false, true]);
  await run(`${TOOLS} byText('.audio-hint button', 'Choose a folder').click(); await until(() => $('.add-audio input[type=checkbox]')); await until(() => !$('.audio-hint'));`);
});

test('a recording that another program opens comes into the window of adding', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const { run } = await open(dir, path.join(recording(dir, 'The Storm', 5), '1.mp3'));
  const seen = await run(`${TOOLS} await until(() => $('.add-audio input[type=checkbox]'), 20000); const names = fields(); addThem();
    await until(listen); return [names[1], $('.listen h1').textContent === names[0], (await core('books')).length]`);
  assert.deepEqual(seen, ['Anna Writer', true, 1]);
});

test('a backup and the sync take recordings only when the reader asks', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const shared = tempDir(t); // it may not lie in the folder of the program
  const { run } = await open(dir, { env: { MAQROS_PICK_FOLDER: shared, MAQROS_PICK_FILE: path.join(recording(dir, 'The Storm', 5), '1.mp3') } });
  const none = await run(`${TOOLS} await click('a[href="/settings"]'); await tab('Books and notes'); await until(() => box('With the books')); return Boolean(box('audiobooks'))`);
  assert.equal(none, false);

  const seen = await run(`${TOOLS} await click('a[href="/library"]'); await addFrom('Audiobook: files'); addThem(); await until(() => titles().length === 1);
    await core('choose_books_folder'); await core('set_sync', { on: true });
    await click('a[href="/settings"]'); await tab('Books and notes'); const backup = await until(() => box('audiobooks'));
    const first = [backup.textContent, backup.querySelector('input').checked];
    await click('.settings-row a[href="/library"]'); await until(() => $('dialog') && box('The audiobooks') && !box('The audiobooks').querySelector('input').disabled);
    const sync = box('The audiobooks').textContent; box('The audiobooks').querySelector('input').click();
    await until(() => box('The audiobooks').querySelector('input').checked);
    return [...first, sync, await core('audio_sync')];`);
  assert.match(seen[0], /^With the audiobooks, now \d+ KB$/);
  assert.match(seen[2], /^The audiobooks too, now \d+ KB$/);
  assert.deepEqual([seen[1], seen[3]], [false, true]);
  const shares = () => fs.readdirSync(shared, { recursive: true }).some((name) => name.endsWith('.mp3'));
  for (let i = 0; i < 50 && !shares(); i += 1) await new Promise((done) => setTimeout(done, 100));
  assert.ok(shares());
});

test('a quiet recording is made louder and plays on', { timeout: 100000 }, async (t) => {
  const { run } = await start(t, 20);
  const got = await run(`await openIt();
    const louder = $('select[aria-label="Loudness"]');
    const pick = (value) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(louder, value); louder.dispatchEvent(new Event('change', { bubbles: true })); };
    $('.listen-play').click(); await until(() => passed() >= 1);
    pick('2'); await sleep(300);
    const from = passed(); await until(() => passed() >= from + 2);
    $('.listen-play').click(); await sleep(500); const still = passed(); await sleep(1200);
    const rests = passed() === still;
    $('.listen-play').click(); await until(() => passed() > still + 1);
    await shelf(); await openIt();
    return [isPlaying(), rests, $('select[aria-label="Loudness"]').value, document.querySelector('audio').volume, Boolean($('[role=alert]'))]`);
  assert.deepEqual(got, [true, true, '2', 1, false]);
});
