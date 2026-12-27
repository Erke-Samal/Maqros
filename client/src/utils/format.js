// SPDX-License-Identifier: AGPL-3.0-or-later
import { locale } from '../i18n/index.js';

// always the same color for the same text, used for drawn covers
export function textHue(text) {
  let sum = 0;
  for (const char of text) sum = (sum * 31 + char.codePointAt(0)) % 100003;
  return (sum * 137) % 360; // 137: similar titles still get different colors
}

export function formatDate(iso) {
  return new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
}
