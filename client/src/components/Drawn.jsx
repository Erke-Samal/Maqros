// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// small drawings of what a setting does. a name alone does not say how "Calm" or "Desk" looks
import { t } from '../i18n/index.js';

// one piece: [x, y, width, height, kind]. kinds: line = a line of text, soft = a panel, cover = a book, accent = what is important
const Pieces = ({ list }) => list.map(([x, y, width, height, kind = 'line', r = Math.min(width, height, 3) / 2], i) => <rect key={i} className={`d-${kind}`} x={x} y={y} width={width} height={height} rx={r} />);
const lines = (x, y, widths, step = 5) => widths.map((width, i) => [x, y + i * step, width, 2]);
const covers = (xs, y, width, height) => xs.map((x, i) => [x, y, width, height, i % 2 ? 'cover' : 'accent', 1.5]);

// a window of a computer is 96x60, a phone is 44x72
const SHELVES = {
  calm: [
    [[3, 3, 20, 54, 'soft'], ...lines(7, 9, [12, 9, 11]), ...covers([29, 43, 57, 71], 8, 11, 16), ...covers([29, 43, 57, 71], 31, 11, 16), ...lines(29, 27, [9]), ...lines(43, 27, [8]), ...lines(57, 27, [9]), ...lines(71, 27, [7])],
    [...covers([5, 17, 29], 6, 10, 15), ...covers([5, 17, 29], 27, 10, 15), ...covers([5, 17, 29], 48, 10, 15), [5, 67, 34, 3, 'soft']],
  ],
  showcase: [
    [[6, 6, 40, 26, 'soft'], [50, 6, 40, 26, 'soft'], ...covers([10], 10, 12, 18), ...covers([54], 10, 12, 18), ...lines(26, 13, [16, 11]), ...lines(70, 13, [15, 10]), ...covers([6, 20, 34, 48, 62, 76], 38, 10, 15)],
    [[4, 5, 36, 31, 'soft'], ...covers([8], 10, 13, 20), ...lines(24, 13, [13, 9, 11]), ...lines(4, 41, [14]), ...covers([4, 15, 26, 37], 46, 9, 14), [5, 67, 34, 3, 'soft']],
  ],
  catalog: [
    [[3, 3, 18, 54, 'soft'], [70, 3, 23, 54, 'soft'], ...covers([76], 8, 11, 16), ...lines(74, 29, [15, 11]), ...[8, 17, 26, 35, 44].flatMap((y) => [[25, y, 4, 6, 'cover'], [32, y + 2, 18, 2], [55, y + 2, 10, 2, 'soft']])],
    [...[7, 17, 27, 37, 47, 57].flatMap((y) => [[5, y, 5, 7, 'cover'], [13, y + 1, 18, 2], [13, y + 4.5, 11, 1.6, 'soft']]), [5, 67, 34, 3, 'soft']],
  ],
};
const page = (x, y, width, count) => Array.from({ length: count }, (_, i) => [x, y + i * 5, i % 5 === 4 ? width * 0.6 : width, 1.8]);
const dot = (x, y, kind = 'accent') => [x, y, 7, 7, kind, 3.5];
const PAGES = {
  empty: [page(20, 9, 56, 9), page(6, 8, 32, 12)],
  floating: [
    [...page(20, 9, 56, 9), dot(4, 4, 'cover'), dot(85, 4, 'cover'), dot(85, 49)],
    [...page(6, 14, 32, 9), dot(4, 3, 'cover'), dot(33, 3, 'cover'), dot(33, 61)],
  ],
  desk: [
    [[0, 0, 96, 8, 'soft', 0], [0, 8, 24, 52, 'soft', 0], ...lines(4, 14, [15, 12, 14, 10]), ...page(32, 14, 56, 8)],
    [[0, 0, 44, 9, 'soft', 0], [0, 63, 44, 9, 'soft', 0], ...page(6, 15, 32, 9), [8, 67, 28, 2, 'accent']],
  ],
};
const LAYOUTS = { shelf: SHELVES, page: PAGES };

function Layout({ kind, name, phone }) {
  const [width, height] = phone ? [44, 72] : [96, 60];
  return <svg className="drawn-layout" viewBox={`0 0 ${width} ${height}`} aria-hidden="true"><Pieces list={LAYOUTS[kind][name][phone ? 1 : 0]} /></svg>;
}

// auto = the layout that the program takes by itself on this device
export function LayoutCards({ label, kind, value, phone, options, hints, onChange }) {
  return (
    <div className="field layout-field">
      {t(label)}
      <div className={`layout-cards${phone ? ' phone' : ''}`} role="group" aria-label={t(label)}>
        {options.map(([id, text]) => (
          <button key={id} type="button" className="layout-card" aria-pressed={value === id} onClick={() => onChange(id)}>
            <Layout kind={kind} name={id} phone={phone} />
            <span>{t(text)}</span>
          </button>
        ))}
      </div>
      {hints && <small className="explained">{t(hints[value])}</small>}
    </div>
  );
}

// ---------- the small ones, inside a button. 30x20 ----------
const text = (step, count, [x, width] = [4, 22]) => Array.from({ length: count }, (_, i) => [x, (20 - (count - 1) * step) / 2 - 1 + i * step, i === count - 1 ? width * 0.6 : width, 1.8]);
const at = (list) => list.map(([x, y, width]) => [x, y, width, 1.8]);
const LINES = {
  Paragraphs: {
    book: at([[4, 3, 22], [4, 7, 22], [4, 11, 22], [4, 15, 14]]),
    indent: at([[9, 3, 17], [4, 7, 14], [9, 11, 17], [4, 15, 18]]),
    space: at([[4, 2, 22], [4, 6, 14], [4, 13, 22], [4, 17, 17]]),
  },
  'Text edges': {
    book: at([[4, 3, 22], [4, 7, 22], [4, 11, 22], [4, 15, 14]]),
    left: at([[4, 3, 22], [4, 7, 16], [4, 11, 20], [4, 15, 13]]),
    justify: at([[4, 3, 22], [4, 7, 22], [4, 11, 22], [4, 15, 22]]),
  },
  Layout: {
    paginated: [[3, 3, 11, 14, 'soft'], [16, 3, 11, 14, 'soft'], ...at([[5, 6, 7], [5, 10, 7], [18, 6, 7], [18, 10, 7]])],
    scrolled: [[7, 0, 16, 20, 'soft', 0], ...at([[10, 2, 10], [10, 6, 10], [10, 10, 10], [10, 14, 10]]), [26, 5, 2, 8, 'accent']],
    false: [[3, 3, 11, 14, 'soft'], [16, 3, 11, 14, 'soft']],
    true: [[8, 0, 14, 6, 'soft', 0], [8, 7, 14, 6, 'soft', 0], [8, 14, 14, 6, 'soft', 0]],
  },
  'On a wide screen': { 1: [[9, 2, 12, 16, 'soft'], ...at([[11, 6, 8], [11, 10, 8]])], 2: [[3, 2, 11, 16, 'soft'], [16, 2, 11, 16, 'soft'], ...at([[5, 6, 7], [5, 10, 7], [18, 6, 7], [18, 10, 7]])] },
};
LINES['When the screen is on its side'] = LINES['On a wide screen'];

export function Drawn({ of, name }) {
  const list = LINES[of]?.[name];
  return list ? <svg className="drawn" viewBox="0 0 30 20" aria-hidden="true"><Pieces list={list} /></svg> : null;
}

// step = from 0, the narrowest margins
export function MarginsDrawing({ step }) {
  const side = 5 + step * 1.2;
  return (
    <svg className="drawn" viewBox="0 0 30 20" role="img" aria-label={String(step + 1)}>
      <Pieces list={[[3, 0, 24, 20, 'soft'], ...[4, 8, 12].map((y) => [side, y, 30 - side * 2, 1.8, 'accent']), [side, 16, 18 - side * 1.2, 1.8, 'accent']]} />
    </svg>
  );
}

// how far the thumb of this hand reaches, and the menu under it
export function HandDrawing({ hand }) {
  return (
    <svg className="drawn-layout" viewBox="0 0 44 72" aria-hidden="true">
      <g transform={hand === 'left' ? 'matrix(-1 0 0 1 44 0)' : undefined}>
        <Pieces list={page(6, 9, 32, 11)} />
        <path className="d-accent" opacity="0.2" d="M44 26A46 46 0 0 0 0 66v6h44z" />
        <circle className="d-accent" cx="36" cy="63" r="5" />
      </g>
    </svg>
  );
}
