// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { locale, t } from '../i18n/index.js';

// always the same color for the same text, used for drawn covers
export function textHue(text) {
  let sum = 0;
  for (const char of text) sum = (sum * 31 + char.codePointAt(0)) % 100003;
  return (sum * 137) % 360; // 137: similar titles still get different colors
}

export function formatDate(iso) {
  return new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatTime(seconds) {
  if (seconds > 0 && seconds < 60) return t('< 1 min');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('{minutes} min', { minutes });
  return minutes % 60 ? t('{hours} h {minutes} min', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }) : t('{hours} h', { hours: minutes / 60 });
}
