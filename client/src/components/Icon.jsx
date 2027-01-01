// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// small line icons, drawn by hand on a 24x24 grid
const PATHS = {
  books: 'M5 4h4v16H5zM9 4h4v16H9zM14.5 5l3.8-1 3.7 15-3.8 1z',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.9-5.2 2.9 1-5.9L3.5 9.7l5.9-.8z',
  tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
  inbox: 'M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5',
  folder: 'M3 6h6l2 2h10v11H3z',
  library: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 9h8M8 13h4',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 5a6 6 0 100 12 6 6 0 000-12zM16 16l4 4',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  list: 'M4 6h16M4 12h16M4 18h16',
  moon: 'M20 14A8 8 0 0110 4a8 8 0 1010 10z',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5',
  halves: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 4v16M15 5v14M18 7v10',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  marker: 'M8 15l-2 5h7l1-2M8 15l8-11 5 4-7 10zM3 21h18',
  line: 'M5 19L19 5',
  frame: 'M4 6h16v12H4z',
  arrow: 'M5 19L19 5M10 5h9v9',
  ellipse: 'M12 5c5 0 8.500 3 8.500 7s-3.500 7-8.500 7-8.500-3-8.500-7S7 5 12 5z',
  triangle: 'M12 5l9 14H3z',
  shapes: 'M12 3l5 8H7zM4 14h7v7H4zM17.5 14a3.500 3.500 0 100 7 3.500 3.500 0 000-7z',
  lasso: 'M8 15.500C5 15 3 13 3 10.500 3 7 7 4.500 12 4.500s9 2.500 9 6-4 6-9 6M8 14a2 2 0 100 4 2 2 0 000-4zM8 18c0 1.500-1 2.500-2.500 2.500',
  quill: 'M12 3l5 8-3.500 7h-3L7 11zM12 3v8M12 11a1.500 1.500 0 100 3 1.500 1.500 0 000-3zM8 21h8',
  wand: 'M4 20L15 9M17 3v4M15 5h4M20 11v3M18.500 12.500h3M9 4v3M7.5 5.500h3',
  turn: 'M19 12a7 7 0 11-2.500-5.400M19 3v5h-5',
  share: 'M12 15V4M8 7l4-4 4 4M7 11H5v9h14v-9h-2',
  expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  menu: 'M4 7h16M4 12h16M4 17h16',
  more: 'M5.500 12h.01M12 12h.01M18.500 12h.01',
  select: 'M11 4H4v16h16v-7M8.500 11.500l3.500 3.500 8.500-9',
  filter: 'M4 6h16M7 12h10M10 18h4',
  close: 'M6 6l12 12M18 6L6 18',
  bookmark: 'M7 4h10v16l-5-4-5 4z',
  comment: 'M4 5h16v11H11l-4 4v-4H4z',
  edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  send: 'M7 17L17 7M9 7h8v8',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  user: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 20c1-4 4-6 8-6s7 2 8 6',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  link: 'M10 14a4 4 0 005.7 0l3-3A4 4 0 0013 5.300l-1 1M14 10a4 4 0 00-5.700 0l-3 3A4 4 0 0011 18.700l1-1',
  review: 'M4 12a8 8 0 0113.5-5.800L20 8.500M20 4v4.500h-4.500M20 12a8 8 0 01-13.5 5.800L4 15.500M4 20v-4.500h4.500',
  copy: 'M9 8h11v12H9zM15 8V4H4v12h5',
  cut: 'M7 3v14h14M3 7h14v14',
  chart: 'M5 20v-6M12 20V4M19 20v-10',
  aloud: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11',
  swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  translate: 'M4 6h9M8.5 4v2M11 6c-1 4-3.5 6.5-7 8M6 9c1 2.5 3.5 4.500 6 5M12 20l4-10 4 10M13.5 17h5',
  side: 'M4 5h16v14H4zM9 5v14',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  beside: 'M4 5h7v14H4zM13 5h7v14h-7z',
  pen: 'M4 20c3-1 4-4 7-4 3 0 3 4 6 4M12 12l6-8 2 1.5-6 8z',
  scroll: 'M5 3h14v7M5 3v18h6M8 7h8M8 11h4M14 13l3 3 3-3M14 18l3 3 3-3', // a page that goes down by itself
  widen: 'M4 5v14M20 5v14M8 12h8M10.500 9l-3 3 3 3M13.500 9l3 3-3 3',
  ruler: 'M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v2',
  play: 'M8 5l11 7-11 7z',
  headphones: 'M4 16v-3a8 8 0 0116 0v3M4 16a2 2 0 014 0v2a2 2 0 01-4 0zM16 16a2 2 0 014 0v2a2 2 0 01-4 0z',
  history: 'M4.6 9A8 8 0 114 12M4 4.5V9h4.5M12 8v4.5l3 1.5',
  chapterBack: 'M18 6l-9 6 9 6zM6 6v12',
  chapterNext: 'M6 6l9 6-9 6zM18 6v12',
  rewind: 'M7.5 4L4 7.5 7.5 11M4 7.5h9a6.5 6.5 0 11-6.5 6.5',
  forward: 'M16.5 4L20 7.5 16.5 11M20 7.5h-9a6.5 6.5 0 106.5 6.5',
  pause: 'M8 5v14M16 5v14',
  rubber: 'M9 19l-5-5L14 4l6 6-9 9zM9 9l6 6M9 19h11',
  info: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 11v5M12 8h.01',
};

export default function Icon({ name, size = 18, filled = false }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={name === 'more' ? 2.8 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
