// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the words that were read from the pictures of a scan, see public/ocr.js
import { ask } from './client.js';

export const canRecognize = true;
export const getRecognized = (id) => ask('recognized_pages', { id }); // [{ page, lang, lines }]
export const saveRecognized = (id, page) => ask('keep_recognized', { id, page });
