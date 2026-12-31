// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// DeepL with the key of the reader. the page gives the key once and never gets it back
import { ask } from './client.js';

export const canTranslateChapters = true;
export const hasTranslator = () => ask('has_translator');
export const setTranslatorKey = (key) => ask('set_translator_key', { key }); // null forgets it. gives the usage of a new one
export const getUsage = () => ask('translator_usage'); // { used, limit } letters in this month
// what this device has translated itself: [text or null], in the order of the texts
export const keptTranslations = (texts, to) => ask('kept_translations', { texts, to });
export const keepTranslations = (pairs, from, to) => ask('keep_translations', { pairs, from, to }); // [[text, translation]]
export const translateMany = (texts, from, to) => ask('translate', { texts, from, to }); // [{ text, lang }]
