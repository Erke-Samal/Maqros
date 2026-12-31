// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the picture behind the pages: which one, which part of it, how soft
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { message, t } from '../i18n/index.js';
import { Choice } from '../reader/ReaderSettings.jsx';
import { deletePicture, loadPicture, MOST_VEIL, ownFromPicture, savePicture } from '../theme.js';
import { MOST_OWN } from '../themes.js';
import { PHOTO, sizeOf } from '../utils/backPicture.js';
import Icon from './Icon.jsx';

const within = (value) => Math.round(Math.min(100, Math.max(0, value)));
const STEPS = { ArrowLeft: ['x', -4], ArrowRight: ['x', 4], ArrowUp: ['y', -4], ArrowDown: ['y', 4] };

// a small window of the program with the picture. a finger moves the picture in it
function Preview({ url, look, onPhoto }) {
  const { photo, veil } = look;
  const box = useRef(null);
  const hand = useRef(null);
  const [size, setSize] = useState(null); // of the picture itself
  const zoom = photo.fit === 'fill' ? Math.max(1, photo.zoom / 100) : 1;
  const small = box.current ? box.current.clientWidth / window.innerWidth : 0.3;

  function down(e) {
    if (!size || photo.fit === 'tiles') return;
    box.current.setPointerCapture(e.pointerId);
    hand.current = { x: e.clientX, y: e.clientY, from: photo };
  }
  function move(e) {
    if (!hand.current) return;
    const { x, y, from } = hand.current;
    const { width, height } = box.current.getBoundingClientRect();
    const by = [width / size.width, height / size.height];
    const scale = (photo.fit === 'whole' ? Math.min(...by) : Math.max(...by)) * zoom;
    // how much of the picture is out of the window, only there it can go
    const [overX, overY] = [size.width * scale - width, size.height * scale - height];
    onPhoto({
      x: Math.abs(overX) < 1 ? from.x : within(from.x - ((e.clientX - x) / overX) * 100),
      y: Math.abs(overY) < 1 ? from.y : within(from.y - ((e.clientY - y) / overY) * 100),
    });
  }
  function key(e) {
    const [side, by] = STEPS[e.key] ?? [];
    if (!side || photo.fit === 'tiles') return;
    e.preventDefault();
    onPhoto({ [side]: within(photo[side] + by) });
  }

  return (
    <div ref={box} className="back-preview" role="img" tabIndex={0} aria-label={t('How the picture lies behind the pages')} style={{ aspectRatio: `${window.innerWidth} / ${window.innerHeight}` }}
      onPointerDown={down} onPointerMove={move} onPointerUp={() => { hand.current = null; }} onPointerCancel={() => { hand.current = null; }} onKeyDown={key}>
      <img src={url} alt="" hidden onLoad={(e) => setSize({ width: e.target.naturalWidth, height: e.target.naturalHeight })} />
      <i style={{
        backgroundImage: `url(${url})`,
        backgroundSize: photo.fit === 'tiles' ? `${photo.zoom * 2.4 * small}px auto` : sizeOf(photo),
        backgroundPosition: `${photo.x}% ${photo.y}%`,
        backgroundRepeat: photo.fit === 'tiles' ? 'repeat' : 'no-repeat',
        transform: `scale(${zoom})`,
        transformOrigin: `${photo.x}% ${photo.y}%`,
        filter: `${photo.gray ? 'grayscale(1)' : ''} ${photo.blur ? `blur(${((photo.blur / 100) ** 1.5 * 14).toFixed(1)}px)` : ''}`.trim() || undefined,
      }} />
      <i className="back-veil" style={{ opacity: veil / 100 }} />
      <span className="back-words" aria-hidden="true"><b>Maqros</b><s /><s /><s /></span>
    </div>
  );
}

function Slide({ label, value, unit = '%', ...more }) {
  return <label className="field"><span>{label} <output className="muted">{value}{unit}</output></span><input type="range" value={value} {...more} /></label>;
}

export default function BackPicture({ look, onLook }) {
  const { toast } = useApp();
  const [url, setUrl] = useState(''); // the file of the reader, not the painted one
  const [error, setError] = useState('');
  const { photo } = look;
  const setPhoto = (more) => onLook({ ...look, photo: { ...photo, ...more } });

  async function show() {
    const file = await loadPicture().catch(() => null);
    setUrl((last) => {
      if (last) URL.revokeObjectURL(last);
      return file ? URL.createObjectURL(file) : '';
    });
  }
  useEffect(() => {
    show();
  }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const guard = (work) => async (...args) => {
    setError('');
    try {
      await work(...args);
    } catch (err) {
      setError(message(err.message));
    }
  };
  const choose = guard(async (file) => {
    if (!file) return;
    await savePicture(file);
    await show();
    onLook({ ...look, back: 'picture', photo: { ...photo, x: PHOTO.x, y: PHOTO.y, zoom: PHOTO.zoom } });
  });
  const remove = guard(async () => {
    await deletePicture();
    await show();
    onLook({ ...look, back: 'plain', photo: PHOTO });
  });
  const makeTheme = guard(async () => {
    const next = await ownFromPicture(look, t('Colors of the picture'));
    if (next === look) return;
    onLook(next);
    toast(t('The new theme is among the themes'), { label: t('Undo'), onClick: () => onLook(look) });
  });

  return (
    <>
      {url && <Choice label="Behind the pages" value={look.back} onChange={(back) => onLook({ ...look, back })} options={[['plain', 'Plain'], ['picture', 'My picture']]} />}
      {url && look.back === 'picture' && (
        <div className="back-editor">
          <div>
            <Preview url={url} look={look} onPhoto={setPhoto} />
            {photo.fit !== 'tiles' && <p className="muted small-hint">{t('Move the picture with a finger or the mouse')}</p>}
          </div>
          <div className="back-fields">
            <Choice label="How it lies" value={photo.fit} onChange={(fit) => setPhoto({ fit, zoom: PHOTO.zoom })} options={[['fill', 'Whole screen'], ['whole', 'Whole picture'], ['tiles', 'Tiles']]} />
            {photo.fit !== 'whole' && <Slide label={photo.fit === 'tiles' ? t('Size of a tile') : t('Closer')} value={photo.zoom} min={photo.fit === 'tiles' ? 50 : 100} max="300" step="5" onChange={(e) => setPhoto({ zoom: Number(e.target.value) })} />}
            <Slide label={t('How well it is seen')} value={100 - look.veil} min={100 - MOST_VEIL} max="100" onChange={(e) => onLook({ ...look, veil: 100 - Number(e.target.value) })} />
            <Slide label={t('Blur')} value={photo.blur} min="0" max="100" step="5" onChange={(e) => setPhoto({ blur: Number(e.target.value) })} />
            <label className="switch"><input type="checkbox" checked={photo.gray} onChange={(e) => setPhoto({ gray: e.target.checked })} />{t('Black and white')}</label>
            {look.veil < 65 && <p className="muted small-hint">{t('The brighter the picture is, the harder it is to read over it')}</p>}
          </div>
        </div>
      )}
      <div className="settings-row">
        <label className="btn btn-small">
          <Icon name="upload" size={16} /> {url ? t('Another picture') : t('Picture for the background')}
          <input type="file" accept="image/*" hidden onChange={(e) => { choose(e.target.files[0]); e.target.value = ''; }} />
        </label>
        {url && look.own.length < MOST_OWN && <button type="button" className="btn btn-small" onClick={makeTheme}><Icon name="sun" size={16} /> {t('A theme from its colors')}</button>}
        {url && <button type="button" className="btn btn-flat btn-small" onClick={remove}>{t('Delete the picture')}</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
