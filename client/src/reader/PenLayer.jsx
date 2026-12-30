// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import { isAndroid } from '../utils/device.js';
import { drawLine, frameOf, inkLayer, isMarker, isTouched, PAGE, PENS, simplify, toText, widthOf, WIDTHS } from './ink.js';

const COLORS = { black: 'Black', white: 'White', red: 'Red', orange: 'Orange', green: 'Green', blue: 'Blue', purple: 'Purple', pink: 'Pink', yellow: 'Yellow' };
const nameOf = (color) => t(COLORS[color === 'marker' ? 'yellow' : color.replace('marker-', '')]);
const SIZES = { thin: 'Thin', middle: 'Middle', thick: 'Thick' };
const TOOLS = [
  ['pen', 'pen', 'Pen'], ['marker', 'marker', 'Marker'], ['line', 'line', 'Straight line'], ['frame', 'frame', 'Frame'],
];
const START = { tool: 'pen', pen: 'red', marker: 'marker', size: 'middle' };
const RUBBER = 60;
const RUBBER_BUTTON = 32; // the other end of a pen
const TURN = 60; // pixels, two fingers turn the page

const withKeys = (text, keys) => (isAndroid ? text : `${text} (${keys})`);

function lastPen() {
  try {
    const kept = JSON.parse(localStorage.getItem('pen')) ?? {};
    const good = PENS[kept.pen] && PENS[kept.marker] && SIZES[kept.size] && TOOLS.some(([name]) => name === kept.tool);
    return good ? kept : START;
  } catch {
    return START;
  }
}

// lies over the pages while the reader draws. getPages gives the open ones: [{ doc, index }]
export default function PenLayer({ getPages, getBox, ink, onTurn, onClose }) {
  const [pen, setPen] = useState(lastPen);
  const [rubber, setRubber] = useState(false);
  const tool = rubber ? 'rubber' : pen.tool;
  const color = pen.tool === 'marker' ? pen.marker : pen.pen;
  const fingers = useRef(new Map());
  const work = useRef(null); // what the pointer does now
  const hasPen = useRef(false); // then a finger only moves the page, and a palm draws nothing

  // a line that nobody has ended, for example after Esc
  useEffect(() => () => work.current?.line?.remove(), []);

  function change(next) {
    const now = { ...pen, ...next };
    setPen(now);
    setRubber(false);
    localStorage.setItem('pen', JSON.stringify(now));
  }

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
    const together = now.gone.size > 0;
    for (const { id } of touched) now.gone.add(id);
    ink.erase(touched, together);
  }

  const middle = () => {
    const all = [...fingers.current.values()];
    return [0, 1].map((k) => all.reduce((sum, at) => sum + at[k], 0) / all.length);
  };

  function start(e) {
    if (e.pointerType === 'pen') hasPen.current = true;
    if (e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
      // two fingers move the page, what the first one began was not a line
      if (fingers.current.size === 2 && !work.current?.gone?.size) {
        e.currentTarget.setPointerCapture(e.pointerId);
        work.current?.line?.remove();
        work.current = { two: true, from: middle(), begin: middle(), moved: false };
        return;
      }
    }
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
    const width = widthOf(color, pen.size);
    const line = drawLine(page.doc, { color, width, points });
    inkLayer(page.doc).append(line);
    work.current = { pointer: e.pointerId, page, points, line, color, width, tool };
  }

  function move(e) {
    const now = work.current;
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (now?.two) {
      if (fingers.current.size < 2) return;
      const at = middle();
      const box = getBox();
      const before = box && [box.scrollLeft, box.scrollTop];
      box?.scrollBy(now.from[0] - at[0], now.from[1] - at[1]);
      if (box && (before[0] !== box.scrollLeft || before[1] !== box.scrollTop)) now.moved = true;
      now.from = at;
      return;
    }
    if (now?.pointer !== e.pointerId) return;
    if (now.from) {
      getBox()?.scrollBy(now.from[0] - e.clientX, now.from[1] - e.clientY);
      now.from = [e.clientX, e.clientY];
    } else if (now.gone) rub(e);
    else {
      if (!now.page.doc.defaultView) return; // the page was turned under the pen
      const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const one of all.length ? all : [e]) now.points.push(placeOn(now.page, one));
      if (now.tool === 'line') now.points = [now.points[0], now.points.at(-1)];
      if (now.tool === 'frame') now.points = frameOf(now.points[0], placeOn(now.page, e));
      now.line.setAttribute('d', drawLine(now.page.doc, now).getAttribute('d'));
    }
  }

  function finish(e) {
    const now = work.current;
    fingers.current.delete(e.pointerId);
    if (now?.two) {
      const [x, y] = [now.from[0] - now.begin[0], now.from[1] - now.begin[1]];
      work.current = { pointer: null }; // the other finger draws nothing until it is lifted too
      if (!now.moved && Math.abs(x) > TURN && Math.abs(x) > Math.abs(y)) onTurn(x < 0 ? 1 : -1);
    }
    if (!fingers.current.size && work.current?.pointer === null) work.current = null;
    if (now?.two || now?.pointer !== e.pointerId) return;
    work.current = null;
    if (!now.line) return;
    now.line.remove(); // the saved one comes to its place
    if (e.type === 'pointercancel') return;
    if (now.tool === 'frame' && now.points.length < 8) return; // only a press
    ink.add({ page: now.page.index, color: now.color, width: now.width, points: toText(now.tool === 'frame' ? now.points : simplify(now.points)) });
  }

  const open = getPages();
  const here = ink.strokes.filter((stroke) => open.some(({ index }) => index === stroke.page));
  const button = (label, icon, onClick, more = {}) => <button type="button" aria-label={label} title={label} onClick={onClick} {...more}><Icon name={icon} size={18} /></button>;
  return (
    <>
      <div className={`pen-layer${rubber ? ' pen-rubber' : ''}`} onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onWheel={(e) => getBox()?.scrollBy(e.deltaX, e.deltaY)} />
      <div className="auto-bar pen-bar" role="toolbar" aria-label={t('Pen')}>
        <div className="pen-row">
          {TOOLS.map(([name, icon, label]) => <span key={name}>{button(t(label), icon, () => change({ tool: name }), { 'aria-pressed': tool === name })}</span>)}
          {button(t('Rubber'), 'rubber', () => setRubber(true), { 'aria-pressed': rubber, title: t('Rubber: takes away the whole line') })}
          <i className="pen-gap" />
          {button(t('Take back the last line'), 'undo', ink.undo, { title: withKeys(t('Take back the last line'), 'Ctrl Z'), disabled: !ink.can.undo })}
          {button(t('Bring the line back'), 'redo', ink.redo, { title: withKeys(t('Bring the line back'), 'Ctrl Shift Z'), disabled: !ink.can.redo })}
          {button(t('Clean the page'), 'trash', () => ink.erase(here), { disabled: !here.length })}
          {button(t('Close the pen'), 'close', onClose, { title: withKeys(t('Close the pen'), 'P') })}
        </div>
        <div className="pen-row" hidden={rubber}>
          {Object.keys(PENS).filter((name) => isMarker(name) === (pen.tool === 'marker')).map((name) => (
            <button key={name} type="button" className="pen-color" aria-pressed={color === name} aria-label={nameOf(name)} title={nameOf(name)} onClick={() => change(isMarker(name) ? { marker: name } : { pen: name })}>
              <span className="pen-dot" style={{ background: PENS[name] }} />
            </button>
          ))}
          <i className="pen-gap" />
          {WIDTHS.map((size) => (
            <button key={size} type="button" className="pen-size" aria-pressed={pen.size === size} aria-label={t(SIZES[size])} title={t(SIZES[size])} onClick={() => change({ size })}><span data-size={size} /></button>
          ))}
        </div>
      </div>
    </>
  );
}
