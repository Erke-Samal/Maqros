// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// how the library and an open book are laid out, and what is not shown there
import { t } from '../i18n/index.js';
import { isHidden, pageLookOf, shelfLookOf, withHidden } from '../theme.js';
import { usePhone } from '../utils/useWide.js';
import { LayoutCards } from './Drawn.jsx';

// only: the layouts where there is such a thing
const PARTS = [
  { id: 'side', label: 'Side panel', only: ['calm', 'catalog'], wide: true },
  { id: 'now', label: 'Books that are being read, on top', only: ['calm'] },
  { id: 'titles', label: 'Titles and authors under the covers', only: ['calm', 'showcase'] },
  { id: 'read', label: 'How much is read', only: ['calm', 'showcase', 'catalog'] },
  { id: 'info', label: 'About the chosen book, beside the list', only: ['catalog'], wide: true },
];

const SHELF_HINTS = { calm: 'The books you read stand on top, all covers under them', showcase: 'Big cards of the books you read and rows of covers', catalog: 'A list with columns, for a big library' };
const PAGE_HINTS = { empty: 'Only the text. The buttons come when you touch the page', floating: 'Round buttons over the text, they go away while you read', desk: 'All tools stand on bars around the page' };

function BoardChoice({ look, onLook }) {
  return (
    <div className="field">
      {t('What the books stand on')}
      <div className="board-cards" role="group" aria-label={t('What the books stand on')}>
        {[['none', 'Nothing'], ['quiet', 'Quiet shelf'], ['wood', 'Wooden shelf']].map(([id, name]) => (
          <button key={id} type="button" data-board-of={id} aria-pressed={look.board === id} onClick={() => onLook({ ...look, board: id })}>
            <span aria-hidden="true"><i /><i /><i /></span>{t(name)}
          </button>
        ))}
      </div>
    </div>
  );
}

// brief = the layout and the board, for the first start
export function ShelfLook({ look, onLook, brief }) {
  const phone = usePhone();
  const shape = shelfLookOf(look, phone);
  const layouts = (
    <LayoutCards label="Library" kind="shelf" phone={phone} value={shape} hints={SHELF_HINTS} onChange={(shelfLook) => onLook({ ...look, shelfLook })}
      options={[['calm', 'Calm'], ['showcase', 'Showcase'], ['catalog', 'Catalog']]} />
  );
  if (brief) return <>{layouts}<BoardChoice look={look} onLook={onLook} /></>;
  return (
    <>
      {layouts}
      <BoardChoice look={look} onLook={onLook} />
      <div className="field shown-parts" role="group" aria-label={t('Show in the library')}>
        {t('Show in the library')}
        {PARTS.filter(({ only, wide }) => only.includes(shape) && !(wide && phone)).map(({ id, label }) => (
          <label key={id} className="switch">
            <input type="checkbox" checked={!isHidden(look, id)} onChange={(e) => onLook(withHidden(look, id, !e.target.checked))} />
            {t(label)}
          </label>
        ))}
      </div>
    </>
  );
}

export function PageLook({ look, onLook }) {
  const phone = usePhone();
  return (
    <LayoutCards label="Open book" kind="page" phone={phone} value={pageLookOf(look, phone)} hints={PAGE_HINTS} onChange={(pageLook) => onLook({ ...look, pageLook })}
      options={[['empty', 'Empty page'], ['floating', 'Round buttons'], ['desk', 'Desk']]} />
  );
}
