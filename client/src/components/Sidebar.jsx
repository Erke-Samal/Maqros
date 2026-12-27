import { Link, NavLink } from 'react-router-dom';
import { isApp } from '#api/platform.js';
import Icon from './Icon.jsx';

function Item({ to, icon, label }) {
  return (
    <NavLink to={to} end className="side-item">
      <Icon name={icon} />
      <span>{label}</span>
    </NavLink>
  );
}

export default function Sidebar({ user, mode, onToggleMode, onLogout, onNavigate }) {
  return (
    // any click on a link closes the panel on a phone
    <aside className="sidebar" onClick={(e) => e.target.closest('a') && onNavigate()}>
      <Link to="/library" className="logo">
        <img src="/book.svg" alt="" width="28" height="28" />
        Maqros
      </Link>

      <nav aria-label="Main">
        <h2>Library</h2>
        <Item to="/library" icon="books" label="All books" />
        <Item to="/library/reading" icon="library" label="Reading now" />
        <Item to="/library/favorites" icon="star" label="Favorites" />
        <Item to="/library/finished" icon="check" label="Finished" />

        <h2>Notes</h2>
        <Item to="/notes" icon="note" label="Notes & thoughts" />
        <Item to="/words" icon="tag" label="Words" />
        <NavLink to="/stats" className="side-item">
          <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M5 20v-6M12 20V4M19 20v-10" />
          </svg>
          <span>Reading time</span>
        </NavLink>
      </nav>

      <div className="side-bottom">
        {!isApp && (
          <div className="side-user">
            <Icon name="user" />
            <span>{user.name}</span>
            <button type="button" className="btn btn-flat btn-small" onClick={onLogout}>
              Log out
            </button>
          </div>
        )}
        <div className="side-row">
          <button type="button" className="btn btn-flat btn-small" onClick={onToggleMode}>
            <Icon name={mode === 'dark' ? 'sun' : 'moon'} size={16} />
            {mode === 'dark' ? 'Light' : 'Dark'}
          </button>
          <Link to="/about" className="btn btn-flat btn-small">
            <Icon name="info" size={16} />
            About
          </Link>
        </div>
      </div>
    </aside>
  );
}
