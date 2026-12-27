// SPDX-License-Identifier: AGPL-3.0-or-later
// personal library: books, reading position, notes. the files of the books are in bookFile.js
import { convertFileSrc } from '@tauri-apps/api/core';
import { ask, sendBytes } from './client.js';

// the id from the address of the page
export const parseId = String;

export const getEbooks = () => ask('books');
export const getEbook = (id) => ask('book', { id });
export const updateEbook = (id, { favorite, title, author }) =>
  (favorite === undefined ? ask('edit_book', { id, title, author }) : ask('set_favorite', { id, on: favorite }));
export const deleteEbook = (id) => ask('delete_book', { id });
export const coverUrl = (id) => convertFileSrc(id, 'cover');

export const uploadEbook = (file, { title, author }) => sendBytes('add_book', file, { name: file.name, title, author });
export const uploadCover = (id, jpeg) => sendBytes('set_cover', jpeg, { id });

export const saveProgress = (id, position, progress) => ask('save_progress', { id, position, progress });

export const getNotes = (ebookId) => ask('notes', { bookId: ebookId });
export const createNote = (note) => ask('add_note', { note });
export const updateNote = (id, text) => ask('edit_note', { id, text });
export const setNoteColor = (id, color) => ask('edit_note', { id, color });
export const deleteNote = (id) => ask('delete_note', { id });

export const getAnkiDeck = async (ebookId) => new Blob([await ask('quotes_deck', { bookId: ebookId })]);
