// SPDX-License-Identifier: AGPL-3.0-or-later
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';

export default function AboutPage() {
  return (
    <section className="about">
      <img src="/book.svg" alt="" width="80" height="80" />
      <h1>Maqros</h1>
      <p>
        {t('I like how the Foliate app looks, but many of my books are PDF scans and DjVu files. Maqros opens EPUB, PDF, DjVu, FB2, MOBI, AZW3, DOCX, ODT, RTF, CHM, PDB, TXT, Markdown, HTML and comics in one place, with the same bookmarks, search and notes.')}
      </p>
      <p className="muted">
        {t('Books are opened with foliate-js (MIT), PDF.js (Apache 2.0) and djvu-rs (MIT).')}
      </p>
      <Link to="/library" className="btn btn-primary">{t('Open the library')}</Link>
    </section>
  );
}
