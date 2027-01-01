// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// personal library: books, reading position, notes. the files of the books are in bookFile.js
import { convertFileSrc } from '@tauri-apps/api/core';
import { isAndroid } from '../../utils/device.js';
import { ask, openFile, sendBytes } from './client.js';

// the id from the address of the page
export const parseId = String;

export const getEbooks = () => ask('books');
export const getEbook = (id) => ask('book', { id });
// one thing at a time: the star, the mark “finished” or the words
export const updateEbook = (id, { favorite, finished, title, author }) => {
  if (favorite !== undefined) return ask('set_favorite', { id, on: favorite });
  if (finished !== undefined) return ask('set_finished', { id, on: finished });
  return ask('edit_book', { id, title, author });
};
// own shelves and series
export const hasShelves = true;
export const arrangeBook = (id, { series, seriesNumber, shelves }) => ask('arrange_book', { id, series, seriesNumber, shelves });
export const suggestSeries = (id, { series, number }) => ask('suggest_series', { id, series, number }); // true = it was taken
// language, year, publisher, genres and the description: what the reader writes, and what the file says
export const describeBook = (id, details) => ask('describe_book', { id, details });
export const suggestDetails = (id, details) => ask('suggest_details', { id, details });
export const booksToAsk = () => ask('books_to_ask'); // ids of books whose files were not asked yet
export const getAbout = (id) => ask('about_book', { id }); // the description or null
export const deleteEbook = (id) => ask('delete_book', { id });
// a deleted book waits in the trash, like notes, words and texts
export const hasTrash = true;
export const getTrash = () => ask('trash'); // [{ id, title, author, format, sizeBytes, daysLeft }]
export const restoreEbook = (id) => ask('restore_book', { id });
export const forgetEbook = (id) => ask('forget_book', { id });
export const getThings = () => ask('trash_things'); // [{ kind: 'note' | 'word' | 'draft', id, text, book, hasPicture, daysLeft }]
export const restoreThing = (kind, id) => ask('restore_thing', { kind, id });
export const forgetThing = (kind, id) => ask('forget_thing', { kind, id });
export const emptyTrash = () => ask('empty_trash');
export const getTrashDays = () => ask('trash_days'); // 0 = nothing goes away by itself
export const saveTrashDays = (days) => ask('set_trash_days', { days });
export const getGone = () => ask('trash_gone'); // how many went away by themselves since the last question
// a new cover needs a new address, otherwise the old picture stays on the screen
const fresh = new Map();
export const coverUrl = (id) => `${convertFileSrc(id, 'cover')}${fresh.has(id) ? `?${fresh.get(id)}` : ''}`;
export const getCover = async (id) => new Blob([await ask('book_cover', { id })]);

// on a phone the system gives the books straight to the app: the page would send a big one for minutes
export const pickBooks = isAndroid ? () => ask('pick_books') : null; // [{ number, name, size }]
export async function readPicked({ number, name }) {
  const size = await ask('take_picked', { number }); // a cloud may not know the size before
  return openFile(name, size, (from, to) => ask('read_picked', { number, from, to }));
}

export const uploadEbook = (file, { title, author }) =>
  (file.number === undefined
    ? sendBytes('add_book', file, { name: file.name, title, author })
    : ask('add_picked', { number: file.number, title, author }));
export async function uploadCover(id, jpeg) {
  await sendBytes('set_cover', jpeg, { id });
  fresh.set(id, Date.now());
}

export const saveProgress = (id, position, progress) => ask('save_progress', { id, position, progress });

export const getNotes = (ebookId) => ask('notes', { bookId: ebookId });
export const createNote = (note) => ask('add_note', { note });
export const updateNote = (id, text) => ask('edit_note', { id, text });
export const setNoteColor = (id, color) => ask('edit_note', { id, color });
export const setNoteStyle = (id, style) => ask('style_note', { id, style }); // '' = a marker again
export const deleteNote = (id) => ask('delete_note', { id });
// a note with a question comes in the review, notes of different books can be linked
export const hasCards = true;
export const askNote = (id, question) => ask('ask_note', { id, question }); // '' = no question any more
// a piece of a page as a note. note = { ebookId, position, chapter, color }, its words come later with askNote
export const createPicture = (note, jpeg) => sendBytes('add_picture', jpeg, { note: JSON.stringify({ kind: 'highlight', ...note }) });
export const pictureUrl = (id) => convertFileSrc(`note-${id}`, 'cover');
// lines of a pen on the pages
export const canDraw = true;
export const getInk = (ebookId) => ask('ink', { bookId: ebookId });
export const addStroke = (ebookId, stroke) => ask('add_stroke', { bookId: ebookId, stroke });
export const deleteStroke = (id) => ask('delete_stroke', { id });

export const linkNotes = (id, other, on) => ask('link_notes', { id, other, on });

export const getAnkiDeck = async (ebookId) => new Blob([await ask('quotes_deck', { bookId: ebookId })]);
