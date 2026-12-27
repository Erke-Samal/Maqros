// SPDX-License-Identifier: AGPL-3.0-or-later
import Icon from './Icon.jsx';

export default function EmptyState({ icon, title, text, children }) {
  return (
    <div className="empty">
      <Icon name={icon} size={56} />
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}
