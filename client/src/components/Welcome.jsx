// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// the empty library: the ways to add books
import { Link } from 'react-router-dom';
import { hasCatalogs } from '#api/catalogApi.js';
import { isApp, MAX_MB } from '#api/platform.js';
import { t } from '../i18n/index.js';
import Drawing from './Drawing.jsx';

export default function Welcome({ onFiles, onFolder, onCalibre, onAudio }) {
  return (
    <div className="empty welcome">
      <Drawing name="shelf" />
      <h2>{t('Your library is empty')}</h2>
      <p>{t('Drop books here: EPUB, PDF, DjVu, FB2, MOBI, AZW3, DOCX, ODT, RTF, CHM, PDB, TXT, Markdown, HTML and comics (CBZ, CBR, CB7, CBT), up to {size} MB each.', { size: MAX_MB })}{!isApp && ` ${t('Only you can see your files.')}`}</p>
      <div className="welcome-ways">
        <button type="button" className="btn btn-primary btn-big" onClick={onFiles}>{t('Choose files')}</button>
        {onFolder && <button type="button" className="btn btn-big" onClick={onFolder}>{t('Add a whole folder')}</button>}
      </div>
      {(onCalibre || onAudio || hasCatalogs) && (
        <div className="welcome-ways">
          {onCalibre && <button type="button" className="btn btn-flat" onClick={onCalibre}>{t('Import from calibre')}</button>}
          {onAudio && <button type="button" className="btn btn-flat" onClick={onAudio}>{t('Add an audiobook')}</button>}
          {hasCatalogs && <Link to="/catalogs" className="btn btn-flat">{t('Find books on the internet')}</Link>}
        </div>
      )}
    </div>
  );
}
