// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// from reading to knowing: a note gets a question, comes in the review, and leads to a note of another book
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { BOOKS, open, samples, tempDir } from './page.mjs';

test('questions of notes come in the review, notes are linked', { timeout: 90000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[0]));
  await app.run(`const [book] = await core('books');
    await core('add_note', { note: { kind: 'highlight', ebookId: book.id, position: 'epubcfi(/6/4!/4/2)', quote: 'Curiouser and curiouser!' } });
    await core('add_note', { note: { kind: 'thought', text: 'Growing is confusing' } });
    await click('a[href="/notes"]'); await until(() => $$('.note').length === 2);`);

  await app.run(`byText('.note-highlight button', 'Question').click();
    type(await until(() => $('.note textarea')), 'What did Alice cry?');
    await sleep(50); byText('.note button', 'Save').click(); await until(() => $('.note-question'));`);
  assert.equal(await app.run(`return $('.note-highlight .note-question').textContent.trim()`), 'What did Alice cry?');

  await app.run(`byText('.note-highlight button', 'Link').click();
    const box = await until(() => $('.link-list input')); box.click();
    await until(() => $('.link-list input').checked);`);
  await app.run('await sleep(300)'); // the picture is a frame behind
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'link.png'));
  await app.run(`byText('.dialog button', 'Done').click(); await until(() => $$('.note-links').length === 2);`);
  assert.equal(await app.run(`return $('.note-highlight .note-links').textContent.trim()`), 'Growing is confusing');
  assert.match(await app.run(`return $('.note-thought .note-links').textContent`), /What did Alice cry\? · Alice/);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'notes.png'));

  // the map: a book, its note, and one curve to the thought. a closed book keeps the curve
  const map = await app.run(`byText('.filters button', 'Map').click(); await until(() => $('.map-links path')?.getTotalLength() > 50);
    return { books: $$('.map-book').length, notes: $$('.map-note').map((one) => one.textContent), curves: $$('.map-links path').length };`);
  assert.deepEqual(map, { books: 2, notes: ['Growing is confusing', 'What did Alice cry?'], curves: 1 });
  await app.run('await sleep(300)');
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'map.png'));
  await app.run(`const old = $('.map-links path').getAttribute('d'); $$('.map-book')[1].click();
    await until(() => $$('.map-note').length === 1 && $('.map-links path') && $('.map-links path').getAttribute('d') !== old);
    byText('.filters button', 'List').click(); await until(() => $$('.note').length === 2);`);

  await app.run(`(await until(() => byText('a', 'Review 1'))).click(); await until(() => $('.review'));`);
  assert.equal(await app.run(`return $('.review h2').textContent`), 'What did Alice cry?');
  assert.equal(await app.run(`return $('.review blockquote')`), null);
  await app.run(`byText('button', 'Show the answer').click(); await until(() => $('.review blockquote'));`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'question.png'));
  await app.run(`$$('.review-buttons button')[3].click(); await until(() => $('.empty'));`);

  // the link of the thought opens the book at the quote, and the link of the quote goes back
  await app.run(`await click('a[href="/notes"]'); (await until(() => $('.note-thought .note-links a'))).click(); await until(() => $('.reader'));
    await click('[aria-label="Contents and notes"]'); (await until(() => byText('.reader-panel button', 'Marks'))).click();
    (await until(() => $('.note-links a'))).click(); await until(() => $('.note-focused'));`);
  assert.match(await app.run(`return $('.note-focused').textContent`), /Growing is confusing/);
});

// draws a rectangle, the numbers are parts of the element that finds(). from = to is a press
const DRAW = `const draw = async (box, from, to) => {
    const layer = await until(() => $('.cut-layer'));
    layer.setPointerCapture = () => {}; // there is no real mouse here
    const at = ([x, y]) => ({ bubbles: true, button: 0, pointerId: 1, clientX: box.left + box.width * x, clientY: box.top + box.height * y });
    layer.dispatchEvent(new PointerEvent('pointerdown', at(from))); await sleep(50);
    layer.dispatchEvent(new PointerEvent('pointermove', at(to))); await sleep(50);
    layer.dispatchEvent(new PointerEvent('pointerup', at(to)));
  };
  const frames = () => view().renderer.getContents().filter(({ doc }) => doc?.defaultView).map(({ doc }) => doc.defaultView.frameElement);
  const pictureSize = async (selector) => { const image = await until(() => $(selector)?.naturalWidth && $(selector)); return [image.naturalWidth, image.naturalHeight]; };
`;

test('a formula cut out of a page becomes a card', { timeout: 110000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(...[BOOKS[3], BOOKS[4], BOOKS[5], BOOKS[0]].map((name) => path.join(samples, name)));
  const books = await app.run(`return (await core('books')).map(({ title, format }) => ({ title, format }))`);
  assert.equal(books.length, 4);

  for (const { title, format } of books.filter((book) => book.format !== 'epub')) {
    await app.read(title);
    const size = await app.run(`${DRAW}
      await until(() => frames().some((frame) => frame.getBoundingClientRect().height > 100));
      await more('Cut out a picture');
      const stage = $('.reader-stage').getBoundingClientRect();
      const frame = frames().map((one) => one.getBoundingClientRect()).find((box) => box.width && box.left < stage.right && box.right > stage.left);
      await draw(frame, [0.25, 0.2], [0.5, 0.3]);
      await draw(frame, [0.5, 0.3], [0.75, 0.4]); // the corner is pulled, it is not a new frame
      const cut = $('.cut-box').getBoundingClientRect();
      if (Math.abs(cut.width / frame.width - 0.5) > 0.03) throw new Error('the frame is ' + cut.width / frame.width);
      byText('.cut-layer button', 'Card').click();
      const size = await pictureSize('.dialog .note-picture');
      return [...size, frame.width * 0.5 / (frame.height * 0.2)];`);
    // a comic has its own size, it cannot be drawn sharper: the first page is 440 pixels wide
    assert.ok(format === 'cbz' ? Math.abs(size[0] - 220) < 3 : size[0] > 300, `${format}: the picture is sharp, ${size}`);
    assert.ok(Math.abs(size[0] / size[1] - size[2]) < 0.05, `${format}: the shape is the same, ${size}`);
    if (process.env.SHOTS) await app.run('await sleep(400)').then(() => app.screenshot(path.join(process.env.SHOTS, `cut-${format}.png`)));
    await app.run(`type($('.dialog textarea'), 'What is on the page?'); await sleep(50);
      byText('.dialog button', 'Save').click(); await until(() => !$('.dialog') && !$('.cut-layer'));`);
    await app.toShelf();
  }

  // in a flowing text a press takes the whole picture, and Esc leaves the mode
  await app.read(books.find((book) => book.format === 'epub').title);
  await app.run(`${DRAW}
    const shown = () => { // a picture of the text that is on the screen now
      const stage = $('.reader-stage').getBoundingClientRect();
      for (const { doc } of view().renderer.getContents()) for (const image of doc.querySelectorAll('img, svg')) {
        const [frame, box] = [doc.defaultView.frameElement.getBoundingClientRect(), image.getBoundingClientRect()];
        const inside = { left: frame.left + box.left, top: frame.top + box.top, width: box.width, height: box.height };
        const middle = inside.left + inside.width / 2;
        if (box.width > 20 && middle > stage.left && middle < stage.right) return inside;
      }
    };
    for (let i = 0; i < 40 && !shown(); i++) { await view().next(); await sleep(150); }
    const box = await until(shown);
    await more('Cut out a picture'); await until(() => $('.cut-layer'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); await until(() => !$('.cut-layer'));
    await sleep(500); await more('Cut out a picture'); (await until(() => byText('.cut-layer button', 'Cancel'))).click(); await until(() => !$('.cut-layer'));
    await sleep(500); await more('Cut out a picture');
    await draw(box, [0.5, 0.5], [0.5, 0.5]);
    (await until(() => byText('.cut-layer button', 'Card'))).click();
    await pictureSize('.dialog .note-picture');
    byText('.dialog button', 'Save').click(); await until(() => !$('.dialog'));`);
  await app.toShelf();

  const notes = await app.run(`return await core('notes')`);
  assert.equal(notes.filter((note) => note.hasPicture && note.position).length, 4);
  await app.run(`${DRAW} await click('a[href="/notes"]'); await until(() => $$('.note').length === 4);
    await pictureSize('.note .note-picture');`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'cut-notes.png'));
  await app.run(`${DRAW} (await until(() => byText('a', 'Review 3'))).click(); await until(() => $('.review'));
    if ($('.review .note-picture')) throw new Error('the answer is seen too early');
    byText('button', 'Show the answer').click(); await pictureSize('.review .note-picture');`);
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'cut-review.png'));
});

test('the map keeps the order of the text and closes a chapter', { timeout: 60000 }, async (t) => {
  const app = await open(tempDir(t));
  await app.add(path.join(samples, BOOKS[0]));
  const map = await app.run(`const [book] = await core('books');
    const add = (chapter, place, quote, color) => core('add_note', { note: { kind: 'highlight', ebookId: book.id, position: 'epubcfi(/6/' + place + ')', chapter, quote, color } });
    await add('CHAPTER X. The Lobster Quadrille', '10!/4/2', 'Will you, won’t you, will you, won’t you, will you join the dance?', 'pink');
    const one = await add('CHAPTER II. The Pool of Tears', '8!/4/12', 'I wish I hadn’t cried so much! said Alice, as she swam about, trying to find her way out.', 'blue');
    await add('CHAPTER II. The Pool of Tears', '8!/4/2', 'Curiouser and curiouser!', 'yellow');
    const two = await add('CHAPTER XII. Alice’s Evidence', '12!/4/2', 'Who cares for you?', 'green');
    await core('add_note', { note: { kind: 'bookmark', ebookId: book.id, position: 'epubcfi(/6/2!/4)' } });
    await core('link_notes', { id: one.id, other: two.id, on: true });
    await click('a[href="/notes"]'); (await until(() => $$('.note').length === 5 && byText('.filters button', 'Map'))).click(); await until(() => $('.map-links path'));
    return $$('.map-chapter span, .map-note span').map((node) => node.textContent.slice(0, 12));`);
  assert.deepEqual(map, ['Bookmark', 'CHAPTER II. ', 'Curiouser an', 'I wish I had', 'CHAPTER X. T', 'Will you, wo', 'CHAPTER XII.', 'Who cares fo']);
  await app.run('await sleep(300)');
  if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'map-chapters.png'));
  await app.run(`$('.map-chapter').click(); await until(() => $$('.map-note').length === 3 && $('.map-links path'));
    byText('.map-note span', 'Who cares for you?').click(); await until(() => $('.reader'));`);
});
