// SPDX-License-Identifier: AGPL-3.0-or-later
// the WebView of Android does not give the files of the app to a worker, so there the page reads them for it
export const mustCarry = /Android/.test(navigator.userAgent) && '__TAURI_INTERNALS__' in window;

export async function readFile(url, how) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} did not load`);
  return answer[how]();
}

export const scriptUrl = (text) => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));

// one decoder in its own thread, it answers questions in the order they came
export function startWorker(url, type = 'classic') {
  const worker = new Worker(url, { type });
  const waiting = new Map();
  let error;
  let id = 0;
  worker.onmessage = ({ data }) => {
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error === undefined) resolve(data.result);
    else reject(new Error(data.error));
  };
  // the decoder itself is broken or not loaded, no answers will come
  worker.onerror = () => {
    error = new Error('The decoder stopped');
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  };
  return {
    ask: (job, value, transfer = []) => new Promise((resolve, reject) => {
      if (error) throw error;
      waiting.set(++id, { resolve, reject });
      worker.postMessage({ id, job, value }, transfer);
    }),
    stop: () => worker.terminate(),
  };
}
