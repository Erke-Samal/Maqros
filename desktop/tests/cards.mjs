// SPDX-License-Identifier: AGPL-3.0-or-later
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
