// SPDX-License-Identifier: AGPL-3.0-or-later
// DeepL with the key of the reader. the page gives the key once and never gets it back
import { ask } from './client.js';

export const canTranslateChapters = true;
export const hasTranslator = () => ask('has_translator');
export const setTranslatorKey = (key) => ask('set_translator_key', { key }); // null forgets it. gives the usage of a new one
export const getUsage = () => ask('translator_usage'); // { used, limit } letters in this month
export const translateMany = (texts, from, to) => ask('translate', { texts, from, to }); // [{ text, lang }]
