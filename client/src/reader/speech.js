// SPDX-License-Identifier: AGPL-3.0-or-later
// one voice for the whole program. a browser and Windows have their own, in the app on Linux and Android the system speaks
import { hush, say } from '#api/platform.js';
import { t } from '../i18n/index.js';

const browser = window.speechSynthesis;
export const canSpeak = Boolean(browser || say);

let quiet = Promise.resolve(); // the order to be silent must not come after the next sentence
let last; // Chrome forgets a sentence that nobody holds, and never tells that it has ended

export function silence() {
  if (browser) browser.cancel();
  else if (say) quiet = hush().catch(() => {});
}

// waits for the end. false = it was stopped before
export async function speak(text, lang, rate = 1) {
  if (!browser) {
    await quiet;
    return say(text, lang, rate);
  }
  browser.cancel();
  return new Promise((resolve, reject) => {
    last = new SpeechSynthesisUtterance(text);
    if (lang) last.lang = lang;
    last.rate = rate;
    last.onend = () => resolve(true);
    last.onerror = ({ error }) => (['interrupted', 'canceled'].includes(error) ? resolve(false) : reject(new Error(t('this language has no voice on this device'))));
    browser.speak(last);
  });
}
