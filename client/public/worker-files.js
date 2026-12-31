// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the WebView of Android does not give the files of the app to a worker, so there the page reads them for it
export const mustCarry = /Android/.test(navigator.userAgent) && '__TAURI_INTERNALS__' in window;

export async function readFile(url, how) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} did not load`);
  return answer[how]();
}

export const scriptUrl = (text) => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));

// one decoder in its own thread, it answers questions in the order they came.
// with `silence` (ms) a decoder that has work and says nothing for so long is stopped, with the text `reason`
export function startWorker(url, type = 'classic', { silence, reason } = {}) {
  const worker = new Worker(url, { type });
  const waiting = new Map();
  let error;
  let id = 0;
  let timer;
  const fail = (why) => {
    error = why;
    clearTimeout(timer);
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  };
  const watch = () => {
    clearTimeout(timer);
    if (silence && waiting.size) timer = setTimeout(() => { worker.terminate(); fail(new Error(reason)); }, silence);
  };
  worker.onmessage = ({ data }) => {
    if (data.id === undefined) return watch(); // still working
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error === undefined) resolve(data.result);
    else reject(new Error(data.error));
    watch();
  };
  // the decoder itself is broken or not loaded, no answers will come
  worker.onerror = () => fail(new Error('The decoder stopped'));
  return {
    ask: (job, value, transfer = []) => new Promise((resolve, reject) => {
      if (error) throw error;
      waiting.set(++id, { resolve, reject });
      worker.postMessage({ id, job, value }, transfer);
      if (waiting.size === 1) watch();
    }),
    stop: () => {
      clearTimeout(timer);
      worker.terminate();
    },
  };
}
