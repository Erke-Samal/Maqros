// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { request } from './client.js';
import { localDay } from '../../utils/day.js';

export const getStats = () => request(`/api/stats?today=${localDay()}`);
// keepalive: the request survives even if the tab is being closed
export const addReadingTime = (ebookId, seconds) =>
  request('/api/stats/time', { method: 'POST', body: { ebookId, seconds, day: localDay() }, keepalive: true });
