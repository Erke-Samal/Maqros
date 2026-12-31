// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// a scan is only pictures. this reads the words from them, page by page, so the search, the highlights,
// reading aloud and the flowing text work in it too. what is done is saved, the rest can be done another day
import { useEffect, useRef, useState } from 'react';
import { canRecognize, saveRecognized } from '#api/recognizerApi.js';
import { loadEngine } from './engine.js';

const NOTHING = { total: 0, done: 0, running: false };
const LIKE_PDF = ['pdf', 'djvu'];
// two pages at the same time are fast, and the program still answers. a phone does one
const THREADS = /Android/.test(navigator.userAgent) || (navigator.hardwareConcurrency ?? 1) < 4 ? 1 : 2;

// book = what useBookView gives, page = the number of the page that is open. null = there is nothing to recognize
export function useRecognizer({ book, ebookId, page, isCopy, onReady, onError }) {
  const [state, setState] = useState(NOTHING);
  const run = useRef(0); // another number makes the old run stop
  const latest = useRef({});
  latest.current = { book, page, onReady, onError };
  const isReady = book.status === 'ready' && canRecognize && !isCopy && LIKE_PDF.includes(book.ebook?.format);

  useEffect(() => {
    setState(NOTHING);
    if (!isReady) return undefined;
    let cancelled = false;
    const pages = latest.current.book.source.current;
    const total = pages.sections.length;
    const show = () => !cancelled && setState({ total, done: pages.words.size, running: false });
    if (pages.words.size) show();
    else loadEngine().then(({ isScan }) => isScan(pages)).then((scan) => scan && show()).catch(() => {});
    return () => {
      cancelled = true;
      run.current += 1;
    };
  }, [isReady, ebookId]);

  async function start() {
    const id = ++run.current;
    const pages = latest.current.book.source.current;
    const { words } = pages;
    const total = pages.sections.length;
    const from = Math.max(0, latest.current.page ?? 0);
    // first what is open now, and then to the end
    const queue = Array.from({ length: total }, (_, i) => (from + i) % total).filter((index) => !words.has(index));
    const isOver = () => id !== run.current;
    setState({ total, done: words.size, running: true });

    async function work(recognizer) {
      while (queue.length && !isOver()) {
        const index = queue.shift();
        const found = await pages.hasOwnText(index) ? { lang: '', lines: [] } : await recognizer.read(pages, index);
        if (isOver()) return;
        await saveRecognized(ebookId, { page: index, ...found });
        if (isOver()) return;
        words.set(index, found);
        latest.current.book.showWords(index);
        setState({ total, done: words.size, running: true });
      }
    }

    const recognizers = [];
    try {
      const { startRecognizer } = await loadEngine();
      await Promise.all(Array.from({ length: Math.min(THREADS, queue.length) }, async () => {
        const recognizer = await startRecognizer();
        recognizers.push(recognizer);
        await work(recognizer);
      }));
      if (isOver()) return;
      latest.current.onReady();
    } catch (error) {
      if (isOver()) return;
      run.current += 1; // the other thread stops too
      latest.current.onError(error);
    } finally {
      for (const recognizer of recognizers) recognizer.stop();
    }
    setState({ total, done: words.size, running: false });
  }

  function stop() {
    run.current += 1;
    setState((now) => ({ ...now, running: false }));
  }

  return state.total && (state.running || state.done < state.total) ? { ...state, start, stop } : null;
}
