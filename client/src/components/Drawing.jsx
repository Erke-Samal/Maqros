// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// small drawings for the empty pages. .d-fill = the main color, faint, everything else is a line
const DRAWINGS = {
  shelf: (
    <>
      <path className="d-fill" d="M42 30h16v56H42zM92 38h14v48H92z" />
      <path d="M22 86h116M30 86v8M130 86v8M42 30h16v56H42zM58 22h13v64H58zM92 38h14v48H92zM46 40h8M46 45h8M61 74h7M96 76h6" />
      <path d="M71 86V44h12v42M112 86c-3-14 1-24 9-30 1 12-1 22-9 30zM112 86c1-9-3-16-8-19" />
    </>
  ),
  note: (
    <>
      <path className="d-fill" d="M44 20h54v48L82 86H44z" />
      <path d="M44 20h54v48L82 86H44zM82 86V68h16M54 34h34M54 44h34M54 54h20" />
      <path d="M96 82l26-40 8 5-26 40-10 5zM118 48l8 5" />
    </>
  ),
  words: (
    <>
      <path className="d-fill" d="M34 34h56v36H60L48 82V70H34z" />
      <path d="M34 34h56v36H60L48 82V70H34zM90 24h36v34h-10v11l-11-11H90" />
      <path d="M52 61l9-19 9 19M55 55h12M101 35h14M108 31v4M113 35c-1 7-5 11-11 13M103 38c2 5 6 8 11 9" />
    </>
  ),
  done: (
    <>
      <path className="d-fill" d="M80 40a14 14 0 100 28 14 14 0 000-28z" />
      <path d="M80 72c-14-9-32-12-52-11v25c20-1 38 2 52 10 14-8 32-11 52-10V61c-20-1-38 2-52 11zM80 72v24" />
      <path d="M73 48l5 6 9-11M80 16v8M54 26l5 6M106 26l-5 6M42 46l7 3M118 46l-7 3" />
    </>
  ),
  globe: (
    <>
      <path className="d-fill" d="M80 18a34 34 0 100 68 34 34 0 000-68z" />
      <path d="M80 18a34 34 0 100 68 34 34 0 000-68zM46 52h68M80 18c-18 18-18 50 0 68M80 18c18 18 18 50 0 68M52 34h56M52 70h56" />
      <path d="M60 96h40M80 86v10M26 34h8M30 30v8M126 68h8M130 64v8" />
    </>
  ),
  time: (
    <>
      <path className="d-fill" d="M62 24h36L82 52l16 32H62l16-32z" />
      <path d="M56 18h48M56 90h48M62 18v8c0 14 16 18 16 28S62 68 62 82v8M98 18v8c0 14-16 18-16 28s16 14 16 28v8M70 82h20M80 60v14" />
      <path d="M36 44v20M30 54h12M122 40v12M116 46h12" />
    </>
  ),
  nothing: (
    <>
      <path className="d-fill" d="M72 26a24 24 0 100 48 24 24 0 000-48z" />
      <path d="M72 26a24 24 0 100 48 24 24 0 000-48zM90 67l22 21M62 46v2M82 46v2M64 61c4-4 12-4 16 0" />
      <path d="M36 36h-8M34 66h-6M116 30h8M110 50h10" />
    </>
  ),
};

export default function Drawing({ name }) {
  return (
    <svg className="drawing" width="176" height="121" viewBox="0 0 160 110" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {DRAWINGS[name]}
    </svg>
  );
}
