// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the page of an audiobook. the player itself lives beside the pages, see Listening.jsx
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { chooseAudio } from '#api/audioApi.js';
import { createNote, getEbook, updateNote } from '#api/libraryApi.js';
import { EbookCover } from '../components/BookCover.jsx';
import Dialog from '../components/Dialog.jsx';
import FetchState from '../components/FetchState.jsx';
import Icon from '../components/Icon.jsx';
import { useApp } from '../context/AppContext.js';
import { locale, t } from '../i18n/index.js';
import SleepTimer from '../reader/SleepTimer.jsx';
import { formatDate } from '../utils/format.js';
import { lastLibrary } from '../utils/goBack.js';
import { actionOf, withKey } from '../utils/keys.js';
import { lowerPage, pullDown } from '../utils/lowerPage.js';
import { bookIsReady } from '../utils/openBook.js';
import { SPEEDS } from './control.js';
import { isAndroid } from '../utils/device.js';
import { player, useListening } from './Listening.jsx';
import { GAINS } from './loud.js';
import { chapterAt, chapterName, chaptersOf, clock, headingOf, left, lengthOf, markName, parsePlace, placeText, progressAt, totalAt } from './timeline.js';

const BACK = 15; // seconds
const FORWARD = 30;
const USUAL_SPEEDS = [0.75, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const DRAG_REST = 250; // the slider has stopped, then the sound jumps

const speedName = (speed) => `${speed.toLocaleString(locale(), { maximumFractionDigits: 2 })}×`;

function Speed({ value }) {
  const speeds = USUAL_SPEEDS.includes(value) ? USUAL_SPEEDS : [...USUAL_SPEEDS, value].sort((a, b) => a - b);
  return (
    <label className="sleep-timer listen-speed" title={t('Speed')}>
      <span aria-hidden="true">{speedName(value)}</span>
      <select aria-label={t('Speed')} value={value} onChange={({ target }) => { player.setSpeed(Number(target.value)); target.blur(); }}>
        {speeds.map((speed) => <option key={speed} value={speed}>{speedName(speed)}</option>)}
      </select>
    </label>
  );
}

function Loudness({ value }) {
  const name = (gain) => (gain === 1 ? t('As recorded') : t('{times} times louder', { times: gain.toLocaleString(locale()) }));
  return (
    <label className="sleep-timer listen-speed" title={t('Loudness')}>
      <Icon name="aloud" size={16} />
      {value > 1 && <span aria-hidden="true">{speedName(value)}</span>}
      <select aria-label={t('Loudness')} value={value} onChange={({ target }) => { player.setGain(Number(target.value)); target.blur(); }}>
        {GAINS.map((gain) => <option key={gain} value={gain}>{name(gain)}</option>)}
      </select>
    </label>
  );
}

// the slider goes over one chapter: in a whole book of 15 hours a finger could not find a minute
function ChapterSlider({ audio, place, children }) {
  const [held, setHeld] = useState(null); // seconds of the chapter while the thumb moves
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const { from, to } = chapterAt(audio, place);
  const length = to - from;
  const passed = held ?? Math.min(length, totalAt(audio, place) - from);
  function move({ target }) {
    const seconds = Number(target.value);
    setHeld(seconds);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // the very end belongs to the next chapter
      player.seek(from + Math.min(seconds, length - 0.5));
      setHeld(null);
    }, DRAG_REST);
  }
  return (
    <div className="listen-place">
      <input type="range" className="listen-range" min="0" max={Math.ceil(length)} step="1" value={Math.floor(passed)} aria-label={t('Place in the chapter')} aria-valuetext={clock(passed)} onChange={move} />
      <div className="listen-times"><span>{clock(passed)}</span>{children}<span>−{clock(Math.floor(length) - Math.floor(passed))}</span></div>
    </div>
  );
}

function Chapters({ audio, place, onClose }) {
  const now = useRef(null);
  useEffect(() => {
    now.current?.scrollIntoView({ block: 'center' });
    now.current?.focus({ preventScroll: true });
  }, []);
  const { index } = chapterAt(audio, place);
  return (
    <Dialog title={t('Chapters')} onClose={onClose}>
      <ul className="pick-book listen-chapters">
        {chaptersOf(audio).map((chapter, i) => (
          <li key={chapter.from + chapter.title}>
            <button type="button" ref={i === index ? now : undefined} aria-current={i === index || undefined} onClick={() => { player.seek(chapter.from); onClose(); }}>
              <span>{chapterName({ ...chapter, index: i })}</span><span className="muted">{clock(chapter.to - chapter.from)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>{t('Close')}</button></div>
    </Dialog>
  );
}

// where it was started and stopped, for a jump by mistake and for a night when nobody was awake
function Places({ audio, history, onClose }) {
  const time = (at) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return (
    <Dialog title={t('Where I have listened')} onClose={onClose}>
      {history.length ? (
        <ul className="pick-book listen-chapters">
          {history.map(({ place, at }) => (
            <li key={at}>
              <button type="button" onClick={() => { player.seek(totalAt(audio, parsePlace(place))); onClose(); }}>
                <span>{markName(audio, parsePlace(place))}</span><span className="muted">{formatDate(new Date(at).toISOString())}, {time(at)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p>{t('The places where you start and stop will be here.')}</p>}
      <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>{t('Close')}</button></div>
    </Dialog>
  );
}

function MarkText({ note, onClose }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
  async function save(e) {
    e.preventDefault();
    try {
      if (text.trim()) await updateNote(note.id, text);
      onClose();
    } catch (err) {
      toast(err.fields?.text ?? err.message);
    }
  }
  return (
    <Dialog title={note.chapter} onClose={onClose}>
      <form onSubmit={save}>
        <textarea autoFocus rows="4" maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('What do you think?')} aria-label={t('New thought')} />
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={!text.trim()}>{t('Save thought')}</button>
        </div>
      </form>
    </Dialog>
  );
}

const Tool = ({ icon, name, onClick, ...rest }) => (
  <button type="button" className="btn btn-flat btn-icon" aria-label={name} title={name} onClick={onClick} {...rest}><Icon name={icon} size={22} /></button>
);

export default function ListenPage() {
  const { ebookId } = useParams();
  const [params] = useSearchParams();
  const at = params.get('at');
  const { toast, addRecordings } = useApp();
  const state = useListening();
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const [shown, setShown] = useState(null); // 'chapters', 'places' or the bookmark that gets a text
  const [opened, setOpened] = useState(!at); // the player may still hold another place of this book
  const isHere = opened && state.book?.id === ebookId;

  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        const book = await getEbook(ebookId);
        if (!stale) await player.open(book, at ?? undefined);
        if (!stale) { setOpened(true); setError(''); }
      } catch (err) {
        if (!stale) setError(err.message);
      }
    })();
    return () => { stale = true; };
  }, [ebookId, at, tries]);

  // it goes down to the library, see lowerPage.js
  const page = useRef(null);
  useLayoutEffect(() => pullDown(page.current, () => page.current.querySelector('[data-back]').click()), [isHere]);
  useEffect(() => {
    const here = window.location.pathname;
    const onPop = () => window.location.pathname !== here && lowerPage(page.current);
    window.addEventListener('popstate', onPop, true); // before the router
    return () => window.removeEventListener('popstate', onPop, true);
  }, []);

  const isDrawn = isHere || Boolean(error);
  useEffect(() => {
    if (!isDrawn) return;
    const frame = requestAnimationFrame(() => requestAnimationFrame(bookIsReady));
    return () => cancelAnimationFrame(frame);
  }, [isDrawn]);

  const title = isHere ? state.book.title : '';
  useEffect(() => {
    if (!title) return;
    document.title = `${title} · Maqros`;
    return () => { document.title = 'Maqros'; };
  }, [title]);

  async function addMark() {
    const { audio, place } = player.get();
    try {
      const note = await createNote({ kind: 'bookmark', ebookId, position: placeText(place), chapter: markName(audio, place) });
      toast(t('Bookmark added'), { icon: 'bookmark', label: t('Write a thought'), onClick: () => setShown(note) });
    } catch (err) {
      toast(err.message);
    }
  }

  // the same files again: the book knows them, and its place and bookmarks stay
  const bringBack = () => addRecordings(() => chooseAudio(!isAndroid && player.get().audio.parts.length > 1), async (books) => {
    if (!books.some(({ id }) => id === ebookId)) return toast(t('It is another recording, so it was added as a new book'));
    await player.stop();
    setTries((n) => n + 1);
  });

  const canPlay = isHere && state.error !== 'gone';
  useEffect(() => {
    if (!canPlay) return;
    const faster = (step) => player.setSpeed(Math.min(SPEEDS.most, Math.max(SPEEDS.least, player.get().speed + step)));
    const keys = {
      Space: player.toggle,
      ArrowLeft: () => player.skip(-BACK),
      ArrowRight: () => player.skip(FORWARD),
      ArrowUp: () => faster(0.1),
      ArrowDown: () => faster(-0.1),
      BracketLeft: () => player.chapter(-1),
      BracketRight: () => player.chapter(1),
    };
    function onKey(e) {
      if (e.defaultPrevented || document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select')) return;
      const act = e.ctrlKey || e.altKey || e.metaKey ? undefined : keys[e.code];
      if (e.code === 'Space' && e.target.closest?.('button:focus-visible, a')) return; // the key presses that button
      if (!act && actionOf(e) !== 'bookmark') return;
      e.preventDefault();
      if (act && !(e.repeat && e.code === 'Space')) act();
      else if (!act && !e.repeat) addMark();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (!isHere) return <section className="listen" ref={page}><div className="listen-top"><BackLink /></div><FetchState status={error ? 'error' : 'loading'} error={error} onRetry={() => setTries(tries + 1)} what="the book" /></section>;

  const { book, audio, place, playing, speed, gain, timer, back, history } = state;
  const chapters = audio.chapters.length > 1;
  const heading = headingOf(audio, place);
  const rest = lengthOf(audio) - totalAt(audio, place);
  const playName = playing ? t('Pause') : t('Play');
  return (
    <section className="listen" ref={page}>
      <div className="listen-top">
        <BackLink />
        {canPlay && <Tool icon="history" name={t('Where I have listened')} onClick={() => setShown('places')} />}
        <Link to={`/book/${book.id}`} className="btn btn-flat btn-icon" aria-label={t('About the book')} title={t('About the book')}><Icon name="info" size={20} /></Link>
      </div>
      <div className="listen-cover"><EbookCover book={book} /></div>
      <div className="listen-main">
        <h1>{book.title}</h1>
        <p className="muted">{[book.author, audio.narrator && t('read by {name}', { name: audio.narrator })].filter(Boolean).join(' · ')}</p>
        {state.error === 'gone' ? (
          <div className="listen-note" role="status">
            <p>{t('The files of this book are not on this device.')}</p>
            <button type="button" className="btn btn-primary" onClick={bringBack}>{t('Add the files')}</button>
          </div>
        ) : (
          <div className="listen-panel">
            <p className="listen-chapter">{heading}</p>
            <ChapterSlider key={chapterAt(audio, place).index} audio={audio} place={place}>
              {back !== null && <button type="button" className="btn btn-small listen-back" onClick={player.goBack}><Icon name="undo" size={16} /> {t('Back to {place}', { place: clock(back) })}</button>}
            </ChapterSlider>
            <div className="listen-buttons">
              {chapters && <Tool icon="chapterBack" name={t('To the start of the chapter')} onClick={() => player.chapter(-1)} />}
              <button type="button" className="btn btn-flat btn-icon listen-skip" aria-label={t('Back {seconds} seconds', { seconds: BACK })} title={t('Back {seconds} seconds', { seconds: BACK })} onClick={() => player.skip(-BACK)}><Icon name="rewind" size={44} /><b>{BACK}</b></button>
              <button type="button" className="btn btn-primary listen-play" aria-label={playName} title={playName} onClick={player.toggle}><Icon name={playing ? 'pause' : 'play'} size={34} filled /></button>
              <button type="button" className="btn btn-flat btn-icon listen-skip" aria-label={t('Forward {seconds} seconds', { seconds: FORWARD })} title={t('Forward {seconds} seconds', { seconds: FORWARD })} onClick={() => player.skip(FORWARD)}><Icon name="forward" size={44} /><b>{FORWARD}</b></button>
              {chapters && <Tool icon="chapterNext" name={t('Next chapter')} onClick={() => player.chapter(1)} />}
            </div>
            {state.error === 'broken' && <p className="listen-note error" role="alert">{t('This recording does not play. Its file may be damaged.')}</p>}
            <div className="listen-tools">
              <Speed value={speed} />
              <Loudness value={gain} />
              <SleepTimer value={timer} chapters={chapters} label={t('Sleep timer')} onChange={player.setTimer} />
              {chapters && <Tool icon="list" name={t('Chapters')} onClick={() => setShown('chapters')} />}
              <Tool icon="bookmark" name={withKey(t('Bookmark'), 'bookmark')} onClick={addMark} />
            </div>
            <div className="listen-whole">
              <span className="progress" role="img" aria-label={t('{percent} listened', { percent: `${Math.round(progressAt(audio, place) * 100)}%` })}><span style={{ width: `${progressAt(audio, place) * 100}%` }} /></span>
              <span className="muted">{rest < 1 ? t('Listened to the end') : left(rest, speed)}</span>
            </div>
          </div>
        )}
      </div>
      {shown === 'chapters' && <Chapters audio={audio} place={place} onClose={() => setShown(null)} />}
      {shown === 'places' && <Places audio={audio} history={history} onClose={() => setShown(null)} />}
      {shown?.id && <MarkText note={shown} onClose={() => setShown(null)} />}
    </section>
  );
}

const BackLink = () => <Link to={lastLibrary()} data-back className="btn btn-flat btn-small"><Icon name="back" size={16} /> {t('Back')}</Link>;
