// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// arithmetic of colors. every color is '#rrggbb'
export const HEX = /^#[0-9a-f]{6}$/i;
const parts = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const toHex = (values) => `#${values.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

// share = how much of the second color, 0..1
export function mix(a, b, share) {
  const to = parts(b);
  return toHex(parts(a).map((v, i) => v + (to[i] - v) * share));
}
export const alpha = (hex, share) => `rgba(${parts(hex).join(', ')}, ${Math.round(share * 1000) / 1000})`;

// how bright the eye sees it, 0..1 (WCAG)
export const brightness = (hex) => parts(hex).map((v) => v / 255)
  .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);

export function contrast(a, b) {
  const [low, high] = [brightness(a), brightness(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
export const worst = (color, backs) => Math.min(...backs.map((back) => contrast(color, back)));

// the nearest color that is readable on all the backs: goes to black or white only as far as needed
export function reach(color, backs, need) {
  if (worst(color, backs) >= need) return color;
  const end = worst('#000000', backs) > worst('#ffffff', backs) ? '#000000' : '#ffffff';
  for (let share = 0.04; share < 1; share += 0.04) {
    const next = mix(color, end, share);
    if (worst(next, backs) >= need) return next;
  }
  return end;
}

export function hsl(hue, s, l) {
  const a = s * Math.min(l, 1 - l);
  return toHex([0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(((n + hue / 30) % 12) - 3, 9 - ((n + hue / 30) % 12), 1)))));
}
