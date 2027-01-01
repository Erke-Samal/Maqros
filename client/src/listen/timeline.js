// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a recording is a row of files, and a place in it is a file and seconds: '3:125.4'.
// so a wrong length of one file does not move the places in the others.
// "total" is seconds from the start of the whole book
import { t } from '../i18n/index.js';
import { formatTime } from '../utils/format.js';

const HISTORY = 20;
const SAME_PLACE = 60; // seconds

export const placeText = ({ part, seconds }) => `${part}:${Math.round(seconds * 10) / 10}`;

export function parsePlace(text) {
  const [, part, seconds] = /^(\d{1,6}):(\d{1,9}(?:\.\d+)?)$/.exec(text ?? '') ?? [];
  return part === undefined ? { part: 0, seconds: 0 } : { part: Number(part), seconds: Number(seconds) };
}

const before = (parts, part) => parts.slice(0, part).reduce((sum, { seconds }) => sum + seconds, 0);
export const lengthOf = ({ parts }) => before(parts, parts.length);

export function totalAt({ parts }, { part, seconds }) {
  if (part >= parts.length) return before(parts, parts.length - 1);
  return before(parts, part) + Math.min(seconds, parts[part].seconds);
}

export function placeAt({ parts }, total) {
  let seconds = Math.max(0, total);
  for (let part = 0; part < parts.length - 1; part += 1) {
    if (seconds < parts[part].seconds) return { part, seconds };
    seconds -= parts[part].seconds;
  }
  return { part: parts.length - 1, seconds: Math.min(seconds, parts.at(-1).seconds) };
}

// [{ title, from, to }]. what is before the first chapter belongs to it
export function chaptersOf(audio) {
  const starts = audio.chapters.map(({ part, start }) => totalAt(audio, { part, seconds: start }));
  if (!starts.length) return [{ title: '', from: 0, to: lengthOf(audio) }];
  return audio.chapters.map(({ title }, i) => ({
    title, from: i ? starts[i] : 0, to: starts[i + 1] ?? lengthOf(audio),
  }));
}

export function chapterAt(audio, place) {
  const chapters = chaptersOf(audio);
  const total = totalAt(audio, place);
  const index = Math.max(0, chapters.findLastIndex(({ from }) => from <= total));
  return { index, ...chapters[index] };
}

export function progressAt(audio, place) {
  const length = lengthOf(audio);
  return length ? Math.min(1, totalAt(audio, place) / length) : 0;
}

// a longer pause = more is forgotten. the clock of the device can go back, then nothing
export function rewindAfter(pausedMs) {
  const minutes = pausedMs / 60_000;
  if (minutes > 24 * 60) return 30;
  if (minutes > 60) return 15;
  return minutes > 1 ? 5 : 0;
}

export function goBack(audio, place, seconds) {
  const total = totalAt(audio, place);
  return placeAt(audio, Math.max(chapterAt(audio, place).from, total - seconds));
}

export function clock(seconds) {
  const all = Math.max(0, Math.floor(seconds));
  const two = (n) => String(n).padStart(2, '0');
  const [hours, minutes] = [Math.floor(all / 3600), Math.floor(all / 60) % 60];
  return hours ? `${hours}:${two(minutes)}:${two(all % 60)}` : `${minutes}:${two(all % 60)}`;
}

// at 1.5 the last six hours take four
export function left(seconds, speed = 1) {
  const real = seconds / speed;
  return real < 60 ? t('Less than a minute left') : t('{time} left', { time: formatTime(real) });
}

// item = { place, at }, the newest is first. a stop and a start at one place are one line
export function pushPlace(list, item) {
  const now = parsePlace(item.place);
  const last = list[0] && parsePlace(list[0].place);
  const isSame = last?.part === now.part && Math.abs(last.seconds - now.seconds) < SAME_PLACE;
  return [item, ...(isSame ? list.slice(1) : list)].slice(0, HISTORY);
}

export const isAudioPlace = (text) => /^\d{1,6}:\d{1,9}(\.\d+)?$/.test(text ?? '');

// "Chapter 4" of the file says nothing new beside the number
const NUMBERED = /^(?:chapter|part|track|глава|часть|трек|дорожка|тарау|бөлім)?[\s№#.]*0*(\d+)[.:]?$/i;
const ownTitle = ({ title, index }) => (NUMBERED.exec(title.trim())?.[1] === String(index + 1) ? '' : title.trim());

// "Chapter 4 of 18 · The Storm". a recording of one piece has no chapters to tell about
export function headingOf(audio, place) {
  const total = audio.chapters.length;
  if (total < 2) return '';
  const chapter = chapterAt(audio, place);
  return [t('Chapter {number} of {total}', { number: chapter.index + 1, total }), ownTitle(chapter)].filter(Boolean).join(' · ');
}

export const chapterName = (chapter) => ownTitle(chapter) || t('Chapter {number}', { number: chapter.index + 1 });

// "The Storm · 1:12:05", the time is from the start of the book
export function markName(audio, place) {
  const time = clock(totalAt(audio, place));
  return audio.chapters.length < 2 ? time : `${chapterName(chapterAt(audio, place))} · ${time}`;
}
