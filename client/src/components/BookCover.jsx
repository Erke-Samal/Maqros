// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'react';
import { textHue } from '../utils/format.js';

// photo if there is one, otherwise a drawn cover: the color depends on the label (the title)
export default function BookCover({ title, author, label, photo, fallbackLabel }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photo]); // new link -> try again

  if (photo && !broken) {
    return (
      <span className="cover cover-photo">
        {/* no-referrer: the photo site doesn't learn which page is open */}
        <img src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      </span>
    );
  }
  return (
    <span className="cover cover-drawn" style={{ '--cover-hue': textHue(label || title) }} aria-hidden="true">
      <span className="cover-label">{fallbackLabel ?? label}</span>
      <span className="cover-title">{title}</span>
      <span className="cover-author">{author}</span>
    </span>
  );
}
