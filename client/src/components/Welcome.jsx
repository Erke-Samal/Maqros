// SPDX-License-Identifier: AGPL-3.0-or-later
// the empty library: the two things a new reader wants to set, and the ways to add books. there is no wizard,
// everything here is also in the settings
import { Link } from 'react-router-dom';
import { hasCatalogs } from '#api/catalogApi.js';
import { isApp, MAX_MB } from '#api/platform.js';
import { LANGUAGES, t } from '../i18n/index.js';
import { Choice } from '../reader/ReaderSettings.jsx';
import Drawing from './Drawing.jsx';
import StyleChoice from './StyleChoice.jsx';

export default function Welcome({ look, onLook, language, onLanguage, onFiles, onFolder, onCalibre }) {
  return (
    <div className="empty welcome">
      <Drawing name="shelf" />
      <h2>{t('Your library is empty')}</h2>
      <p>{t('Drop books here: EPUB, PDF, DjVu, FB2, MOBI, AZW3, DOCX, ODT, RTF, CHM, PDB, TXT, Markdown, HTML and comics (CBZ, CBR, CB7, CBT), up to {size} MB each.', { size: MAX_MB })}{!isApp && ` ${t('Only you can see your files.')}`}</p>
      <div className="welcome-ways">
        <button type="button" className="btn btn-primary btn-big" onClick={onFiles}>{t('Choose files')}</button>
        {onFolder && <button type="button" className="btn btn-big" onClick={onFolder}>{t('Add a whole folder')}</button>}
      </div>
      {(onCalibre || hasCatalogs) && (
        <div className="welcome-ways">
          {onCalibre && <button type="button" className="btn btn-flat" onClick={onCalibre}>{t('Import from calibre')}</button>}
          {hasCatalogs && <Link to="/catalogs" className="btn btn-flat">{t('Catalogs')}</Link>}
        </div>
      )}
      <div className="welcome-look">
        <StyleChoice look={look} onLook={onLook} />
        <div className="field">
          {t('Language')}
          <div className="segmented" role="group" aria-label={t('Language')}>
            {Object.entries(LANGUAGES).map(([code, name]) => <button key={code} type="button" lang={code} aria-pressed={language === code} onClick={() => onLanguage(code)}>{name}</button>)}
          </div>
        </div>
        <Choice label="Theme" value={look.mode} onChange={(mode) => onLook({ ...look, mode })} options={[['auto', 'Like the system'], ['light', 'Light'], ['dark', 'Dark']]} />
      </div>
    </div>
  );
}
