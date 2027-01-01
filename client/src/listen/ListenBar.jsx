// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the sound goes on under the other pages, this narrow bar stops it or leads back to it
import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { EbookCover } from '../components/BookCover.jsx';
import Icon from '../components/Icon.jsx';
import { t } from '../i18n/index.js';
import useLeave from '../utils/useLeave.js';
import { player, useListening } from './Listening.jsx';
import { headingOf, progressAt } from './timeline.js';

export default function ListenBar() {
  const { book, error, lost } = useListening();
  return book && (!error || lost) ? <Bar /> : null;
}

function Bar() {
  const { book, audio, place, playing, error } = useListening();
  const bar = useRef(null);
  useLeave(bar);
  if (!book) return null;
  const why = error === 'gone' ? t('The files were not found') : t('The recording does not play');
  return (
    <div ref={bar} className="listen-bar" role="region" aria-label={t('Audiobook')}>
      <button type="button" className="btn btn-flat btn-icon" aria-label={playing ? t('Pause') : t('Play')} title={playing ? t('Pause') : t('Play')} onClick={player.toggle}><Icon name={playing ? 'pause' : 'play'} size={20} filled /></button>
      {!error && <button type="button" className="btn btn-flat btn-icon" aria-label={t('Back {seconds} seconds', { seconds: 15 })} title={t('Back {seconds} seconds', { seconds: 15 })} onClick={() => player.skip(-15)}><Icon name="rewind" size={20} /></button>}
      <Link to={`/read/${book.id}`}>
        <EbookCover book={book} />
        <span className="listen-bar-names">
          <b>{book.title}</b>
          {error ? <span role="alert">{why}</span> : <span>{headingOf(audio, place) || book.author}</span>}
        </span>
      </Link>
      <button type="button" className="btn btn-flat btn-icon" aria-label={t('Close')} title={t('Close')} onClick={player.stop}><Icon name="close" size={18} /></button>
      <span className="listen-line" aria-hidden="true"><span style={{ width: `${progressAt(audio, place) * 100}%` }} /></span>
    </div>
  );
}
