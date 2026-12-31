// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the keys of the program: only to look at (a window, the menu of a book) or to change (the settings)
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { ACTIONS, comboOf, combosOf, getKeys, giveKey, isFixed, nameOf, onKeys, ownerOf, setKeys } from '../utils/keys.js';
import Icon from './Icon.jsx';

export const useKeys = () => useSyncExternalStore(onKeys, getKeys);

// Ctrl K = two caps
export function Caps({ combo }) {
  if (!combo) return <span className="muted">{t('no key')}</span>;
  return <span className="caps">{nameOf(combo).split(' ').map((part, i) => <kbd key={i}>{part}</kbd>)}</span>;
}

const all = (book) => Object.entries(ACTIONS).filter(([, action]) => Boolean(action.book) === book);
const shown = (combos) => combos.filter((combo, i) => i < 2 && !(i && nameOf(combo) === `Shift ${nameOf(combos[0])}`));

function Fixed() {
  return (
    <>
      <div><dt><kbd>Space</kbd> <kbd>PgUp</kbd> <kbd>PgDn</kbd></dt><dd>{t('turn pages')}</dd></div>
      <div><dt><kbd>Esc</kbd></dt><dd>{t('close what is open')}</dd></div>
    </>
  );
}

export default function KeyList({ onlyBook = false }) {
  const keys = useKeys();
  const rows = (book) => all(book).map(([id, { label }]) => {
    const combos = shown(combosOf(id, keys));
    return combos.length > 0 && <div key={id}><dt>{combos.map((combo) => <Caps key={combo} combo={combo} />)}</dt><dd>{t(label)}</dd></div>;
  });
  return (
    <div className="key-lists">
      {!onlyBook && <section><h3>{t('Everywhere')}</h3><dl className="keys">{rows(false)}</dl></section>}
      <section>{!onlyBook && <h3>{t('In a book')}</h3>}<dl className="keys">{rows(true)}<Fixed /></dl></section>
    </div>
  );
}

export function KeyEditor() {
  const { toast } = useApp();
  const keys = useKeys();
  const [waiting, setWaiting] = useState(null); // the action that waits for its new key
  const [taken, setTaken] = useState(null); // { id, combo, owner }: the key belongs to another action
  const [refused, setRefused] = useState(''); // a key that cannot be given
  const list = useRef(null);

  function change(next) {
    const before = keys;
    setKeys(next);
    toast(t('The keys are changed'), { label: t('Undo'), onClick: () => setKeys(before) });
  }
  const stop = () => {
    setWaiting(null);
    setTaken(null);
    setRefused('');
  };

  useEffect(() => {
    if (!waiting || taken) return;
    const onKey = (e) => {
      if (e.key === 'Tab') return stop(); // the keyboard goes on through the page
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return stop();
      if (e.key === 'Backspace') {
        change(giveKey(waiting, ''));
        return stop();
      }
      const combo = comboOf(e);
      if (!combo) return;
      if (isFixed(combo)) return setRefused(combo);
      const owner = ownerOf(combo);
      if (owner && owner !== waiting) return setTaken({ combo, owner });
      if (owner !== waiting) change(giveKey(waiting, combo));
      stop();
    };
    const onPress = (e) => !list.current?.contains(e.target) && stop();
    window.addEventListener('keydown', onKey, true); // before everything else that listens to keys
    window.addEventListener('pointerdown', onPress);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPress);
    };
  });

  const row = ([id, { label }]) => {
    const combo = combosOf(id, keys)[0];
    const now = waiting === id;
    return (
      <li key={id} className={now ? 'key-now' : undefined}>
        <span>{t(label)}</span>
        {Object.hasOwn(keys, id) && !now && (
          <button type="button" className="btn btn-flat btn-icon btn-small" aria-label={t('The usual key')} title={t('The usual key')} onClick={() => change(giveKey(id, ACTIONS[id].usual[0]))}><Icon name="undo" size={16} /></button>
        )}
        <button type="button" className="key-button" aria-pressed={now} aria-label={`${t(label)}: ${nameOf(combo) || t('no key')}`} onClick={() => { stop(); if (!now) setWaiting(id); }}>
          {now && !taken ? t('Press a key…') : <Caps combo={now ? taken.combo : combo} />}
        </button>
        {now && taken && (
          <div className="key-taken" role="alert">
            <span>{t('This key is taken: {what}', { what: t(ACTIONS[taken.owner].label) })}</span>
            <button type="button" className="btn btn-small btn-primary" autoFocus onClick={() => { change(giveKey(id, taken.combo)); stop(); }}>{t('Take it')}</button>
            <button type="button" className="btn btn-small" onClick={stop}>{t('Cancel')}</button>
          </div>
        )}
        {now && !taken && refused && <div className="key-taken" role="alert">{t('{key} always does the same thing, choose another one', { key: nameOf(refused) })}</div>}
      </li>
    );
  };

  return (
    <div className="key-editor" ref={list}>
      <p className="muted">{t('Press a key in the list and then the new one. Esc cancels, Backspace leaves the action without a key.')}</p>
      <h3>{t('Everywhere')}</h3>
      <ul>{all(false).map(row)}</ul>
      <h3>{t('In a book')}</h3>
      <ul>{all(true).map(row)}</ul>
      {Object.keys(keys).length > 0 && <button type="button" className="btn btn-small" onClick={() => change({})}>{t('Return all the usual keys')}</button>}
    </div>
  );
}
