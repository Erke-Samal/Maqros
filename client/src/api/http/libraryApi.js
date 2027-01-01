// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// personal library: books, reading position, notes. the files of the books are in bookFile.js
import { request, apiUrl } from './client.js';
import { forgetBook } from './bookCache.js';

// the id from the address of the page
export const parseId = Number;

export const getEbooks = () => request('/api/ebooks');
export const getEbook = (id) => request(`/api/ebooks/${id}`);
export const updateEbook = (id, details) => request(`/api/ebooks/${id}`, { method: 'PATCH', body: details });

// own shelves and series are only in the app
export const hasShelves = false;
export const arrangeBook = async () => null;
export const suggestSeries = async () => false;
export const describeBook = async () => null;
export const suggestDetails = async () => null;
export const booksToAsk = async () => [];
export const getAbout = async () => null;

export async function deleteEbook(id) {
  await request(`/api/ebooks/${id}`, { method: 'DELETE' });
  await forgetBook(id);
}
// the trash is only in the app
export const hasTrash = false;
export const getTrash = async () => [];
export const restoreEbook = async () => null;
export const forgetEbook = async () => null;
export const getThings = async () => [];
export const restoreThing = async () => null;
export const forgetThing = async () => null;
export const emptyTrash = async () => null;
export const getTrashDays = async () => 0;
export const saveTrashDays = async () => null;
export const getGone = async () => 0;
export const coverUrl = (id) => apiUrl(`/api/ebooks/${id}/cover`);
export const getCover = async (id) => (await fetch(coverUrl(id))).blob();

export const pickBooks = null; // the page chooses files by itself
export const readPicked = async (file) => file;

export const uploadEbook = (file, { title, author }) =>
  request(`/api/ebooks?${new URLSearchParams({ name: file.name, title, author })}`, {
    method: 'POST',
    body: file,
    type: 'application/octet-stream',
  });
export const uploadCover = (id, jpeg) =>
  request(`/api/ebooks/${id}/cover`, { method: 'PUT', body: jpeg, type: 'image/jpeg' });

// keepalive: the request survives even if the tab is being closed
export const saveProgress = (id, position, progress) =>
  request(`/api/ebooks/${id}`, { method: 'PATCH', body: { position, progress }, keepalive: true });

export const getNotes = (ebookId) => request(ebookId ? `/api/notes?ebookId=${ebookId}` : '/api/notes');
export const createNote = (note) => request('/api/notes', { method: 'POST', body: note });
export const updateNote = (id, text) => request(`/api/notes/${id}`, { method: 'PATCH', body: { text } });
export const setNoteColor = (id, color) => request(`/api/notes/${id}`, { method: 'PATCH', body: { color } });
export const setNoteStyle = null; // only in the app
export const deleteNote = (id) => request(`/api/notes/${id}`, { method: 'DELETE', keepalive: true });
// questions, pictures and links are only in the app
export const hasCards = false;
export const canDraw = false;
export const getInk = null;
export const addStroke = null;
export const deleteStroke = null;
export const askNote = async () => null;
export const createPicture = async () => null;
export const pictureUrl = () => '';
export const linkNotes = async () => null;

export async function getAnkiDeck(ebookId) {
  const res = await request(`/api/notes/anki${ebookId ? `?ebookId=${ebookId}` : ''}`, { as: 'response' });
  return res.blob();
}
