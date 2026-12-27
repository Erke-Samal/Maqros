// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import { languageOf, readSentences } from './sentences.js';
import { silence, speak } from './speech.js';

export const VOICE = { least: 0.5, most: 3, step: 0.1 };
const LONGEST = 60 * 60 * 1000; // the reader may have fallen asleep, the place in the book must not run away
const EMPTY = 20; // so many pages of pictures one after another = a book without text
const CSS = '::highlight(speech) { background: #4a90e24d; }';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function rangeOf(doc, { start, end }) {
  const range = doc.createRange();
  range.setStart(...start);
  range.setEnd(...end);
  return range;
}

// two pages of a pdf can be open, one of them can be hidden on a narrow screen
const openDocs = (book) => book.renderer.getContents().map(({ doc }) => doc).filter((doc) => doc?.body && doc.defaultView?.frameElement?.getClientRects().length);

export function markRange(doc, range) {
  const { CSS: css, Highlight } = doc.defaultView ?? {};
  if (!Highlight) return; // an old browser: only the voice
  if (!range) return css.highlights.delete('speech');
  if (!doc.getElementById('speech-mark')) {
    const style = doc.createElement('style');
    style.id = 'speech-mark';
    style.textContent = CSS;
    doc.documentElement.append(style);
  }
  css.highlights.set('speech', new Highlight(range));
}

// pdf.js writes the text a bit later than the picture
async function readOpen(book, lang) {
  let all = [];
  for (let tries = 0; tries < 15; tries++) {
    all = openDocs(book).flatMap((doc) => readSentences(doc, lang, book.isFixedLayout).map((sentence) => ({ ...sentence, doc })));
    if (all.length || !book.isFixedLayout) break;
    await wait(100);
  }
  return all;
}

// is something of the sentence on the screen, begins = its first letter
function isSeen(book, sentence, begins) {
  if (!openDocs(book).includes(sentence.doc)) return false;
  if (book.isFixedLayout) return true;
  const seen = book.lastLocation?.range;
  if (!seen || seen.startContainer.ownerDocument !== sentence.doc) return false;
  const [from, to] = [seen.comparePoint(...sentence.start), seen.comparePoint(...sentence.end)];
  return begins ? from === 0 : from <= 0 && to >= 0;
}

async function show(book, sentence, range) {
  const box = book.renderer;
  if (!book.isFixedLayout) {
    const whole = !box.scrolled || book.lastLocation?.range?.comparePoint(...sentence.end) === 0;
    if (!isSeen(book, sentence, true) || !whole) await box.scrollToAnchor(range);
    return;
  }
  // a zoomed page is higher than the screen
  const frame = sentence.doc.defaultView.frameElement;
  const place = frame.getBoundingClientRect();
  const scale = place.height / frame.offsetHeight || 1;
  const { top, bottom } = range.getBoundingClientRect();
  const screen = box.getBoundingClientRect();
  if (place.top + top * scale < screen.top || place.top + bottom * scale > screen.bottom) box.scrollTop += place.top + top * scale - screen.top - 40;
}

// false = this was the last page
async function turn(book) {
  const before = openDocs(book)[0];
  if (book.isFixedLayout) {
    await book.next();
    book.renderer.scrollTop = 0;
  } else await book.renderer.nextSection();
  return openDocs(book)[0] !== before;
}

// reads sentence by sentence from the selected words or from the top of the screen, and turns the pages.
// waits = something is open over the page. a stopped sentence is read again from its beginning
export function useReadAloud({ view, waits, rate, lang, onError }) {
  const [state, setState] = useState('off'); // off, on, paused
  const next = useRef(null); // the sentence that is read now
  const from = useRef(null); // selected words
  const until = useRef(0);
  const latest = useRef({});
  latest.current = { onError, lang };

  function start() {
    const book = view.current;
    if (!book?.renderer) return;
    from.current = openDocs(book).map((doc) => doc.getSelection()).find((selection) => selection?.rangeCount && !selection.isCollapsed)?.getRangeAt(0).cloneRange() ?? null;
    next.current = null;
    until.current = Date.now() + LONGEST;
    setState('on');
  }

  const stop = () => setState('off');
  const pause = () => {
    until.current = Date.now() + LONGEST;
    setState((now) => (now === 'on' ? 'paused' : 'on'));
  };

  const speaks = state === 'on' && !waits;
  useEffect(() => {
    if (!speaks) return;
    let stopped = false;
    let marked;

    async function read() {
      const book = view.current;
      let all = await readOpen(book, latest.current.lang);
      // after a pause the same sentence goes on
      const old = next.current;
      next.current = old && (all.find((one) => one.doc === old.doc && one.start[0] === old.start[0] && one.start[1] === old.start[1]) ?? null);
      let empty = 0;
      let goesOn = false; // this sentence follows the last one, it can be on the next page
      while (!stopped) {
        let now = next.current;
        // the page was turned by hand, or it is the first sentence
        if (!now || (!goesOn && !isSeen(book, now))) {
          const docs = openDocs(book);
          if (!all.length || all.some(({ doc }) => !docs.includes(doc))) all = await readOpen(book, latest.current.lang);
          if (stopped) return;
          const selected = from.current;
          from.current = null;
          now = (selected && all.find(({ doc, end }) => doc === selected.startContainer.ownerDocument && selected.comparePoint(...end) >= 0))
            ?? all.find((one) => isSeen(book, one, true)) ?? all.find((one) => isSeen(book, one));
        }
        if (!now) {
          if (++empty > EMPTY) throw new Error('there is no text to read aloud here');
          if (!await turn(book)) return setState('off');
          all = [];
          next.current = null;
          continue;
        }
        empty = 0;
        goesOn = false;
        next.current = now;
        const range = rangeOf(now.doc, now);
        await show(book, now, range);
        if (stopped) return;
        markRange(now.doc, range);
        marked = now.doc;
        const after = all[all.indexOf(now) + 1]?.text;
        const ended = await speak(now.text, languageOf(now.text, latest.current.lang), rate, { next: after && { text: after, lang: languageOf(after, latest.current.lang) } });
        if (stopped) return;
        markRange(now.doc, null);
        if (!ended) return setState('paused'); // something else has begun to speak
        if (Date.now() > until.current) return setState('off');
        if (!isSeen(book, now)) continue;
        let number = all.indexOf(now);
        if (!now.start[0].isConnected) { // the text of a page is written again after a zoom
          all = await readOpen(book, latest.current.lang);
          number = all.findIndex((one) => one.text === now.text);
        }
        goesOn = number + 1 < all.length;
        if (goesOn) next.current = all[number + 1];
        else {
          next.current = null;
          if (!await turn(book)) return setState('off');
          all = [];
        }
      }
    }

    read().catch((err) => {
      if (stopped) return;
      setState('off');
      latest.current.onError(err);
    });
    return () => {
      stopped = true;
      if (marked) markRange(marked, null);
      silence();
    };
  }, [speaks, rate, view]);

  return { on: state !== 'off', paused: state === 'paused', start, stop, pause };
}
