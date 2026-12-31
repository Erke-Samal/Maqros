// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { mix } from './colors.js';

// the living light of the theme Aurora: other colors in the morning, by day, in the evening and at night
export const SKIES = {
  morning: ['#e08a7a', '#8a6fd0', '#3f8fb8'],
  day: ['#2f9fb0', '#3f78d8', '#48b088'],
  evening: ['#c8603f', '#9a4090', '#37569a'],
  night: ['#2f6fae', '#5a4bc0', '#1f8f80'],
};

// how much of the background all the clouds of a sky hide together. dark colors may be stronger: the letters see the same light
const POWERS = { morning: 0.53, day: 0.49, evening: 0.82, night: 0.67 };

// a light page has less room between its color and the letters
const LIGHT_POWER = 0.34;

export const skyAt = (hour) => (hour < 5 || hour >= 22 ? 'night' : hour < 10 ? 'morning' : hour < 17 ? 'day' : 'evening');
export const skyNow = () => skyAt(new Date().getHours());

// how clear one layer may be, so that all of them over each other hide the background not more than power
export const layerShare = (power, layers) => 1 - (1 - power) ** (1 / layers);
export const skyShare = (sky, dark) => layerShare(dark ? POWERS[sky] : LIGHT_POWER, SKIES[sky].length);

// the clouds move: every color that comes out when some of them lie over each other
export const skyBacks = (bg, sky, dark) => SKIES[sky].reduce((backs, glow) => [...backs, ...backs.map((back) => mix(back, glow, skyShare(sky, dark)))], [bg]);
