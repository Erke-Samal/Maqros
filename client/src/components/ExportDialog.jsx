// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useState } from 'react';
import { getAnkiDeck, getEbook } from '#api/libraryApi.js';
import { copyText, isApp, openInAnki, opensDecks, saveDeck } from '#api/platform.js';
import { useApp } from '../context/AppContext.js';
import { t } from '../i18n/index.js';
import { downloadAll, downloadBook, downloadNote, getVault, safeName, sendAll, sendBook, sendNote, setVault } from '../utils/obsidian.js';
import { quoteWithSource } from '../utils/reference.js';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';
import './export.css';

// where the notes go: the Obsidian app, a .md file or Anki cards
// note = only this one, book + notes = one book, only notes = everything
export default function ExportDialog({ note, book, notes, onClose }) {
  const { toast } = useApp();
  const [vault, setVaultText] = useState(getVault);
  const [busy, setBusy] = useState(false);
  const hasQuotes = notes?.some((n) => n.kind === 'highlight');

  async function run(action) {
    setBusy(true);
    try {
      await action();
      onClose();
    } catch (err) {
      setBusy(false);
      toast(err.message);
    }
  }

  const toObsidian = () => (note ? sendNote(note) : book ? sendBook(book, notes) : sendAll(notes));
  const toFile = () => (note ? downloadNote(note) : book ? downloadBook(book, notes) : downloadAll(notes));
  const toClipboard = async () => {
    await copyText(quoteWithSource(note, await getEbook(note.ebookId)));
    toast(t('Copied'), { icon: 'copy' });
  };
  const toAnki = async () => saveDeck(`${safeName(book?.title ?? 'Maqros')}.apkg`, await getAnkiDeck(book?.id));

  return (
    <Dialog title={note ? t('Export this note') : t('Export notes')} onClose={onClose}>
      <div className="export">
        <button type="button" disabled={busy} onClick={() => run(toObsidian)}>
          <Icon name="send" />
          <span><b>{t('Open in Obsidian')}</b>{t('The app on this device opens with the note inside')}</span>
        </button>
        <button type="button" disabled={busy} onClick={() => run(toFile)}>
          <Icon name="download" />
          <span><b>{t('Download Markdown')}</b>{t('A .md file for any editor')}</span>
        </button>
        {note?.quote && note.ebookId && (
          <button type="button" disabled={busy} onClick={() => run(toClipboard)}>
            <Icon name="note" />
            <span><b>{t('Copy with the source')}</b>{t('The quote, the author, the title and the page')}</span>
          </button>
        )}
        {isApp && note?.kind === 'highlight' && (
          <button type="button" disabled={busy} onClick={() => run(() => openInAnki(note.id))}>
            <Icon name="books" />
            <span><b>{t('Open in Anki')}</b>{note.question ? t('Your question is on the front of the card') : note.text ? t('Your comment is the question, the quote is the answer') : t('The quote is on the front of the card')}</span>
          </button>
        )}
        {!note && (
          <button type="button" disabled={busy || !hasQuotes} onClick={() => run(toAnki)}>
            <Icon name="books" />
            <span>
              <b>{opensDecks ? t('Open in Anki') : t('Download Anki cards')}</b>
              {hasQuotes ? t('Your comment is the question, the quote is the answer') : t('Highlight some text first, quotes become cards')}
            </span>
          </button>
        )}
      </div>
      <label className="export-vault">
        {t('Obsidian vault')}
        <input
          value={vault}
          placeholder={t('the one opened last')}
          onChange={(e) => {
            setVaultText(e.target.value);
            setVault(e.target.value);
          }}
        />
      </label>
    </Dialog>
  );
}
