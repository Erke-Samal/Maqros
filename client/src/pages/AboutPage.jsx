import { Link } from 'react-router-dom';
import { isApp } from '#api/platform.js';

export default function AboutPage() {
  return (
    <section className="about">
      <img src="/book.svg" alt="" width="80" height="80" />
      <h1>Maqros</h1>
      <p>
        I like how the Foliate app looks, but many of my books are PDF scans and DjVu files. Maqros opens EPUB, PDF,
        DjVu, FB2, MOBI, AZW3 and CBZ in one place{isApp ? '' : ', in the browser'}, with the same bookmarks, search and notes.
      </p>
      <p className="muted">
        Books are opened with foliate-js (MIT), PDF.js (Apache 2.0) and djvu-rs (MIT).
      </p>
      <Link to="/library" className="btn btn-primary">Open the library</Link>
    </section>
  );
}
