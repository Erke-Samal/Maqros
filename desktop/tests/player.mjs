// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// node --test desktop/tests/player.mjs, reading aloud as a player: the sleep timer and the buttons of the system.
// busctl stands for headphones and for the panel of the desktop
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { open, samples, tempDir } from './page.mjs';

const TOOLS = `
  const key = (code) => document.dispatchEvent(new KeyboardEvent('keydown', { key: code.at(-1).toLowerCase(), code, bubbles: true, cancelable: true }));
  const bar = () => $('.auto-bar');
  const button = (label) => bar()?.querySelector('[aria-label="' + label + '"]');
  const timer = () => bar().querySelector('select');
  const set = (value) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(timer(), value); timer().dispatchEvent(new Event('change', { bubbles: true })); };
`;

async function start(t, file = 'alice-in-wonderland.epub') {
  const dir = tempDir(t);
  const programs = path.join(dir, 'programs');
  const heard = path.join(dir, 'heard');
  fs.mkdirSync(programs);
  fs.writeFileSync(heard, '');
  fs.writeFileSync(path.join(programs, 'spd-say'), `#!/bin/sh
[ "$1" = --cancel ] || { printf '%s\\n' "$7" >> '${heard}'; exec sleep 0.3; }
`, { mode: 0o755 });
  const app = await open(dir, { env: { PATH: `${programs}:${process.env.PATH}` } });
  await app.add(path.join(samples, file));
  const [title] = await app.run('return titles()');
  await app.read(title);
  return {
    app, title,
    run: (js) => app.run(TOOLS + js),
    lines: () => fs.readFileSync(heard, 'utf8').split('\n').filter(Boolean),
    ...panel(app),
  };
}

// what the panel of the desktop and headphones do
function panel(app) {
  const bus = (...args) => execFileSync('busctl', [`--address=${app.bus}`, '--json=short', ...args], { encoding: 'utf8', timeout: 5000 });
  const at = ['org.mpris.MediaPlayer2.maqros', '/org/mpris/MediaPlayer2'];
  return {
    names: () => JSON.parse(bus('list')).map(({ name }) => name).filter((name) => name.startsWith('org.mpris.') && !name.endsWith('playerctld')),
    players: () => JSON.parse(bus('list')).filter(({ name }) => name === at[0]).length,
    press: (what, ...args) => bus('call', ...at, 'org.mpris.MediaPlayer2.Player', what, ...args),
    get: (name, part = '.Player') => JSON.parse(bus('get-property', ...at, `org.mpris.MediaPlayer2${part}`, name)).data,
  };
}

const order = (lines) => [...new Set(lines)]; // as in the book: the first time all are read one after another
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, what) {
  for (const end = Date.now() + 10000; Date.now() < end; await wait(50)) if (await check()) return;
  throw new Error(`waited too long: ${what}`);
}

test('the buttons of the system', { timeout: 100000 }, async (t) => {
  const it = await start(t);
  assert.equal(it.players(), 0);
  await it.run(`await view().goTo(4); await sleep(300); key('KeyS'); await until(bar);`);
  await until(() => it.players() === 1, 'the player');
  assert.equal(it.get('Identity', ''), 'Maqros');
  await until(() => it.get('PlaybackStatus') === 'Playing', 'it plays');
  const about = it.get('Metadata');
  assert.equal(about['xesam:title'].data, it.title);
  assert.match(about['xesam:artist'].data[0], /Carroll/);
  assert.ok(fs.statSync(new URL(about['mpris:artUrl'].data)).size > 0);

  await until(() => it.lines().length > 4, 'five sentences');
  it.press('PlayPause');
  await it.run(`await until(() => button('Go on'))`);
  await until(() => it.get('PlaybackStatus') === 'Paused', 'the pause');
  const before = it.lines();
  await wait(700);
  assert.equal(it.lines().length, before.length);
  it.press('Pause'); // a second pause does not start it
  await wait(300);
  assert.equal(it.get('PlaybackStatus'), 'Paused');

  // a step begins to speak
  it.press('Previous');
  await until(() => it.lines().length > before.length, 'the sentence before');
  assert.equal(it.lines()[before.length], before.at(-2));
  it.press('Pause');
  await until(() => it.get('PlaybackStatus') === 'Paused', 'the pause');
  const known = it.lines();
  it.press('Next');
  await until(() => it.lines().length > known.length, 'the next sentence');
  assert.equal(it.lines()[known.length], order(it.lines())[order(known).indexOf(known.at(-1)) + 1]);

  // three quick presses are three steps
  it.press('Pause');
  await until(() => it.get('PlaybackStatus') === 'Paused', 'the pause');
  const last = it.lines();
  await it.run(`for (let i = 0; i < 3; i++) button('The sentence before').click();`);
  const third = order(last)[order(last).indexOf(last.at(-1)) - 3];
  await until(() => it.lines().slice(last.length).includes(third), 'three steps'); // the first press can be heard for a moment

  await it.app.resize(360, 720);
  const [left, right, width] = await it.run(`set('chapter'); await sleep(1000); const place = bar().getBoundingClientRect(); return [place.left, place.right, innerWidth];`);
  if (process.env.SHOTS) await it.app.screenshot(path.join(process.env.SHOTS, 'narrow.png'));
  assert.ok(left >= 0 && right <= width, `the bar is on the screen: ${left} ${right} of ${width}`);
  await it.app.resize(1280, 800);

  it.press('Stop');
  await it.run(`await until(() => !bar())`);
  await until(() => it.players() === 0, 'the end of the player');
  await it.run(`key('KeyS'); await until(bar)`); // and once more
  await until(() => it.players() === 1, 'the player again');
  await it.app.toShelf();
  await until(() => it.players() === 0, 'the book is closed');
});

// the panel takes its colors from the picture, so a cover stands on the color of the theme, and a book without one gets the drawn cover
for (const file of ['alice-in-wonderland.epub', 'time-machine.fb2']) {
  test(`the picture in the player has the cover and the color of the theme: ${file}`, { timeout: 60000 }, async (t) => {
    const it = await start(t, file);
    await it.run(`await view().goTo(3); await sleep(300); key('KeyS'); await until(bar);`);
    const picture = () => it.players() === 1 && it.get('Metadata')['mpris:artUrl']?.data;
    const dots = (place) => [...execFileSync('ffmpeg', ['-loglevel', 'error', '-i', fileURLToPath(picture()), '-vf', `format=rgb24,crop=${place}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 })]; // at first it can be the whole cover
    await until(() => picture() && dots('iw:ih:0:0').length === 512 * 512 * 3, 'a square picture');
    if (process.env.SHOTS) fs.copyFileSync(fileURLToPath(picture()), path.join(process.env.SHOTS, `art-${file}.jpg`));
    const theme = await it.run(`const color = getComputedStyle(document.documentElement).getPropertyValue('--window').trim(); return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));`);
    const corner = dots('1:1:4:4');
    assert.ok(corner.every((part, i) => Math.abs(part - theme[i]) < 6), `${corner} is not ${theme}`);
    const middle = dots('1:1:200:400');
    assert.ok(middle.some((part, i) => Math.abs(part - theme[i]) > 20), 'there is a cover');
  });
}

test('the sleep timer counts only the time of the voice', { timeout: 100000 }, async (t) => {
  const it = await start(t);
  // the clock of the page is 300 times faster: 15 minutes are 3 seconds
  await it.run(`const now = Date.now; const begin = now(); Date.now = () => begin + (now() - begin) * 300;
    await view().goTo(4); await sleep(300); key('KeyS'); await until(bar); set('15'); await until(() => timer().value === '15');
    await sleep(1000); button('Pause').click(); await until(() => button('Go on')); await sleep(200);
    const left = Number(timer().value); if (!(left > 5 && left < 14)) throw new Error('left ' + left);
    await sleep(3000); if (Number(timer().value) !== left) throw new Error('it went on in the pause');
    button('Go on').click(); await until(() => button('Pause')); await until(() => button('Go on'), 6000);
    if (timer().value !== '0') throw new Error('the timer stayed');`);
  if (process.env.SHOTS) await it.app.screenshot(path.join(process.env.SHOTS, 'player.png'));
  await until(() => it.get('PlaybackStatus') === 'Paused', 'it sleeps'); // headphones can wake it
  const count = it.lines().length;
  it.press('Play');
  await until(() => it.lines().length > count + 1, 'the voice again');
});

test('the end of the chapter, with a window that nobody sees', { timeout: 100000 }, async (t) => {
  const it = await start(t);
  await it.run(`await view().goTo(4); await sleep(300); await view().renderer.nextSection(); await sleep(300); await view().renderer.prevSection(); await sleep(500);
    window.chapter = view().lastLocation.tocItem?.label; key('KeyS'); await until(bar); set('chapter'); await until(() => timer().value === 'chapter');`);
  await it.app.minimize();
  assert.equal(await it.run(`await sleep(300); return document.hidden`), true);
  const result = await it.run(`await until(() => button('Go on'), 60000); await sleep(500);
    return { before: window.chapter, now: view().lastLocation.tocItem?.label, timer: timer().value };`);
  assert.notEqual(result.now, result.before);
  assert.equal(result.timer, '0');
  const lines = it.lines();
  assert.ok(lines.length > 2);
  it.press('Play'); // the next chapter begins, nothing of it was read before
  await until(() => it.lines().length > lines.length, 'the next chapter');
  assert.ok(!lines.includes(it.lines()[lines.length]));
});

test('an audiobook in the panel of the system: its chapter, its place and jumps', { timeout: 100000 }, async (t) => {
  const dir = tempDir(t);
  const folder = path.join(dir, 'The Storm');
  fs.mkdirSync(folder);
  for (const [i, seconds, title] of [[1, 90, 'Beginning'], [2, 60, 'End']]) {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `sine=duration=${seconds}`, '-metadata', `title=${title}`, '-metadata', 'album=The Storm', '-metadata', `track=${i}`, '-b:a', '64k', path.join(folder, `${i}.mp3`)]);
  }
  const app = await open(dir, { env: { MAQROS_PICK_FOLDER: folder } });
  const it = panel(app);
  await app.run(`const [found] = await core('choose_audio', { folder: true });
    await core('add_audio', { number: found.number, title: found.title, author: 'Anna Writer' });
    await click('a[href="/notes"]'); await sleep(500); await click('a[href="/library"]');
    (await until(() => bookLink((title) => title === 'The Storm'))).click(); await click('.listen-play');`);
  const place = () => it.get('Position') / 1e6;
  const near = (seconds, what) => until(() => Math.abs(place() - seconds) < 2.5, `${what}: ${seconds}`);
  const passed = () => app.run(`return $('.listen-times span').textContent.split(':').reduce((sum, one) => sum * 60 + Number(one), 0)`);

  await until(() => it.players() === 1 && it.get('PlaybackStatus') === 'Playing' && place() > 2, 'it plays');
  await wait(1500);
  const about = it.get('Metadata');
  assert.equal(about['xesam:title'].data, 'Beginning');
  assert.deepEqual(about['xesam:artist'].data, ['The Storm']);
  assert.ok(Math.abs(about['mpris:length'].data / 1e6 - 90) < 1, String(about['mpris:length'].data));
  assert.equal(it.get('CanSeek'), true);
  assert.ok(Math.abs(await passed() - place()) < 2);
  assert.deepEqual(it.names(), ['org.mpris.MediaPlayer2.maqros']); // one player, not a second one from WebKit

  it.press('Seek', 'x', '30000000');
  await until(() => place() > 32, 'half a minute further');
  assert.ok(Math.abs(await passed() - place()) < 2);
  it.press('PlayPause');
  await until(() => it.get('PlaybackStatus') === 'Paused', 'the pause');
  const still = place();
  await wait(1200);
  assert.equal(place(), still);

  const track = about['mpris:trackid'].data;
  it.press('SetPosition', 'ox', track, '10000000');
  await near(10, 'the place');
  assert.ok(Math.abs(await passed() - 10) < 2);
  it.press('SetPosition', 'ox', '/another/track', '50000000'); // the panel was late
  it.press('SetPosition', 'ox', track, '500000000');
  await wait(500);
  await near(10, 'nothing has changed');

  // over the end of the chapter
  it.press('Seek', 'x', '85000000');
  await until(() => it.get('Metadata')['xesam:title'].data === 'End', 'the next chapter');
  await near(5, 'its beginning');
  assert.notEqual(it.get('Metadata')['mpris:trackid'].data, track);
  it.press('Seek', 'x', '--', '-500000000');
  await until(() => it.get('Metadata')['xesam:title'].data === 'Beginning', 'the beginning');

  it.press('Stop');
  await until(() => it.players() === 0, 'the end of the player');
});
