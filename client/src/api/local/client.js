// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the app has no server: every request is a command of desktop/src/commands.rs
import { invoke } from '@tauri-apps/api/core';
import { ApiError } from '../../utils/apiError.js';
import { isAndroid } from '../../utils/device.js';
import { fileInPieces } from '../../utils/pieces.js';

const running = new Set();

export async function ask(command, args, options) {
  const answer = invoke(command, args, options);
  running.add(answer);
  try {
    return await answer;
  } catch (err) {
    // the core gives { status, message, fields }, Tauri itself only a text
    throw new ApiError(err.message ?? String(err), err.status ?? 500, err.fields);
  } finally {
    running.delete(answer);
  }
}

// the window is being closed: the reader sends the last page and the reading time, like in a browser tab
window.addEventListener('maqros-close', async () => {
  window.dispatchEvent(new Event('pagehide'));
  await Promise.allSettled(running);
  await ask('goodbye');
});

// a file goes as it is, without json. a header can be only latin letters, so the names are encoded
export async function sendBytes(command, file, details) {
  const parcel = isAndroid ? await sendParts(file) : 0;
  const headers = Object.entries({ ...details, parcel }).map(([key, value]) => [`x-${key}`, encodeURIComponent(value)]);
  return ask(command, parcel ? {} : new Uint8Array(await file.arrayBuffer()), { headers: Object.fromEntries(headers) });
}

// a page on Android can send only text, and a very long text at once takes too much memory
const PART = 3 * 1024 * 1024;
let parcels = 0;

async function sendParts(file) {
  const parcel = ++parcels;
  for (let from = 0; from === 0 || from < file.size; from += PART) {
    const base64 = await toBase64(file.slice(from, from + PART));
    await ask('add_part', { parcel, first: from === 0, base64 });
  }
  return parcel;
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const BIG = 4 * 1024 * 1024; // a smaller file comes at once anyway
const KEEP_BLOCKS = 64; // 16 MB. the disk is near, there is no need to keep the whole book
const AT_ONCE = isAndroid ? 8 * 1024 * 1024 : Infinity; // a bigger answer ends the program there: Java has little memory

// a book from the disk. of a big pdf or comic only what is on the screen is read. readPiece(from, to) gives an ArrayBuffer
export async function openFile(name, size, readPiece) {
  if (size > BIG && /\.(pdf|cbz)$/i.test(name)) return fileInPieces({ name, size, readPiece, keep: KEEP_BLOCKS }).file;
  const parts = [];
  for (let from = 0; from === 0 || from < size; from += AT_ONCE) parts.push(await readPiece(from, Math.min(from + AT_ONCE, size)));
  return new File(parts, name);
}
