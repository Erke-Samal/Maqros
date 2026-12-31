// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the look of Android itself: its colors come from the wallpaper, its shapes are in material.css
import { HEX } from './utils/colors.js';

const KEYS = ['bg', 'text', 'accent', 'soft']; // soft = the ground of quiet buttons and of what is chosen

// a phone before Android 12 takes no colors from the wallpaper
export const USUAL = {
  light: { bg: '#f6fbf4', text: '#181d19', accent: '#2b6a47', soft: '#d2e8d6' },
  dark: { bg: '#0f1511', text: '#dfe4dd', accent: '#93d5aa', soft: '#384b3e' },
};

const cleanHalf = (half) => (KEYS.every((key) => typeof half?.[key] === 'string' && HEX.test(half[key])) ? Object.fromEntries(KEYS.map((key) => [key, half[key]])) : null);

// null = not all of them are colors
export function cleanColors(colors) {
  const [light, dark] = [cleanHalf(colors?.light), cleanHalf(colors?.dark)];
  return light && dark && { light, dark };
}

export const materialTheme = (colors, dark) => ({ id: 'material', label: 'Like Android', ...(colors ?? USUAL)[dark ? 'dark' : 'light'], r: 15, big: 28, glass: 0, serif: false });
