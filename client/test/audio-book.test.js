// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import test from 'node:test';
import assert from 'node:assert/strict';
import { savePlace } from '../src/utils/lastPlace.js';
import { headingOf, isAudioPlace, markName } from '../src/listen/timeline.js';
import { isAudio, leftText, openLabel, openName, readText } from '../src/utils/audioBook.js';

const kept = new Map();
globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
const audio = { id: 'a', title: 'The Storm', progress: 0.5, audioSeconds: 36_000, format: 'm4b' };
const text = { id: 't', title: 'The Storm', progress: 0.35, format: 'epub' };

test('only a book with a length in time is listened to', () => {
  assert.ok(isAudio(audio));
  assert.ok(!isAudio(text));
  assert.ok(!isAudio({ ...text, audioSeconds: null }));
  assert.ok(!isAudio(undefined));
  assert.deepEqual([openName(audio), openName(text)], ['Listen', 'Read']);
  assert.deepEqual([openLabel(audio), openLabel(text)], ['Listen to “The Storm”', 'Read “The Storm”']);
});

test('the shelf shows how much is left to listen, and the percent of a text', () => {
  assert.equal(readText(text), '35%');
  assert.equal(readText(audio), '5 h left');
  savePlace('a', { chapter: 'II', minutes: 200, progress: 0.5 }); // it was played faster
  assert.equal(leftText(audio), '3 h 20 min left');
  assert.equal(leftText({ ...audio, progress: 0.75 }), '2 h 30 min left'); // another device went further
});

test('the shelf and the player say the same about the end of a recording', () => {
  savePlace('a', { chapter: 'X', minutes: 0, progress: 1 });
  assert.equal(leftText({ ...audio, progress: 1 }), 'Listened to the end');
  assert.equal(leftText({ ...audio, progress: 1 - 20 / 36_000 }), 'Less than a minute left'); // kept as 0 minutes, but not over
  assert.equal(leftText({ ...audio, id: 'new here', progress: 1 }), 'Listened to the end'); // finished on another device
});

test('the heading of the player and the name of a bookmark', () => {
  const audio = { parts: [{ seconds: 90 }, { seconds: 3600 }], chapters: [{ title: 'Глава 1', part: 0, start: 0 }, { title: 'The Storm', part: 1, start: 0 }, { title: '', part: 1, start: 600 }] };
  assert.equal(headingOf(audio, { part: 1, seconds: 15 }), 'Chapter 2 of 3 · The Storm');
  assert.equal(headingOf(audio, { part: 0, seconds: 5 }), 'Chapter 1 of 3'); // the number is not told twice
  assert.equal(headingOf({ ...audio, chapters: [] }, { part: 0, seconds: 5 }), '');
  assert.equal(markName(audio, { part: 1, seconds: 15 }), 'The Storm · 1:45');
  assert.equal(markName(audio, { part: 1, seconds: 3000 }), 'Chapter 3 · 51:30');
  assert.equal(markName({ ...audio, chapters: [] }, { part: 0, seconds: 5 }), '0:05');
});

test('a place in a recording is not a place in a text', () => {
  assert.ok(isAudioPlace('3:125.4'));
  assert.ok(!isAudioPlace('epubcfi(/6/14!/4:0)'));
  assert.ok(!isAudioPlace(null));
});
