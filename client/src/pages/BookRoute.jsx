// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { hasAudio } from '#api/audioApi.js';
import { getEbook } from '#api/libraryApi.js';
import { isAudio } from '../utils/audioBook.js';
import { kept } from '../utils/kept.js';

// one address for both kinds of books. Reader and Listen are pages that load by themselves.
// the shelf knows the kind already, so from there the page is drawn at once
export default function BookRoute({ Reader, Listen }) {
  const { ebookId } = useParams();
  const [kind, setKind] = useState(() => {
    const known = kept('ebooks')?.find((book) => String(book.id) === ebookId);
    if (!hasAudio) return 'text';
    return known && (isAudio(known) ? 'audio' : 'text');
  });
  useEffect(() => {
    if (kind) return;
    let stale = false;
    // the reader tells about a book that is not here
    getEbook(ebookId).then((book) => !stale && setKind(isAudio(book) ? 'audio' : 'text'), () => !stale && setKind('text'));
    return () => { stale = true; };
  }, [ebookId, kind]);

  if (!kind) return null;
  return kind === 'audio' ? <Listen /> : <Reader />;
}
