// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import assert from 'node:assert/strict';
import test from 'node:test';
import { createControl } from '../src/listen/control.js';

// an <audio> without a sound: its time goes only in play(seconds) of the test
class FakeSound extends EventTarget {
  #src = '';
  currentTime = 0;
  duration = NaN;
  playbackRate = 1;
  volume = 1;
  paused = true;
  ended = false;
  lengths = [100, 150, 300];

  get src() { return this.#src; }

  set src(value) {
    this.#src = value;
    Object.assign(this, { currentTime: 0, duration: NaN, playbackRate: 1, paused: true, ended: false });
    if (!value) return;
    setImmediate(() => {
      this.duration = this.lengths[Number(value.at(-1))];
      this.dispatchEvent(new Event('loadedmetadata'));
    });
  }

  removeAttribute() { this.src = ''; }
  load() {}
  async play() { this.paused = false; this.ended = false; }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
}

const settle = async () => { for (let i = 0; i < 6; i += 1) await new Promise((done) => setImmediate(done)); };

async function start({ position = null, progress = 0, audio = {}, loud, gains, ...more } = {}) {
  const world = { time: 1_700_000_000_000, calls: [], sound: new FakeSound(), kept: [], book: { id: 'b', title: 'Dune', position, progress }, missing: false };
  world.audio = {
    parts: [{ seconds: 100 }, { seconds: 150 }, { seconds: 300 }],
    chapters: [{ title: 'One', part: 0, start: 0 }, { title: 'Two', part: 0, start: 60 }, { title: 'Three', part: 1, start: 0 }, { title: 'Four', part: 2, start: 0 }],
    speed: 1, here: true, listenedAt: null, ...audio,
  };
  const note = (name) => async (...args) => { world.calls.push([name, ...args]); };
  const api = {
    getEbook: async () => { if (world.gone) throw Object.assign(new Error('gone'), { status: 404 }); return { ...world.book }; },
    getAudio: async () => structuredClone(world.audio),
    audioUrl: async (id, part) => { if (world.missing) throw Object.assign(new Error('no'), { status: 410 }); return `http://127.0.0.1/${id}/${part}`; },
    saveProgress: async (id, text, share) => {
      if (world.gone) throw Object.assign(new Error('gone'), { status: 404 });
      world.calls.push(['saveProgress', id, text, share]);
      Object.assign(world.book, { position: text, progress: share });
      world.audio.listenedAt = world.time;
    },
    setPartSeconds: note('setPartSeconds'), setAudioSpeed: note('setAudioSpeed'), addListening: note('addListening'),
    ...more,
  };
  world.control = createControl({ sound: world.sound, loud, gains, api, now: () => world.time, history: { load: () => world.kept, save: (id, list) => { world.kept = list; } } });
  world.of = (name) => world.calls.filter(([call]) => call === name).map(([, ...args]) => args);
  world.state = () => world.control.get();
  world.wait = (seconds) => { world.time += seconds * 1000; };
  // the sound goes, four events a second like in a browser
  world.play = async (seconds) => {
    for (let i = 0; i < seconds * 4; i += 1) {
      world.wait(0.25);
      const { sound } = world;
      if (sound.paused) continue;
      sound.currentTime = Math.min(sound.duration, sound.currentTime + 0.25 * sound.playbackRate);
      sound.dispatchEvent(new Event('timeupdate'));
      if (sound.currentTime >= sound.duration) {
        Object.assign(sound, { ended: true, paused: true });
        sound.dispatchEvent(new Event('pause'));
        sound.dispatchEvent(new Event('ended'));
      }
      if (sound.paused) await settle();
    }
    await settle();
  };
  await world.control.open(world.book);
  await settle();
  return world;
}

async function playing(options) {
  const world = await start(options);
  await world.control.toggle();
  await settle();
  return world;
}

test('it opens where the reader stopped and is silent until the button', async () => {
  const w = await start({ position: '1:40' });
  assert.deepEqual(w.state().place, { part: 1, seconds: 40 });
  assert.equal(w.state().playing, false);
  assert.equal(w.sound.src, '');
  await w.control.toggle();
  await settle();
  assert.equal(w.sound.currentTime, 40);
  assert.equal(w.state().playing, true);
});

test('the place is saved every 10 seconds and at a pause', async () => {
  const w = await playing();
  await w.play(25);
  assert.equal(w.of('saveProgress').length, 2);
  await w.control.toggle();
  await settle();
  assert.deepEqual(w.of('saveProgress').at(-1), ['b', '0:25', 25 / 550]);
  assert.equal(w.of('saveProgress').length, 3);
});

test('the player knows the length better than the file says', async () => {
  const w = await start();
  w.sound.lengths = [180, 150.4, 300];
  await w.control.toggle();
  await settle();
  assert.deepEqual(w.of('setPartSeconds'), [['b', 0, 180]]);
  assert.deepEqual(w.state().audio.parts.map(({ seconds }) => seconds), [180, 150, 300]);
  await w.control.seek(200);
  await settle();
  assert.equal(w.of('setPartSeconds').length, 1); // less than a second is not worth it
});

test('a pause of two minutes goes 5 seconds back, at any speed', async () => {
  for (const speed of [1, 2]) {
    const w = await playing({ position: '1:40', audio: { speed } });
    await w.control.toggle();
    w.wait(120);
    await w.control.toggle();
    await settle();
    assert.equal(w.sound.currentTime, 35, String(speed));
    assert.equal(w.sound.playbackRate, speed);
  }
});

test('the place chosen in a pause is not moved back', async () => {
  const w = await playing({ position: '1:40' });
  await w.control.toggle();
  w.wait(600);
  await w.control.seek(400);
  await w.control.toggle();
  await settle();
  assert.deepEqual(w.state().place, { part: 2, seconds: 150 });
});

test('another device went on while this one was silent', async () => {
  const w = await playing({ position: '1:40' });
  await w.control.toggle();
  await settle();
  w.wait(120);
  Object.assign(w.book, { position: '2:40' });
  w.audio.listenedAt = w.time - 100_000;
  await w.control.toggle();
  await settle();
  assert.deepEqual(w.state().place, { part: 2, seconds: 35 });
  assert.ok(w.sound.src.endsWith('/2'));
});

// this device is on pause, and the phone goes on for a while
async function phoneWentOn() {
  const w = await playing({ position: '1:40' });
  await w.control.toggle();
  await settle();
  w.wait(300);
  Object.assign(w.book, { position: '2:200' });
  w.audio.listenedAt = w.time - 100_000;
  return w;
}

test('a skip after a long pause counts from the place of the other device', async () => {
  const w = await phoneWentOn();
  await Promise.all([w.control.skip(-15), w.control.skip(-15)]); // two quick presses
  await settle();
  assert.deepEqual(w.state().place, { part: 2, seconds: 170 });
  assert.equal(w.book.position, '2:170');
  const next = await phoneWentOn();
  await next.control.chapter(-1);
  assert.deepEqual(next.state().place, { part: 2, seconds: 0 });
});

test('news from another device moves a silent player and not one that plays', async () => {
  const w = await phoneWentOn();
  await w.control.refresh();
  assert.deepEqual(w.state().place, { part: 2, seconds: 200 });
  await w.control.toggle();
  await settle();
  assert.deepEqual(w.state().place, { part: 2, seconds: 195 }); // the last words again
  Object.assign(w.book, { position: '0:1' });
  w.audio.listenedAt = w.time + 1;
  await w.control.refresh();
  assert.deepEqual(w.state().place, { part: 2, seconds: 195 });
});

test('news do not move a place that was chosen here', async () => {
  const w = await phoneWentOn();
  const news = w.control.refresh();
  await w.control.seek(20); // while the answer is on the way
  await news;
  assert.deepEqual(w.state().place, { part: 0, seconds: 20 });
});

test('a slow answer about one book does not hold another, nor the sound that has begun', async () => {
  const w = await phoneWentOn();
  w.control.refresh();
  await w.control.open({ ...w.book, id: 'c', position: '0:10' });
  await w.control.toggle();
  await settle();
  assert.ok(!w.sound.paused);

  const quick = await playing({ position: '1:40' });
  await quick.control.toggle();
  quick.wait(10);
  Object.assign(quick.book, { position: '2:200' });
  quick.audio.listenedAt = quick.time;
  quick.control.refresh();
  await quick.control.toggle();
  await settle();
  assert.deepEqual(quick.state().place, { part: 1, seconds: 40 });
});

test('the files have come back: the book that is opened again can be heard', async () => {
  const w = await start({ position: '0:40', audio: { here: false } });
  assert.equal(w.state().error, 'gone');
  await w.control.open(w.book);
  assert.equal(w.state().error, 'gone');
  w.audio.here = true;
  await w.control.open(w.book);
  assert.equal(w.state().error, null);
  assert.deepEqual(w.state().place, { part: 0, seconds: 40 });
  await w.control.toggle();
  await settle();
  assert.ok(!w.sound.paused);
});

test('files that are lost while it plays are not the same as files that never were here', async () => {
  const never = await start({ audio: { here: false } });
  assert.equal(never.state().lost, false);
  const w = await playing();
  w.missing = true;
  w.sound.dispatchEvent(new Event('error'));
  await settle();
  assert.equal(w.state().lost, true);
  w.missing = false;
  await w.control.toggle();
  await settle();
  assert.equal(w.state().lost, false);
});

test('no files: it is silent, the place stays, the next part does not begin', async () => {
  const w = await playing({ position: '0:40' });
  w.missing = true;
  w.sound.dispatchEvent(new Event('error'));
  await settle();
  assert.equal(w.state().playing, false);
  assert.equal(w.state().error, 'gone');
  assert.deepEqual(w.state().place, { part: 0, seconds: 40 });
  assert.ok(w.sound.src.endsWith('/0') || !w.sound.src);
  w.missing = false; // the disk is back
  await w.control.toggle();
  await settle();
  assert.equal(w.state().error, null);
  assert.equal(w.sound.currentTime, 40);
});

test('the file is here, but it can not be played', async () => {
  const w = await playing();
  w.sound.dispatchEvent(new Event('error'));
  await settle();
  assert.equal(w.state().error, 'broken');
});

test('parts follow each other', async () => {
  const w = await playing({ position: '0:98' });
  await w.play(5);
  assert.equal(w.state().place.part, 1);
  assert.equal(w.state().playing, true);
  assert.ok(w.sound.currentTime > 2);
});

test('the end of the book, and the button begins it again', async () => {
  const w = await playing({ position: '2:298' });
  await w.play(4);
  assert.equal(w.state().playing, false);
  assert.equal(w.of('saveProgress').at(-1)[2], 1);
  await w.control.toggle();
  await settle();
  assert.deepEqual(w.state().place, { part: 0, seconds: 0 });
  assert.equal(w.state().playing, true);
});

test('to the end of the chapter: exactly at its border, also between two files', async () => {
  for (const [position, seconds, border] of [['0:55', 10, { part: 0, seconds: 60 }], ['0:95', 10, { part: 1, seconds: 0 }]]) {
    const w = await playing({ position });
    w.control.setTimer('chapter');
    await w.play(seconds);
    assert.equal(w.state().playing, false, position);
    assert.deepEqual(w.state().place, border);
    assert.equal(w.state().timer, 0);
  }
});

test('the timer fades out, and who still listens goes 30 seconds back with a new timer', async () => {
  const w = await playing({ position: '2:0' });
  w.control.setTimer(1);
  await w.play(50);
  assert.ok(w.sound.volume > 0.4 && w.sound.volume < 0.6);
  await w.play(11);
  assert.equal(w.state().playing, false);
  assert.equal(w.state().place.seconds, 60);
  w.wait(300);
  await w.control.toggle();
  await settle();
  assert.equal(w.sound.currentTime, 30);
  assert.equal(w.sound.volume, 1);
  assert.equal(w.state().timer, 1);
});

test('every book keeps its own gain, and the next one does not get it', async () => {
  const given = [];
  const kept = new Map();
  const w = await start({ loud: { setGain: (gain) => given.push(gain), setVolume() {} }, gains: { load: (id) => kept.get(id) ?? 1, save: (id, gain) => kept.set(id, gain) } });
  assert.equal(w.state().gain, 1);
  w.control.setGain(1.5);
  assert.equal(w.state().gain, 1.5);
  await w.control.open({ id: 'c', title: 'Other', position: null });
  assert.equal(w.state().gain, 1);
  await w.control.open(w.book);
  assert.equal(w.state().gain, 1.5);
  assert.deepEqual(given, [1, 1.5, 1, 1.5]);
});

test('the timer counts only the sound', async () => {
  const w = await playing({ position: '2:0' });
  w.control.setTimer(15);
  await w.play(30);
  await w.control.toggle();
  w.wait(3600);
  await w.control.toggle();
  await settle();
  await w.play(31);
  assert.equal(w.state().playing, true);
  assert.equal(w.state().timer, 14);
});

test('listening is time on the clock and not seconds of the recording', async () => {
  const w = await playing({ position: '2:0', audio: { speed: 2 } });
  await w.play(60);
  await w.control.toggle();
  await settle();
  const sent = w.of('addListening').map(([, , seconds]) => seconds);
  assert.equal(sent.reduce((sum, one) => sum + one, 0), 60);
  assert.match(w.of('addListening')[0][1], /^\d{4}-\d\d-\d\d$/);
});

test('a jump and a sleep of the computer are not listening', async () => {
  const w = await playing({ position: '2:0' });
  await w.play(10);
  await w.control.skip(200);
  w.wait(3600);
  await w.play(10);
  await w.control.toggle();
  await settle();
  const all = w.of('addListening').reduce((sum, [, , seconds]) => sum + seconds, 0);
  assert.ok(all >= 19 && all <= 22, String(all));
});

test('jumps cross the files and stay in the book', async () => {
  const w = await start({ position: '0:90' });
  await w.control.skip(30);
  assert.deepEqual(w.state().place, { part: 1, seconds: 20 });
  await w.control.skip(-1000);
  assert.deepEqual(w.state().place, { part: 0, seconds: 0 });
});

test('chapters: back goes to the beginning first', async () => {
  const w = await start({ position: '0:80' });
  await w.control.chapter(-1);
  assert.deepEqual(w.state().place, { part: 0, seconds: 60 });
  await w.control.chapter(-1);
  assert.deepEqual(w.state().place, { part: 0, seconds: 0 });
  await w.control.chapter(1);
  await w.control.chapter(1);
  assert.deepEqual(w.state().place, { part: 1, seconds: 0 });
});

test('after a big jump there is a way back, a small one needs none', async () => {
  const w = await playing({ position: '0:40' });
  await w.control.skip(30);
  assert.equal(w.state().back, null);
  await w.control.seek(400);
  await w.control.seek(500);
  assert.equal(w.state().back, 70); // where the reader was before all the jumps
  await w.control.goBack();
  await settle();
  assert.deepEqual(w.state().place, { part: 0, seconds: 70 });
  assert.equal(w.state().back, null);
  await w.control.seek(300);
  await settle();
  await w.play(70);
  assert.equal(w.state().back, null); // the reader stays here
});

test('the places of starts and stops are kept', async () => {
  const w = await playing({ position: '2:0' });
  await w.play(90);
  await w.control.toggle();
  await settle();
  assert.deepEqual(w.state().history.map(({ place }) => place), ['2:90', '2:0']);
  assert.deepEqual(w.kept, w.state().history);
});

test('the speed goes to the sound and to the book, only as far as it can', async () => {
  const w = await playing();
  await w.control.setSpeed(1.5);
  assert.equal(w.sound.playbackRate, 1.5);
  await w.control.setSpeed(9);
  assert.equal(w.state().speed, 3);
  assert.deepEqual(w.of('setAudioSpeed'), [['b', 1.5], ['b', 3]]);
  await w.control.seek(120);
  await settle();
  assert.equal(w.sound.playbackRate, 3); // a new file forgets it
});

test('the book was deleted while it played', async () => {
  const w = await playing();
  w.gone = true;
  await w.play(11);
  assert.equal(w.state().book, null);
  assert.equal(w.sound.paused, true);
});

test('the system stops the sound, for example a call', async () => {
  const w = await playing({ position: '1:40' });
  w.sound.pause();
  await settle();
  assert.equal(w.state().playing, false);
  assert.equal(w.of('saveProgress').length, 1);
});

test('a second book takes the place of the first one, which is saved', async () => {
  const w = await playing({ position: '1:40' });
  await w.play(3);
  await w.control.open({ id: 'c', title: 'Emma', position: null, progress: 0 });
  await settle();
  assert.equal(w.state().book.id, 'c');
  assert.equal(w.state().playing, false);
  assert.equal(w.of('saveProgress').at(-1)[0], 'b');
  assert.equal(w.of('saveProgress').at(-1)[1], '1:43');
});

test('two quick presses do not start two sounds', async () => {
  const w = await start();
  w.control.toggle();
  w.control.toggle();
  await settle();
  assert.equal(w.state().playing, false);
  assert.equal(w.sound.paused, true);
});

test('play, pause, play before the file has come', async () => {
  const answers = [];
  const w = await start({ audioUrl: () => new Promise((done) => answers.push(() => done('http://127.0.0.1/b/0'))) });
  for (let i = 0; i < 3; i += 1) {
    w.control.toggle();
    await settle();
  }
  for (const answer of answers) answer();
  await settle();
  assert.equal(w.state().playing, true);
  assert.equal(w.sound.paused, false);
});

test('a call is over and the browser goes on by itself: the page shows it', async () => {
  const world = await start();
  await world.control.open(world.book);
  await world.control.play();
  await settle();
  world.sound.pause();
  await settle();
  assert.equal(world.state().playing, false);
  await world.sound.play();
  world.sound.dispatchEvent(new Event('play'));
  await settle();
  assert.equal(world.state().playing, true);
});

test('the late event of a press that was taken back starts nothing', async () => {
  const world = await start();
  await world.control.open(world.book);
  await world.control.play();
  await settle();
  await world.control.pause();
  world.sound.dispatchEvent(new Event('play')); // the browser tells it after the pause
  await settle();
  assert.equal(world.state().playing, false);
});
