// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the words and the notes with a question come again before they are forgotten, see core/src/review.rs
import { ask } from './client.js';
import { localDay } from '../../utils/day.js';

export const hasReview = true;
// [{ word, isNew, days: [again, hard, good, easy] }], and for the notes the same with a note
export const getReview = () => ask('words_to_review', { today: localDay() });
export const getNoteReview = () => ask('notes_to_review', { today: localDay() });
export const answerWord = (id, rating) => ask('review_word', { id, rating, today: localDay() }); // the same card if it comes once more today, or null
export const answerNote = (id, rating) => ask('review_note', { id, rating, today: localDay() });
