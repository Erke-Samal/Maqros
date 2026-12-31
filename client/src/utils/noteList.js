// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the order and the groups of a long list of notes or words
import { comparePlaces } from './noteTree.js';
import { compareTitles } from './titles.js';

const newest = (a, b) => b.createdAt.localeCompare(a.createdAt);
export const NOTE_SORTS = {
  new: { label: 'New first', order: newest },
  old: { label: 'Old first', order: (a, b) => newest(b, a) },
  place: { label: 'As in the book', order: (a, b) => compareTitles(a.bookTitle ?? '', b.bookTitle ?? '') || (a.ebookId ?? '').localeCompare(b.ebookId ?? '') || comparePlaces(a.position, b.position) },
};
export const NOTE_GROUPS = { book: { label: 'By book' }, chapter: { label: 'By chapter' }, day: { label: 'By day' }, none: { label: 'No groups' } };

export const LIST = { sort: 'new', group: 'book' };
export function loadList() {
  try {
    const { sort, group } = JSON.parse(localStorage.getItem('notes-list')) ?? {};
    return { sort: Object.hasOwn(NOTE_SORTS, sort) ? sort : LIST.sort, group: Object.hasOwn(NOTE_GROUPS, group) ? group : LIST.group };
  } catch {
    return LIST;
  }
}
export const saveList = (list) => localStorage.setItem('notes-list', JSON.stringify(list));

// the books that have notes, for the choice of one: [id, title, how many]
export function booksOf(notes) {
  const books = Map.groupBy(notes.filter((note) => note.ebookId), (note) => note.ebookId);
  return [...books].map(([id, own]) => [id, own[0].bookTitle, own.length]).sort((a, b) => compareTitles(a[1] ?? '', b[1] ?? ''));
}

const localDay = (time) => new Date(time).toLocaleDateString('sv'); // 2026-12-30, in the time of the reader

// [{ id, book, chapter, day, notes }], the group of the first note is the first one. without groups it is one with everything
export function groupsOf(notes, { sort, group }) {
  const sorted = notes.toSorted(NOTE_SORTS[sort].order);
  if (group === 'none') return [{ id: '', notes: sorted }];
  const keyOf = { book: (note) => note.ebookId ?? '', chapter: (note) => `${note.ebookId ?? ''}/${note.chapter ?? ''}`, day: (note) => localDay(note.createdAt) }[group];
  return [...Map.groupBy(sorted, keyOf)].map(([id, own]) => ({
    id: `${group}:${id}`,
    ...(group === 'day' ? { day: own[0].createdAt } : { book: own[0].bookTitle, ...(group === 'chapter' && { chapter: own[0].chapter }) }),
    notes: own,
  }));
}

// only so many notes are on the page, the next ones come when the end is near. a closed group takes no place
export function firstOf(groups, closed, count) {
  const shown = [];
  let left = count;
  for (const group of groups) {
    if (left <= 0) break;
    if (closed.has(group.id)) {
      shown.push({ ...group, count: group.notes.length, notes: [] });
      continue;
    }
    shown.push({ ...group, count: group.notes.length, notes: group.notes.slice(0, left) });
    left -= group.notes.length;
  }
  return shown;
}
