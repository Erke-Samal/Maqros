// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// translates the chapter a little ahead of the reader: a page that nobody opens costs nothing
import { useEffect, useMemo, useRef, useState } from 'react';
import { hasTranslator, keepTranslations, keptTranslations, translateMany } from '#api/translatorApi.js';
import { translateHere, wayFor } from './ownTranslator.js';
import { languageOfText, readParagraphs } from './sentences.js';

const AHEAD = 2500; // letters after the page that is open
const PAUSE = 400; // pages that are only flipped through are not translated

// the first and the last paragraph on the screen
export function findSeen(paragraphs, range) {
  const compare = (node, offset) => {
    try {
      return range.comparePoint(node, offset);
    } catch {
      return null; // the chapter has just been closed
    }
  };
  const places = paragraphs.map((one) => one.shown ?? one); // the translation can already stand there
  const first = places.findIndex(({ last }) => compare(last, last.length) >= 0 && compare(last, last.length) !== null);
  const end = places.findLastIndex(({ first: node }) => compare(node, 0) <= 0 && compare(node, 0) !== null);
  return first < 0 || end < first ? null : [first, end];
}

// numbers of the paragraphs that should be ready now
export function wantedNow(paragraphs, [first, end], ahead = AHEAD) {
  let last = end;
  for (let letters = 0; last + 1 < paragraphs.length && letters < ahead; last++) letters += paragraphs[last + 1].text.length;
  return paragraphs.slice(first, last + 1);
}

// extent = 'only': the page where it was chosen, 'chapter': to its end, otherwise a little after the page. since = when it was chosen
// place = where the book is open, lang = what the book says about itself.
// gives { status, error, doc, from, way: the models that are missing, paragraphs, seen, done: Map(text -> translation), again }
export function useTranslation({ place, lang, to, extent, since }) {
  const [found, setFound] = useState(null); // who translates: { real, to, own: the downloaded models, way: all models, hasKey }
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState({ to, done: new Map() });
  const asked = useRef(new Set());
  const latest = useRef(to);
  latest.current = to;
  const done = ready.to === to ? ready.done : null;

  const doc = place?.range?.startContainer.ownerDocument;
  const read = useRef(new WeakMap()); // a page that was translated and is open again must not be read again
  const paragraphs = useMemo(() => {
    if (!doc) return [];
    if (!read.current.has(doc)) read.current.set(doc, readParagraphs(doc));
    return read.current.get(doc);
  }, [doc]);
  const seen = useMemo(() => (paragraphs.length ? findSeen(paragraphs, place.range) : null), [paragraphs, place]);
  const [from, real] = useMemo(() => {
    const own = lang?.toLowerCase().split(/[-_]/)[0] ?? '';
    const letters = languageOfText(paragraphs.map((one) => one.text).join(' ').slice(0, 5000), own);
    return [letters === own ? own : '', letters]; // a book can be wrong about its language, then DeepL looks itself
  }, [paragraphs, lang]);
  const only = useRef({}); // the texts of the one page
  if (extent === 'only' && seen && only.current.since !== since) only.current = { since, texts: new Set(paragraphs.slice(seen[0], seen[1] + 1).map((one) => one.text)) };
  const isWanted = (text) => extent !== 'only' || Boolean(only.current.texts?.has(text));
  const same = real === to && paragraphs.length > 0;

  useEffect(() => {
    let old = false;
    Promise.all([wayFor(real, to), hasTranslator()])
      .then(([{ way, ready: isHere }, hasKey]) => !old && setFound({ real, to, own: isHere ? way : null, way, hasKey }), (err) => !old && setError(err.message));
    return () => { old = true; };
  }, [real, to, attempt]);
  const who = found?.real === real && found.to === to ? found : null; // not the answer for another language
  const canStart = !!(who?.own || who?.hasKey);

  useEffect(() => {
    if (!canStart || !seen || same) return;
    let old = false;
    const waiting = new Set(); // for the model of this device, it does one after another
    const timer = setTimeout(async () => {
      const key = (text) => `${to} ${text}`;
      const ahead = extent === 'chapter' ? Infinity : AHEAD;
      let texts = [...new Set(wantedNow(paragraphs, seen, ahead).map((one) => one.text))].filter((text) => isWanted(text) && !asked.current.has(key(text)));
      if (!texts.length) return;
      for (const text of texts) asked.current.add(key(text));
      const show = (pairs) => latest.current === to && setReady((now) => ({ to, done: new Map([...(now.to === to ? now.done : []), ...pairs]) }));
      if (who.own) {
        const kept = await keptTranslations(texts, to).catch(() => []); // without them it is only slower
        show(texts.map((text, i) => [text, kept[i]]).filter(([, answer]) => answer));
        texts = texts.filter((_, i) => !kept[i]);
        for (const text of texts) waiting.add(text);
        if (old) for (const text of texts) asked.current.delete(key(text));
        for (const text of texts) {
          if (old) return;
          waiting.delete(text);
          try {
            const answer = await translateHere(who.own, text);
            show([[text, answer]]);
            keepTranslations([[text, answer]], real, to).catch(() => {});
            if (!old) setError('');
          } catch (err) {
            for (const one of [text, ...waiting]) asked.current.delete(key(one));
            waiting.clear();
            if (!old) setError(err.message);
            return;
          }
        }
        return;
      }
      try {
        const answers = await translateMany(texts, from, to);
        setError('');
        show(texts.map((text, i) => [text, answers[i].text]));
      } catch (err) {
        for (const text of texts) asked.current.delete(key(text));
        setError(err.message);
      }
    }, PAUSE);
    return () => {
      old = true;
      clearTimeout(timer);
      for (const text of waiting) asked.current.delete(`${to} ${text}`); // the next page is more important
    };
  }, [canStart, who, paragraphs, seen, same, from, to, attempt, extent, since]);

  // another language and back: what was translated for it is asked again, the app remembers it
  useEffect(() => () => asked.current.clear(), [to]);

  const status = same ? 'same' : !who ? 'loading' : !canStart ? 'none' : 'ready';
  return { status, error, isWanted, own: who?.own ?? null, book: from, doc, from: real, way: who?.way ?? null, paragraphs, seen, done: done ?? new Map(), again: () => { setError(''); setAttempt((n) => n + 1); } };
}
