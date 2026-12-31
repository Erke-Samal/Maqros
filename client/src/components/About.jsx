// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { isApp, openUrl } from '#api/platform.js';
import { t } from '../i18n/index.js';

const AUTHOR = 'Erke-Samal';
const SOURCE = `https://github.com/${AUTHOR}/Maqros`;

// the app has no tabs, its links open in the browser of the system
const openOutside = (event) => {
  if (!isApp) return;
  event.preventDefault();
  openUrl(event.currentTarget.href).catch(() => {});
};

const Outside = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" onClick={openOutside}>{children}</a>;

export default function About() {
  return (
    <>
      <p className="about-author">
        <span>{t('Author')}: <Outside href={`https://github.com/${AUTHOR}`}>{AUTHOR}</Outside></span>
        <Outside href={SOURCE}>{t('Code on GitHub')}</Outside>
      </p>
      <p>
        {t('I like how the Foliate app looks, but many of my books are PDF scans and DjVu files. Maqros opens EPUB, PDF, DjVu, FB2, MOBI, AZW3, DOCX, ODT, RTF, CHM, PDB, TXT, Markdown, HTML and comics in one place, with the same bookmarks, search and notes.')}
      </p>
      <p className="muted">
        {t('Books are opened with foliate-js (MIT), PDF.js (Apache 2.0) and djvu-rs (MIT).')}
      </p>
      <p className="muted about-legal">
        <span>Copyright © 2026 {AUTHOR}</span>
        <span>{t('Maqros is free software and comes without any warranty. You may change and share it under the AGPL license, version 3 or later, if you keep the name of the author and a link to the original.')}</span>
        <span><Outside href={`${SOURCE}/blob/main/LICENSE`}>{t('License')}</Outside> <Outside href={`${SOURCE}/blob/main/NOTICE`}>{t('Additional terms')}</Outside></span>
      </p>
    </>
  );
}
