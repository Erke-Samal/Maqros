// SPDX-License-Identifier: AGPL-3.0-or-later
import { ask } from './client.js';
import { ApiError } from '../../utils/apiError.js';

export const getWords = () => ask('words');
export const createWord = (word) => ask('add_word', { word });
export const updateWord = (id, translation) => ask('edit_word', { id, translation });
export const deleteWord = (id) => ask('delete_word', { id });
export const getWordDeck = async () => new Blob([await ask('words_deck')]);

// 503 = no translator here, the reader gets a link to Google Translate
export async function translateOnServer() {
  throw new ApiError('There is no translator in the app yet', 503);
}
