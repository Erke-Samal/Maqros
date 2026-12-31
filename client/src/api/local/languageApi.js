// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// models that are downloaded once and then translate without internet
import { isAndroid } from '../../utils/device.js';
import { ask } from './client.js';

const AT_ONCE = isAndroid ? 8 * 1024 * 1024 : Infinity; // a bigger answer ends the program there

// [{ id, from, to, bytes, files, has, got }], got = so many bytes are here while it is downloaded
export const getLanguages = () => ask('languages');
export const downloadLanguage = (id) => ask('download_language', { id }); // comes back at the end. false = cancelled
export const cancelLanguage = () => ask('cancel_language');
export const deleteLanguage = (id) => ask('delete_language', { id });

// { model, words, letters, maybe letters2 } as ArrayBuffers
export async function readLanguage({ id, files }) {
  const whole = {};
  for (const { name, size } of files) {
    const bytes = new Uint8Array(size);
    for (let from = 0; from < size; from += AT_ONCE) {
      bytes.set(new Uint8Array(await ask('read_language', { id, name, from, to: Math.min(from + AT_ONCE, size) })), from);
    }
    whole[name] = bytes.buffer;
  }
  return whole;
}
