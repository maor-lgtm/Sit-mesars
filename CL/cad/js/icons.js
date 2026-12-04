// אייקונים מודרניים: מילוי בהדרגות צבע, צורות מעוגלות, הדגשות אור עדינות
const DEFS = `<defs>
<linearGradient id="gAm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset="1" stop-color="#f59e0b"/></linearGradient>
<linearGradient id="gAmT" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffbeb"/><stop offset="1" stop-color="#fcd34d"/></linearGradient>
<linearGradient id="gAmS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#b45309"/></linearGradient>
<linearGradient id="gSl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2e8f0"/><stop offset="1" stop-color="#94a3b8"/></linearGradient>
<linearGradient id="gSlT" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cbd5e1"/></linearGradient>
<linearGradient id="gSlS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#94a3b8"/><stop offset="1" stop-color="#475569"/></linearGradient>
<linearGradient id="gBl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#1d4ed8"/></linearGradient>
<linearGradient id="gBlL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbeafe"/><stop offset="1" stop-color="#93c5fd"/></linearGradient>
<linearGradient id="gGr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4ade80"/><stop offset="1" stop-color="#15803d"/></linearGradient>
<linearGradient id="gRd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fb7185"/><stop offset="1" stop-color="#dc2626"/></linearGradient>
<linearGradient id="gPl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bfdbfe" stop-opacity=".95"/><stop offset="1" stop-color="#60a5fa" stop-opacity=".75"/></linearGradient>
</defs>`;
const svg = (inner) => `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">${DEFS}${inner}</svg>`;
const P = (...ps) => ps.map((p) => p.join(',')).join(' ');
const BL = '#2563eb', INK = '#1e293b';

// תיבה איזומטרית עם הדגשות: x,y = פינה קדמית-תחתונה
function box(x, y, w, h, d, kind = 'am', o = {}) {
  const [front, top, side, edge] = kind === 'am' ? ['url(#gAm)', 'url(#gAmT)', 'url(#gAmS)', '#b45309'] : kind === 'sl' ? ['url(#gSl)', 'url(#gSlT)', 'url(#gSlS)', '#475569'] : ['none', 'none', 'none', INK];
  const a = [x, y], b = [x + w, y - w * 0.5], c = [x + w, y - w * 0.5 - h], dd = [x, y - h];
  const e = [x - d, y - d * 0.5], f = [x - d, y - d * 0.5 - h], g = [x + w - d, y - w * 0.5 - d * 0.5 - h];
  const sw = o.sw ?? 1.1;
  return `<polygon points="${P(a, b, c, dd)}" fill="${front}" stroke="${edge}" stroke-width="${sw}" stroke-linejoin="round"/>` +
    `<polygon points="${P(a, dd, f, e)}" fill="${side}" stroke="${edge}" stroke-width="${sw}" stroke-linejoin="round"/>` +
    `<polygon points="${P(dd, c, g, f)}" fill="${top}" stroke="${edge}" stroke-width="${sw}" stroke-linejoin="round"/>` +
    (kind !== 'wire' ? `<path d="M${dd[0] + 1.2} ${dd[1] - 0.2}L${c[0] - 1.5} ${c[1] + 0.4}" stroke="#fff" stroke-opacity=".75" stroke-width="1" stroke-linecap="round"/>` : '');
}
const arrow = (x1, y1, x2, y2, col = 'url(#gGr)', w = 2.6) => {
  const a = Math.atan2(y2 - y1, x2 - x1), s = 4.2;
  const p1 = [x2 - s * Math.cos(a - 0.55), y2 - s * Math.sin(a - 0.55)], p2 = [x2 - s * Math.cos(a + 0.55), y2 - s * Math.sin(a + 0.55)];
  const c = col.startsWith('url') ? (col.includes('Rd') ? '#dc2626' : col.includes('Bl') ? BL : '#16a34a') : col;
  return `<path d="M${x1} ${y1}L${(x2 - 2.2 * Math.cos(a)).toFixed(2)} ${(y2 - 2.2 * Math.sin(a)).toFixed(2)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/><path d="M${x2} ${y2}L${p1[0].toFixed(2)} ${p1[1].toFixed(2)}L${p2[0].toFixed(2)} ${p2[1].toFixed(2)}Z" fill="${c}" stroke="${c}" stroke-width="1.2" stroke-linejoin="round"/>`;
};
const dot = (x, y, r = 2.3) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${BL}" stroke-width="1.6"/>`;
const stroke = (d, w = 2.6, col = 'url(#gBl)', extra = '') => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const pencil = (x, y) => `<g transform="translate(${x} ${y}) rotate(40)"><rect x="-2.6" y="-11" width="5.2" height="13" rx="1.4" fill="url(#gAm)" stroke="#b45309" stroke-width=".9"/><rect x="-2.6" y="-13.5" width="5.2" height="3" rx="1.2" fill="#fb7185" stroke="#be123c" stroke-width=".8"/><path d="M-2.6 2L0 6.5L2.6 2Z" fill="#fde68a" stroke="#b45309" stroke-width=".9" stroke-linejoin="round"/><path d="M-0.9 5L0 6.5L0.9 5Z" fill="${INK}"/></g>`;
const circleBadge = (fill, inner) => `<circle cx="16" cy="16" r="13" fill="${fill}"/><circle cx="16" cy="16" r="13" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.2"/>${inner}`;
const cyl = (cx, top, bot, rx, ry, kind = 'am') => {
  const [body, cap, edge] = kind === 'am' ? ['url(#gAm)', 'url(#gAmT)', '#b45309'] : ['url(#gSl)', 'url(#gSlT)', '#475569'];
  return `<path d="M${cx - rx} ${top}V${bot}A${rx} ${ry} 0 0 0 ${cx + rx} ${bot}V${top}" fill="${body}" stroke="${edge}" stroke-width="1.1"/><ellipse cx="${cx}" cy="${top}" rx="${rx}" ry="${ry}" fill="${cap}" stroke="${edge}" stroke-width="1.1"/>`;
};

export const ICONS = {
  // ---------- פיצ'רים ----------
  extrude: svg(`<path d="M5 25l11 5 11-5-11-5z" fill="url(#gBlL)" stroke="${BL}" stroke-width="1.2" stroke-dasharray="2.2 1.8" stroke-linejoin="round"/>` + box(16, 26, 10, 9, 10) + arrow(16, 13, 16, 2.5)),
  cut: svg(box(16, 29, 11, 12, 11, 'sl') + `<path d="M10.3 14.3l5.7 2.9 5.7-2.9-5.7-2.9z" fill="#475569" stroke="#334155" stroke-width="1" stroke-linejoin="round"/><path d="M10.3 14.3v4l5.7 2.9v-4z" fill="#334155"/>` + arrow(16, 2, 16, 12.5, 'url(#gRd)')),
  revolve: svg(cyl(16, 10, 24, 11, 4.2) + `<path d="M16 2.5v27" stroke="${INK}" stroke-width="1.2" stroke-dasharray="4 2 1 2" stroke-linecap="round"/><path d="M24.5 16.5a9 3.4 0 1 1-8 3.3" fill="none" stroke="#16a34a" stroke-width="2.3" stroke-linecap="round"/><path d="M16.5 19.8l3.8-2.6.6 4.4z" fill="#16a34a" stroke="#16a34a" stroke-linejoin="round"/>`),
  revcut: svg(cyl(16, 10, 24, 11, 4.2, 'sl') + `<rect x="10" y="13" width="12" height="7" rx="1.5" fill="#475569"/><path d="M16 2.5v27" stroke="${INK}" stroke-width="1.2" stroke-dasharray="4 2 1 2" stroke-linecap="round"/><path d="M10 13h12" stroke="#ef4444" stroke-width="1.6" stroke-linecap="round"/>`),
  fillet: svg(`<path d="M4 28V12.5h9.5A12.5 12.5 0 0 1 26 25v3z" fill="url(#gAm)" stroke="#b45309" stroke-width="1.2" stroke-linejoin="round"/><path d="M13.5 12.5A12.5 12.5 0 0 1 26 25" fill="none" stroke="url(#gRd)" stroke-width="3" stroke-linecap="round"/><path d="M13.5 25l6.2-6.2" stroke="${INK}" stroke-width="1.2" stroke-linecap="round" stroke-dasharray="2 1.6"/><circle cx="13.5" cy="25" r="1.6" fill="${INK}"/>`),
  chamfer: svg(`<path d="M4 28V12.5h10l12 12V28z" fill="url(#gAm)" stroke="#b45309" stroke-width="1.2" stroke-linejoin="round"/><path d="M14 12.5l12 12" stroke="url(#gRd)" stroke-width="3" stroke-linecap="round"/><path d="M6 14.5h6" stroke="#fff" stroke-opacity=".7" stroke-linecap="round"/>`),
  lpattern: svg(box(8, 29, 6, 6, 5) + box(16.5, 24.7, 6, 6, 5, 'sl') + box(25, 20.4, 6, 6, 5, 'sl') + arrow(3.5, 10.5, 27, 0.8, 'url(#gGr)', 2.2)),
  cpattern: svg(`<circle cx="16" cy="16" r="10" fill="none" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="2.5 2.2"/><circle cx="16" cy="5.8" r="4" fill="url(#gAm)" stroke="#b45309" stroke-width="1.1"/><circle cx="26.2" cy="16" r="4" fill="url(#gSl)" stroke="#475569" stroke-width="1.1"/><circle cx="16" cy="26.2" r="4" fill="url(#gSl)" stroke="#475569" stroke-width="1.1"/><circle cx="5.8" cy="16" r="4" fill="url(#gSl)" stroke="#475569" stroke-width="1.1"/><circle cx="16" cy="16" r="2.2" fill="${INK}"/>`),
  mirror: svg(`<path d="M16 2.5v27" stroke="${BL}" stroke-width="1.8" stroke-dasharray="3.5 2.2" stroke-linecap="round"/><path d="M3.5 24.5l9.5-3.2V8.5L3.5 11.7z" fill="url(#gAm)" stroke="#b45309" stroke-width="1.2" stroke-linejoin="round"/><path d="M28.5 24.5L19 21.3V8.5l9.5 3.2z" fill="url(#gSl)" stroke="#475569" stroke-width="1.2" stroke-linejoin="round"/><path d="M11 12.5c2-1.5 8-1.5 10 0" fill="none" stroke="#16a34a" stroke-width="1.6" stroke-linecap="round"/>`),
  plane: svg(`<path d="M3 22.5l15.5 5.5L29 13 13.5 7.5z" fill="url(#gPl)" stroke="${BL}" stroke-width="1.4" stroke-linejoin="round"/><path d="M16 18V4" stroke="#16a34a" stroke-width="2.3" stroke-linecap="round"/><path d="M12.6 7.6L16 2.6l3.4 5z" fill="#16a34a" stroke="#16a34a" stroke-linejoin="round"/>`),
  refGeom: svg(`<path d="M3 22.5l15.5 5.5L29 13 13.5 7.5z" fill="url(#gPl)" stroke="${BL}" stroke-width="1.4" stroke-linejoin="round"/><path d="M7 3.5l18 25" stroke="${INK}" stroke-width="1.4" stroke-dasharray="4 2 1 2" stroke-linecap="round"/>`),
  // ---------- סקיצה ----------
  sketch: svg(`<rect x="3" y="8" width="18" height="16" rx="3" fill="url(#gBlL)" stroke="${BL}" stroke-width="2"/><circle cx="12" cy="16" r="3.6" fill="#fff" stroke="${BL}" stroke-width="1.8"/>` + pencil(24, 18)),
  exitSketch: svg(`<rect x="3" y="7" width="16" height="14" rx="3" fill="url(#gBlL)" stroke="${BL}" stroke-width="2"/><circle cx="21" cy="22" r="8" fill="url(#gGr)"/><path d="M17 22h7M21.5 18.8l3.2 3.2-3.2 3.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`),
  smartDim: svg(`<path d="M4 26h24" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/><path d="M4 21.5v9M28 21.5v9" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/><path d="M4 26l4.2-2.6v5.2zM28 26l-4.2-2.6v5.2z" fill="${INK}" stroke="${INK}" stroke-linejoin="round" stroke-width=".8"/><rect x="9.5" y="15" width="13" height="7.5" rx="3.75" fill="url(#gBl)"/><text x="16" y="21" font-size="6.4" font-family="-apple-system,Arial" font-weight="700" fill="#fff" text-anchor="middle">25</text>` + pencil(22, 9)),
  line: svg(stroke('M6 26L26 6') + dot(6, 26) + dot(26, 6)),
  centerline: svg(stroke('M6 26L26 6', 2.4, 'url(#gBl)', 'stroke-dasharray="6 3 1.5 3"')),
  rect: svg(`<rect x="5" y="8" width="22" height="16" rx="1.5" fill="url(#gBlL)" fill-opacity=".55" stroke="url(#gBl)" stroke-width="2.6"/>` + dot(5, 24) + dot(27, 8)),
  crect: svg(`<rect x="5" y="8" width="22" height="16" rx="1.5" fill="url(#gBlL)" fill-opacity=".55" stroke="url(#gBl)" stroke-width="2.6"/><path d="M5 8l22 16M27 8L5 24" stroke="${BL}" stroke-width="1.1" stroke-dasharray="2 2" stroke-linecap="round"/>` + dot(16, 16)),
  circle: svg(`<circle cx="16" cy="16" r="11" fill="url(#gBlL)" fill-opacity=".55" stroke="url(#gBl)" stroke-width="2.6"/><path d="M16 16l7.8-7.8" stroke="${INK}" stroke-width="1.2" stroke-linecap="round" stroke-dasharray="2 1.6"/>` + dot(16, 16)),
  carc: svg(stroke('M27 16A11 11 0 0 0 8.2 8.2') + `<path d="M16 16h11M16 16L8.2 8.2" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="2 1.6" stroke-linecap="round"/>` + dot(16, 16) + dot(27, 16, 2) + dot(8.2, 8.2, 2)),
  arc3: svg(stroke('M4 24Q16 1 28 24') + dot(4, 24) + dot(28, 24) + dot(16, 12.5)),
  tarc: svg(stroke('M3 26h12') + stroke('M15 26a10 10 0 0 0 10-11') + dot(15, 26) + dot(25, 15, 2)),
  slot: svg(`<path d="M10 9h12a7 7 0 0 1 0 14H10a7 7 0 0 1 0-14z" fill="url(#gBlL)" fill-opacity=".55" stroke="url(#gBl)" stroke-width="2.6"/><path d="M10 16h12" stroke="${BL}" stroke-width="1.2" stroke-dasharray="2 2" stroke-linecap="round"/>` + dot(10, 16, 1.9) + dot(22, 16, 1.9)),
  polygon: svg(`<circle cx="16" cy="16" r="12" fill="none" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 2"/><polygon points="16,4 26.4,10 26.4,22 16,28 5.6,22 5.6,10" fill="url(#gBlL)" fill-opacity=".55" stroke="url(#gBl)" stroke-width="2.4" stroke-linejoin="round"/>`),
  point: svg(`<circle cx="16" cy="16" r="9" fill="url(#gBlL)" fill-opacity=".5"/><circle cx="16" cy="16" r="4" fill="url(#gBl)" stroke="#fff" stroke-width="1.4"/>`),
  skfillet: svg(stroke('M6 4v12a12 12 0 0 0 12 12h10') + `<path d="M6 16v12h12" fill="none" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="2 2" stroke-linecap="round"/>` + dot(6, 16, 2) + dot(18, 28, 2)),
  trim: svg(stroke('M4 16h17') + stroke('M16 4v24') + `<path d="M22 16h6" stroke="#ef4444" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="1.5 2.5"/><g transform="translate(23.5 23.5) rotate(-20)"><circle cx="-3" cy="3" r="2.4" fill="none" stroke="${INK}" stroke-width="1.4"/><circle cx="3" cy="3" r="2.4" fill="none" stroke="${INK}" stroke-width="1.4"/><path d="M-1.6 1.2L4 -6M1.6 1.2L-4 -6" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/></g>`),
  lskpattern: svg(stroke('M4 26h8v-8H4z', 2.2) + stroke('M14 26h8v-8h-8z', 2, 'url(#gBl)', 'stroke-dasharray="3 2" opacity=".75"') + stroke('M24 26h6v-8h-6', 1.8, 'url(#gBl)', 'stroke-dasharray="3 2" opacity=".5"') + arrow(4, 12, 28, 12, 'url(#gGr)', 2.2)),
  cskpattern: svg(`<circle cx="16" cy="16" r="11" fill="none" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="2 2"/>` + `<circle cx="16" cy="5" r="3.6" fill="url(#gBlL)" stroke="url(#gBl)" stroke-width="2"/><circle cx="27" cy="16" r="3.4" fill="none" stroke="url(#gBl)" stroke-width="1.8" stroke-dasharray="2.5 1.5"/><circle cx="16" cy="27" r="3.4" fill="none" stroke="url(#gBl)" stroke-width="1.8" stroke-dasharray="2.5 1.5"/><circle cx="5" cy="16" r="3.4" fill="none" stroke="url(#gBl)" stroke-width="1.8" stroke-dasharray="2.5 1.5"/>` + dot(16, 16, 2)),
  construction: svg(stroke('M5 27L27 5', 2.4, 'url(#gBl)', 'stroke-dasharray="5 3"') + `<rect x="10.5" y="11.5" width="11" height="9" rx="2.5" fill="#fff" stroke="${INK}" stroke-width="1.4"/><path d="M13 16h6" stroke="${INK}" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="1.6 1.4"/>`),
  addRel: svg(`<rect x="3" y="3" width="13" height="13" rx="4" fill="#dcfce7" stroke="#16a34a" stroke-width="1.4"/><path d="M6.5 9.5h6" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/><rect x="16" y="16" width="13" height="13" rx="4" fill="#dcfce7" stroke="#16a34a" stroke-width="1.4"/><path d="M19.5 25.5l6-6M19.5 21.5l2-2" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/><path d="M12 25H8v-4" fill="none" stroke="#16a34a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`),
  // ---------- הערכה ----------
  measure: svg(`<g transform="rotate(-30 16 16)"><rect x="1.5" y="11" width="29" height="10" rx="2.5" fill="url(#gAm)" stroke="#b45309" stroke-width="1.1"/><path d="M6 11v4M10 11v3M14 11v4M18 11v3M22 11v4M26 11v3" stroke="#78350f" stroke-width="1.2" stroke-linecap="round"/></g>`),
  mass: svg(`<path d="M6.5 28l3.2-14.5h12.6L25.5 28z" fill="url(#gSl)" stroke="#475569" stroke-width="1.2" stroke-linejoin="round"/><circle cx="16" cy="9" r="4" fill="none" stroke="#475569" stroke-width="2.2"/><text x="16" y="24.5" font-size="7.5" font-family="-apple-system,Arial" font-weight="800" fill="${INK}" text-anchor="middle">kg</text>`),
  section: svg(box(16, 29, 11, 12, 11, 'sl') + `<path d="M8 25.5l13-6.5V6.5L8 13z" fill="url(#gRd)" fill-opacity=".7" stroke="#dc2626" stroke-width="1.2" stroke-linejoin="round"/>`),
  // ---------- סרגל עליון ----------
  new: svg(`<path d="M8 3h11l6 6v18a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="url(#gSlT)" stroke="#64748b" stroke-width="1.3"/><path d="M19 3v6h6" fill="none" stroke="#64748b" stroke-width="1.3" stroke-linejoin="round"/><circle cx="23" cy="23" r="6.5" fill="url(#gGr)"/><path d="M23 20v6M20 23h6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`),
  open: svg(`<path d="M3 9a2 2 0 0 1 2-2h7l2.5 2.5H27a2 2 0 0 1 2 2V25a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="url(#gAmS)"/><path d="M3.5 27l3.8-11a2 2 0 0 1 1.9-1.4H30l-3.8 11a2 2 0 0 1-1.9 1.4z" fill="url(#gAm)" stroke="#b45309" stroke-width="1" stroke-linejoin="round"/>`),
  save: svg(`<rect x="4" y="4" width="24" height="24" rx="4" fill="url(#gBl)"/><rect x="9" y="4" width="13" height="8" rx="1.5" fill="#dbeafe"/><rect x="8" y="17" width="16" height="11" rx="2" fill="#fff"/><path d="M11 21h10M11 24h7" stroke="#93c5fd" stroke-width="1.4" stroke-linecap="round"/>`),
  undo: svg(stroke('M10 12h10a7 7 0 0 1 0 14h-6', 2.6, INK) + `<path d="M4.5 12l6.5-6v12z" fill="${INK}" stroke="${INK}" stroke-linejoin="round"/>`),
  redo: svg(stroke('M22 12H12a7 7 0 0 0 0 14h6', 2.6, INK) + `<path d="M27.5 12L21 6v12z" fill="${INK}" stroke="${INK}" stroke-linejoin="round"/>`),
  rebuild: svg(`<rect x="10" y="2" width="12" height="28" rx="6" fill="${INK}"/><circle cx="16" cy="8.5" r="3.2" fill="#f87171"/><circle cx="16" cy="16" r="3.2" fill="#fbbf24"/><circle cx="16" cy="23.5" r="3.2" fill="#4ade80"/>`),
  options: svg(`<path d="M16 3l2.2 3.3 3.9-.9.9 3.9 3.3 2.2-2 3.5 2 3.5-3.3 2.2-.9 3.9-3.9-.9L16 29l-2.2-3.3-3.9.9-.9-3.9-3.3-2.2 2-3.5-2-3.5 3.3-2.2.9-3.9 3.9.9z" fill="url(#gSl)" stroke="#475569" stroke-width="1.3" stroke-linejoin="round"/><circle cx="16" cy="16" r="4.2" fill="#fff" stroke="#475569" stroke-width="1.6"/>`),
  help: svg(circleBadge('url(#gBl)', `<text x="16" y="22.5" font-size="17" font-family="-apple-system,Arial" font-weight="800" fill="#fff" text-anchor="middle">?</text>`)),
  ok: svg(`<path d="M6 16.5l6.5 6.5L26 9" fill="none" stroke="#16a34a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`),
  cancel: svg(`<path d="M8 8l16 16M24 8L8 24" stroke="#ef4444" stroke-width="4" stroke-linecap="round"/>`),
  // ---------- תצוגה ----------
  zoomFit: svg(`<circle cx="13.5" cy="13.5" r="9" fill="url(#gBlL)" stroke="${INK}" stroke-width="2.2"/><path d="M20.5 20.5l7.5 7.5" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/><rect x="9" y="9" width="9" height="9" rx="1.6" fill="none" stroke="${BL}" stroke-width="1.8"/>`),
  prevView: svg(`<circle cx="13.5" cy="13.5" r="9" fill="url(#gBlL)" stroke="${INK}" stroke-width="2.2"/><path d="M20.5 20.5l7.5 7.5" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/><path d="M15.5 9.5l-4.5 4 4.5 4" fill="none" stroke="${BL}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`),
  viewOrient: svg(`<polygon points="16,3.5 28,9.7 16,16 4,9.7" fill="url(#gBlL)" stroke="#1e40af" stroke-width="1.2" stroke-linejoin="round"/><polygon points="4,9.7 16,16 16,29 4,22.5" fill="url(#gBl)" stroke="#1e40af" stroke-width="1.2" stroke-linejoin="round"/><polygon points="16,16 28,9.7 28,22.5 16,29" fill="#bfdbfe" stroke="#1e40af" stroke-width="1.2" stroke-linejoin="round"/>`),
  displayStyle: svg(box(16, 28, 12, 12, 12)),
  hideShow: svg(`<path d="M2.5 16S7.5 7.5 16 7.5 29.5 16 29.5 16 24.5 24.5 16 24.5 2.5 16 2.5 16z" fill="#fff" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><circle cx="16" cy="16" r="5.5" fill="url(#gBl)"/><circle cx="16" cy="16" r="2.2" fill="${INK}"/><circle cx="17.6" cy="14.4" r="1.1" fill="#fff"/>`),
  appearance: svg(`<path d="M16 3C8.8 3 3 8.6 3 15.5 3 22 8 26 13.5 26c2.2 0 2.6-1.5 2-2.8-.8-1.8.3-3.7 2.4-3.7H22c4 0 7-3 7-6.6C29 7.6 23.2 3 16 3z" fill="url(#gSlT)" stroke="#64748b" stroke-width="1.3"/><circle cx="9.5" cy="14" r="2.6" fill="#ef4444"/><circle cx="13" cy="8.5" r="2.6" fill="#f59e0b"/><circle cx="19.5" cy="8" r="2.6" fill="#22c55e"/><circle cx="24" cy="13" r="2.6" fill="${BL}"/>`),
  normalTo: svg(`<rect x="5" y="5" width="22" height="22" rx="5" fill="url(#gBlL)" stroke="${BL}" stroke-width="1.8"/><circle cx="16" cy="16" r="6.5" fill="none" stroke="#16a34a" stroke-width="1.6" stroke-dasharray="2 1.8"/><circle cx="16" cy="16" r="3" fill="url(#gGr)"/>`),
  // ---------- עץ ופאנלים ----------
  tree: svg(`<path d="M7 5v20M7 10h5M7 17.5h5M7 25h5" stroke="#94a3b8" stroke-width="1.8" stroke-linecap="round" fill="none"/><rect x="13" y="6.5" width="15" height="7" rx="2.2" fill="url(#gAm)"/><rect x="13" y="14" width="15" height="7" rx="2.2" fill="url(#gBl)"/><rect x="13" y="21.5" width="15" height="7" rx="2.2" fill="url(#gSl)"/>`),
  pmTab: svg(`<rect x="5" y="3" width="22" height="26" rx="4" fill="#fff" stroke="#64748b" stroke-width="1.4"/><path d="M10 10h12M10 16h12M10 22h7" stroke="url(#gBl)" stroke-width="2.4" stroke-linecap="round"/>`),
  part: svg(box(16, 28, 12, 10, 12)),
  select: svg(`<path d="M8 4l16 11-7 1.6 4.2 8.2-3.4 1.7-4.2-8.2L8 23z" fill="url(#gBlL)" stroke="${BL}" stroke-width="1.8" stroke-linejoin="round"/>`),
  move: svg(box(16, 24, 8, 7, 8) + arrow(16, 13, 16, 2.5) + arrow(19, 22, 29.5, 22) + arrow(13, 22, 2.5, 22)),
  shell: svg(box(16, 29, 12, 12, 12) + `<path d="M8.5 13.3L16 9.5l7.5 3.8L16 17z" fill="#fff" stroke="#b45309" stroke-width="1"/><path d="M8.5 13.3v6.5l7.5 3.8V17z" fill="#fde68a" fill-opacity=".5"/>`),
  combine: svg(`<circle cx="12" cy="14" r="8" fill="url(#gAm)" stroke="#b45309" stroke-width="1.3"/><circle cx="20" cy="18" r="8" fill="url(#gSl)" fill-opacity=".85" stroke="#475569" stroke-width="1.3"/><path d="M16 11.6a8 8 0 0 1 0 8.8a8 8 0 0 1 0-8.8z" fill="#16a34a" fill-opacity=".7"/>`),
  loft: svg(`<path d="M6 25l10 4 10-4-10-4z" fill="url(#gAm)" stroke="#b45309" stroke-width="1.2" stroke-linejoin="round"/><ellipse cx="16" cy="7" rx="5" ry="2.2" fill="url(#gBlL)" stroke="${BL}" stroke-width="1.3"/><path d="M6 25L11 7M26 25L21 7M16 29v-19.8" stroke="${INK}" stroke-width="1" stroke-dasharray="2 1.6"/>`),
  sweep: svg(`<path d="M5 27C5 14 14 6 27 6" fill="none" stroke="${BL}" stroke-width="1.6" stroke-dasharray="3 2"/><path d="M5 27C5 14 14 6 27 6" fill="none" stroke="url(#gAm)" stroke-width="6" stroke-linecap="round" opacity=".85"/><circle cx="5" cy="27" r="3.4" fill="url(#gSl)" stroke="#475569" stroke-width="1.1"/>`),
  origin: svg(`<path d="M16 16V4M16 16l11 6M16 16L5 22" stroke="${BL}" stroke-width="2.2" stroke-linecap="round"/><circle cx="16" cy="16" r="3" fill="#fff" stroke="${INK}" stroke-width="1.4"/>`),
  stdPlane: svg(`<path d="M3 21.5l15.5 5.5L29 13 13.5 7.5z" fill="url(#gPl)" stroke="${BL}" stroke-width="1.5" stroke-linejoin="round"/>`),
  materialI: svg(`<path d="M4 12l5-5h19l-5 5z" fill="url(#gSlT)" stroke="#64748b" stroke-width="1.2" stroke-linejoin="round"/><path d="M23 12l5-5v14l-5 5z" fill="url(#gSlS)" stroke="#64748b" stroke-width="1.2" stroke-linejoin="round"/><rect x="4" y="12" width="19" height="14" fill="url(#gSl)" stroke="#64748b" stroke-width="1.2"/><path d="M7 15.5l6 6M11 14.5l8 8" stroke="#fff" stroke-opacity=".8" stroke-width="1.4" stroke-linecap="round"/>`),
  history: svg(`<circle cx="16" cy="16" r="12" fill="url(#gSlT)" stroke="#64748b" stroke-width="1.6"/><path d="M16 8.5V16l5 3" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`),
  annotations: svg(`<rect x="4" y="5" width="24" height="20" rx="4" fill="#fffbeb" stroke="#d97706" stroke-width="1.3"/><text x="16" y="20.5" font-size="13" font-family="-apple-system,Arial" font-weight="800" fill="${INK}" text-anchor="middle">A</text>`),
  bodiesI: svg(`<path d="M5 5v18M5 11h5M5 20h5" stroke="#94a3b8" stroke-width="1.6" stroke-linecap="round" fill="none"/>` + box(19, 28, 9, 8, 8)),
  sensors: svg(`<circle cx="16" cy="16" r="11.5" fill="url(#gSlT)" stroke="#64748b" stroke-width="1.4"/><path d="M16 16l6-6" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round"/><circle cx="16" cy="16" r="2.2" fill="${INK}"/>`),
  error: svg(circleBadge('url(#gRd)', `<path d="M11 11l10 10M21 11L11 21" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`)),
  warning: svg(`<path d="M16 3.5L29.5 27h-27z" fill="url(#gAm)" stroke="#b45309" stroke-width="1.3" stroke-linejoin="round"/><path d="M16 12v7" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="23" r="1.8" fill="${INK}"/>`),
  chevron: svg(`<path d="M10 12l6 7 6-7" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`),
  reverse: svg(arrow(10, 26, 10, 4, INK, 2.4) + arrow(22, 6, 22, 28, '#16a34a', 2.4)),
  pin: svg(`<path d="M12 3.5h8l-1.2 10 4.2 4.5H9l4.2-4.5z" fill="url(#gSlT)" stroke="#475569" stroke-width="1.3" stroke-linejoin="round"/><path d="M16 18v10.5" stroke="#475569" stroke-width="2.2" stroke-linecap="round"/>`),
  menu: svg(`<path d="M6 9h20M6 16h20M6 23h20" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`),
  lang: svg(`<circle cx="16" cy="16" r="12" fill="url(#gBlL)" stroke="${INK}" stroke-width="1.6"/><path d="M4 16h24M16 4c-6 7-6 17 0 24M16 4c6 7 6 17 0 24" fill="none" stroke="${INK}" stroke-width="1.3"/>`),
  files: svg(`<path d="M3 8a2 2 0 0 1 2-2h7l2.5 2.5H27a2 2 0 0 1 2 2V25a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="url(#gAm)" stroke="#b45309" stroke-width="1.1"/>`),
  export: svg(`<path d="M7 3h11l6 6v18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="url(#gSlT)" stroke="#64748b" stroke-width="1.3"/><path d="M18 3v6h6" fill="none" stroke="#64748b" stroke-width="1.3" stroke-linejoin="round"/><rect x="2" y="14" width="15" height="8" rx="2.5" fill="url(#gRd)"/><text x="9.5" y="20.2" font-size="5.6" font-family="-apple-system,Arial" font-weight="800" fill="#fff" text-anchor="middle">DXF</text><circle cx="24" cy="24" r="6.5" fill="url(#gGr)"/><path d="M24 20.5v6.5M21 24.3l3 3 3-3" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`),
  front: svg(`<rect x="6" y="6" width="20" height="20" rx="4" fill="url(#gBl)"/>`),
};

// אייקוני מבטים וסגנונות תצוגה
const cube = (t, l, r) => svg(`<polygon points="16,3.5 28,9.7 16,16 4,9.7" fill="${t}" stroke="#1e40af" stroke-width="1.2" stroke-linejoin="round"/><polygon points="4,9.7 16,16 16,29 4,22.5" fill="${l}" stroke="#1e40af" stroke-width="1.2" stroke-linejoin="round"/><polygon points="16,16 28,9.7 28,22.5 16,29" fill="${r}" stroke="#1e40af" stroke-width="1.2" stroke-linejoin="round"/>`);
const A = 'url(#gBl)', W = '#f1f5f9';
Object.assign(ICONS, {
  v_front: cube(W, A, W), v_back: cube(W, W, W), v_left: cube(W, A, W), v_right: cube(W, W, A), v_top: cube(A, W, W), v_bottom: cube(W, W, W),
  v_iso: cube('url(#gBlL)', A, '#93c5fd'), v_dimetric: cube('url(#gBlL)', A, W), v_trimetric: cube('url(#gBlL)', W, A),
  d_shadedEdges: svg(box(16, 28, 12, 12, 12)), d_shaded: svg(box(16, 28, 12, 12, 12, 'am', { sw: 0 })),
  d_hlr: svg(box(16, 28, 12, 12, 12, 'wire').replace(/fill="none"/g, 'fill="#fff"')),
  d_hlv: svg(box(16, 28, 12, 12, 12, 'wire').replace(/fill="none"/g, 'fill="#fff"') + `<path d="M4 22l12 6M16 16v12" stroke="#94a3b8" stroke-width="1.1" stroke-dasharray="2 2"/>`),
  d_wire: svg(box(16, 28, 12, 12, 12, 'wire')),
});

// הגדרות ההדרגות פעם אחת בראש המסמך (כדי שיעבדו גם כשאייקון ראשון מוסתר)
// ---------- פלטת "עתידנית": ניאון ציאן/סגול/מג'נטה ----------
const NEON = {
  '#fde68a': '#fed7aa', '#f59e0b': '#f97316', '#fffbeb': '#fff7ed', '#fcd34d': '#fdba74', '#b45309': '#c2410c', '#78350f': '#7c2d12', '#d97706': '#ea580c', '#fbbf24': '#fb923c', '#fef3c7': '#ffedd5',
  '#e2e8f0': '#e7e5e4', '#94a3b8': '#a8a29e', '#475569': '#44403c', '#cbd5e1': '#d6d3d1', '#334155': '#292524', '#64748b': '#57534e',
  '#60a5fa': '#818cf8', '#1d4ed8': '#4338ca', '#2563eb': '#4f46e5', '#dbeafe': '#e0e7ff', '#93c5fd': '#a5b4fc', '#bfdbfe': '#c7d2fe', '#1e40af': '#3730a3',
  '#4ade80': '#34d399', '#15803d': '#047857', '#16a34a': '#059669', '#22c55e': '#10b981',
  '#fb7185': '#fb7185', '#dc2626': '#e11d48', '#ef4444': '#f43f5e', '#f87171': '#fb7185',
};
const neon = (str) => str.replace(/#[0-9a-fA-F]{6}\b/g, (c) => NEON[c.toLowerCase()] || c);
for (const k of Object.keys(ICONS)) ICONS[k] = neon(ICONS[k]);
const DEFS_N = neon(DEFS);
export function installIconDefs() {
  if (document.getElementById('icon-defs')) return;
  const d = document.createElement('div'); d.id = 'icon-defs';
  d.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  d.innerHTML = `<svg width="0" height="0">${DEFS_N}</svg>`;
  document.body.prepend(d);
}
export function icon(name, cls = '') {
  return `<span class="ic ${cls}">${ICONS[name] || ICONS.part}</span>`;
}
