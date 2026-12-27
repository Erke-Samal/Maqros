// SPDX-License-Identifier: AGPL-3.0-or-later
import Drawing from './Drawing.jsx';

export default function EmptyState({ drawing, title, text, children }) {
  return (
    <div className="empty">
      <Drawing name={drawing} />
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}
