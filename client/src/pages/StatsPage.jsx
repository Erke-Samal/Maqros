// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { onSync } from '#api/folderApi.js';
import { getStats } from '#api/statsApi.js';
import EmptyState from '../components/EmptyState.jsx';
import FetchState from '../components/FetchState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { locale, t } from '../i18n/index.js';
import { loadHabits, saveHabits } from '../reader/habits.js';
import { percentOf } from '../utils/audioBook.js';
import { formatTime } from '../utils/format.js';
import { useKept } from '../utils/kept.js';
import './stats.css';

// 'T00:00' = local midnight, without it the date would be read as London time
const formatDay = (day, options) => new Date(`${day}T00:00`).toLocaleDateString(locale(), options);

// reading and listening are one time with books
const both = ({ seconds, listened = 0 }) => seconds + listened;

function Chart({ days }) {
  const most = Math.max(...days.map(both));
  return (
    <ul className="chart">
      {days.map((one, i) => {
        const { day } = one;
        const seconds = both(one);
        const name = `${formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}: ${seconds ? formatTime(seconds) : t('no reading')}`;
        return (
          <li key={day} title={name} className={i === days.length - 1 ? 'today' : undefined}>
            <span className="sr-text">{name}</span>
            <span className="bar-place" aria-hidden="true">
              {/* at least 3%: a short day must be visible too */}
              {seconds > 0 && <span className="bar" style={{ height: `${Math.max((seconds / most) * 100, 3)}%` }} />}
            </span>
            <span className="bar-day" aria-hidden="true">
              {formatDay(day, { weekday: 'narrow' })}
              <b>{Number(day.slice(8))}</b>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// how much of today's goal is done. the goal is only for me, so it lives in the browser
function Goal({ seconds }) {
  const [goal, setGoal] = useState(() => loadHabits().goal);
  function change(e) {
    const minutes = Number(e.target.value);
    setGoal(minutes);
    saveHabits({ ...loadHabits(), goal: minutes });
  }
  const done = Math.min(seconds / 60 / goal, 1);
  return (
    <div className="stat-box goal">
      <label>
        <span className="goal-name">{t('Goal for a day')}</span>
        <select value={goal} onChange={change}>
          <option value="0">{t('Off')}</option>
          {[10, 20, 30, 60].map((minutes) => <option key={minutes} value={minutes}>{t('{minutes} min', { minutes })}</option>)}
        </select>
        {goal > 0 && <span className="muted">{done === 1 ? t('Done for today') : t('{minutes} min left', { minutes: Math.ceil(goal - seconds / 60) })}</span>}
      </label>
      {goal > 0 && <div className="progress" role="progressbar" aria-label={t('Goal for today')} aria-valuenow={Math.round(done * 100)}><span style={{ width: `${done * 100}%` }} /></div>}
    </div>
  );
}

export default function StatsPage() {
  const [stats, setStats] = useKept('stats', null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    getStats().then(setStats).catch((err) => setError(err.message));
  }, [setStats]);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);

  if (!stats) return <FetchState status={error ? 'error' : 'loading'} error={error} onRetry={load} what="reading time" />;

  const { streak, finished, days, books } = stats;
  const today = stats.todaySeconds + (stats.todayListened ?? 0);
  const listened = days.reduce((sum, d) => sum + (d.listened ?? 0), 0);
  return (
    <section>
      <PageHeader title={t('Reading time')} />
      {books.length === 0 ? (
        <EmptyState drawing="time" title={t('Nothing here yet')} text={t('Open a book and read for a minute. The time is counted by itself while you turn the pages.')}>
          <Link to="/library" className="btn btn-primary">{t('Open my library')}</Link>
        </EmptyState>
      ) : (
        <div className="stats">
          <dl className="stat-cards">
            <div><dt>{t('Today')}</dt><dd>{formatTime(today)}</dd></div>
            <div><dt>{t('Days in a row')}</dt><dd>{streak}</dd></div>
            <div><dt>{t('Finished')}</dt><dd>{finished}</dd></div>
          </dl>
          <Goal seconds={today} />
          <div className="stat-box">
            <h2>{t('Last 14 days')} <span className="muted">{t('{time} together', { time: formatTime(days.reduce((sum, d) => sum + both(d), 0)) })}</span></h2>
            <Chart days={days} />
            {listened > 0 && <p className="muted">{t('Listened: {time}', { time: formatTime(listened) })}</p>}
          </div>
          <div className="stat-box">
            <h2>{t('Books')}</h2>
            <ul className="stat-books">
              {books.map((book) => (
                <li key={book.id}>
                  <Link to={`/read/${book.id}`}>
                    <span className="stat-title">{book.title}</span>
                    <span className="muted">{[book.author, t(book.listened > 0 && !book.seconds ? '{percent} listened' : '{percent} read', { percent: percentOf(book) })].filter(Boolean).join(' · ')}</span>
                  </Link>
                  <b>{formatTime(both(book))}</b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
