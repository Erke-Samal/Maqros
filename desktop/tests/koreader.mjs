// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/koreader.mjs, the plugin in koreader/ inside of a real KOReader.
// KOREADER = the folder with its reader.lua, without it there is nothing to test
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { open, samples, tempDir } from './page.mjs';

const KOREADER = process.env.KOREADER;
const plugin = path.resolve(import.meta.dirname, '../../koreader/maqros.koplugin');

// the letters of a text and of the place where the app shows it
const TOOLS = `
  const squeeze = (text) => text.replace(/[\\s\\u00AD]+/g, '');
  const at = async (cfi) => {
    const { index, anchor } = view().resolveCFI(cfi);
    const doc = await view().book.sections[index].createDocument();
    return squeeze(anchor(doc).toString());
  };
  const cfiOf = async (index, quote) => {
    const doc = await view().book.sections[index].createDocument();
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      const start = node.data.indexOf(quote);
      if (start < 0) continue;
      const range = doc.createRange(); range.setStart(node, start); range.setEnd(node, start + quote.length);
      return view().getCFI(index, range);
    }
    throw new Error('no ' + quote + ' in ' + index);
  };
`;

async function koreader(home, book, commands) {
  const settings = path.join(home, 'settings.reader.lua');
  if (!fs.existsSync(settings)) {
    fs.mkdirSync(path.join(home, 'patches'), { recursive: true });
    fs.mkdirSync(path.join(home, 'plugins'));
    for (const when of [1, 2]) fs.copyFileSync(path.join(import.meta.dirname, 'koreader.lua'), path.join(home, `patches/${when}-test.lua`));
    fs.symlinkSync(plugin, path.join(home, 'plugins/maqros.koplugin'));
    fs.writeFileSync(settings, 'return { ["quickstart_shown_version"] = 999999999999, ["color_rendering"] = true, ["language"] = "en" }');
  }
  const answer = path.join(home, 'answer.json');
  fs.rmSync(answer, { force: true });
  const env = {
    ...process.env, KO_MULTIUSER: '1', KO_HOME: home, SDL_VIDEODRIVER: 'dummy', SDL_VIDEO_DRIVER: 'dummy', MAQROS_DO: commands, MAQROS_ANSWER: answer,
  };
  const child = spawn('./luajit', ['reader.lua', book], { cwd: KOREADER, env, timeout: 40000 });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { log += text; });
  await new Promise((resolve) => { child.once('close', resolve); });
  if (process.env.VERBOSE) console.log(log);
  assert.ok(fs.existsSync(answer), log.slice(-3000));
  const { value, failed, list } = JSON.parse(fs.readFileSync(answer, 'utf8'));
  assert.ok(!failed, `${value}\n${log.slice(-2000)}`);
  assert.ok(!/Maqros: |maqros.koplugin.*error/.test(log), log);
  return { value, list };
}

const only = (list, text) => list.find((item) => (item.quote ?? item.text) === text);

for (const [name, quotes, mine] of [
  ['alice-in-wonderland.epub', [[2, 'Alice was beginning to get very tired'], [6, 'I kept all my limbs very supple']], 'How cheerfully he seems'],
  ['calculus-made-easy.pdf', [[20, 'we either alter it or imagine it to be altered']], 'anywhere'],
  ['foundations-of-geometry.djvu', [[19, 'it is of interest to investigate the question']], 'commutative'],
]) {
  test(`KOReader and ${name}`, { timeout: 170000, skip: !KOREADER && 'set KOREADER to test it' }, async (t) => {
    const dir = tempDir(t);
    const home = path.join(dir, 'koreader');
    const folder = path.join(tempDir(t), 'my books');
    fs.mkdirSync(folder);
    let app = await open(dir, { env: { MAQROS_PICK_FOLDER: folder } });
    const run = (js, ...args) => app.run(`${TOOLS} try { ${js} } catch (error) { throw new Error(error.message ?? JSON.stringify(error)); }`, ...args);
    await app.add(path.join(samples, name));
    const [title] = await app.run('return titles()');
    await app.read(title);
    const ids = await run(`const [{ id }] = await core('books');
      for (const [index, quote] of arguments[0]) {
        const position = view().isFixedLayout ? view().getCFI(index) : await cfiOf(index, quote);
        await core('add_note', { note: { kind: 'highlight', ebookId: id, position, quote, color: 'green', text: 'from the app' } });
      }
      await core('add_note', { note: { kind: 'bookmark', ebookId: id, position: view().getCFI(5) } });
      await core('choose_books_folder'); await core('set_sync', { on: true }); await core('sync_now');
      return (await core('notes', { bookId: null })).map((note) => note.id);`, quotes);
    await app.close();
    const book = fs.readdirSync(folder).find((file) => file.endsWith(path.extname(name)));

    // notes of the app are in KOReader at their words
    const first = await koreader(home, path.join(folder, book), `
      mark(${JSON.stringify(mine)}, "blue", "from KOReader")
      find(${JSON.stringify(quotes[0][1])}).note = "changed in KOReader"
      ui:handleEvent(require("ui/event"):new("GotoPercent", 50))
      local db = require("lua-ljsqlite3/init").open(require("datastorage"):getSettingsDir() .. "/vocabulary_builder.sqlite3")
      db:exec("CREATE TABLE IF NOT EXISTS title (id INTEGER, name TEXT); CREATE TABLE IF NOT EXISTS vocabulary (word TEXT, title_id INTEGER, create_time INTEGER, due_time INTEGER, review_time INTEGER, prev_context TEXT, next_context TEXT, highlight TEXT)")
      local statement = db:prepare("INSERT INTO title (id, name) VALUES (77, ?)")
      statement:reset():bind(ui.doc_props.display_title):step()
      db:exec("INSERT INTO vocabulary (word, title_id, create_time, due_time, review_time, prev_context, next_context, highlight) VALUES ('Curious', 77, 1766800000, 1766800000, 1766800000, 'How ', ' it is', 'curious')")
      db:close()`);
    assert.equal(first.list.length, quotes.length + 2, JSON.stringify(first.list));
    for (const [, quote] of quotes) {
      const item = only(first.list, quote);
      assert.equal(item.color, 'green');
      if (item.there) assert.equal(item.there.replace(/\s+/g, ''), quote.replace(/\s+/g, ''));
      else assert.ok(item.boxes > 0);
    }

    // and back
    app = await open(dir);
    await app.read(title);
    const notes = await run(`await core('sync_now'); const notes = await core('notes', { bookId: null });
      for (const note of notes) if (note.kind === 'highlight' && !view().isFixedLayout) note.there = await at(note.position); return notes;`);
    assert.equal(notes.length, quotes.length + 2);
    const [word] = await run(`return core('words')`);
    assert.deepEqual([word.word, word.sentence], ['Curious', 'How curious it is']);
    const states = fs.readdirSync(path.join(folder, 'maqros-sync')).filter((file) => file.includes('reading_state'))
      .flatMap((file) => fs.readFileSync(path.join(folder, 'maqros-sync', file), 'utf8').trim().split('\n').slice(1).map((line) => JSON.parse(line)));
    const place = states.toSorted((a, b) => b.updated_at - a.updated_at)[0];
    assert.ok(Math.abs(place.progress - 0.5) < 0.05, JSON.stringify(states));
    const made = only(notes, mine);
    assert.equal(made.color, 'blue');
    assert.equal(made.text, 'from KOReader');
    if (made.there) assert.equal(made.there, mine.replace(/\s+/g, ''));
    assert.equal(only(notes, quotes[0][1]).text, 'changed in KOReader');
    if (made.there) {
      await run(`await view().goTo(arguments[0]); await sleep(500)`, made.position);
      if (process.env.SHOTS) await app.screenshot(path.join(process.env.SHOTS, 'from-koreader.png'));
    }

    // what is deleted here goes away there, and the other way round
    await run(`await core('delete_note', { id: arguments[0] }); await core('sync_now');`, made.id);
    await app.close();
    const second = await koreader(home, path.join(folder, book), `
      local _, i = find(${JSON.stringify(quotes[0][1])})
      ui.bookmark:removeItemByIndex(i)`);
    assert.equal(only(second.list, mine), undefined);
    app = await open(dir);
    const left = await app.run(`await core('sync_now'); return (await core('notes', { bookId: null })).map((note) => note.id)`);
    assert.equal(left.length, ids.length - 1);
    assert.ok(left.every((id) => ids.includes(id)));

    // under a password nothing is read or written
    await app.run(`await core('set_sync_password', { password: 'a long password' })`);
    await app.close();
    const files = () => fs.readdirSync(path.join(folder, 'maqros-sync')).map((file) => [file, fs.statSync(path.join(folder, 'maqros-sync', file)).mtimeMs]);
    const before = files();
    const third = await koreader(home, path.join(folder, book), `ui.annotation.annotations[1].note = "new"; return select(2, ui.maqros:exchange(false))`);
    assert.equal(third.value, 'locked');
    assert.deepEqual(files(), before);
  });
}
