// SPDX-License-Identifier: AGPL-3.0-or-later
import { ask } from './client.js';
import { localDay } from '../../utils/day.js';

export const getStats = () => ask('stats', { today: localDay() });
export const addReadingTime = (ebookId, seconds) => ask('add_time', { bookId: ebookId, seconds, day: localDay() });
