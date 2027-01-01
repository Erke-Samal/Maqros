// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what is written differently about a book that is listened to
import { t } from '../i18n/index.js';
import { left } from '../listen/timeline.js';
import { placeOf } from './lastPlace.js';

export const isAudio = (book) => book?.audioSeconds != null;
export const openName = (book) => (isAudio(book) ? t('Listen') : t('Read'));
export const openLabel = (book) => (isAudio(book) ? t('Listen to “{title}”', book) : t('Read “{title}”', book));

export const percentOf = (book) => `${Math.round(book.progress * 100)}%`;

// with the speed of the last time, when it is known here
export function leftText(book) {
  const rest = (1 - book.progress) * book.audioSeconds;
  if (rest < 1) return t('Listened to the end');
  const { minutes } = placeOf(book);
  return left(minutes === null ? rest : minutes * 60);
}

export const readText = (book) => (isAudio(book) ? leftText(book) : percentOf(book));
