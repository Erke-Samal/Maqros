// SPDX-License-Identifier: AGPL-3.0-or-later
// the words come again before they are forgotten, see core/src/review.rs
import { ask } from './client.js';
import { localDay } from '../../utils/day.js';

export const hasReview = true;
export const getReview = () => ask('words_to_review', { today: localDay() }); // [{ word, isNew, days: [again, hard, good, easy] }]
export const answerWord = (id, rating) => ask('review_word', { id, rating, today: localDay() }); // the same card if it comes once more today, or null
