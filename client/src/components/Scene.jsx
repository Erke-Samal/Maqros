// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// small moving pictures of the lesson. every picture is one circle of 5 seconds, see .scene in index.css.
// without motion they show the result, so the first look of every piece is how it ends
import { useId } from 'react';

const Lines = ({ x, y, width, count, step = 10 }) => Array.from({ length: count }, (_, i) => <rect key={i} className="d-line" x={x} y={y + i * step} width={i % 5 === 4 ? width * 0.6 : width} height="3" rx="1.5" />);
// at = the seconds of the presses
const Pointer = ({ x, y, at = [], phone, way = '' }) => (
  <g transform={`translate(${x} ${y})`}>
    <g className={`s-pointer ${way}`}>
      {at.map((second) => <circle key={second} className="s-ring" r="11" style={{ '--at': `${second}s` }} />)}
      {phone ? <circle className="s-finger" r="7" /> : <path className="s-arrow" d="M0 0l0 14 3.6-3.2 2.4 5.4 2.6-1.2-2.4-5.2 4.8-.4z" />}
    </g>
  </g>
);
const Key = ({ x, y, width = 16, name, at }) => (
  <g transform={`translate(${x} ${y})`}><g className="s-key" style={{ '--at': `${at}s` }}>
    <rect width={width} height="16" rx="4" /><text x={width / 2} y="11.5" textAnchor="middle">{name}</text>
  </g></g>
);

const SCENES = {
  turn: ({ w, h, phone }) => (
    <>
      <g className="s-turn">
        {[0, w].map((x) => <g key={x} transform={`translate(${x} 0)`}>{phone ? <Lines x={12} y={x ? 62 : 18} width={w - 24} count={x ? 9 : 14} /> : <><Lines x={16} y={18} width={74} count={7} /><Lines x={110} y={x ? 62 : 18} width={74} count={x ? 3 : 7} /></>}</g>)}
        <rect className="d-accent" x={w + (phone ? 12 : 110)} y="18" width={phone ? w - 24 : 74} height="34" rx="4" opacity="0.7" />
      </g>
    </>
  ),
  bars: ({ w, h, phone }) => (
    <>
      <Lines x={phone ? 12 : 40} y={phone ? 34 : 28} width={phone ? w - 24 : 120} count={phone ? 11 : 7} />
      <g className="s-bars">
        <circle className="d-accent" cx="15" cy="15" r="7" />
        <circle className="d-accent" cx={w - 33} cy="15" r="7" />
        <circle className="d-accent" cx={w - 15} cy="15" r="7" />
        {phone ? <circle className="d-accent" cx={w - 17} cy={h - 18} r="9" /> : <rect className="d-accent" x="40" y={h - 14} width="120" height="4" rx="2" />}
      </g>
    </>
  ),
  mark: ({ w, h, phone }) => {
    const [x, y] = phone ? [12, 78] : [40, 58];
    return (
      <>
        <rect className="s-chosen" x={x - 2} y={y - 4} width="54" height="11" rx="3" />
        <rect className="s-marked" x={x - 2} y={y - 4} width="54" height="11" rx="3" />
        <Lines x={x} y={phone ? 18 : 18} width={phone ? w - 24 : 120} count={phone ? 14 : 9} />
        <g className="s-menu">
          <rect className="s-card" x={x} y={y + 13} width="76" height="20" rx="10" />
          {['#f5c542', '#57b96a', '#4d95e8', '#e8609b'].map((color, i) => <circle key={color} cx={x + 14 + i * 16} cy={y + 23} r="5" fill={color} />)}
        </g>
      </>
    );
  },
  size: ({ w, phone }) => (
    <g className="s-letters">
      <text className="s-word" x={phone ? 12 : 40} y="40">Aa</text>
      <Lines x={phone ? 12 : 40} y={52} width={phone ? w - 34 : 100} count={phone ? 8 : 3} />
    </g>
  ),
  add: ({ w, h, phone }) => {
    const [step, wide, tall] = phone ? [28, 22, 33] : [34, 26, 38];
    const place = (i) => [phone ? 11 + (i % 3) * step : 18 + (i % 5) * step, phone ? 30 + Math.floor(i / 3) * 44 : 34];
    return (
      <>
        <rect className="d-line" x={phone ? 11 : 18} y="12" width="34" height="4" rx="2" />
        <path className="s-plus" d={`M${w - 17} 8v12M${w - 23} 14h12`} />
        {[0, 1, 2, 3].map((i) => { const [x, y] = place(i); return <rect key={i} className="d-cover" x={x} y={y} width={wide} height={tall} rx="2.5" />; })}
        <rect className="d-accent s-new" x={place(4)[0]} y={place(4)[1]} width={wide} height={tall} rx="2.5" />
        {phone && <rect className="d-soft" x="8" y={h - 22} width={w - 16} height="14" rx="7" />}
      </>
    );
  },
  hold: ({ w, h }) => (
    <>
      {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} className="d-cover" x={11 + (i % 3) * 28} y={14 + Math.floor(i / 3) * 44} width="22" height="33" rx="2.5" />)}
      <rect className="d-soft" x="8" y={h - 28} width={w - 16} height="20" rx="10" />
      {[0, 1, 2, 3].map((i) => <circle key={i} className={i === 2 ? 'd-accent' : 'd-line'} cx={20 + i * 20} cy={h - 18} r="4.5" />)}
      <g className="s-menu"><rect className="s-card" x="18" y={h - 62} width="64" height="24" rx="8" /><rect className="d-accent" x="26" y={h - 55} width="26" height="3.5" rx="1.7" /><rect className="d-line" x="26" y={h - 47} width="46" height="3" rx="1.5" /></g>
    </>
  ),
  jump: () => (
    <>
      {[0, 1, 2, 3, 4].map((i) => <rect key={i} className="d-cover" x={18 + i * 34} y="22" width="26" height="38" rx="2.5" />)}
      <g className="s-menu"><rect className="s-card" x="42" y="18" width="116" height="62" rx="8" /><rect className="d-accent s-typed" x="52" y="28" width="44" height="4" rx="2" /><path className="d-rule" d="M42 40h116" /><Lines x={52} y={48} width={80} count={3} /></g>
    </>
  ),
};

// what presses. it lies over the edge of the drawn screen
const HANDS = {
  turn: ({ w, h, phone }) => (phone ? <Pointer phone x={w - 14} y={h * 0.62} at={[0.9, 3.4]} way="s-aside" /> : <><Key x={w / 2 - 20} y={h - 24} name="←" at={3.4} /><Key x={w / 2 + 4} y={h - 24} name="→" at={0.9} /></>),
  bars: ({ w, h, phone }) => <Pointer phone={phone} x={w / 2} y={h / 2} at={[0.9, 3.6]} />,
  mark: ({ phone }) => <Pointer phone={phone} x={phone ? 12 : 40} y={phone ? 84 : 62} at={[0.4, 3]} way="s-select" />,
  size: ({ w, h, phone }) => (phone ? <><Pointer phone x={w / 2 - 6} y={h * 0.66} way="s-apart-a" /><Pointer phone x={w / 2 + 6} y={h * 0.6} way="s-apart-b" /></> : <Key x={w / 2 - 8} y={h - 24} name="+" at={0.9} />),
  add: ({ w, phone }) => <Pointer phone={phone} x={w - 17} y={phone ? 14 : 15} at={[0.9]} />,
  hold: ({ h }) => <Pointer phone x={60} y={h - 16} at={[0.6]} />,
  jump: ({ w, h }) => <><Key x={w / 2 - 26} y={h - 24} width={30} name="Ctrl" at={0.7} /><Key x={w / 2 + 8} y={h - 24} name="K" at={0.8} /></>,
};

export default function Scene({ name, phone }) {
  const clip = useId();
  const [w, h] = phone ? [100, 170] : [200, 124];
  const Inside = SCENES[name];
  const Hand = HANDS[name];
  return (
    <svg className={`scene${phone ? ' scene-phone' : ''}`} viewBox={`-10 -6 ${w + 20} ${h + 12}`} aria-hidden="true" style={{ '--w': `${w}px` }}>
      <clipPath id={clip}><rect width={w} height={h} rx={phone ? 14 : 8} /></clipPath>
      <rect className="s-screen" width={w} height={h} rx={phone ? 14 : 8} />
      <g clipPath={`url(#${clip})`}><Inside w={w} h={h} phone={phone} /></g>
      <Hand w={w} h={h} phone={phone} />
    </svg>
  );
}
