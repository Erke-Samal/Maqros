// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useState } from 'react';
import { coverUrl } from '#api/libraryApi.js';
import { isAudio } from '../utils/audioBook.js';
import { FORMATS } from '../utils/bookFiles.js';
import { fitOf } from '../utils/coverLook.js';
import { softly, titleSize } from '../utils/coverTitle.js';
import { textHue } from '../utils/format.js';
import Icon from './Icon.jsx';

const PATTERNS = 8; // see .cover-drawn-0 and the others in index.css

// pictures that were on the screen, and how each stands in the form of a book: they are drawn at once, without an empty moment
const seen = new Map();

// photo if there is one, otherwise a drawn cover: the color depends on the label (the title)
export default function BookCover({ title, author, label, photo, isSquare = false, fallbackLabel, children }) {
  const [broken, setBroken] = useState(false);
  const [, setSeen] = useState(null); // the form of a picture is known only when it is here
  useEffect(() => setBroken(false), [photo]); // new link -> try again

  if (photo && !broken) {
    const fit = seen.get(photo) ?? (isSquare ? 'whole' : 'fill');
    const onLoad = ({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => {
      seen.set(photo, fitOf({ width, height }));
      setSeen(photo);
    };
    return (
      <span className={`cover cover-photo${fit === 'fill' ? '' : ` cover-${fit}`}`}>
        {/* no-referrer: the photo site doesn't learn which page is open */}
        <img src={photo} alt="" loading={seen.has(photo) ? 'eager' : 'lazy'} decoding={seen.has(photo) ? 'sync' : 'async'} onLoad={onLoad} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        {/* the same picture fills what is left around it */}
        {(fit === 'edge' || fit === 'sides') && <span className="cover-drawn-out" style={{ '--photo': `url(${JSON.stringify(photo)})` }} />}
        {fit === 'whole' && <img className="cover-behind" src={photo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
        {children}
      </span>
    );
  }
  return (
    <span className={`cover cover-drawn cover-drawn-${textHue(`${title}${author ?? ''}`) % PATTERNS}`} style={{ '--cover-hue': textHue(label || title), '--title': `${titleSize(title)}cqw` }} aria-hidden="true">
      <span className="cover-label">{fallbackLabel ?? label}</span>
      <span className="cover-title">{softly(title)}</span>
      <span className="cover-author">{author}</span>
      {children}
    </span>
  );
}

// the cover of a book of the library
export const EbookCover = ({ book }) => (
  <BookCover title={book.title} author={book.author} label={book.title} fallbackLabel={FORMATS[book.format]} isSquare={isAudio(book)} photo={book.hasCover ? coverUrl(book.id) : null}>
    {isAudio(book) && <span className="cover-audio"><Icon name="headphones" size={16} /></span>}
  </BookCover>
);

// the colors of the cover, very soft, behind a block with position: relative
export const CoverTint = ({ book }) => (
  <span className="cover-tint" aria-hidden="true" style={{ '--cover-hue': textHue(book.title) }}>
    {book.hasCover && <img src={coverUrl(book.id)} alt="" onError={(e) => e.currentTarget.remove()} />}
  </span>
);
