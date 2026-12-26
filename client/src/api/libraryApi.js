// personal library: book files, reading position, notes
import { ApiError, request, apiUrl } from './client.js';

export const getEbooks = () => request('/api/ebooks');
export const getEbook = (id) => request(`/api/ebooks/${id}`);
export const updateEbook = (id, details) => request(`/api/ebooks/${id}`, { method: 'PATCH', body: details });

// ?v= the browser keeps the file in its cache, and after db:reset a new book can get an old id
// onProgress(0..1) is called while the file is coming
export async function getEbookFile({ id, createdAt, sizeBytes }, onProgress) {
  const res = await request(`/api/ebooks/${id}/file?v=${Date.parse(createdAt)}`, { as: 'response' });
  const reader = res.body.getReader();
  const parts = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    received += value.length;
    onProgress(received / sizeBytes);
  }
  if (received !== sizeBytes) throw new ApiError('The file did not load completely, try again', 0);
  return new Blob(parts);
}

export const deleteEbook = (id) => request(`/api/ebooks/${id}`, { method: 'DELETE' });
export const coverUrl = (id) => apiUrl(`/api/ebooks/${id}/cover`);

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
export const deleteNote = (id) => request(`/api/notes/${id}`, { method: 'DELETE' });

export async function getAnkiDeck(ebookId) {
  const res = await request(`/api/notes/anki${ebookId ? `?ebookId=${ebookId}` : ''}`, { as: 'response' });
  return res.blob();
}
