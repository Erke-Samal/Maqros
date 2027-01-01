// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// books to listen to. the core copies the files, the page never holds them
import { ask } from './client.js';

export const hasAudio = true;
// a window of the system. [{ number, title, author, narrator, files, size, seconds }], null = it was closed.
// folder = a whole folder and not files, only on a computer
export const chooseAudio = (folder = false) => ask('choose_audio', { folder });
export const openedAudio = (numbers) => ask('opened_audio', { numbers }); // the same list from the files of onOpenedBooks
export async function audioCoverOf(number) {
  const picture = await ask('found_audio_cover', { number });
  return picture.byteLength ? new Blob([picture]) : null; // jpeg or png, of any size
}
// comes back when everything is copied. null = it was stopped with cancelAudio
export const addAudio = (number, { title, author }) => ask('add_audio', { number, title, author });
export const cancelAudio = () => ask('cancel_audio');
// tell({ done, total }) in bytes, while files are copied
export function onAudioCopy(tell) {
  const hear = (event) => tell(event.detail);
  window.addEventListener('maqros-audio', hear);
  return () => window.removeEventListener('maqros-audio', hear);
}

// { parts: [{ seconds, size, ending }], chapters: [{ title, part, start }], narrator, speed, here, listenedAt }
export const getAudio = (id) => ask('audio', { id });
export const audioUrl = (id, part) => ask('audio_url', { id, part }); // it works until the program is closed
export const setAudioSpeed = (id, speed) => ask('set_audio_speed', { id, speed });
export const setPartSeconds = (id, part, seconds) => ask('set_part_seconds', { id, part, seconds });
export const addListening = (id, day, seconds) => ask('add_listening', { id, day, seconds });

export const audioSize = () => ask('audio_size'); // bytes of all recordings on this device
export const getAudioSync = () => ask('audio_sync');
export const setAudioSync = (on) => ask('set_audio_sync', { on });
