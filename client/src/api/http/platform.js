// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what the browser and the app do differently
import { keepPageLit } from '../../utils/switch.js';

export const isApp = false;
export const MAX_MB = 150; // the same limit as on the server

export async function saveFile(name, content) {
  const url = URL.createObjectURL(new Blob([content]));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const canShare = false; // here a picture is saved or copied
export const sharePicture = async () => {};

export async function openUrl(url) {
  if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener');
  else window.location.href = url; // another program, this page stays
}

// ( and ) would end a markdown link too early
export const bookLink = (id, at) =>
  `${window.location.origin}/read/${id}?at=${encodeURIComponent(at).replaceAll('(', '%28').replaceAll(')', '%29')}`;

export const openInAnki = async () => {}; // the button is only in the app
export const opensDecks = false;
export const saveDeck = (name, deck) => saveFile(name, deck);

export const paintBars = () => {}; // a browser paints its own
export const fullScreen = async (on) => (on ? document.documentElement.requestFullscreen?.() : document.fullscreenElement && document.exitFullscreen());
export const translateInApp = async () => false;
export const systemColors = async () => null;

export const canKeepAwake = Boolean(globalThis.navigator?.wakeLock);
export const keepAwake = keepPageLit;

export const ownsMenu = false; // a browser on a phone always shows its own
export const ownMenu = () => {};

export const canTurnScreen = false; // a browser turns with its window
export const turnScreen = () => {};

export const canSetLight = false; // a page may not change the light of the screen
export const setLight = () => {};

export const hasVolumeKeys = false; // a browser does not give them to a page
export const onVolume = () => () => {};

// a browser gives its player only to its own sound, not to a voice
export const showPlayer = () => {};
export const hidePlayer = () => {};
export const onPlayer = () => () => {};

export const say = null; // a browser speaks by itself

export const hush = null;

export const quit = async () => {}; // a tab is closed by the browser

export const copyText = (text) => navigator.clipboard.writeText(text);

export const canCopyPicture = Boolean(globalThis.navigator?.clipboard?.write && globalThis.ClipboardItem);
export const copyPicture = (canvas) => navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise((done) => { canvas.toBlob(done, 'image/png'); }) })]);

export const onBack = () => () => {}; // a browser goes to the last page by itself

export const onLink = () => () => {}; // a link to the site is opened by the browser

// the site is always the newest one
export const getVersion = null;

export const lookForUpdate = null;

export const installUpdate = null;

export const restart = null;
