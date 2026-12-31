// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one voice for the whole program. in the app a downloaded voice comes first, then the voice of the browser
// (also on Windows), and on Linux and Android the voice of the system
import { hush, say } from '#api/platform.js';
import { t } from '../i18n/index.js';
import { voiceFor } from './voices.js';

const browser = window.speechSynthesis;
export const canSpeak = Boolean(browser || say);

let quiet = Promise.resolve(); // the order to be silent must not come after the next sentence
let turn = 0; // a sentence that waits for its voice can be stopped too
let last; // Chrome forgets a sentence that nobody holds, and never tells that it has ended

export function silence() {
  turn++;
  if (browser) browser.cancel();
  if (say) quiet = hush().catch(() => {});
}

// waits for the end. false = it was stopped before.
// voice = this one and no other, next = { text, lang } of the sentence after it, so a downloaded voice can prepare it
export async function speak(text, lang, rate = 1, { voice, next } = {}) {
  const mine = ++turn;
  if (say) {
    const own = voice ?? await voiceFor(lang);
    const ready = own && next && await voiceFor(next.lang) === own ? next.text : null;
    await quiet;
    if (mine !== turn) return false;
    if (own || !browser) {
      browser?.cancel();
      return say(text, lang, rate, own, ready);
    }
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
