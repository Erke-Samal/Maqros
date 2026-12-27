// SPDX-License-Identifier: AGPL-3.0-or-later
// the app has no server: every request is a command of desktop/src/commands.rs
import { invoke } from '@tauri-apps/api/core';
import { ApiError } from '../../utils/apiError.js';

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
  const headers = Object.entries(details).map(([key, value]) => [`x-${key}`, encodeURIComponent(value)]);
  return ask(command, new Uint8Array(await file.arrayBuffer()), { headers: Object.fromEntries(headers) });
}
