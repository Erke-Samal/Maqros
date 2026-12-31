// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import { languageOf, readSentences } from './sentences.js';
import { silence, speak } from './speech.js';

export const VOICE = { least: 0.5, most: 3, step: 0.1 };
const LONGEST = 60 * 60 * 1000; // nothing was pressed: the reader may have fallen asleep, the place in the book must not run away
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

// where the page before begins, the voice goes on from its last sentence. false = this was the first page
async function turnBack(book) {
  const before = openDocs(book)[0];
  if (book.isFixedLayout) await book.prev();
  else await book.renderer.prevSection();
  return openDocs(book)[0] !== before;
}

// undefined = the book has no contents
function chapterOf(book, sentence, range) {
  const page = book.renderer.getContents().find(({ doc }) => doc === sentence.doc);
  return page && book.getProgressOf(page.index, book.isFixedLayout ? null : range).tocItem;
}

// reads sentence by sentence from the selected words or from the top of the screen, and turns the pages.
// waits = something is open over the page. a stopped sentence is read again from its beginning
export function useReadAloud({ view, waits, rate, lang, onError }) {
  const [state, setState] = useState('off'); // off, on, paused, asleep = paused by the timer
  const next = useRef(null); // the sentence that is read now
  const from = useRef(null); // selected words
  const until = useRef(0);
  const coming = useRef(false); // that sentence was chosen here, it can be on a page that is not open yet
  const step = useRef(0); // so many sentences forward or back
  const [steps, setSteps] = useState(0); // every step begins the reading again
  const [sleep, setSleep] = useState(0); // 'chapter' = to its end, a number = minutes that are left, 0 = no timer
  const timer = useRef({ sleep: 0, left: 0, since: 0 }); // the same for the voice, in milliseconds
  const latest = useRef({});
  latest.current = { onError, lang };

  function start() {
    const book = view.current;
    if (!book?.renderer) return;
    from.current = openDocs(book).map((doc) => doc.getSelection()).find((selection) => selection?.rangeCount && !selection.isCollapsed)?.getRangeAt(0).cloneRange() ?? null;
    next.current = null;
    until.current = Date.now() + LONGEST;
    coming.current = false;
    step.current = 0;
    sleepAfter(0);
    setState('on');
  }

  function sleepAfter(value) {
    timer.current = { sleep: value, left: Number(value) * 60000 || 0, since: Date.now() };
    setSleep(value);
  }

  const stop = () => setState('off');
  const go = (on) => {
    until.current = Date.now() + LONGEST;
    setState((now) => (now === 'off' ? now : on ?? now !== 'on' ? 'on' : 'paused'));
  };
  const pause = () => go();
  function move(by) {
    step.current += by;
    setSteps((count) => count + 1);
    go(true);
  }
  // the words come from the player of the system
  const act = (what) => ({ play: () => go(true), pause: () => go(false), toggle: pause, next: () => move(1), previous: () => move(-1), stop })[what]?.();

  const speaks = state === 'on' && !waits;

  // only the time of the voice counts. timers of a hidden window are late, so the clock is asked
  function isLate() {
    const now = timer.current;
    if (typeof now.sleep !== 'number' || !now.sleep) return false;
    now.left -= Date.now() - now.since;
    now.since = Date.now();
    setSleep(Math.max(1, Math.ceil(now.left / 60000)));
    return now.left <= 0;
  }
  const hasTimer = sleep > 0;
  useEffect(() => {
    if (!speaks || !hasTimer) return;
    timer.current.since = Date.now();
    const ticker = setInterval(isLate, 1000);
    return () => {
      clearInterval(ticker);
      isLate();
    };
  }, [speaks, hasTimer]);

  useEffect(() => {
    if (!speaks) return;
    let stopped = false;
    let marked;
    const rest = () => {
      sleepAfter(0);
      setState('asleep');
    };

    async function read() {
      const book = view.current;
      let all = await readOpen(book, latest.current.lang);
      // after a pause the same sentence goes on
      const old = next.current;
      next.current = old && (all.find((one) => one.doc === old.doc && one.start[0] === old.start[0] && one.start[1] === old.start[1]) ?? null);
      let empty = 0;
      let chapter;
      let follows = false; // the voice came here by itself, not the reader
      if (stopped) return;
      if (!next.current) coming.current = false;
      if (step.current && next.current && (coming.current || isSeen(book, next.current))) {
        let number = all.indexOf(next.current) + step.current;
        const forward = step.current > 0;
        step.current = 0;
        for (let tries = 0; !all[number] && tries < EMPTY; tries++) {
          if (!await (forward ? turn(book) : turnBack(book))) break;
          all = await readOpen(book, latest.current.lang);
          number = forward ? 0 : all.length - 1;
        }
        if (stopped) return;
        if (all[number]) next.current = all[number];
        coming.current = Boolean(all[number]);
      }
      step.current = 0;
      while (!stopped) {
        let now = next.current;
        // the page was turned by hand, or it is the first sentence
        if (!now || (!coming.current && !isSeen(book, now))) {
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
        next.current = now;
        const range = rangeOf(now.doc, now);
        await show(book, now, range);
        if (stopped) return;
        coming.current = false;
        const last = chapter;
        chapter = chapterOf(book, now, range);
        if (follows && chapter !== last && timer.current.sleep === 'chapter') return rest(); // the next one is open already
        follows = false;
        markRange(now.doc, range);
        marked = now.doc;
        const after = all[all.indexOf(now) + 1]?.text;
        const ended = await speak(now.text, languageOf(now.text, latest.current.lang), rate, { next: after && { text: after, lang: languageOf(after, latest.current.lang) } });
        if (stopped) return;
        markRange(now.doc, null);
        if (!ended) return setState('paused'); // something else has begun to speak
        if (isLate() || Date.now() > until.current) return rest();
        if (!isSeen(book, now)) continue;
        follows = true;
        let number = all.indexOf(now);
        if (!now.start[0].isConnected) { // the text of a page is written again after a zoom
          all = await readOpen(book, latest.current.lang);
          number = all.findIndex((one) => one.text === now.text);
        }
        coming.current = number + 1 < all.length;
        if (coming.current) next.current = all[number + 1];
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
  }, [speaks, rate, view, steps]);

  return { on: state !== 'off', paused: state === 'paused' || state === 'asleep', speaks, start, stop, pause, move, act, sleep: state === 'off' ? 0 : sleep, asleep: state === 'asleep', sleepAfter };
}
