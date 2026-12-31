// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { request } from './client.js';

export const getWords = () => request('/api/words');
export const createWord = (word) => request('/api/words', { method: 'POST', body: word });
export const updateWord = (id, translation) => request(`/api/words/${id}`, { method: 'PATCH', body: { translation } });
export const deleteWord = (id) => request(`/api/words/${id}`, { method: 'DELETE' });
export const getWordDeck = async () => (await request('/api/words/anki', { as: 'response' })).blob();

export const translateOnServer = (body) => request('/api/translate', { method: 'POST', body });
