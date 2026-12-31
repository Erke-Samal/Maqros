// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import Icon from './Icon.jsx';

export default function PageHeader({ title, count, children }) {
  return (
    <header className="page-header">
      <h1>
        {title}
        {count !== undefined && <span className="count">{count}</span>}
      </h1>
      <div className="page-tools">{children}</div>
    </header>
  );
}

// small = only the icon until it is pressed or something is written
export function SearchField({ value, onChange, placeholder, small }) {
  return (
    <label className={`search${small ? ' search-small' : ''}`} title={small ? placeholder : undefined}>
      <Icon name="search" size={16} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </label>
  );
}
