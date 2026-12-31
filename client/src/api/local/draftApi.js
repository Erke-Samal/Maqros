// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what the reader writes in the app: { id, kind, title, author, body, start, words, bookId, updatedAt }, see core/src/drafts.rs
import { ask } from './client.js';

export const hasWriting = true;
export const getDrafts = () => ask('drafts'); // without the bodies
export const getDraft = (id) => ask('draft', { id });
export const saveDraft = (draft) => ask('save_draft', { draft });
export const deleteDraft = (id) => ask('delete_draft', { id });
