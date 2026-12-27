// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import { drawLine, inkLayer, isTouched, PAGE, PENS, simplify, toText, widthOf } from './ink.js';

const NAMES = { black: 'Black pen', red: 'Red pen', blue: 'Blue pen', green: 'Green pen', marker: 'Marker' };
const RUBBER = 60;
const RUBBER_BUTTON = 32; // the other end of a pen

// lies over the pages while the reader draws. getPages gives the open ones: [{ doc, index }]
export default function PenLayer({ getPages, getBox, ink, onClose }) {
  const [tool, setTool] = useState('red');
  const work = useRef(null); // what the pointer does now
  const hasPen = useRef(false); // then a finger only moves the page, and a palm draws nothing

  // a line that nobody has ended, for example after Esc
  useEffect(() => () => work.current?.line?.remove(), []);

  function pageAt(x, y) {
    for (const { doc, index } of getPages()) {
      const frame = doc.defaultView?.frameElement;
      if (!frame) continue;
      // the margins of a page can be cut off, the box around it shows what is left
      const boxes = [frame, frame.parentElement ?? frame].map((one) => one.getBoundingClientRect());
      if (boxes.every((box) => box.width && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)) return { doc, index };
    }
    return null;
  }

  function placeOn({ doc }, e) {
    const box = doc.defaultView.frameElement.getBoundingClientRect();
    const scale = PAGE / box.width;
    const inside = (value, most) => Math.round(Math.min(most, Math.max(0, value)) * scale);
    return [inside(e.clientX - box.left, box.width), inside(e.clientY - box.top, box.height)];
  }

  function rub(e) {
    const page = pageAt(e.clientX, e.clientY);
    if (!page) return;
    const now = work.current;
    const at = placeOn(page, e);
    // a fast hand jumps over a line, so the way from the last place is looked at too
    const from = now.last?.index === page.index ? now.last.at : at;
    now.last = { index: page.index, at };
    const steps = Math.ceil(Math.hypot(at[0] - from[0], at[1] - from[1]) / RUBBER) || 1;
    const way = Array.from({ length: steps }, (_, i) => [0, 1].map((k) => at[k] + ((from[k] - at[k]) * i) / steps));
    const touched = ink.strokes.filter((one) => one.page === page.index && !now.gone.has(one.id) && way.some((place) => isTouched(one, place, RUBBER)));
    if (!touched.length) return;
    for (const { id } of touched) now.gone.add(id);
    ink.erase(touched.map(({ id }) => id));
  }

  function start(e) {
    if (e.pointerType === 'pen') hasPen.current = true;
    const isRubber = tool === 'rubber' || (e.buttons & RUBBER_BUTTON) !== 0;
    if (work.current || (e.button && !isRubber)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch' && hasPen.current) {
      work.current = { pointer: e.pointerId, from: [e.clientX, e.clientY] };
      return;
    }
    if (isRubber) {
      work.current = { pointer: e.pointerId, gone: new Set() };
      return rub(e);
    }
    const page = pageAt(e.clientX, e.clientY);
    if (!page) return;
    const points = [placeOn(page, e)];
    const line = drawLine(page.doc, { color: tool, width: widthOf(tool), points });
    inkLayer(page.doc).append(line);
    work.current = { pointer: e.pointerId, page, points, line, color: tool };
  }

  function move(e) {
    const now = work.current;
    if (now?.pointer !== e.pointerId) return;
    if (now.from) {
      getBox()?.scrollBy(now.from[0] - e.clientX, now.from[1] - e.clientY);
      now.from = [e.clientX, e.clientY];
    } else if (now.gone) rub(e);
    else {
      if (!now.page.doc.defaultView) return; // the page was turned under the pen
      const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const one of all.length ? all : [e]) now.points.push(placeOn(now.page, one));
      now.line.setAttribute('d', drawLine(now.page.doc, now).getAttribute('d'));
    }
  }

  function finish(e) {
    const now = work.current;
    if (now?.pointer !== e.pointerId) return;
    work.current = null;
    if (!now.line) return;
    now.line.remove(); // the saved one comes to its place
    if (e.type === 'pointercancel') return;
    ink.add({ page: now.page.index, color: now.color, width: widthOf(now.color), points: toText(simplify(now.points)) });
  }

  return (
    <>
      <div className={`pen-layer${tool === 'rubber' ? ' pen-rubber' : ''}`} onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onWheel={(e) => getBox()?.scrollBy(e.deltaX, e.deltaY)} />
      <div className="auto-bar pen-bar" role="toolbar" aria-label={t('Pen')}>
        {Object.keys(PENS).map((name) => (
          <button key={name} type="button" aria-pressed={tool === name} aria-label={t(NAMES[name])} title={t(NAMES[name])} onClick={() => setTool(name)}>
            <span className={name === 'marker' ? 'pen-dot pen-wide' : 'pen-dot'} style={{ background: PENS[name] }} />
          </button>
        ))}
        <button type="button" aria-pressed={tool === 'rubber'} aria-label={t('Rubber')} title={t('Rubber: takes away the whole line')} onClick={() => setTool('rubber')}><Icon name="rubber" size={16} /></button>
        <button type="button" aria-label={t('Take back the last line')} title={t('Take back the last line (Ctrl Z)')} onClick={ink.undo}><Icon name="undo" size={16} /></button>
        <button type="button" aria-label={t('Close the pen')} title={t('Close the pen (P)')} onClick={onClose}><Icon name="close" size={16} /></button>
      </div>
    </>
  );
}
