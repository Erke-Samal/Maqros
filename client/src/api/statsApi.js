import { request } from './client.js';

// "2026-12-26" in the reader's time zone. toISOString() would give the day in London
export function localDay(date = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export const getStats = () => request(`/api/stats?today=${localDay()}`);
// keepalive: the request survives even if the tab is being closed
export const addReadingTime = (ebookId, seconds) =>
  request('/api/stats/time', { method: 'POST', body: { ebookId, seconds, day: localDay() }, keepalive: true });
