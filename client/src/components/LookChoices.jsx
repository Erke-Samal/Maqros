// SPDX-License-Identifier: AGPL-3.0-or-later
// how the library and an open book are laid out, and what is not shown there
import { t } from '../i18n/index.js';
import { isHidden, pageLookOf, shelfLookOf, withHidden } from '../theme.js';
import { usePhone } from '../utils/useWide.js';
import { LayoutCards } from './Drawn.jsx';

// only: the layouts where there is such a thing
const PARTS = [
  { id: 'side', label: 'Side panel', only: ['calm', 'catalog'], wide: true },
  { id: 'now', label: 'Books that are being read, on top', only: ['calm'] },
  { id: 'names', label: 'Titles and authors under the covers', only: ['calm', 'showcase'] },
  { id: 'read', label: 'How much is read', only: ['calm', 'showcase', 'catalog'] },
  { id: 'info', label: 'About the chosen book, beside the list', only: ['catalog'], wide: true },
];

export function ShelfLook({ look, onLook }) {
  const phone = usePhone();
  const shape = shelfLookOf(look, phone);
  return (
    <>
      <LayoutCards label="Library" kind="shelf" phone={phone} value={look.shelfLook} auto={shelfLookOf({ shelfLook: 'auto' }, phone)} onChange={(shelfLook) => onLook({ ...look, shelfLook })}
        options={[['auto', 'Automatic'], ['calm', 'Calm'], ['showcase', 'Showcase'], ['catalog', 'Catalog']]} />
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
    <LayoutCards label="Open book" kind="page" phone={phone} value={look.pageLook} auto={pageLookOf({ pageLook: 'auto' }, phone)} onChange={(pageLook) => onLook({ ...look, pageLook })}
      options={[['auto', 'Automatic'], ['empty', 'Empty page'], ['floating', 'Round buttons'], ['desk', 'Desk']]} />
  );
}
