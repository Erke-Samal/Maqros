// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// translates many chapters while the book is read. every finished paragraph is kept, so it goes on after a break
import { useEffect, useRef, useState } from 'react';
import { keepTranslations, keptTranslations, translateMany } from '#api/translatorApi.js';
import { translateHere } from './ownTranslator.js';
import { readParagraphs } from './sentences.js';

const PART = 40; // paragraphs, for one question
const breathe = () => new Promise((resolve) => setTimeout(resolve)); // the page can be turned in between

// what is after the open chapter comes first, then the beginning of the book. until = { index, part } or null: all of it
export function orderOf(count, now, until) {
  const all = Array.from({ length: count }, (_, i) => i);
  if (until) return all.slice(now, until.index + 1);
  return [...all.slice(now), ...all.slice(0, now)];
}

// goal = { until } or null. isPaid = DeepL counts letters, so it waits for `agreed`.
// gives null or { state: 'reads' | 'asks' | 'works' | 'done' | 'failed', letters: still to translate, share: 0..1, error }
export function useBookTranslation({ book, goal, own, from, real, to, agreed, attempt }) {
  const [now, setNow] = useState(null);
  const start = useRef(0);
  start.current = book.place?.section.current ?? 0;
  const { view } = book;
  const isPaid = !own;
  useEffect(() => {
    setNow(null);
    const sections = view.current?.book?.sections;
    if (!goal || !sections) return;
    let old = false;
    const tell = (next) => !old && setNow(next);

    async function work() {
      tell({ state: 'reads', share: 0 });
      const texts = new Set();
      for (const index of orderOf(sections.length, start.current, goal.until)) {
        const doc = await sections[index].createDocument?.();
        await breathe();
        if (old) return;
        const paragraphs = doc?.body ? readParagraphs(doc) : [];
        const here = goal.until?.index === index ? paragraphs.slice(0, Math.ceil(paragraphs.length * goal.until.part)) : paragraphs;
        for (const { text } of here) texts.add(text);
      }
      const all = [...texts];
      const missing = [];
      for (let i = 0; i < all.length; i += PART) {
        const some = all.slice(i, i + PART);
        const kept = isPaid ? [] : await keptTranslations(some, to);
        if (old) return;
        missing.push(...some.filter((_, at) => !kept[at]));
      }
      const size = (list) => list.reduce((sum, text) => sum + text.length, 0);
      const total = size(all) || 1;
      let left = size(missing);
      const step = (state) => tell({ state, letters: left, share: 1 - left / total });
      if (!left) return step('done');
      if (isPaid && !agreed) return step('asks');
      step('works');
      const by = isPaid ? PART : 1;
      for (let i = 0; i < missing.length && !old; i += by) {
        const some = missing.slice(i, i + by);
        if (isPaid) await translateMany(some, from, to); // the app keeps them itself
        else await keepTranslations([[some[0], await translateHere(own, some[0])]], real, to);
        left -= size(some);
        step(left > 0 ? 'works' : 'done');
      }
    }
    work().catch((err) => tell({ state: 'failed', error: err.message }));
    return () => { old = true; };
  }, [view, goal, own, isPaid, from, real, to, agreed, attempt]);
  return now;
}
