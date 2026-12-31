// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import { isAndroid } from '../utils/device.js';
import { drawLine, far, hexOf, inkLayer, isMarker, isTouched, lineOf, PAGE, PENS, simplify, toText, widthOf, WIDTHS } from './ink.js';
import { boxAround, changed, cutOut, growFrom, isLooped, keepOnPage, moveBy, neat, shapeOf, turnAround } from './shapes.js';

const COLORS = { black: 'Black', white: 'White', red: 'Red', orange: 'Orange', green: 'Green', blue: 'Blue', purple: 'Purple', pink: 'Pink', yellow: 'Yellow' };
const nameOf = (color) => t(COLORS[color === 'marker' ? 'yellow' : color.replace('marker-', '')]);
const SIZES = { thin: 'Thin', middle: 'Middle', thick: 'Thick' };
const TOOLS = [
  ['pen', 'pen', 'Pen'], ['quill', 'quill', 'Fountain pen'], ['marker', 'marker', 'Marker'],
  ['shape', 'shapes', 'Shapes'], ['rubber', 'rubber', 'Rubber'], ['select', 'lasso', 'Choose what is drawn'],
];
const SHAPES = { line: 'Straight line', arrow: 'Arrow', frame: 'Frame', ellipse: 'Ellipse', triangle: 'Triangle' };
const START = { tool: 'pen', pen: 'red', marker: 'marker', size: 'middle', shape: 'frame', neat: false, own: '#0a9396', wipe: 'middle', whole: false };
const WIPES = { thin: 40, middle: 80, thick: 200 }; // the rubber
const RUBBER_BUTTON = 32; // the other end of a pen
const TURN = 60; // pixels, two fingers turn the page
const PRESS = 6; // pixels, less than this is a press and not a line
const HANDLE = 22; // pixels around a corner of what is chosen
const STALK = 30; // pixels from the frame to the handle that turns it

const withKeys = (text, keys) => (isAndroid ? text : `${text} (${keys})`);
const isColor = (color, marker) => typeof color === 'string' && isMarker(color) === marker && (color in PENS || /^(marker)?#[\da-f]{6}$/i.test(color));

function lastPen() {
  try {
    const kept = { ...START, ...JSON.parse(localStorage.getItem('pen')) };
    const good = isColor(kept.pen, false) && isColor(kept.marker, true) && isColor(kept.own, false)
      && SIZES[kept.size] && WIPES[kept.wipe] && SHAPES[kept.shape] && TOOLS.some(([name]) => name === kept.tool);
    return good ? kept : START;
  } catch {
    return START;
  }
}

// how wide a fountain pen writes: a real pen says how hard it is pressed, a finger is thinner when it is fast
function quillWidth(size, e, speed) {
  const force = e.pointerType === 'pen' && e.pressure ? 0.35 + e.pressure * 1.5 : 0.45 + 1.1 / (1 + speed * 0.9);
  return size * force;
}

// lies over the pages while the reader draws. getPages gives the open ones: [{ doc, index }]
export default function PenLayer({ getPages, getBox, ink, onTurn, onClose }) {
  const [pen, setPen] = useState(lastPen);
  const [folded, setFolded] = useState(false); // only the tools, more of the page is seen
  const [chosen, setChosen] = useState([]); // ids
  const { tool } = pen;
  const color = tool === 'marker' ? pen.marker : pen.pen;
  const fingers = useRef(new Map());
  const work = useRef(null); // what the pointer does now
  const hasPen = useRef(false); // then a finger only moves the page, and a palm draws nothing
  const layer = useRef(null);
  const ring = useRef(null);
  const picked = tool === 'select' ? ink.strokes.filter(({ id }) => chosen.includes(id)) : [];
  const latest = useRef({});
  latest.current = { picked, ink };

  // a line that nobody has ended, for example after Esc
  useEffect(() => () => {
    work.current?.line?.remove();
    if (work.current?.rubbed) latest.current.ink.lift();
  }, []);

  function change(next) {
    const now = { ...pen, ...next };
    setPen(now);
    if (now.tool !== 'select') setChosen([]);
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

  // how much of the page is in one pixel of the screen
  const scaleOf = ({ doc }) => PAGE / (doc.defaultView?.frameElement.getBoundingClientRect().width || PAGE);

  function placeOn({ doc }, e) {
    const box = doc.defaultView.frameElement.getBoundingClientRect();
    const scale = PAGE / box.width;
    const inside = (value, most) => Math.round(Math.min(most, Math.max(0, value)) * scale);
    return [inside(e.clientX - box.left, box.width), inside(e.clientY - box.top, box.height)];
  }

  // ---- the rubber ----

  function showRing(e) {
    const page = pageAt(e.clientX, e.clientY);
    if (!ring.current || !layer.current) return;
    ring.current.hidden = !page;
    if (!page) return;
    const box = layer.current.getBoundingClientRect();
    const size = (2 * WIPES[pen.wipe]) / scaleOf(page);
    Object.assign(ring.current.style, { width: `${size}px`, height: `${size}px`, left: `${e.clientX - box.left}px`, top: `${e.clientY - box.top}px` });
  }

  function rub(e) {
    const page = pageAt(e.clientX, e.clientY);
    if (!page) return;
    const now = work.current;
    const at = placeOn(page, e);
    const size = WIPES[pen.wipe];
    // a fast hand jumps over a line, so the way from the last place is looked at too
    const from = now.last?.index === page.index ? now.last.at : at;
    now.last = { index: page.index, at };
    const steps = Math.ceil(far(at, from) / (size / 2)) || 1;
    const way = Array.from({ length: steps }, (_, i) => [0, 1].map((k) => at[k] + ((from[k] - at[k]) * i) / steps));
    const gone = [];
    const left = [];
    for (const one of now.strokes) {
      if (one.page !== page.index) continue;
      if (pen.whole) {
        if (way.some((place) => isTouched(one, place, size))) gone.push(one);
        continue;
      }
      const pieces = cutOut(one, way, size);
      if (!pieces) continue;
      gone.push(one);
      left.push(...pieces);
    }
    if (!gone.length) return;
    const added = ink.rub(gone, left, now.rubbed);
    now.rubbed = true;
    now.strokes = [...now.strokes.filter((one) => !gone.includes(one)), ...added];
  }

  // ---- what is chosen ----

  const pageOf = (index) => getPages().find((page) => page.index === index && page.doc.defaultView);

  // the frame around it with its handles, in the numbers of the page
  function frameAround(strokes, page) {
    const scale = scaleOf(page);
    const box = boxAround(strokes);
    const gap = 6 * scale;
    const [left, top, right, bottom] = [box.left - gap, box.top - gap, box.right + gap, box.bottom + gap];
    const turnY = top - STALK * scale < 0 ? bottom + STALK * scale : top - STALK * scale; // under it at the top of a page
    return { box, scale, left, top, right, bottom, corners: [[left, top], [right, top], [right, bottom], [left, bottom]], turn: [(left + right) / 2, turnY] };
  }

  const pickedPage = picked.length ? pageOf(picked[0].page) : null;
  // drawn after every render: a zoom changes the size of the handles, and a turned page has no frame any more
  useEffect(() => {
    if (!pickedPage) return undefined;
    const { doc } = pickedPage;
    const around = frameAround(picked, pickedPage);
    const group = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('class', 'maqros-chosen');
    const add = (name, values) => {
      const one = doc.createElementNS('http://www.w3.org/2000/svg', name);
      for (const [key, value] of Object.entries(values)) one.setAttribute(key, value);
      group.append(one);
    };
    const thin = { stroke: '#3584e4', 'stroke-width': 1.5 * around.scale };
    add('rect', { x: around.left, y: around.top, width: around.right - around.left, height: around.bottom - around.top, rx: 4 * around.scale, 'stroke-dasharray': `${5 * around.scale} ${4 * around.scale}`, ...thin });
    const [x, y] = around.turn;
    add('line', { x1: x, x2: x, y1: y < around.top ? around.top : around.bottom, y2: y, ...thin });
    for (const [cx, cy] of [...around.corners, around.turn]) add('circle', { cx, cy, r: 6 * around.scale, fill: '#fff', ...thin });
    inkLayer(doc).append(group);
    return () => group.remove();
  });

  useEffect(() => {
    function onKey(e) {
      if (!latest.current.picked.length || (e.key !== 'Delete' && e.key !== 'Backspace') || e.target.closest?.('input, textarea')) return;
      e.preventDefault();
      latest.current.ink.change(latest.current.picked);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // presses a handle, the chosen lines themselves, or begins a loop around other ones
  function startChoosing(e, page) {
    const at = placeOn(page, e);
    const base = { pointer: e.pointerId, page, at, begin: [e.clientX, e.clientY] };
    if (picked.length && picked[0].page === page.index) {
      const around = frameAround(picked, page);
      const near = (place) => far(place, at) < HANDLE * around.scale;
      const center = [(around.left + around.right) / 2, (around.top + around.bottom) / 2];
      if (near(around.turn)) return { ...base, change: 'turn', center, around };
      const corner = around.corners.findIndex(near);
      if (corner >= 0) return { ...base, change: 'grow', center: around.corners[(corner + 2) % 4], around };
      if (at[0] > around.left && at[0] < around.right && at[1] > around.top && at[1] < around.bottom) return { ...base, change: 'move', around };
    }
    const line = drawLine(page.doc, { color: 'blue', width: 1.5 * scaleOf(page), points: [at] });
    line.setAttribute('stroke-dasharray', `${5 * scaleOf(page)} ${4 * scaleOf(page)}`);
    inkLayer(page.doc).append(line);
    return { ...base, loop: [at], line };
  }

  // the lines follow the hand as a picture, their points change when it is lifted
  function moveChosen(now, e) {
    const at = placeOn(now.page, e);
    const { center, around: { box } } = now;
    const { innerWidth, innerHeight } = now.page.doc.defaultView;
    let transform;
    if (now.change === 'move') {
      const by = keepOnPage([at[0] - now.at[0], at[1] - now.at[1]], box, (PAGE * innerHeight) / innerWidth);
      now.how = [moveBy(by)];
      transform = `translate(${by.join(' ')})`;
    } else if (now.change === 'grow') {
      const times = Math.min(20, Math.max(0.1, far(at, center) / (far(now.at, center) || 1)));
      now.how = [growFrom(center, times), times];
      transform = `translate(${center.join(' ')}) scale(${times}) translate(${center.map((value) => -value).join(' ')})`;
    } else {
      const angleOf = ([x, y]) => Math.atan2(y - center[1], x - center[0]);
      let angle = angleOf(at) - angleOf(now.at);
      const quarter = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
      if (Math.abs(angle - quarter) < 0.06) angle = quarter; // it holds on to 45 and 90 degrees
      now.how = [turnAround(center, angle)];
      transform = `rotate(${(angle * 180) / Math.PI} ${center.join(' ')})`;
    }
    for (const { id } of picked) lineOf(now.page.doc, id)?.setAttribute('transform', transform);
    now.page.doc.querySelector('.maqros-chosen')?.setAttribute('transform', transform);
  }

  function endChoosing(now, e) {
    const isPress = Math.hypot(e.clientX - now.begin[0], e.clientY - now.begin[1]) < PRESS;
    if (now.change) {
      if (now.how && !isPress && e.type !== 'pointercancel') {
        const [how, times] = now.how;
        setChosen(ink.change(picked, picked.map((one) => changed(one, how, times))).map(({ id }) => id));
      } else {
        for (const { id } of picked) lineOf(now.page.doc, id)?.removeAttribute('transform');
        now.page.doc.querySelector('.maqros-chosen')?.removeAttribute('transform');
      }
      return;
    }
    now.line.remove();
    if (e.type === 'pointercancel') return;
    const onPage = ink.strokes.filter((one) => one.page === now.page.index);
    // the top one of those under the finger
    const found = isPress || now.loop.length < 3
      ? onPage.filter((one) => isTouched(one, now.at, 10 * scaleOf(now.page))).slice(-1)
      : onPage.filter((one) => isLooped(one, now.loop));
    setChosen(found.map(({ id }) => id));
  }

  const repaint = (next) => setChosen(ink.change(picked, picked.map(next)).map(({ id }) => id));
  // a marker stays a marker
  const colorFor = (stroke, name) => (!isMarker(stroke.color) ? name : name.startsWith('#') ? `marker${name}` : name === 'yellow' ? 'marker' : PENS[`marker-${name}`] ? `marker-${name}` : `marker${PENS[name]}`);

  function duplicate() {
    const { doc } = pickedPage;
    const box = boxAround(picked);
    const { innerWidth, innerHeight } = doc.defaultView;
    const height = (PAGE * innerHeight) / innerWidth;
    const by = keepOnPage([250, 250], box, height);
    setChosen(ink.change([], picked.map((one) => changed(one, moveBy(by)))).map(({ id }) => id));
  }

  // ---- the pointer ----

  const middle = () => {
    const all = [...fingers.current.values()];
    return [0, 1].map((k) => all.reduce((sum, at) => sum + at[k], 0) / all.length);
  };

  function start(e) {
    if (e.pointerType === 'pen') hasPen.current = true;
    if (e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
      // two fingers move the page, what the first one began was not a line
      if (fingers.current.size === 2 && !work.current?.rubbed) {
        e.currentTarget.setPointerCapture(e.pointerId);
        if (work.current?.change) endChoosing(work.current, { type: 'pointercancel' });
        work.current?.line?.remove();
        if (ring.current) ring.current.hidden = true;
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
    layer.current.parentElement.classList.add('pen-busy'); // the buttons don't cover the place under the hand
    if (isRubber) {
      work.current = { pointer: e.pointerId, strokes: ink.strokes, rubbed: false };
      showRing(e);
      return rub(e);
    }
    const page = pageAt(e.clientX, e.clientY);
    if (!page) return;
    if (tool === 'select') {
      work.current = startChoosing(e, page);
      return;
    }
    const width = widthOf(color, pen.size);
    const at = placeOn(page, e);
    const points = [tool === 'quill' ? [...at, Math.round(quillWidth(width, e, 1))] : at];
    const line = drawLine(page.doc, { color, width, points });
    inkLayer(page.doc).append(line);
    work.current = { pointer: e.pointerId, page, points, line, color, width, tool, shape: pen.shape, time: e.timeStamp, begin: [e.clientX, e.clientY] };
  }

  function addPoint(now, e) {
    const at = placeOn(now.page, e);
    if (now.tool !== 'quill') return now.points.push(at);
    const last = now.points.at(-1);
    const way = far(last, at);
    if (way < 12) return undefined; // the way is too short to know how fast it is
    const speed = way / scaleOf(now.page) / Math.max(1, e.timeStamp - now.time);
    now.time = e.timeStamp;
    // slowly, a jump in the width looks like a knot
    return now.points.push([...at, Math.max(3, Math.round(last[2] * 0.75 + quillWidth(now.width, e, speed) * 0.25))]);
  }

  function move(e) {
    const now = work.current;
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (tool === 'rubber' && !now?.two && (now || e.pointerType !== 'touch')) showRing(e);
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
    } else if (now.strokes) rub(e);
    else {
      if (!now.page.doc.defaultView) return; // the page was turned under the pen
      if (now.change) return moveChosen(now, e);
      if (now.loop) {
        now.loop.push(placeOn(now.page, e));
        now.line.setAttribute('d', `M${now.loop.map((point) => point.join(' ')).join('L')}`);
        return;
      }
      if (now.tool === 'shape') now.points = shapeOf(now.shape, now.points[0], placeOn(now.page, e));
      else {
        const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const one of all.length ? all : [e]) addPoint(now, one);
      }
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
    if (!work.current || now?.pointer === e.pointerId) layer.current?.parentElement.classList.remove('pen-busy');
    if (now?.two || now?.pointer !== e.pointerId) return;
    work.current = null;
    if (now.strokes) {
      if (now.rubbed) ink.lift();
      if (e.pointerType === 'touch' && ring.current) ring.current.hidden = true;
      return;
    }
    if (now.change || now.loop) return endChoosing(now, e);
    if (!now.line) return;
    now.line.remove(); // the saved one comes to its place
    if (e.type === 'pointercancel') return;
    if (now.tool === 'shape' && Math.hypot(e.clientX - now.begin[0], e.clientY - now.begin[1]) < PRESS) return;
    const isLine = now.tool === 'pen' || now.tool === 'marker';
    const points = isLine && pen.neat ? neat(now.points) : now.tool === 'shape' ? now.points : simplify(now.points);
    ink.change([], [{ page: now.page.index, color: now.color, width: now.width, points: toText(points) }]);
  }

  // ---- the buttons ----

  const open = getPages();
  const here = ink.strokes.filter((stroke) => open.some(({ index }) => index === stroke.page));
  const button = (label, icon, onClick, more = {}) => <button key={label} type="button" aria-label={label} title={label} onClick={onClick} {...more}><Icon name={icon} size={18} /></button>;
  const chip = (label, icon, onClick, more = {}) => <button key={label} type="button" className="pen-chip" onClick={onClick} {...more}><Icon name={icon} size={16} />{label}</button>;
  const sizes = (value, onPick) => WIDTHS.map((size) => (
    <button key={size} type="button" className="pen-size" aria-pressed={value === size} aria-label={t(SIZES[size])} title={t(SIZES[size])} onClick={() => onPick(size)}><span data-size={size} /></button>
  ));
  const colors = (marker, value, onPick) => {
    const own = `${marker ? 'marker' : ''}${pen.own}`;
    return (
      <div className="pen-row">
        {Object.keys(PENS).filter((name) => isMarker(name) === marker).map((name) => (
          <button key={name} type="button" className="pen-color" aria-pressed={value === name} aria-label={nameOf(name)} title={nameOf(name)} onClick={() => onPick(name)}>
            <span className="pen-dot" style={{ background: PENS[name] }} />
          </button>
        ))}
        <label className="pen-color pen-own" data-on={value === own || undefined} title={t('Own color')}>
          <span className="pen-dot" style={{ '--own': pen.own }} />
          <input type="color" aria-label={t('Own color')} value={pen.own} onClick={() => onPick(own)} onChange={(e) => onPick(`${marker ? 'marker' : ''}${e.target.value}`, e.target.value)} />
        </label>
      </div>
    );
  };
  const sameOf = (values) => (new Set(values).size === 1 ? values[0] : undefined);

  return (
    <>
      <div ref={layer} className={`pen-layer pen-${tool}`} onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onPointerLeave={() => ring.current && !work.current && (ring.current.hidden = true)} onWheel={(e) => getBox()?.scrollBy(e.deltaX, e.deltaY)}>
        {tool === 'rubber' && <i ref={ring} className="rubber-ring" hidden />}
      </div>
      <div className="auto-bar pen-bar" role="toolbar" aria-label={t('Pen')}>
        <div className="pen-row">
          {TOOLS.map(([name, icon, label]) => button(t(label), name === 'shape' && tool === 'shape' ? pen.shape : icon, () => {
            setFolded(tool === name && !folded); // the same button again leaves only the tools
            if (tool !== name) change({ tool: name });
          }, { 'aria-pressed': tool === name }))}
          <i className="pen-gap" />
          {button(t('Take back the last line'), 'undo', ink.undo, { title: withKeys(t('Take back the last line'), 'Ctrl Z'), disabled: !ink.can.undo })}
          {button(t('Bring the line back'), 'redo', ink.redo, { title: withKeys(t('Bring the line back'), 'Ctrl Shift Z'), disabled: !ink.can.redo })}
          {button(t('Close the pen'), 'close', onClose, { title: withKeys(t('Close the pen'), 'P') })}
        </div>
        {!folded && (tool === 'rubber' ? (
          <>
            <div className="pen-row">
              {chip(t('Only here'), 'rubber', () => change({ whole: false }), { 'aria-pressed': !pen.whole, title: t('Takes away only what it goes over') })}
              {chip(t('Whole line'), 'line', () => change({ whole: true }), { 'aria-pressed': pen.whole, title: t('Takes away the whole line that it touches') })}
            </div>
            <div className="pen-row">
              {sizes(pen.wipe, (wipe) => change({ wipe }))}
              <i className="pen-gap" />
              {button(t('Clean the page'), 'trash', () => ink.change(here), { disabled: !here.length })}
            </div>
          </>
        ) : tool === 'select' ? (picked.length ? (
          <>
            {colors(false, sameOf(picked.map((one) => one.color)), (name, own) => { if (own) change({ own }); repaint((one) => ({ ...one, color: colorFor(one, name) })); })}
            <div className="pen-row">
              {chip(t('Copy'), 'copy', duplicate)}
              {chip(t('Delete'), 'trash', () => ink.change(picked))}
            </div>
          </>
        ) : <p className="pen-hint">{t('Press a drawn line or circle some of them')}</p>) : (
          <>
            {colors(tool === 'marker', color, (name, own) => change({ [tool === 'marker' ? 'marker' : 'pen']: name, ...(own && { own }) }))}
            <div className="pen-row">
              {tool === 'shape' && Object.entries(SHAPES).map(([name, label]) => button(t(label), name, () => change({ shape: name }), { 'aria-pressed': pen.shape === name }))}
              {(tool === 'pen' || tool === 'marker') && chip(t('Even out'), 'wand', () => change({ neat: !pen.neat }), { 'aria-pressed': pen.neat, title: t('A crooked line becomes straight, a drawn circle or frame becomes even') })}
              {tool !== 'quill' && <i className="pen-gap" />}
              {sizes(pen.size, (size) => change({ size }))}
            </div>
          </>
        ))}
      </div>
    </>
  );
}
