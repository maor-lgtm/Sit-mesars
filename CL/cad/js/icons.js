// אייקונים וקטוריים בסגנון תוכנות CAD
const Y = '#fcd34d', YD = '#b45309', YL = '#fef3c7', G = '#cbd5e1', GD = '#475569', GL = '#f1f5f9', B = '#2563eb', R = '#ef4444', GR = '#16a34a', K = '#1e293b';
const box = (x, y, w, h, d, fill = Y, dark = YD, light = YL) => {
  // תיבה איזומטרית: x,y = פינה קדמית-תחתונה
  const a = [x, y], b = [x + w, y - w * 0.5], c = [x + w, y - w * 0.5 - h], dd = [x, y - h];
  const e = [x - d, y - d * 0.5], f = [x - d, y - d * 0.5 - h];
  const g = [x + w - d, y - w * 0.5 - d * 0.5 - h];
  const P = (...ps) => ps.map((p) => p.join(',')).join(' ');
  return `<polygon points="${P(a, b, c, dd)}" fill="${fill}" stroke="${dark}" stroke-width="1.25" stroke-linejoin="round"/>` +
    `<polygon points="${P(a, dd, f, e)}" fill="${dark}" fill-opacity=".45" stroke="${dark}" stroke-width="1.25" stroke-linejoin="round"/>` +
    `<polygon points="${P(dd, c, g, f)}" fill="${light}" stroke="${dark}" stroke-width="1.25" stroke-linejoin="round"/>`;
};
const arrowUp = (x, y, l, col = GR) => `<path d="M${x} ${y}v-${l}" stroke="${col}" stroke-width="2.2"/><path d="M${x - 3.5} ${y - l + 3}l3.5-5 3.5 5z" fill="${col}"/>`;
const svg = (inner) => `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;

export const ICONS = {
  extrude: svg(box(12, 29, 13, 9, 9) + `<polygon points="12,20 25,13.5 16,9 3,15.5" fill="none" stroke="${B}" stroke-width="1.4"/>` + arrowUp(14, 13, 11)),
  cut: svg(box(12, 29, 13, 12, 9, G, GD, GL) + `<polygon points="11,17.5 17,14.5 12.5,12.3 6.5,15.3" fill="#7a8494" stroke="${R}" stroke-width="1.3"/>` + `<path d="M12 4v8" stroke="${R}" stroke-width="2.2"/><path d="M8.5 9l3.5 5 3.5-5z" fill="${R}"/>`),
  revolve: svg(`<ellipse cx="16" cy="25" rx="11" ry="4.5" fill="${YD}" fill-opacity=".5" stroke="${YD}"/><rect x="5" y="9" width="22" height="16" fill="${Y}" stroke="none"/><path d="M5 9v16M27 9v16" stroke="${YD}"/><ellipse cx="16" cy="9" rx="11" ry="4.5" fill="${YL}" stroke="${YD}"/><path d="M16 2v28" stroke="${K}" stroke-dasharray="4 2 1 2" stroke-width="1"/><path d="M24 15a8 3 0 1 1-6 3" fill="none" stroke="${GR}" stroke-width="2"/><path d="M17 15.5l1 5 3.5-3z" fill="${GR}"/>`),
  revcut: svg(`<ellipse cx="16" cy="25" rx="11" ry="4.5" fill="${GD}" fill-opacity=".5" stroke="${GD}"/><rect x="5" y="9" width="22" height="16" fill="${G}"/><path d="M5 9v16M27 9v16" stroke="${GD}"/><ellipse cx="16" cy="9" rx="11" ry="4.5" fill="${GL}" stroke="${GD}"/><path d="M9 13h14v8H9z" fill="#7a8494" stroke="${R}"/><path d="M16 2v28" stroke="${K}" stroke-dasharray="4 2 1 2" stroke-width="1"/>`),
  fillet: svg(`<path d="M4 27V12h10a10 10 0 0 1 10 10v5z" fill="${Y}" stroke="${YD}"/><path d="M14 12a10 10 0 0 1 10 10" fill="none" stroke="${R}" stroke-width="2.4"/><path d="M14 12h-10M24 22v5" stroke="${YD}"/><path d="M14 22l5.5-5.5" stroke="${K}" stroke-width="1"/><circle cx="14" cy="22" r="1.4" fill="${K}"/>`),
  chamfer: svg(`<path d="M4 27V12h11l9 9v6z" fill="${Y}" stroke="${YD}"/><path d="M15 12l9 9" stroke="${R}" stroke-width="2.4"/>`),
  lpattern: svg(box(6, 29, 6, 6, 5) + box(15, 24.5, 6, 6, 5, G, GD, GL) + box(24, 20, 6, 6, 5, G, GD, GL) + `<path d="M3 11l23-11" stroke="${GR}" stroke-width="1.8"/><path d="M26 0l-5 .3 2 3.6z" fill="${GR}"/>`),
  cpattern: svg(`<circle cx="16" cy="16" r="10" fill="none" stroke="${K}" stroke-dasharray="3 2"/><circle cx="16" cy="6" r="3.6" fill="${Y}" stroke="${YD}"/><circle cx="26" cy="16" r="3.6" fill="${G}" stroke="${GD}"/><circle cx="16" cy="26" r="3.6" fill="${G}" stroke="${GD}"/><circle cx="6" cy="16" r="3.6" fill="${G}" stroke="${GD}"/><circle cx="16" cy="16" r="1.5" fill="${K}"/>`),
  mirror: svg(`<path d="M16 2v28" stroke="${B}" stroke-width="1.5" stroke-dasharray="4 2"/><path d="M4 24l9-3V9L4 12z" fill="${Y}" stroke="${YD}"/><path d="M28 24l-9-3V9l9 3z" fill="${G}" stroke="${GD}"/>`),
  plane: svg(`<polygon points="3,22 19,27 29,12 13,7" fill="#a9c8ec" fill-opacity=".8" stroke="${B}" stroke-width="1.3"/><path d="M16 17v-14" stroke="${GR}" stroke-width="1.8"/><path d="M13 6l3-4 3 4z" fill="${GR}"/>`),
  refGeom: svg(`<polygon points="3,22 19,27 29,12 13,7" fill="#a9c8ec" fill-opacity=".8" stroke="${B}" stroke-width="1.3"/><path d="M8 4l18 24" stroke="${K}" stroke-dasharray="4 2 1 2"/>`),
  sketch: svg(`<rect x="3" y="9" width="18" height="15" fill="none" stroke="${B}" stroke-width="1.8"/><circle cx="12" cy="16.5" r="4" fill="none" stroke="${B}" stroke-width="1.5"/><path d="M19 24l9-15 3 2-9 15-4 1z" fill="#f3d25d" stroke="${K}" stroke-width=".9"/><path d="M28 9l1.6-2.6 3 2-1.6 2.6z" fill="#e98" stroke="${K}" stroke-width=".9"/>`),
  exitSketch: svg(`<rect x="3" y="9" width="15" height="13" fill="none" stroke="${B}" stroke-width="1.8"/><path d="M14 25h14" stroke="${GR}" stroke-width="2.4"/><path d="M24 20l5 5-5 5" fill="none" stroke="${GR}" stroke-width="2.4"/>`),
  smartDim: svg(`<path d="M4 25h24" stroke="${K}" stroke-width="1.3"/><path d="M4 20v9M28 20v9" stroke="${K}"/><path d="M4 25l4-2.4v4.8zM28 25l-4-2.4v4.8z" fill="${K}"/><path d="M6 15l14-11 3 3-14 11-4 1z" fill="#f3d25d" stroke="${K}" stroke-width=".9"/><text x="13" y="21" font-size="7" font-family="Arial" fill="${B}" font-weight="bold">25</text>`),
  line: svg(`<path d="M5 26L27 6" stroke="${B}" stroke-width="2.2"/><rect x="3" y="24" width="4" height="4" fill="#fff" stroke="${K}"/><rect x="25" y="4" width="4" height="4" fill="#fff" stroke="${K}"/>`),
  centerline: svg(`<path d="M5 26L27 6" stroke="${B}" stroke-width="2" stroke-dasharray="6 2 1.5 2"/>`),
  rect: svg(`<rect x="5" y="8" width="22" height="16" fill="none" stroke="${B}" stroke-width="2.2"/><rect x="3" y="22" width="4" height="4" fill="#fff" stroke="${K}"/><rect x="25" y="6" width="4" height="4" fill="#fff" stroke="${K}"/>`),
  crect: svg(`<rect x="5" y="8" width="22" height="16" fill="none" stroke="${B}" stroke-width="2.2"/><path d="M5 8l22 16M27 8L5 24" stroke="${B}" stroke-dasharray="2 2" stroke-width="1"/><rect x="14" y="14" width="4" height="4" fill="#fff" stroke="${K}"/>`),
  circle: svg(`<circle cx="16" cy="16" r="11" fill="none" stroke="${B}" stroke-width="2.2"/><path d="M16 16l8-7.5" stroke="${K}" stroke-width="1"/><rect x="14" y="14" width="4" height="4" fill="#fff" stroke="${K}"/>`),
  carc: svg(`<path d="M27 16A11 11 0 0 0 8 8.5" fill="none" stroke="${B}" stroke-width="2.2"/><path d="M16 16h11M16 16L8 8.5" stroke="${K}" stroke-width=".9" stroke-dasharray="2 1.5"/><rect x="14" y="14" width="4" height="4" fill="#fff" stroke="${K}"/>`),
  arc3: svg(`<path d="M4 24Q16 0 28 24" fill="none" stroke="${B}" stroke-width="2.2"/><rect x="2" y="22" width="4" height="4" fill="#fff" stroke="${K}"/><rect x="26" y="22" width="4" height="4" fill="#fff" stroke="${K}"/><rect x="14" y="10" width="4" height="4" fill="#fff" stroke="${K}"/>`),
  tarc: svg(`<path d="M3 26h13" stroke="${B}" stroke-width="2.2"/><path d="M16 26a9 9 0 0 0 9-12" fill="none" stroke="${B}" stroke-width="2.2"/><rect x="14" y="24" width="4" height="4" fill="#fff" stroke="${K}"/>`),
  slot: svg(`<path d="M10 9h12a7 7 0 0 1 0 14H10a7 7 0 0 1 0-14z" fill="none" stroke="${B}" stroke-width="2.2"/><path d="M10 16h12" stroke="${K}" stroke-dasharray="2 2"/>`),
  polygon: svg(`<polygon points="16,4 26.4,10 26.4,22 16,28 5.6,22 5.6,10" fill="none" stroke="${B}" stroke-width="2.2"/><circle cx="16" cy="16" r="12" fill="none" stroke="${K}" stroke-dasharray="2 2" stroke-width=".8"/>`),
  point: svg(`<circle cx="16" cy="16" r="3.5" fill="${B}"/><path d="M16 6v5M16 21v5M6 16h5M21 16h5" stroke="${K}" stroke-width="1"/>`),
  skfillet: svg(`<path d="M5 5v12a10 10 0 0 0 10 10h12" fill="none" stroke="${B}" stroke-width="2.2"/><path d="M5 17v10h10" stroke="${K}" stroke-dasharray="2 2" fill="none"/>`),
  trim: svg(`<path d="M4 16h24M16 4v24" stroke="${B}" stroke-width="2.2"/><path d="M22 16h6" stroke="${R}" stroke-width="2.6"/><path d="M8 26l5-5M13 26l-5-5" stroke="${K}" stroke-width="1.4"/><circle cx="7" cy="27" r="2" fill="none" stroke="${K}"/><circle cx="14" cy="27" r="2" fill="none" stroke="${K}"/>`),
  construction: svg(`<path d="M5 26L27 6" stroke="${B}" stroke-width="2" stroke-dasharray="5 3"/><rect x="11" y="12" width="9" height="9" fill="#fff" stroke="${K}"/>`),
  addRel: svg(`<rect x="4" y="4" width="11" height="11" fill="#e6f5e6" stroke="${GR}"/><path d="M6 9.5h7" stroke="${K}" stroke-width="1.6"/><rect x="17" y="17" width="11" height="11" fill="#e6f5e6" stroke="${GR}"/><path d="M19.5 25l6-6M19.5 21l2-2" stroke="${K}" stroke-width="1.4"/><path d="M13 22h-4v-4" fill="none" stroke="${GR}" stroke-width="1.6"/>`),
  measure: svg(`<rect x="2" y="12" width="28" height="9" rx="1" fill="#f3d25d" stroke="${K}" stroke-width="1"/><path d="M6 12v4M10 12v3M14 12v4M18 12v3M22 12v4M26 12v3" stroke="${K}"/>`),
  mass: svg(`<path d="M7 27l3-14h12l3 14z" fill="${G}" stroke="${GD}"/><circle cx="16" cy="9" r="4" fill="none" stroke="${GD}" stroke-width="2"/><text x="11.5" y="24" font-size="8" font-family="Arial" font-weight="bold" fill="${K}">kg</text>`),
  section: svg(box(12, 29, 13, 12, 9, G, GD, GL) + `<polygon points="5.5,24 18.5,17.5 18.5,5.5 5.5,12" fill="#ff9a9a" fill-opacity=".75" stroke="${R}" stroke-width="1"/>`),
  new: svg(`<path d="M7 3h12l6 6v20H7z" fill="#fff" stroke="${GD}"/><path d="M19 3v6h6" fill="none" stroke="${GD}"/><path d="M22 18v10M17 23h10" stroke="${GR}" stroke-width="2.4"/>`),
  open: svg(`<path d="M3 9h9l2 2h13v15H3z" fill="#f6d36b" stroke="${YD}"/><path d="M3 26l4-11h24l-4 11z" fill="#fbe3a0" stroke="${YD}"/>`),
  save: svg(`<path d="M4 4h20l4 4v20H4z" fill="#3b6fc4" stroke="#1d3f7a"/><rect x="9" y="4" width="13" height="8" fill="#e8eef8"/><rect x="8" y="17" width="16" height="11" fill="#fff"/>`),
  undo: svg(`<path d="M9 12h11a7 7 0 0 1 0 14h-6" fill="none" stroke="${K}" stroke-width="2.2"/><path d="M3 12l7-6v12z" fill="${K}"/>`),
  redo: svg(`<path d="M23 12H12a7 7 0 0 0 0 14h6" fill="none" stroke="${K}" stroke-width="2.2"/><path d="M29 12l-7-6v12z" fill="${K}"/>`),
  rebuild: svg(`<rect x="10" y="2" width="12" height="28" rx="3" fill="${K}"/><circle cx="16" cy="8" r="3.2" fill="#e33"/><circle cx="16" cy="16" r="3.2" fill="#fc3"/><circle cx="16" cy="24" r="3.2" fill="#3c3"/>`),
  options: svg(`<circle cx="16" cy="16" r="5" fill="none" stroke="${K}" stroke-width="2.4"/><path d="M16 3v5M16 24v5M3 16h5M24 16h5M6.8 6.8l3.5 3.5M21.7 21.7l3.5 3.5M6.8 25.2l3.5-3.5M21.7 10.3l3.5-3.5" stroke="${K}" stroke-width="2.6"/>`),
  help: svg(`<circle cx="16" cy="16" r="13" fill="#3b6fc4"/><text x="11" y="23" font-size="19" font-family="Arial" font-weight="bold" fill="#fff">?</text>`),
  ok: svg(`<path d="M5 17l7 7L27 8" fill="none" stroke="#2c9c3a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`),
  cancel: svg(`<path d="M7 7l18 18M25 7L7 25" stroke="#d22" stroke-width="4.5" stroke-linecap="round"/>`),
  zoomFit: svg(`<circle cx="13" cy="13" r="8" fill="#eaf2ff" stroke="${K}" stroke-width="2"/><path d="M19 19l9 9" stroke="${K}" stroke-width="3"/><rect x="8.5" y="8.5" width="9" height="9" fill="none" stroke="${B}" stroke-width="1.6"/>`),
  prevView: svg(`<circle cx="13" cy="13" r="8" fill="#eaf2ff" stroke="${K}" stroke-width="2"/><path d="M19 19l9 9" stroke="${K}" stroke-width="3"/><path d="M15 9l-5 4 5 4" fill="none" stroke="${B}" stroke-width="2"/>`),
  viewOrient: svg(box(14, 27, 12, 12, 10, '#dfe8f6', '#43618e', '#fff') + `<polygon points="14,27 26,21 26,9 14,15" fill="#7ea6e0" stroke="#43618e"/>`),
  displayStyle: svg(box(14, 27, 12, 12, 10, Y, K, YL)),
  hideShow: svg(`<path d="M2 16s5-8 14-8 14 8 14 8-5 8-14 8S2 16 2 16z" fill="#fff" stroke="${K}" stroke-width="1.6"/><circle cx="16" cy="16" r="5" fill="#3b6fc4"/><circle cx="16" cy="16" r="2" fill="${K}"/>`),
  appearance: svg(`<circle cx="16" cy="16" r="12" fill="#e9eef5" stroke="${GD}"/><circle cx="11" cy="11" r="3" fill="#e33"/><circle cx="20" cy="10" r="3" fill="#3b6fc4"/><circle cx="23" cy="18" r="3" fill="#2a9d3a"/><circle cx="12" cy="20" r="3" fill="#fc3"/>`),
  tree: svg(`<path d="M6 5v20M6 10h6M6 17h6M6 24h6" stroke="${K}" stroke-width="1.4" fill="none"/><rect x="13" y="7" width="15" height="6" fill="#fbe3a0" stroke="${YD}"/><rect x="13" y="14" width="15" height="6" fill="#a9c8ec" stroke="${B}"/><rect x="13" y="21" width="15" height="6" fill="#fbe3a0" stroke="${YD}"/>`),
  pmTab: svg(`<rect x="4" y="3" width="24" height="26" fill="#fff" stroke="${GD}"/><path d="M8 9h16M8 15h16M8 21h10" stroke="${B}" stroke-width="2"/>`),
  part: svg(box(12, 28, 12, 10, 9, Y, YD, YL)),
  origin: svg(`<path d="M16 16V4M16 16l11 6M16 16L5 22" stroke="#2050c0" stroke-width="2"/><circle cx="16" cy="16" r="2.5" fill="#fff" stroke="${K}"/>`),
  stdPlane: svg(`<polygon points="3,22 19,27 29,12 13,7" fill="#a9c8ec" stroke="${B}" stroke-width="1.3"/>`),
  materialI: svg(`<rect x="4" y="10" width="24" height="14" fill="#c9d3df" stroke="${GD}"/><path d="M4 10l5-5h24l-5 5M28 24l5-5V5" fill="#e9eef5" stroke="${GD}"/><path d="M7 14l6 6M12 13l9 9" stroke="#fff" stroke-width="1.4"/>`),
  history: svg(`<circle cx="16" cy="16" r="12" fill="#fff" stroke="${K}" stroke-width="1.6"/><path d="M16 8v8l6 4" fill="none" stroke="${K}" stroke-width="2"/>`),
  annotations: svg(`<rect x="4" y="6" width="24" height="18" fill="#fffbe6" stroke="${YD}"/><text x="8" y="21" font-size="13" font-family="Arial" font-weight="bold" fill="${K}">A</text>`),
  bodiesI: svg(`<path d="M6 5v20M6 11h6M6 20h6" stroke="${K}" fill="none"/>` + box(17, 28, 9, 8, 6)),
  sensors: svg(`<circle cx="16" cy="16" r="11" fill="#fff" stroke="${K}"/><path d="M16 16l6-6" stroke="${R}" stroke-width="2"/><circle cx="16" cy="16" r="2" fill="${K}"/>`),
  error: svg(`<circle cx="16" cy="16" r="13" fill="#d22"/><path d="M10 10l12 12M22 10L10 22" stroke="#fff" stroke-width="3.5"/>`),
  warning: svg(`<path d="M16 3l14 25H2z" fill="#fc3" stroke="#a70"/><path d="M16 11v9" stroke="${K}" stroke-width="3"/><circle cx="16" cy="24" r="1.8" fill="${K}"/>`),
  chevron: svg(`<path d="M10 12l6 7 6-7" fill="none" stroke="${K}" stroke-width="2.4"/>`),
  reverse: svg(`<path d="M8 4v20" stroke="${K}" stroke-width="2"/><path d="M3 20l5 7 5-7z" fill="${K}"/><path d="M22 28V8" stroke="${GR}" stroke-width="2"/><path d="M17 12l5-7 5 7z" fill="${GR}"/>`),
  pin: svg(`<path d="M12 4h8l-1 10 4 4H9l4-4z" fill="#ddd" stroke="${K}"/><path d="M16 18v11" stroke="${K}" stroke-width="2"/>`),
  menu: svg(`<path d="M5 9h22M5 16h22M5 23h22" stroke="${K}" stroke-width="2.6"/>`),
  lang: svg(`<circle cx="16" cy="16" r="12" fill="#fff" stroke="${K}" stroke-width="1.6"/><path d="M4 16h24M16 4c-6 7-6 17 0 24M16 4c6 7 6 17 0 24" fill="none" stroke="${K}" stroke-width="1.3"/>`),
  files: svg(`<path d="M5 6h9l2 3h11v17H5z" fill="#f6d36b" stroke="${YD}"/>`),
  export: svg(`<path d="M7 3h12l6 6v20H7z" fill="#fff" stroke="${GD}"/><path d="M19 3v6h6" fill="none" stroke="${GD}"/><text x="9.5" y="22" font-size="7.5" font-family="Arial" font-weight="bold" fill="${R}">DXF</text><path d="M24 14v12M19 21l5 6 5-6" fill="none" stroke="${GR}" stroke-width="2.4"/>`),
  front: svg(`<rect x="7" y="7" width="18" height="18" fill="#7ea6e0" stroke="#43618e" stroke-width="1.5"/>`),
};

// אייקוני תפריט מבטים
const v = (fill) => svg(`<polygon points="16,4 28,10 16,16 4,10" fill="${fill[0]}" stroke="#43618e"/><polygon points="4,10 16,16 16,29 4,23" fill="${fill[1]}" stroke="#43618e"/><polygon points="16,16 28,10 28,23 16,29" fill="${fill[2]}" stroke="#43618e"/>`);
const T = '#7ea6e0', W = '#fff';
Object.assign(ICONS, {
  v_front: v([W, T, W]), v_back: v([W, W, W]), v_left: v([W, T, W]), v_right: v([W, W, T]), v_top: v([T, W, W]), v_bottom: v([W, W, W]),
  v_iso: v([T, T, T]), v_dimetric: v([T, T, W]), v_trimetric: v([T, W, T]), normalTo: svg(`<rect x="6" y="6" width="20" height="20" fill="#7ea6e0" stroke="#43618e"/><path d="M16 16v-14" stroke="${GR}" stroke-width="2"/><circle cx="16" cy="16" r="2.5" fill="${GR}"/>`),
  d_shadedEdges: svg(box(14, 27, 12, 12, 10, Y, K, YL)), d_shaded: svg(box(14, 27, 12, 12, 10, Y, Y, YL)), d_hlr: svg(box(14, 27, 12, 12, 10, W, K, W)),
  d_hlv: svg(box(14, 27, 12, 12, 10, W, K, W) + `<path d="M4 22l10 5M14 15v12" stroke="#888" stroke-dasharray="2 2"/>`), d_wire: svg(box(14, 27, 12, 12, 10, 'none', K, 'none')),
});

export function icon(name, cls = '') {
  return `<span class="ic ${cls}">${ICONS[name] || ICONS.part}</span>`;
}
