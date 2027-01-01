// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { onBackButtonPress } from '@tauri-apps/api/app';
import { Channel, PluginListener } from '@tauri-apps/api/core';
import { isAndroid } from '../../utils/device.js';
import { createSwitch, keepPageLit } from '../../utils/switch.js';
import { ask, sendBytes } from './client.js';

export const isApp = true;
export const MAX_MB = 1000; // the whole file is in memory while it is added

// a window of the system asks where to save. closing it is not an error
export const saveFile = async (name, content) => sendBytes('save_file', new Blob([content]), { name });

// the picture goes to another program: a messenger, a mail
export const canShare = isAndroid;
export const sharePicture = async (name, jpeg) => sendBytes('share_picture', jpeg, { name });

// only the app can start Anki, on the site a deck is downloaded
export const openInAnki = (noteId) => ask('open_card', { noteId });
// a phone opens Anki at once, everywhere else the deck is a file
export const opensDecks = isAndroid;
export const saveDeck = async (name, deck) => (isAndroid && await sendBytes('open_deck', new Blob([deck]), {})) || saveFile(name, deck);

export const openUrl = (url) => ask('open_url', { url });

// ( and ) would end a markdown link too early
export const bookLink = (id, at) =>
  `maqros://read/${id}?at=${encodeURIComponent(at).replaceAll('(', '%28').replaceAll(')', '%29')}`;

export const paintBars = (color, dark, foot = color) => ask('paint_bars', { color, foot, dark }).catch(() => {}); // only for beauty

export const fullScreen = (on) => (isAndroid ? ask('full_screen', { on }) : on ? document.documentElement.requestFullscreen?.() : document.fullscreenElement && document.exitFullscreen());
// the small window of Google Translate over the page. false = only the link is left
export const translateInApp = async (text) => isAndroid && ask('translate_text', { text });

// the web view of Android has no way to keep the screen on, its window does it
const keepWindowLit = createSwitch((on) => ask('keep_screen', { on }));
export const canKeepAwake = isAndroid || Boolean(globalThis.navigator?.wakeLock);
export const keepAwake = isAndroid ? keepWindowLit : keepPageLit;

// selected text gets only the menu of the page, the one of Android would lie over the lines
export const ownsMenu = isAndroid;
export const ownMenu = createSwitch(async (on) => isAndroid && ask('own_menu', { on }));

// how = 'up', 'side' or 'free'
export const canTurnScreen = isAndroid;
export const turnScreen = (how) => isAndroid && ask('turn_screen', { how }).catch(() => {});

// see windowLight in habits.js. a slider asks many times a second, only the last wish counts
export const canSetLight = isAndroid;
const lightWindow = createSwitch((light) => ask('screen_light', { light }));
export const setLight = (light) => { if (isAndroid) lightWindow(light); };

export const hasVolumeKeys = isAndroid; // a computer has them too, but there they belong to the system
const takeVolume = createSwitch((on) => ask('take_volume_keys', { on }));

// turn(1) = volume down, turn(-1) = up. until the returned function is called they don't change the sound
export function onVolume(turn) {
  const hear = (e) => turn(e.detail);
  window.addEventListener('maqros-volume', hear);
  takeVolume(true);
  return () => {
    window.removeEventListener('maqros-volume', hear);
    takeVolume(false);
  };
}

// the player of the system. one order must not overtake another. it is only an addition, so without it the voice goes on
let player = Promise.resolve();
const inOrder = (work) => { player = player.then(work).catch(() => {}); };
export const showPlayer = (now) => inOrder(() => ask('show_player', now));
export const hidePlayer = () => inOrder(() => ask('hide_player'));

export function onPlayer(act) {
  const hear = (e) => act(e.detail);
  window.addEventListener('maqros-player', hear);
  return () => window.removeEventListener('maqros-player', hear);
}

// { light, dark } from the wallpaper, null = the system has none
export const systemColors = async () => (isAndroid ? ask('system_colors') : null);

// a sentence aloud, the answer comes at its end. false = it was stopped
// voice = a downloaded one, null = the system speaks. next = what this voice reads after it
export const say = (text, lang, rate, voice = null, next = null) => ask('say', { text, lang, rate, voice, next });

export const hush = () => ask('hush');

export const quit = () => ask('close_window');

export const copyText = (text) => ask('copy_text', { text });

// the clipboard of Android takes only text from this program
export const canCopyPicture = !isAndroid;

// the picture goes without packing: the clipboard of the system wants it so
export const copyPicture = (canvas) => {
  const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return sendBytes('copy_picture', new Blob([data]), { width, height });
};

// the Back button of the phone closes what was opened last. when nothing is open, the system does its own thing
const opened = [];
const LISTENER = 'back-listener';
let button = forgetOldListener();

// the page can be loaded again while a window is open (a restored backup). then Android would go on asking the old page
async function forgetOldListener() {
  const channelId = isAndroid && sessionStorage.getItem(LISTENER);
  if (channelId) await new PluginListener('app', 'back-button', Number(channelId)).unregister().catch(() => {});
  sessionStorage.removeItem(LISTENER);
  return null;
}

export function onBack(close) {
  if (!isAndroid) return () => {};
  opened.push(close);
  listenToButton();
  return () => {
    opened.splice(opened.indexOf(close), 1);
    listenToButton();
  };
}

function listenToButton() {
  button = button.then(async (listener) => {
    if (opened.length && !listener) {
      const added = await onBackButtonPress(() => opened.at(-1)?.());
      sessionStorage.setItem(LISTENER, added.channelId);
      return added;
    }
    if (opened.length || !listener) return listener;
    await listener.unregister();
    sessionStorage.removeItem(LISTENER);
    return null;
  }).catch(() => null);
}

// "Open in the book" from Obsidian. open gets the address of the page, or null when the link is not mine
export function onLink(open) {
  const take = async () => {
    const link = await ask('opened_link');
    if (!link) return;
    const [, id, place = ''] = link.match(/^maqros:\/\/read\/([\w-]+)\/?(\?.*)?$/) ?? [];
    open(id ? `/read/${id}${place}` : null);
  };
  window.addEventListener('maqros-link', take);
  take(); // the program was started by a link
  return () => window.removeEventListener('maqros-link', take);
}

// the number of this version, and whether this build knows where to ask about a new one: { version, asks }
export const getVersion = () => ask('updates');

// null = this one is the newest
export const lookForUpdate = () => ask('look_for_update');

export function installUpdate(onProgress) {
  const progress = new Channel();
  progress.onmessage = onProgress;
  return ask('install_update', { progress });
}

export const restart = () => ask('restart');
