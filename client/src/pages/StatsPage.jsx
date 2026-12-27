// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { onSync } from '#api/folderApi.js';
import { getStats } from '#api/statsApi.js';
import EmptyState from '../components/EmptyState.jsx';
import FetchState from '../components/FetchState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { locale, t } from '../i18n/index.js';
import { loadHabits, saveHabits } from '../reader/habits.js';
import './stats.css';

function formatTime(seconds) {
  if (seconds > 0 && seconds < 60) return t('< 1 min');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('{minutes} min', { minutes });
  return minutes % 60 ? t('{hours} h {minutes} min', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }) : t('{hours} h', { hours: minutes / 60 });
}

// 'T00:00' = local midnight, without it the date would be read as London time
const formatDay = (day, options) => new Date(`${day}T00:00`).toLocaleDateString(locale(), options);

function Chart({ days }) {
  const most = Math.max(...days.map((d) => d.seconds));
  return (
    <ul className="chart">
      {days.map(({ day, seconds }, i) => {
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
        {t('Goal for a day')}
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
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    getStats().then(setStats).catch((err) => setError(err.message));
  }, []);
  useEffect(() => {
    load();
    return onSync(load);
  }, [load]);

  if (!stats) return <FetchState status={error ? 'error' : 'loading'} error={error} onRetry={load} what="reading time" />;

  const { todaySeconds, streak, finished, days, books } = stats;
  return (
    <section>
      <PageHeader title={t('Reading time')} />
      {books.length === 0 ? (
        <EmptyState icon="library" title={t('Nothing here yet')} text={t('Open a book and read for a minute. The time is counted by itself while you turn the pages.')}>
          <Link to="/library" className="btn btn-primary">{t('Open my library')}</Link>
        </EmptyState>
      ) : (
        <div className="stats">
          <dl className="stat-cards">
            <div><dt>{t('Today')}</dt><dd>{formatTime(todaySeconds)}</dd></div>
            <div><dt>{t('Days in a row')}</dt><dd>{streak}</dd></div>
            <div><dt>{t('Finished')}</dt><dd>{finished}</dd></div>
          </dl>
          <Goal seconds={todaySeconds} />
          <div className="stat-box">
            <h2>{t('Last 14 days')} <span className="muted">{t('{time} together', { time: formatTime(days.reduce((sum, d) => sum + d.seconds, 0)) })}</span></h2>
            <Chart days={days} />
          </div>
          <div className="stat-box">
            <h2>{t('Books')}</h2>
            <ul className="stat-books">
              {books.map((book) => (
                <li key={book.id}>
                  <Link to={`/read/${book.id}`}>
                    <span className="stat-title">{book.title}</span>
                    <span className="muted">{[book.author, t('{percent} read', { percent: `${Math.round(book.progress * 100)}%` })].filter(Boolean).join(' · ')}</span>
                  </Link>
                  <b>{formatTime(book.seconds)}</b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
