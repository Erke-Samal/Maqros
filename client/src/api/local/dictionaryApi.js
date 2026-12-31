// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// dictionaries without internet, see core/src/dictionary.rs
import { ask } from './client.js';

export const hasDictionaries = true;
export const getDictionaries = () => ask('dictionaries'); // [{ id, name, words }]
export const addDictionaries = () => ask('add_dictionaries'); // { added: [name], failed: [[file, reason]] } or null
export const deleteDictionary = (id) => ask('delete_dictionary', { id });
export const lookUp = (text, lang) => ask('look_up', { text, lang: lang ?? '' }); // [{ dictionary, word, text }]
