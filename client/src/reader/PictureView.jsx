// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { canCopyPicture, copyPicture, saveFile } from '#api/platform.js';
import Icon from '../components/Icon.jsx';
import { message, t } from '../i18n/index.js';
import { safeName } from '../utils/obsidian.js';
import useBack from '../utils/useBack.js';
import { WHOLE, drawPicture, fitted, keepIn, mostZoom, takePicture, zoomAt } from './picture.js';
import './picture.css';

const STEP = 1.4; // one press of + or −
const NEAR = 2.5; // two quick taps
const MOVE = 80; // one press of an arrow, in pixels
const QUICK = 300;

// a picture of the book on the whole window. element = where it is on the page, name = of the file when it is saved
export default function PictureView({ element, name, toast, onClose }) {
  const dialogRef = useRef(null);
  const imageRef = useRef(null);
  const [picture, setPicture] = useState(null);
  const place = useRef(WHOLE); // it changes with every move of a finger, React does not have to know
  const [zoomed, setZoomed] = useState(false);
  const [note, setNote] = useState(null); // { text }, the messages of the program are under this window
  const fingers = useRef(new Map());
  const press = useRef(null); // { x, y, moved }: the pointer went down here
  const lastTap = useRef({ time: 0 });
  const latest = useRef(null);
  latest.current = { toast, onClose };
  useBack(true, onClose);

  useEffect(() => {
    const dialog = dialogRef.current;
    const before = document.activeElement;
    if (!dialog.open) dialog.showModal();
    dialog.focus(); // and not its first button
    return () => {
      dialog.close();
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    let taken;
    let gone = false;
    takePicture(element).then((found) => {
      taken = found;
      if (gone) URL.revokeObjectURL(found.url);
      else setPicture(found);
    }, () => {
      if (gone) return;
      latest.current.toast(t('This picture could not be opened'));
      latest.current.onClose();
    });
    return () => {
      gone = true;
      if (taken) URL.revokeObjectURL(taken.url);
    };
  }, [element]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 3000);
    return () => clearTimeout(timer);
  }, [note]);

  const boxOf = () => ({ width: dialogRef.current.clientWidth, height: dialogRef.current.clientHeight });

  function put(next) {
    if (!picture) return;
    const box = boxOf();
    const size = fitted(picture, box);
    const now = keepIn(next, size, box);
    place.current = now;
    // a real size and not a scale: then the browser draws the picture again and it is sharp
    Object.assign(imageRef.current.style, {
      width: `${size.width * now.zoom}px`, height: `${size.height * now.zoom}px`,
      transform: `translate(-50%, -50%) translate(${now.x}px, ${now.y}px)`,
    });
    setZoomed(now.zoom > 1);
  }

  const zoomTo = (zoom, point = { x: 0, y: 0 }) => picture && put(zoomAt(place.current, zoom, point, mostZoom(picture, boxOf())));
  const move = (x, y) => put({ ...place.current, x: place.current.x + x, y: place.current.y + y });

  const redraw = useRef(null);
  redraw.current = () => put(place.current);
  useLayoutEffect(() => {
    if (!picture) return;
    redraw.current();
    const again = () => redraw.current(); // the phone was turned
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, [picture]);

  const pointOf = ({ clientX, clientY }) => {
    const box = dialogRef.current.getBoundingClientRect();
    return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
  };
  // where the fingers are together, and how far from each other
  function handOf() {
    const all = [...fingers.current.values()];
    const [a, b = a] = all;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  function onDown(e) {
    if (e.button || e.target.closest('.picture-bar')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, pointOf(e));
    // the second finger makes a pinch of it, that is never a tap
    press.current = { ...pointOf(e), moved: fingers.current.size > 1, outside: e.target !== imageRef.current };
  }

  function onMove(e) {
    if (!fingers.current.has(e.pointerId)) return;
    const before = handOf();
    fingers.current.set(e.pointerId, pointOf(e));
    const now = handOf();
    if (Math.hypot(now.x - press.current.x, now.y - press.current.y) > 6) press.current.moved = true;
    if (!press.current.moved || !picture) return;
    const moved = { ...place.current, x: place.current.x + now.x - before.x, y: place.current.y + now.y - before.y };
    const ratio = before.apart > 0 && now.apart > 0 ? now.apart / before.apart : 1;
    put(zoomAt(moved, moved.zoom * ratio, now, mostZoom(picture, boxOf())));
  }

  function onUp(e) {
    if (!fingers.current.delete(e.pointerId) || fingers.current.size || press.current.moved || e.type === 'pointercancel') return;
    if (press.current.outside) return onClose();
    const point = pointOf(e);
    const last = lastTap.current;
    const twice = e.timeStamp - last.time < QUICK && Math.hypot(point.x - last.x, point.y - last.y) < 30;
    lastTap.current = twice ? { time: 0 } : { time: e.timeStamp, ...point };
    if (twice) zoomTo(place.current.zoom > 1 ? 1 : NEAR, point);
  }

  // React listens to the wheel without the right to stop it, and then Ctrl with the wheel would zoom the whole window
  const onWheel = useRef(null);
  onWheel.current = (e) => {
    e.preventDefault();
    const pixels = e.deltaY * (e.deltaMode ? 30 : 1);
    zoomTo(place.current.zoom * Math.exp(-Math.max(-120, Math.min(120, pixels)) / 400), pointOf(e));
  };
  useEffect(() => {
    const dialog = dialogRef.current;
    const listen = (e) => onWheel.current(e);
    dialog.addEventListener('wheel', listen, { passive: false });
    return () => dialog.removeEventListener('wheel', listen);
  }, []);

  const say = (text) => setNote({ text });
  const save = () => saveFile(`${safeName(name)}.${picture.ending}`, picture.blob)
    .then((saved) => saved !== false && say(t('The picture is saved')), (err) => say(message(err.message)));
  const copy = () => drawPicture(picture).then(copyPicture).then(() => say(t('Copied')), () => say(t('Could not copy')));

  function onKeyDown(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    const act = ctrl
      ? { KeyC: canCopyPicture && copy, KeyS: save }[e.code]
      : {
        '+': () => zoomTo(place.current.zoom * STEP), '=': () => zoomTo(place.current.zoom * STEP),
        '-': () => zoomTo(place.current.zoom / STEP), 0: () => put(WHOLE),
        ArrowLeft: () => move(MOVE, 0), ArrowRight: () => move(-MOVE, 0), ArrowUp: () => move(0, MOVE), ArrowDown: () => move(0, -MOVE),
      }[e.key];
    if (!act || !picture) return;
    e.preventDefault();
    act();
  }

  const button = (label, icon, onClick, disabled) => (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}>{icon}</button>
  );
  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      className={`picture-view${zoomed ? ' picture-zoomed' : ''}`}
      aria-label={t('Picture')}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={onKeyDown}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {picture && <img ref={imageRef} src={picture.url} alt={element.getAttribute('alt') ?? ''} draggable="false" />}
      <p className="picture-note" role="status">{note?.text}</p>
      <div className="picture-bar" role="group" aria-label={t('Picture')}>
        {button(t('Smaller'), '−', () => zoomTo(place.current.zoom / STEP), !zoomed)}
        {button(t('Bigger'), '+', () => zoomTo(place.current.zoom * STEP), !picture)}
        {canCopyPicture && button(t('Copy'), <Icon name="copy" size={17} />, copy, !picture)}
        {button(t('Save'), <Icon name="download" size={17} />, save, !picture)}
        {button(t('Close'), <Icon name="close" size={17} />, onClose)}
      </div>
    </dialog>
  );
}
