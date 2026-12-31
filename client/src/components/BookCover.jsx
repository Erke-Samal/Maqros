// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useState } from 'react';
import { coverUrl } from '#api/libraryApi.js';
import { FORMATS } from '../utils/bookFiles.js';
import { textHue } from '../utils/format.js';

const PATTERNS = 8; // see .cover-drawn-0 and the others in index.css

const seen = new Set(); // pictures that were on the screen: they are drawn at once, without an empty moment

// photo if there is one, otherwise a drawn cover: the color depends on the label (the title)
export default function BookCover({ title, author, label, photo, fallbackLabel }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photo]); // new link -> try again

  if (photo && !broken) {
    return (
      <span className="cover cover-photo">
        {/* no-referrer: the photo site doesn't learn which page is open */}
        <img src={photo} alt="" loading={seen.has(photo) ? 'eager' : 'lazy'} decoding={seen.has(photo) ? 'sync' : 'async'} onLoad={() => seen.add(photo)} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      </span>
    );
  }
  return (
    <span className={`cover cover-drawn cover-drawn-${textHue(`${title}${author ?? ''}`) % PATTERNS}`} style={{ '--cover-hue': textHue(label || title) }} aria-hidden="true">
      <span className="cover-label">{fallbackLabel ?? label}</span>
      <span className="cover-title">{title}</span>
      <span className="cover-author">{author}</span>
    </span>
  );
}

// the cover of a book of the library
export const EbookCover = ({ book }) => (
  <BookCover title={book.title} author={book.author} label={book.title} fallbackLabel={FORMATS[book.format]} photo={book.hasCover ? coverUrl(book.id) : null} />
);

// the colors of the cover, very soft, behind a block with position: relative
export const CoverTint = ({ book }) => (
  <span className="cover-tint" aria-hidden="true" style={{ '--cover-hue': textHue(book.title) }}>
    {book.hasCover && <img src={coverUrl(book.id)} alt="" onError={(e) => e.currentTarget.remove()} />}
  </span>
);
