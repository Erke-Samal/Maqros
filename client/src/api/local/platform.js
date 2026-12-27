// SPDX-License-Identifier: AGPL-3.0-or-later
import { ask, sendBytes } from './client.js';

export const isApp = true;
export const MAX_MB = 1000; // the whole file is in memory while it is added

// a window of the system asks where to save. closing it is not an error
export const saveFile = async (name, content) => sendBytes('save_file', new Blob([content]), { name });

export const openUrl = (url) => ask('open_url', { url });

// ( and ) would end a markdown link too early
export const bookLink = (id, at) =>
  `maqros://read/${id}?at=${encodeURIComponent(at).replaceAll('(', '%28').replaceAll(')', '%29')}`;

export const quit = () => ask('close_window');

export const copyText = (text) => ask('copy_text', { text });
