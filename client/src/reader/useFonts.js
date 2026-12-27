// SPDX-License-Identifier: AGPL-3.0-or-later
// the reader's own fonts. they stay on this device, in the database of the browser
import { useCallback, useEffect, useState } from 'react';
import { missingLetters, readFont } from '../utils/fontFile.js';
import { OWN_FONT } from './settings.js';

const STORE = 'files'; // { key, family, weight, italic, data }
const finished = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function withStore(mode, work) {
  const opening = indexedDB.open('maqros-fonts', 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { keyPath: 'key' });
  const db = await finished(opening);
  try {
    const transaction = db.transaction(STORE, mode);
    const saved = new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
    const result = await work(transaction.objectStore(STORE));
    await saved;
    return result;
  } finally {
    db.close();
  }
}

// one family = its regular, bold and italic files. the css name is always mine, a name from a file never gets into the css
function families(files) {
  const urls = [];
  const css = new Map();
  for (const { family, weight, italic, data } of files) {
    const url = URL.createObjectURL(new Blob([data]));
    urls.push(url);
    const face = `@font-face { font-family: ${OWN_FONT}; src: url(${url}); font-weight: ${weight}; font-style: ${italic ? 'italic' : 'normal'}; }`;
    css.set(family, `${css.get(family) ?? ''}${face}\n`);
  }
  return { css, urls };
}

// fonts = Map: name of a family -> its css
export function useFonts() {
  const [fonts, setFonts] = useState(new Map());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let closed = false;
    let urls = [];
    withStore('readonly', (store) => finished(store.getAll())).then((files) => {
      if (closed) return;
      const found = families(files);
      urls = found.urls;
      setFonts(found.css);
    }).catch(() => {}); // a private window has no database
    return () => {
      closed = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [version]);

  // returns { family, missing }, missing = Kazakh letters that are not in the font. a file that is not a font stops everything before anything is saved
  const addFonts = useCallback(async (files) => {
    const fresh = await Promise.all(files.map(async (file) => {
      const data = await file.arrayBuffer();
      const font = readFont(data);
      return { ...font, data, key: `${font.family}/${font.weight}/${font.italic}` };
    }));
    await withStore('readwrite', (store) => Promise.all(fresh.map((font) => finished(store.put(font)))));
    setVersion((n) => n + 1);
    return { family: fresh[0].family, missing: missingLetters(fresh[0].data) };
  }, []);

  const deleteFont = useCallback(async (family) => {
    await withStore('readwrite', async (store) => {
      const files = await finished(store.getAll());
      await Promise.all(files.filter((file) => file.family === family).map((file) => finished(store.delete(file.key))));
    });
    setVersion((n) => n + 1);
  }, []);

  return { fonts, addFonts, deleteFont };
}
