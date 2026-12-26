import { request } from '../api/client.js';

// the same names are in the CHECK of the notes table
export const COLORS = { yellow: '#f5c211', green: '#2ec27e', blue: '#3584e4', pink: '#e6569c' };

export const colorOf = (note) => COLORS[note.color] ?? COLORS.yellow;

export const saveColor = (noteId, color) => request(`/api/notes/${noteId}`, { method: 'PATCH', body: { color } });
