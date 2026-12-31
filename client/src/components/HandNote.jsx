// SPDX-License-Identifier: AGPL-3.0-or-later
// asks once in a while which hand holds the phone. it goes away for good after an answer, or when the reader knows why it is asked
import { useEffect, useState } from 'react';
import { t } from '../i18n/index.js';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';

const KEY = 'hand-asked'; // 'never' or the time of the last question
const AGAIN = 24 * 60 * 60 * 1000; // ms
const QUIET = 4000; // ms after the start, first the books
const READ = 10; // seconds for the explanation

const mayAsk = () => {
  const last = localStorage.getItem(KEY);
  return last !== 'never' && !(Date.now() - Number(last) < AGAIN);
};

function Hands({ onHand }) {
  return (
    <div className="hands" role="group" aria-label={t('Which hand holds the phone?')}>
      {[['left', 'Left'], ['right', 'Right']].map(([hand, name]) => (
        <button key={hand} type="button" className="btn" onClick={() => onHand(hand)}>{t(name)}</button>
      ))}
    </div>
  );
}

export default function HandNote({ onHand }) {
  const [shown, setShown] = useState(false);
  const [why, setWhy] = useState(false);
  const [left, setLeft] = useState(READ);
  useEffect(() => {
    if (!mayAsk()) return;
    const timer = setTimeout(() => setShown(true), QUIET);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!why || !left) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [why, left]);

  const forget = (until) => {
    localStorage.setItem(KEY, until);
    setShown(false);
  };
  const answer = (hand) => {
    forget('never');
    onHand(hand);
  };
  const close = () => {
    if (left) return; // it is short, and then the question never comes back
    setWhy(false);
    forget('never');
  };
  if (!shown) return null;
  if (why) {
    return (
      <Dialog title={t('Why Maqros asks about your hand')} onClose={close}>
        <p>{t('A thumb reaches only a part of a big screen. The menu of an open book and the button that brings you back lie under the thumb of the right hand.')}</p>
        <p>{t('If you hold the phone in the left hand, they change places, and so do the buttons at the bottom of the library.')}</p>
        <p>{t('The answer stays in this phone. It can be changed in the settings: Look, Buttons.')}</p>
        <Hands onHand={answer} />
        <div className="dialog-actions">
          <button type="button" className="btn btn-primary" disabled={left > 0} onClick={close}>{left ? t('Close in {seconds} s', { seconds: left }) : t('Leave as it is')}</button>
        </div>
      </Dialog>
    );
  }
  return (
    <aside className="hand-note" aria-label={t('Which hand holds the phone?')}>
      <p><strong>{t('Which hand holds the phone?')}</strong><button type="button" onClick={() => setWhy(true)}>{t('Why is it asked?')}</button></p>
      <button type="button" className="btn btn-flat btn-icon" aria-label={t('Not now')} title={t('Not now')} onClick={() => forget(String(Date.now()))}><Icon name="close" size={16} /></button>
      <Hands onHand={answer} />
    </aside>
  );
}
