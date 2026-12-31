// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { ask } from './client.js';
import { translateMany } from './translatorApi.js';

export const getWords = () => ask('words');
export const createWord = (word) => ask('add_word', { word });
export const updateWord = (id, translation) => ask('edit_word', { id, translation });
export const deleteWord = (id) => ask('delete_word', { id });
export const getWordDeck = async () => new Blob([await ask('words_deck')]);

// 503 = no key for DeepL, the reader gets a link to Google Translate
export const translateOnServer = async ({ text, from, to }) => (await translateMany([text], from, to))[0];
