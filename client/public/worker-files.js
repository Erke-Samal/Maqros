// SPDX-License-Identifier: AGPL-3.0-or-later
// the WebView of Android does not give the files of the app to a worker, so there the page reads them for it
export const mustCarry = /Android/.test(navigator.userAgent) && '__TAURI_INTERNALS__' in window;

export async function readFile(url, how) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} did not load`);
  return answer[how]();
}

export const scriptUrl = (text) => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
