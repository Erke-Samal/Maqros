// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the notes as a map: books, their chapters, their notes, and curves between the linked ones
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { pictureUrl } from '#api/libraryApi.js';
import { t } from '../i18n/index.js';
import { colorOf } from '../reader/colors.js';
import { linksOf, treeOf } from '../utils/noteTree.js';
import './noteMap.css';

const FEW = 3; // more books than this are closed at first

function Leaf({ note }) {
  const to = note.position ? `/read/${note.ebookId}?at=${encodeURIComponent(note.position)}` : null;
  const text = note.question || note.text || note.quote;
  const body = (
    <>
      {note.hasPicture && !note.question && <img src={pictureUrl(note.id)} alt="" loading="lazy" />}
      <span>{text || (note.hasPicture ? '' : t('Bookmark'))}</span>
    </>
  );
  const look = { 'data-node': note.id, className: 'map-node map-note', style: note.kind === 'highlight' ? { borderColor: colorOf(note) } : undefined, title: text };
  return to ? <Link to={to} {...look}>{body}</Link> : <div {...look}>{body}</div>;
}

const Leaves = ({ notes }) => notes.map((note) => <li key={note.id}><Leaf note={note} /></li>);

// a branch that opens and closes
function Branch({ id, title, count, open, onToggle, className, children }) {
  return (
    <li>
      <button type="button" className={`map-node ${className}`} data-node={id} aria-expanded={open} onClick={onToggle}>
        <span>{title}</span> <small>{count}</small>
      </button>
      {open && <ul>{children}</ul>}
    </li>
  );
}

export default function NoteMap({ notes }) {
  const tree = useMemo(() => treeOf(notes), [notes]);
  const links = useMemo(() => linksOf(notes), [notes]);
  const [turned, setTurned] = useState(() => new Set()); // branches that the reader has opened or closed
  const [curves, setCurves] = useState([]);
  const mapRef = useRef(null);

  const isOpen = (id, first) => first !== turned.has(id);
  const toggle = (id) => setTurned((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const fewBooks = tree.length <= FEW;

  useLayoutEffect(() => {
    const map = mapRef.current;
    // a note in a closed branch is shown by its branch
    const parents = new Map(tree.flatMap((book) => [
      ...book.notes.map((note) => [note.id, [`b:${book.id}`]]),
      ...book.chapters.flatMap((chapter) => chapter.notes.map((note) => [note.id, [`c:${book.id}:${chapter.title}`, `b:${book.id}`]])),
    ]));
    function draw() {
      const nodes = new Map([...map.querySelectorAll('[data-node]')].map((node) => [node.dataset.node, node]));
      const home = map.getBoundingClientRect();
      const find = (id) => [id, ...parents.get(id)].map((one) => nodes.get(one)).find(Boolean);
      const end = (node) => {
        const box = node.getBoundingClientRect();
        return [box.right - home.left, box.top + box.height / 2 - home.top];
      };
      setCurves(links.flatMap(([one, other]) => {
        const [from, to] = [find(one), find(other)];
        if (!from || !to || from === to) return [];
        const [[x1, y1], [x2, y2]] = [end(from), end(to)];
        const x = Math.max(x1, x2) + 24 + Math.min(70, Math.abs(y2 - y1) / 6);
        return [{ key: `${one} ${other}`, d: `M${x1} ${y1}C${x} ${y1} ${x} ${y2} ${x2} ${y2}` }];
      }));
    }
    const observer = new ResizeObserver(draw); // it draws at once too
    observer.observe(map);
    return () => observer.disconnect();
  }, [tree, links, turned]);

  return (
    <div className="map-scroll">
      <div ref={mapRef} className="map">
        <ul>
          {tree.map((book) => {
            const id = `b:${book.id}`;
            const count = book.notes.length + book.chapters.reduce((sum, one) => sum + one.notes.length, 0);
            return (
              <Branch key={id} id={id} className="map-book" title={book.title ?? t('Thoughts')} count={count} open={isOpen(id, fewBooks)} onToggle={() => toggle(id)}>
                <Leaves notes={book.notes} />
                {book.chapters.map((chapter) => {
                  const own = `c:${book.id}:${chapter.title}`;
                  return (
                    <Branch key={own} id={own} className="map-chapter" title={chapter.title} count={chapter.notes.length} open={isOpen(own, true)} onToggle={() => toggle(own)}>
                      <Leaves notes={chapter.notes} />
                    </Branch>
                  );
                })}
              </Branch>
            );
          })}
        </ul>
        <svg className="map-links" aria-hidden="true">{curves.map(({ key, d }) => <path key={key} d={d} />)}</svg>
      </div>
    </div>
  );
}
