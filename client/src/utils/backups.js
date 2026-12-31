// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the look, the keys, own fonts and the picture live in this page, so they go into a backup from here
import { forgetRestoredPage, getBackups, getRestoredPage, keepOwnCopy } from '#api/backupApi.js';
import { locale } from '../i18n/index.js';
import { deletePicture, loadPicture, savePicture } from '../theme.js';
import { FONT_BOX, fontRecord } from './fontFile.js';
import { finished, withStore } from './store.js';

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
const fromBase64 = async (text) => (await fetch(`data:application/octet-stream;base64,${text}`)).arrayBuffer();

export async function packPage() {
  const fonts = await withStore(FONT_BOX, 'readonly', (store) => finished(store.getAll()));
  const picture = await loadPicture();
  return new Blob([JSON.stringify({
    settings: { ...localStorage },
    fonts: await Promise.all(fonts.map(({ data }) => toBase64(new Blob([data])))),
    picture: picture ? await toBase64(picture) : null,
  })]);
}

// a backup can come from anywhere, so a font and a picture are read again like new ones. a bad one is only left out
export async function unpackPage(text) {
  const { settings, fonts, picture } = JSON.parse(text);
  if (!settings || typeof settings !== 'object') return;
  const steps = localStorage.getItem('first-steps');
  localStorage.clear();
  Object.entries(settings).forEach(([key, value]) => typeof value === 'string' && localStorage.setItem(key, value));
  // a copy older than the setup must not bring it back, and a copy with all the settings makes it needless
  if (!settings['first-steps']) localStorage.setItem('first-steps', steps === 'lesson' ? steps : 'done');

  const records = [];
  for (const font of Array.isArray(fonts) ? fonts : []) {
    try {
      records.push(fontRecord(await fromBase64(font)));
    } catch { /* not a font */ }
  }
  await withStore(FONT_BOX, 'readwrite', (store) => Promise.all([finished(store.clear()), ...records.map((font) => finished(store.put(font)))]));
  await deletePicture();
  if (typeof picture === 'string') await savePicture(new Blob([await fromBase64(picture)])).catch(() => {});
}

// after a restore, also when the program was closed in the middle of it. true = the page has to start again
export async function takeRestoredPage() {
  const text = await getRestoredPage();
  if (!text) return false;
  try {
    await unpackPage(text);
  } catch { /* the library is more important than its look */ }
  await forgetRestoredPage();
  return true;
}

export const DONE = 'restored'; // the page starts again after a restore, and the settings tell then how it went
export async function startAgain(result, address) {
  sessionStorage.setItem(DONE, JSON.stringify(result));
  await takeRestoredPage();
  // only now: a page that opens before the start would take the message
  if (address) window.history.replaceState(null, '', address);
  window.location.reload();
}

export const day = (time) => new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });

export async function keepCopyIfDue() {
  if ((await getBackups())?.due) await keepOwnCopy(await packPage());
}
