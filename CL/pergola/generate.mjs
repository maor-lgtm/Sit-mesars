// מחולל פרגולה: params.json  ->  מאקרו SolidWorks + תיק ייצור PDF + DXF ללייזר + BOM
// הרצה:  node generate.mjs [params.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const P = JSON.parse(fs.readFileSync(process.argv[2] || path.join(HERE, 'params.json'), 'utf8'));
const OUT = path.join(HERE, 'out');
fs.mkdirSync(path.join(OUT, 'DXF'), { recursive: true });

// ---------------- ספריית פרופילים ----------------
const LIB = {
  UPN300: { kind: 'UPN', h: 300, b: 100, tw: 10, tf: 16, kg: 46.2, e: 27.0, name: 'UPN 300' },
  UPN240: { kind: 'UPN', h: 240, b: 85, tw: 9.5, tf: 13, kg: 33.2, e: 22.3, name: 'UPN 240' },
  UPN200: { kind: 'UPN', h: 200, b: 75, tw: 8.5, tf: 11.5, kg: 25.3, e: 20.1, name: 'UPN 200' },
  RHS100x100x4: { kind: 'RHS', b: 100, t: 4, kg: 11.7, name: 'RHS 100x100x4' },
  RHS100x100x5: { kind: 'RHS', b: 100, t: 5, kg: 14.4, name: 'RHS 100x100x5' },
  RHS120x120x5: { kind: 'RHS', b: 120, t: 5, kg: 17.5, name: 'RHS 120x120x5' },
};
const STEEL = 7.85e-6; // ק"ג למ"מ³

// ---------------- גאומטריה נגזרת ----------------
const U = LIB[P.frame.profile], C = LIB[P.column.profile];
if (!U || !C) throw new Error('פרופיל לא מוכר בספרייה');
const LX = P.frame.outerX, LY = P.frame.outerY;
const BP = P.basePlate, CP = P.capPlate;
const LC = P.topHeight - U.h - CP.t - BP.t;          // אורך עמוד
const Z_COL = BP.t, Z_CAP = BP.t + LC, Z_FR = Z_CAP + CP.t, Z_TOP = Z_FR + U.h;
if (Math.abs(Z_TOP - P.topHeight) > 1e-6) throw new Error('בדיקת גבהים נכשלה');
const r1 = (x) => Math.round(x * 10) / 10;

const plateKg = (s, t, holes) => (s * s - holes.reduce((a, d) => a + Math.PI * d * d / 4, 0)) * t * STEEL;
const basePlateHoles = [BP.holeD, BP.holeD, BP.holeD, BP.holeD, ...(BP.centerHoleD ? [BP.centerHoleD] : [])];
const beamKg = (L) => U.kg * (L - 2 * U.e) / 1000; // אורך במרכז הכובד (חיתוך 45°)

const parts = [];
const sameXY = LX === LY;
parts.push({ code: 'P01', name: 'קורת מסגרת', spec: U.name, qty: sameXY ? 4 : 2, len: LX, kg: beamKg(LX), proc: 'ניסור 45°/45°', mat: P.material, stock: 12000 });
if (!sameXY) parts.push({ code: 'P01B', name: 'קורת מסגרת', spec: U.name, qty: 2, len: LY, kg: beamKg(LY), proc: 'ניסור 45°/45°', mat: P.material, stock: 12000 });
parts.push({ code: 'P02', name: 'עמוד', spec: C.name, qty: 4, len: LC, kg: C.kg * LC / 1000, proc: 'ניסור 90°', mat: P.material, stock: 6000 });
parts.push({ code: 'P03', name: 'פלטת בסיס', spec: `פח ${BP.t} מ"מ`, qty: 4, len: null, size: `${BP.size}x${BP.size}x${BP.t}`, kg: plateKg(BP.size, BP.t, basePlateHoles), proc: 'לייזר', mat: P.material });
parts.push({ code: 'P04', name: 'פלטת כיסוי לעמוד', spec: `פח ${CP.t} מ"מ`, qty: 4, len: null, size: `${C.b}x${C.b}x${CP.t}`, kg: plateKg(C.b, CP.t, CP.ventD ? [CP.ventD] : []), proc: 'לייזר', mat: P.material });
const buy = [{ code: 'H01', name: 'עוגן', spec: BP.anchor, qty: 16 }];
const totalKg = parts.reduce((a, p) => a + p.qty * p.kg, 0);
const totalPcs = parts.reduce((a, p) => a + p.qty, 0);
const colAsmKg = parts.find((p) => p.code === 'P02').kg + parts.find((p) => p.code === 'P03').kg + parts.find((p) => p.code === 'P04').kg;

// רשימת הזמנת חומר (מוטות)
const KERF = 3;
const orderList = parts.filter((p) => p.len).map((p) => {
  const per = Math.floor((p.stock + KERF) / (p.len + KERF));
  const bars = Math.ceil(p.qty / per);
  return { ...p, per, bars, waste: bars * p.stock - p.qty * p.len };
});

// ---------------- מודל תלת-ממדי (לשרטוטים) ----------------
// עולם: X מזרח, Y צפון, Z למעלה. מקור = פינה דרום-מערבית חיצונית של המסגרת, במפלס הרצפה.
// כל גוף = פריזמה: מצולע בתוכנית (x,y) בין z0 ל-z1
const prisms = [];
// קורה בקואורדינטות מקומיות: u לאורך, v פנימה (0 = גב הקורה)
const beamLocal = (L) => [
  { poly: [[0, 0], [L, 0], [L - U.tw, U.tw], [U.tw, U.tw]], z0: Z_FR, z1: Z_TOP, part: 'beam' },          // ג'אן
  { poly: [[0, 0], [L, 0], [L - U.b, U.b], [U.b, U.b]], z0: Z_FR, z1: Z_FR + U.tf, part: 'beam' },          // כנף תחתונה
  { poly: [[0, 0], [L, 0], [L - U.b, U.b], [U.b, U.b]], z0: Z_TOP - U.tf, z1: Z_TOP, part: 'beam' },        // כנף עליונה
];
const SIDES = [
  { id: 'S', L: LX, map: ([u, v]) => [u, v] },
  { id: 'N', L: LX, map: ([u, v]) => [LX - u, LY - v] },
  { id: 'W', L: LY, map: ([u, v]) => [v, LY - u] },
  { id: 'E', L: LY, map: ([u, v]) => [LX - v, u] },
];
for (const s of SIDES) for (const p of beamLocal(s.L)) prisms.push({ ...p, poly: p.poly.map(s.map), side: s.id });
const sq = (x, y, a) => [[x, y], [x + a, y], [x + a, y + a], [x, y + a]];
const CORNERS = [[0, 0], [LX - C.b, 0], [LX - C.b, LY - C.b], [0, LY - C.b]];
for (const [x, y] of CORNERS) {
  const cx = x + C.b / 2, cy = y + C.b / 2;
  prisms.push({ poly: sq(cx - BP.size / 2, cy - BP.size / 2, BP.size), z0: 0, z1: BP.t, part: 'base' });
  prisms.push({ poly: sq(x, y, C.b), z0: Z_COL, z1: Z_CAP, part: 'col' });
  prisms.push({ poly: sq(x, y, C.b), z0: Z_CAP, z1: Z_FR, part: 'cap' });
}
const COLORS = { beam: '#9fb4c7', col: '#c9a66b', base: '#7f8c8d', cap: '#a5694f' };

// ---------------- כלי SVG ----------------
const MM = 96 / 25.4; // פיקסלים למ"מ נייר
const NICE = [1, 2, 2.5, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 125, 150, 200];
function fit(bb, W, H, pad = 60) {
  const w = bb[2] - bb[0], h = bb[3] - bb[1];
  const N = NICE.find((n) => (w * MM) / n <= W - 2 * pad && (h * MM) / n <= H - 2 * pad) || 250;
  const s = MM / N;
  const ox = (W - w * s) / 2 - bb[0] * s, oy = (H + h * s) / 2 + bb[1] * s;
  return { s, N, T: (u, v) => [ox + u * s, oy - v * s] };
}
const f1 = (x) => (Math.round(x * 100) / 100).toString();
const pts = (arr) => arr.map((p) => p.map(f1).join(',')).join(' ');
function dim(a, b, d, text, o = {}) {
  // a,b בפיקסלים; d = היסט ניצב (פיקסלים)
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const A = [a[0] + nx * d, a[1] + ny * d], B = [b[0] + nx * d, b[1] + ny * d];
  const sg = Math.sign(d) || 1, g = 3, ext = 6;
  let ang = (Math.atan2(uy, ux) * 180) / Math.PI;
  if (ang > 90.1 || ang < -89.9) ang += 180;
  const mx = (A[0] + B[0]) / 2 + nx * sg * 9 * (o.flip ? -1 : 1), my = (A[1] + B[1]) / 2 + ny * sg * 9 * (o.flip ? -1 : 1);
  return `<g class="dim">
<line x1="${f1(a[0] + nx * g * sg)}" y1="${f1(a[1] + ny * g * sg)}" x2="${f1(A[0] + nx * ext * sg)}" y2="${f1(A[1] + ny * ext * sg)}"/>
<line x1="${f1(b[0] + nx * g * sg)}" y1="${f1(b[1] + ny * g * sg)}" x2="${f1(B[0] + nx * ext * sg)}" y2="${f1(B[1] + ny * ext * sg)}"/>
<line x1="${f1(A[0])}" y1="${f1(A[1])}" x2="${f1(B[0])}" y2="${f1(B[1])}" marker-start="url(#ar)" marker-end="url(#ar)"/>
<text x="${f1(mx)}" y="${f1(my)}" transform="rotate(${f1(ang)} ${f1(mx)} ${f1(my)})" dominant-baseline="middle">${text}</text></g>`;
}
const DEFS = `<defs><marker id="ar" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1.5 L10,5 L0,8.5 z" fill="#111"/></marker>
<pattern id="hatch" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><line x1="0" y1="0" x2="0" y2="6" stroke="#333" stroke-width="0.8"/></pattern></defs>`;
const svg = (W, H, body, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${DEFS}${body}${label ? `<text class="vlabel" x="${W / 2}" y="${H - 8}">${label}</text>` : ''}</svg>`;
const bbOf = (list, fn) => { let b = [1e9, 1e9, -1e9, -1e9]; for (const p of list) for (const q of fn(p)) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); } return b; };

// --- מבט על (תוכנית) ---
function planView(W, H, o = {}) {
  const list = o.only ? prisms.filter(o.only) : prisms;
  const bb = o.window || bbOf(list, (p) => p.poly);
  const F = fit(bb, W, H, o.pad ?? 70);
  if (o.scale) Object.assign(F, fit(bb, W, H, o.pad ?? 70));
  let s = `<g ${o.window ? `clip-path="url(#clipv)"` : ''}>`;
  for (const p of [...list].sort((a, b) => a.z1 - b.z1)) s += `<polygon points="${pts(p.poly.map((q) => F.T(...q)))}" fill="${COLORS[p.part]}" stroke="#111" stroke-width="1"/>`;
  // עמודים מוסתרים מתחת למסגרת – קו מקווקו
  for (const [x, y] of CORNERS) s += `<polygon points="${pts(sq(x, y, C.b).map((q) => F.T(...q)))}" fill="none" stroke="#b3541e" stroke-width="1.3" stroke-dasharray="6 4"/>`;
  s += '</g>';
  const clip = o.window ? `<clipPath id="clipv"><rect x="0" y="0" width="${W}" height="${H - 24}"/></clipPath>` : '';
  return { F, body: clip + s };
}
// --- חזיתות ---
function elevView(W, H, dir, o = {}) {
  // dir 'S': מבט מדרום (u=x), 'E': מבט ממזרח (u=y)
  const U_ = dir === 'S' ? (q) => q[0] : (q) => q[1];
  const depth = dir === 'S' ? (p) => -Math.min(...p.poly.map((q) => q[1])) : (p) => Math.max(...p.poly.map((q) => q[0]));
  const rects = prisms.map((p) => { const us = p.poly.map(U_); return { p, u0: Math.min(...us), u1: Math.max(...us), z0: p.z0, z1: p.z1, d: depth(p) }; });
  const bb = o.window || [Math.min(...rects.map((r) => r.u0)), 0, Math.max(...rects.map((r) => r.u1)), P.topHeight];
  const F = fit(bb, W, H, o.pad ?? 70);
  let s = (o.window ? `<clipPath id="clipe"><rect x="0" y="0" width="${W}" height="${H - 24}"/></clipPath><g clip-path="url(#clipe)">` : '<g>') + `<line x1="0" y1="${f1(F.T(0, 0)[1])}" x2="${W}" y2="${f1(F.T(0, 0)[1])}" stroke="#555" stroke-width="1.4"/>`;
  s += `<rect x="0" y="${f1(F.T(0, 0)[1])}" width="${W}" height="10" fill="url(#hatch)" opacity="0.5"/>`;
  for (const r of rects.sort((a, b) => a.d - b.d)) {
    const [x0, y1] = F.T(r.u0, r.z1), [x1, y0] = F.T(r.u1, r.z0);
    s += `<rect x="${f1(x0)}" y="${f1(y1)}" width="${f1(x1 - x0)}" height="${f1(y0 - y1)}" fill="${COLORS[r.p.part]}" stroke="#111" stroke-width="1"/>`;
  }
  return { F, body: s + '</g>' };
}
// --- איזומטרי ---
function isoView(W, H) {
  const c30 = Math.cos(Math.PI / 6), s30 = 0.5;
  const pr = ([x, y, z]) => [(x - y) * c30, (x + y) * s30 + z];
  const V = [1, 1, -1];
  const faces = [];
  for (const p of prisms) {
    const poly = p.poly; let A = 0;
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; A += a[0] * b[1] - b[0] * a[1]; }
    const ccw = A > 0;
    faces.push({ q: poly.map(([x, y]) => [x, y, p.z1]), n: [0, 0, 1], p, sh: 1 });
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const n = ccw ? [ey, -ex, 0] : [-ey, ex, 0];
      faces.push({ q: [[a[0], a[1], p.z0], [b[0], b[1], p.z0], [b[0], b[1], p.z1], [a[0], a[1], p.z1]], n, p, sh: n[0] < -1e-9 || (Math.abs(n[0]) < 1e-9 && n[1] < 0) ? 0.85 : 0.7 });
    }
  }
  const vis = faces.filter((f) => f.n[0] * V[0] + f.n[1] * V[1] + f.n[2] * V[2] < -1e-9);
  const dep = (f) => f.q.reduce((a, q) => a + q[0] + q[1] - q[2], 0) / f.q.length;
  vis.sort((a, b) => dep(b) - dep(a));
  const all = vis.flatMap((f) => f.q.map(pr));
  const bb = bbOf([all], (x) => x);
  const F = fit(bb, W, H, 30);
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k)); return `rgb(${c.join(',')})`; };
  let s = '';
  for (const f of vis) s += `<polygon points="${pts(f.q.map((q) => F.T(...pr(q))))}" fill="${shade(COLORS[f.p.part], f.sh)}" stroke="#222" stroke-width="0.6" stroke-linejoin="round"/>`;
  return { F, body: s };
}

// ---------------- דפי תיק הייצור ----------------
const pages = [];
const PW = 1587, PH = 1123; // A3 לרוחב בפיקסלים
const titleBlock = (title, code) => `
<div class="tb">
  <div class="logo">MOGLI<span>CONSTRUCTION</span></div>
  <table>
    <tr><th>פרויקט</th><td>${P.project}</td><th>קוד</th><td>${P.projectCode}</td></tr>
    <tr><th>גיליון</th><td>${title}</td><th>פריט</th><td>${code || '-'}</td></tr>
    <tr><th>מתכנן</th><td>${P.designer}</td><th>תאריך</th><td>${P.date}</td></tr>
  </table>
  <div class="pg">__PG__</div>
</div>`;
const page = (title, code, inner) => pages.push(`<section class="page"><div class="frame"><div class="content">${inner}</div>${titleBlock(title, code)}</div></section>`);
const kg = (x) => x.toFixed(1);

// 1. שער + טבלה כללית
{
  const rows = parts.map((p) => `<tr><td>${p.code}</td><td>${p.name}</td><td dir="ltr">${p.spec}</td><td>${p.qty}</td><td dir="ltr">${p.len ? p.len : p.size}</td><td>${p.proc}</td><td>${kg(p.kg)}</td><td>${kg(p.kg * p.qty)}</td></tr>`).join('');
  const brows = buy.map((b) => `<tr><td>${b.code}</td><td>${b.name}</td><td dir="ltr">${b.spec}</td><td>${b.qty}</td><td>-</td><td>רכש</td><td>-</td><td>-</td></tr>`).join('');
  const iso = isoView(640, 520);
  page('שער וטבלה כללית', 'M-01', `
  <div class="cover">
    <div class="cv-l">
      <h1>${P.project}</h1>
      <div class="kpis">
        <div><b>${totalPcs}</b><span>חלקים</span></div>
        <div><b>${parts.length}</b><span>מק"טים</span></div>
        <div><b>${Math.round(totalKg)}</b><span>ק"ג</span></div>
        <div><b dir="ltr">${LX}x${LY}</b><span>מסגרת (מ"מ)</span></div>
        <div><b>${P.topHeight}</b><span>גובה עליון (מ"מ)</span></div>
      </div>
      <h3>טבלה כללית</h3>
      <table class="t"><tr><th>מק"ט</th><th>תיאור</th><th>פרופיל / חומר</th><th>כמות</th><th>אורך / מידות</th><th>עיבוד</th><th>ק"ג ליח'</th><th>ק"ג סה"כ</th></tr>${rows}${brows}
      <tr class="tot"><td colspan="3">סה"כ</td><td>${totalPcs}</td><td colspan="3"></td><td>${kg(totalKg)}</td></tr></table>
      <h3>הערות כלליות</h3>
      <ul class="notes">
        <li>חומר: ${P.material}. גימור: ${P.finish}.</li>
        <li>${P.frame.note}. פינות המסגרת בחיתוך 45° (גרונג).</li>
        <li>ריתוך: ${P.weld} בכל חיבור, אלא אם צוין אחרת. ריתוך פינות המסגרת – חדירה מלאה.</li>
        <li>כל המידות במ"מ. אין למדוד מהשרטוט.</li>
        <li>פרופיל UPN משורטט בכנפיים מקבילות (ללא שיפוע 8% ורדיוסים). מידות הניסור אינן מושפעות מכך.</li>
        <li class="warn">טעון אישור קונסטרוקטור לפני ייצור (חתכים, עיגון, יסודות).</li>
      </ul>
    </div>
    <div class="cv-r">${svg(640, 520, iso.body, 'מבט איזומטרי')}</div>
  </div>`);
}

// 2. עץ מוצר + הזמנת חומר
{
  const ordRows = orderList.map((o) => `<tr><td dir="ltr">${o.spec}</td><td>${o.stock}</td><td>${o.qty} × ${o.len}</td><td>${o.per}</td><td><b>${o.bars}</b></td><td>${o.waste}</td></tr>`).join('');
  const plates = parts.filter((p) => !p.len).map((p) => `<tr><td>${p.code}</td><td dir="ltr">${p.size}</td><td>${p.qty}</td><td>DXF/${p.code}.dxf</td></tr>`).join('');
  page('עץ מוצר והזמנת חומר', 'M-02', `
  <div class="two">
    <div>
      <h3>עץ מוצר</h3>
      <div class="tree">
        <div class="n0">${P.project} — ${totalPcs} חלקים, ${kg(totalKg)} ק"ג</div>
        <div class="n1">A1 · מכלול עמוד ×4 — ${kg(colAsmKg)} ק"ג ליח' (יוצא מהמפעל כיחידה)</div>
        <div class="n2">P02 עמוד ${C.name} L=${LC} ×1</div>
        <div class="n2">P03 פלטת בסיס ${BP.size}x${BP.size}x${BP.t} ×1</div>
        <div class="n2">P04 פלטת כיסוי ${C.b}x${C.b}x${CP.t} ×1</div>
        <div class="n1">A2 · מסגרת ${U.name} ${LX}x${LY} — ${kg(parts.filter((p) => p.code.startsWith('P01')).reduce((a, p) => a + p.kg * p.qty, 0))} ק"ג</div>
        ${parts.filter((p) => p.code.startsWith('P01')).map((p) => `<div class="n2">${p.code} קורה ${U.name} L=${p.len} ×${p.qty}</div>`).join('')}
        <div class="n1">H01 · ${BP.anchor} ×16 (רכש)</div>
      </div>
      <h3>איפה העבודה</h3>
      <table class="t"><tr><th>פעולה</th><th>כמות</th></tr>
        <tr><td>ניסורים 45°</td><td>${parts.filter((p) => p.code.startsWith('P01')).reduce((a, p) => a + p.qty * 2, 0)}</td></tr>
        <tr><td>ניסורים 90°</td><td>8</td></tr>
        <tr><td>חלקי לייזר</td><td>8</td></tr>
        <tr><td>ריתוכי מפעל (עמוד–פלטות)</td><td>8 היקפיים</td></tr>
        <tr><td>ריתוכי פינות מסגרת</td><td>4</td></tr>
        <tr><td>ריתוך מסגרת לעמודים</td><td>4</td></tr>
        <tr><td>קידוחי עיגון באתר Ø${BP.holeD}</td><td>16</td></tr>
      </table>
    </div>
    <div>
      <h3>הזמנת פרופילים (מסור ${KERF} מ"מ)</h3>
      <table class="t"><tr><th>פרופיל</th><th>אורך מוט</th><th>נדרש</th><th>חלקים למוט</th><th>מוטות</th><th>פחת (מ"מ)</th></tr>${ordRows}</table>
      <h3>לייזר</h3>
      <table class="t"><tr><th>מק"ט</th><th>מידות</th><th>כמות</th><th>קובץ</th></tr>${plates}</table>
      <div class="callout"><b>נקודה להחלטה – הובלה:</b> מסגרת ${LX}x${LY} רחבה מעבר לרוחב משאית רגילה (כ-2,500 מ"מ).
      ברירת המחדל בתיק: הקורות יוצאות חתוכות, והמסגרת נרתכת באתר על העמודים. חלופה: פינות מוברגות (פלטות חיבור) – דורש עדכון הגדרה.</div>
    </div>
  </div>`);
}

// 3. הרכבה כללית
{
  const W1 = 760, H1 = 820;
  const pl = planView(W1, H1);
  const T = pl.F.T;
  let d = '';
  d += dim(T(0, LY), T(LX, LY), -40, `${LX}`);
  d += dim(T(0, 0), T(0, LY), -40, `${LY}`);
  // מרכזי עמודים
  const c0 = C.b / 2;
  d += dim(T(c0, 0), T(LX - c0, 0), 70, `${LX - C.b} (צירי עמודים)`);
  d += dim(T(LX, c0), T(LX, LY - c0), 70, `${LY - C.b}`);
  // מבט חזית
  const W2 = 760, H2 = 400;
  const fr = elevView(W2, H2, 'S');
  const E = fr.F.T;
  let d2 = '';
  d2 += dim(E(LX, 0), E(LX, Z_TOP), 95, `${Z_TOP}`);
  d2 += dim(E(LX, 0), E(LX, Z_FR), 45, `${Z_FR}`);
  d2 += dim(E(0, Z_FR), E(0, Z_TOP), -40, `${U.h}`);
  d2 += dim(E(0, Z_TOP), E(LX, Z_TOP), -30, `${LX}`);
  const iso = isoView(760, 380);
  page('הרכבה כללית', 'A0', `
  <div class="two">
    <div>${svg(W1, H1, pl.body + d, `תוכנית 1:${pl.F.N} · עמודים מסומנים בקו מקווקו`)}</div>
    <div>${svg(W2, H2, fr.body + d2, `חזית דרומית 1:${fr.F.N}`)}${svg(760, 380, iso.body, 'איזומטרי')}</div>
  </div>`);
}

// 4. P01 קורה
for (const bp of parts.filter((p) => p.code.startsWith('P01'))) {
  const L = bp.len;
  // חתך
  const W1 = 420, H1 = 520;
  const sec = [[0, 0], [U.b, 0], [U.b, U.tf], [U.tw, U.tf], [U.tw, U.h - U.tf], [U.b, U.h - U.tf], [U.b, U.h], [0, U.h]];
  const Fs = fit([0, 0, U.b, U.h], W1, H1, 90);
  let s1 = `<polygon points="${pts(sec.map((q) => Fs.T(...q)))}" fill="url(#hatch)" stroke="#111" stroke-width="1.5"/>`;
  s1 += dim(Fs.T(0, U.h), Fs.T(U.b, U.h), -30, `${U.b}`);
  s1 += dim(Fs.T(0, 0), Fs.T(0, U.h), -40, `${U.h}`);
  s1 += dim(Fs.T(U.b, U.h - U.tf), Fs.T(U.b, U.h), 30, `${U.tf}`);
  s1 += dim(Fs.T(0, U.h / 2), Fs.T(U.tw, U.h / 2), 30, `${U.tw}`);
  s1 += `<text class="note" x="${W1 / 2}" y="40">גב הקורה = צד חוץ</text>`;
  // תוכנית (מבט מלמעלה על הכנף)
  const W2 = 980, H2 = 300;
  const Fp = fit([0, -U.b, L, 0], W2, H2, 80);
  const tr = [[0, 0], [L, 0], [L - U.b, -U.b], [U.b, -U.b]];
  let s2 = `<polygon points="${pts(tr.map((q) => Fp.T(...q)))}" fill="${COLORS.beam}" stroke="#111" stroke-width="1.4"/>`;
  s2 += `<line x1="${f1(Fp.T(0, -U.tw)[0])}" y1="${f1(Fp.T(0, -U.tw)[1])}" x2="${f1(Fp.T(L, -U.tw)[0])}" y2="${f1(Fp.T(L, -U.tw)[1])}" stroke="#111" stroke-dasharray="8 5"/>`;
  s2 += dim(Fp.T(0, 0), Fp.T(L, 0), -35, `${L} (גב הקורה – אורך ניסור)`);
  s2 += dim(Fp.T(U.b, -U.b), Fp.T(L - U.b, -U.b), 35, `${L - 2 * U.b} (קצה כנף)`);
  s2 += `<text class="note" x="${f1(Fp.T(U.b, -U.b)[0] + 40)}" y="${f1(Fp.T(0, -U.b / 2)[1])}">45°</text><text class="note" x="${f1(Fp.T(L - U.b, -U.b)[0] - 40)}" y="${f1(Fp.T(0, -U.b / 2)[1])}">45°</text>`;
  // חזית (מבט על הג'אן)
  const W3 = 980, H3 = 260;
  const Fe = fit([0, 0, L, U.h], W3, H3, 70);
  let s3 = `<polygon points="${pts([[0, 0], [L, 0], [L, U.h], [0, U.h]].map((q) => Fe.T(...q)))}" fill="${COLORS.beam}" stroke="#111" stroke-width="1.4"/>`;
  s3 += dim(Fe.T(0, 0), Fe.T(L, 0), 30, `${L}`);
  s3 += dim(Fe.T(L, 0), Fe.T(L, U.h), -35, `${U.h}`);
  page(`חלק ${bp.code} – קורת מסגרת`, bp.code, `
  <div class="two w2">
    <div>${svg(W1, H1, s1, 'חתך 1:' + Fs.N)}
      <table class="t sm"><tr><th>מק"ט</th><td>${bp.code}</td></tr><tr><th>פרופיל</th><td dir="ltr">${U.name}</td></tr><tr><th>חומר</th><td>${bp.mat}</td></tr>
      <tr><th>כמות</th><td>${bp.qty}</td></tr><tr><th>אורך ניסור</th><td>${L}</td></tr><tr><th>משקל ליח'</th><td>${kg(bp.kg)} ק"ג</td></tr><tr><th>נכנס ל</th><td>A2 מסגרת</td></tr></table>
    </div>
    <div>${svg(W2, H2, s2, `מבט מלמעלה 1:${Fp.N} · ניסור 45° בשני הקצוות, בכיוונים מנוגדים (טרפז)`)}${svg(W3, H3, s3, `מבט על הגב 1:${Fe.N}`)}
      <div class="callout">ניסור: ${bp.qty} יח'. מודדים ${L} על גב הקורה. שני הקצוות בזווית 45° – הקצה הארוך בגב, הקצר בקצה הכנפיים. ללא קידוחים.</div>
    </div>
  </div>`);
}

// 5. מכלול עמוד: P02 + P03 + P04
{
  const W1 = 520, H1 = 900;
  const tot = BP.t + LC + CP.t;
  const F = fit([-BP.size / 2, 0, BP.size / 2, tot], W1, H1, 90);
  const R = (x0, z0, x1, z1, c) => { const [a, b] = F.T(x0, z1), [cc, d] = F.T(x1, z0); return `<rect x="${f1(a)}" y="${f1(b)}" width="${f1(cc - a)}" height="${f1(d - b)}" fill="${c}" stroke="#111" stroke-width="1.2"/>`; };
  let s = R(-BP.size / 2, 0, BP.size / 2, BP.t, COLORS.base) + R(-C.b / 2, BP.t, C.b / 2, BP.t + LC, COLORS.col) + R(-C.b / 2, BP.t + LC, C.b / 2, tot, COLORS.cap);
  s += dim(F.T(C.b / 2, BP.t), F.T(C.b / 2, BP.t + LC), -60, `${LC} (P02)`);
  s += dim(F.T(-BP.size / 2, 0), F.T(-BP.size / 2, tot), -45, `${tot}`);
  s += dim(F.T(-C.b / 2, tot), F.T(C.b / 2, tot), -30, `${C.b}`);
  s += dim(F.T(-BP.size / 2, 0), F.T(BP.size / 2, 0), 35, `${BP.size}`);
  s += `<text class="note" x="${f1(F.T(C.b / 2, BP.t)[0] + 14)}" y="${f1(F.T(0, BP.t)[1] - 18)}">◺ ${P.weld}</text>`;
  s += `<text class="note" x="${f1(F.T(C.b / 2, tot)[0] + 14)}" y="${f1(F.T(0, tot)[1] + 22)}">◺ ${P.weld}</text>`;
  // פלטות
  const plate = (S, t, holes, title) => {
    const W = 470, H = 400; const Fp = fit([0, 0, S, S], W, H, 75);
    let b = `<polygon points="${pts(sq(0, 0, S).map((q) => Fp.T(...q)))}" fill="#e8ecef" stroke="#111" stroke-width="1.4"/>`;
    for (const h of holes) { const [cx, cy] = Fp.T(h.x, h.y); b += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1((h.d / 2) * Fp.s)}" fill="#fff" stroke="#111" stroke-width="1.2"/>`; }
    b += dim(Fp.T(0, S), Fp.T(S, S), -30, `${S}`);
    b += dim(Fp.T(0, 0), Fp.T(0, S), -30, `${S}`);
    return { b, Fp, W, H, title };
  };
  const e = BP.holeEdge, S = BP.size;
  const hb = [[e, e], [S - e, e], [S - e, S - e], [e, S - e]].map(([x, y]) => ({ x, y, d: BP.holeD }));
  if (BP.centerHoleD) hb.push({ x: S / 2, y: S / 2, d: BP.centerHoleD });
  const p3 = plate(S, BP.t, hb);
  p3.b += dim(p3.Fp.T(S - e, e), p3.Fp.T(S, e), 30, `${e}`, { flip: true });
  p3.b += dim(p3.Fp.T(e, e), p3.Fp.T(S - e, e), 45, `${S - 2 * e}`);
  p3.b += dim(p3.Fp.T(S, e), p3.Fp.T(S, S - e), -30, `${S - 2 * e}`);
  p3.b += `<polygon points="${pts(sq((S - C.b) / 2, (S - C.b) / 2, C.b).map((q) => p3.Fp.T(...q)))}" fill="none" stroke="#b3541e" stroke-dasharray="6 4"/>`;
  p3.b += `<text class="note" x="${p3.W / 2}" y="${p3.H - 34}">${4}×Ø${BP.holeD}${BP.centerHoleD ? ` · Ø${BP.centerHoleD} מרכזי (ניקוז/גלוון)` : ''}</text>`;
  const p4 = plate(C.b, CP.t, CP.ventD ? [{ x: C.b / 2, y: C.b / 2, d: CP.ventD }] : []);
  p4.b += `<text class="note" x="${p4.W / 2}" y="${p4.H - 34}">${CP.ventD ? `Ø${CP.ventD} מרכזי – פתח אוורור לגלוון` : ''}</text>`;
  const p2 = parts.find((p) => p.code === 'P02'), p3p = parts.find((p) => p.code === 'P03'), p4p = parts.find((p) => p.code === 'P04');
  page('מכלול עמוד A1 וחלקיו', 'A1 / P02 / P03 / P04', `
  <div class="three">
    <div>${svg(W1, H1, s, `מכלול עמוד A1 ×4 · 1:${F.N}`)}</div>
    <div>${svg(p3.W, p3.H, p3.b, `P03 פלטת בסיס ${S}x${S}x${BP.t} · 1:${p3.Fp.N}`)}
      <table class="t sm"><tr><th>P02</th><td dir="ltr">${C.name}</td><td>L=${LC}</td><td>×4</td><td>${kg(p2.kg)} ק"ג</td></tr>
      <tr><th>P03</th><td>פח ${BP.t}</td><td dir="ltr">${S}x${S}</td><td>×4</td><td>${kg(p3p.kg)} ק"ג</td></tr>
      <tr><th>P04</th><td>פח ${CP.t}</td><td dir="ltr">${C.b}x${C.b}</td><td>×4</td><td>${kg(p4p.kg)} ק"ג</td></tr>
      <tr class="tot"><th>A1</th><td colspan="3">מכלול עמוד</td><td>${kg(colAsmKg)} ק"ג</td></tr></table></div>
    <div>${svg(p4.W, p4.H, p4.b, `P04 פלטת כיסוי ${C.b}x${C.b}x${CP.t} · 1:${p4.Fp.N}`)}
      <div class="callout">סדר ייצור A1: (1) ניסור P02 בזווית 90°, ניקוי שבבים. (2) ריתוך P03 ממורכז לתחתית העמוד, ${P.weld}. (3) ריתוך P04 לראש העמוד, ${P.weld}. (4) בדיקת אנכיות וניצבות הפלטות.</div></div>
  </div>`);
}

// 6. פרטי חיבור
{
  const W = 700, H = 560, win = 600;
  const pl = planView(W, H, { window: [-200, -200, win - 200, win * (H - 24) / W - 200], pad: 0 });
  let d = dim(pl.F.T(0, 0), pl.F.T(C.b, 0), 40, `${C.b}`) + dim(pl.F.T(0, 0), pl.F.T(0, U.b), -40, `${U.b}`);
  d += `<text class="note" x="${f1(pl.F.T(260, -120)[0])}" y="${f1(pl.F.T(260, -120)[1])}">ריתוך גרונג 45° – חדירה מלאה</text>`;
  const fe = elevView(W, H, 'S', { window: [-250, Z_FR - 650, 450, Z_TOP + 120], pad: 0 });
  let d2 = dim(fe.F.T(C.b, Z_CAP), fe.F.T(C.b, Z_FR), -40, `${CP.t}`) + dim(fe.F.T(0, Z_FR), fe.F.T(0, Z_TOP), 50, `${U.h}`);
  d2 += `<text class="note" x="${f1(fe.F.T(C.b, Z_FR)[0] + 230)}" y="${f1(fe.F.T(0, Z_FR)[1] + 40)}">◺ ${P.weld}: P04 לכנף התחתונה של שתי הקורות</text>`;
  page('פרטי חיבור', 'D1 / D2', `
  <div class="two">
    <div>${svg(W, H, pl.body + d, `D1 · פינת מסגרת בתוכנית 1:${pl.F.N} · העמוד (מקווקו) מתחת לפינה, פאות חוץ במישור אחד`)}</div>
    <div>${svg(W, H, fe.body + d2, `D2 · חיבור עמוד–מסגרת, חזית 1:${fe.F.N}`)}</div>
  </div>`);
}

// 7. התקנה באתר
{
  const W = 900, H = 820;
  const only = (p) => p.part === 'base' || p.part === 'col';
  const pl = planView(W, H, { only });
  const T = pl.F.T;
  let d = '';
  const rows = [];
  CORNERS.forEach(([x, y], i) => {
    const cx = x + C.b / 2, cy = y + C.b / 2;
    const [px, py] = T(cx, cy);
    d += `<circle cx="${f1(px)}" cy="${f1(py)}" r="4" fill="#d00"/><text class="note" x="${f1(px + (cx < LX / 2 ? -50 : 50))}" y="${f1(py + (cy < LY / 2 ? 40 : -30))}">C${i + 1} (${cx}, ${cy})</text>`;
    rows.push(`<tr><td>C${i + 1}</td><td>${cx}</td><td>${cy}</td><td>${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => `(${cx + sx * (BP.size / 2 - BP.holeEdge)}, ${cy + sy * (BP.size / 2 - BP.holeEdge)})`).join(' ')}</td></tr>`);
  });
  d += `<polygon points="${pts([[0, 0], [LX, 0], [LX, LY], [0, LY]].map((q) => T(...q)))}" fill="none" stroke="#555" stroke-dasharray="14 6"/>`;
  d += dim(T(C.b / 2, 0), T(LX - C.b / 2, 0), 60, `${LX - C.b}`) + dim(T(LX, C.b / 2), T(LX, LY - C.b / 2), 60, `${LY - C.b}`);
  d += `<text class="note" x="${f1(T(0, 0)[0] - 40)}" y="${f1(T(0, 0)[1] + 8)}">0,0</text>`;
  page('התקנה באתר', 'I-01', `
  <div class="two">
    <div>${svg(W, H, pl.body + d, `סימון באתר 1:${pl.F.N} · מקווקו = קו חוץ של המסגרת`)}</div>
    <div>
      <h3>נקודות סימון (מפינה חיצונית דרום-מערבית של המסגרת)</h3>
      <table class="t"><tr><th>עמוד</th><th>X מרכז</th><th>Y מרכז</th><th>קדחי עיגון (X,Y)</th></tr>${rows.join('')}</table>
      <h3>סדר התקנה</h3>
      <ol class="notes">
        <li>סימון 4 מרכזי עמודים ובדיקת אלכסונים: ${Math.round(Math.hypot(LX - C.b, LY - C.b))} מ"מ (שני האלכסונים שווים).</li>
        <li>קידוח 16 קדחים ל-${BP.anchor} והתקנת עוגנים לפי הוראות היצרן.</li>
        <li>הצבת 4 מכלולי עמוד A1, פילוס לגובה ראש עמוד +${Z_FR} (פני P04), יישור אנכי.</li>
        <li>הנחת 4 קורות P01 על העמודים, יישור פינות הגרונג, בדיקת אלכסונים: ${Math.round(Math.hypot(LX, LY))} מ"מ.</li>
        <li>ריתוך פינות המסגרת (חדירה מלאה) וריתוך הכנפיים התחתונות ל-P04, ${P.weld}.</li>
        <li>תיקוני גלוון קר וצבע בכל אזורי הריתוך באתר.</li>
      </ol>
      <div class="callout">גובה עליון סופי: +${Z_TOP} מפני הרצפה. משקל מכלול עמוד: ${kg(colAsmKg)} ק"ג; קורה: ${kg(parts[0].kg)} ק"ג – נדרש מנוף/מלגזה.</div>
    </div>
  </div>`);
}

// ---------------- HTML -> PDF ----------------
const CSS = `
@page { size: 420mm 297mm; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; font-family: 'DejaVu Sans', sans-serif; color: #111; direction: rtl }
.page { width: 420mm; height: 297mm; padding: 8mm; page-break-after: always; position: relative }
.frame { border: 1.5px solid #111; height: 100%; position: relative; padding: 6mm 6mm 34mm 6mm }
.content { height: 100% }
.tb { position: absolute; left: 0; right: 0; bottom: 0; height: 28mm; border-top: 1.5px solid #111; display: flex; align-items: stretch }
.tb .logo { width: 70mm; border-left: 1.5px solid #111; display: flex; flex-direction: column; justify-content: center; align-items: center; font-weight: bold; font-size: 26px; letter-spacing: 4px }
.tb .logo span { font-size: 10px; letter-spacing: 3px; font-weight: normal }
.tb table { flex: 1; border-collapse: collapse; font-size: 13px }
.tb th, .tb td { border: 1px solid #999; padding: 3px 8px; text-align: right }
.tb th { background: #f1f3f5; width: 70px; font-weight: normal; color: #555 }
.tb .pg { width: 40mm; border-right: 1.5px solid #111; display: flex; align-items: center; justify-content: center; font-size: 18px; font-weight: bold }
h1 { font-size: 30px; margin: 4px 0 12px } h3 { font-size: 15px; margin: 14px 0 6px; border-bottom: 2px solid #1f4e79; color: #1f4e79; display: inline-block }
.cover { display: flex; gap: 10mm; height: 100% } .cv-l { flex: 1.25 } .cv-r { flex: 1; display: flex; align-items: center; justify-content: center }
.kpis { display: flex; gap: 6mm; margin-bottom: 6px } .kpis div { border: 1px solid #ccd; border-radius: 6px; padding: 6px 12px; text-align: center; min-width: 90px }
.kpis b { display: block; font-size: 22px; color: #1f4e79 } .kpis span { font-size: 11px; color: #555 }
table.t { border-collapse: collapse; width: 100%; font-size: 12.5px } table.t th, table.t td { border: 1px solid #aab; padding: 4px 6px; text-align: right }
table.t th { background: #e9eef4 } table.t tr.tot td, table.t tr.tot th { font-weight: bold; background: #f6f6f6 } table.sm { width: auto; margin-top: 8px }
.notes { font-size: 13px; line-height: 1.6; margin: 4px 0; padding-right: 20px } .warn { color: #b00020; font-weight: bold }
.two { display: flex; gap: 6mm; height: 100% } .two > div { flex: 1 } .two.w2 > div:first-child { flex: 0 0 auto }
.three { display: flex; gap: 5mm } .three > div:first-child { flex: 0 0 auto }
.callout { border-right: 4px solid #e69500; background: #fff7e6; padding: 8px 10px; font-size: 13px; line-height: 1.5; margin-top: 10px }
.tree div { font-size: 13px; padding: 3px 0 } .tree .n0 { font-weight: bold } .tree .n1 { padding-right: 16px; font-weight: bold; color: #1f4e79 } .tree .n2 { padding-right: 36px; color: #333 }
svg { display: block } svg .dim line { stroke: #111; stroke-width: 0.9 } svg .dim text { font-size: 13px; text-anchor: middle; fill: #111; paint-order: stroke; stroke: #fff; stroke-width: 4px }
svg .vlabel { font-size: 13px; text-anchor: middle; fill: #1f4e79; font-weight: bold } svg .note { font-size: 12.5px; text-anchor: middle; fill: #8a2a00; paint-order: stroke; stroke: #fff; stroke-width: 4px }
`;
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${P.projectCode} תיק ייצור</title><style>${CSS}</style></head><body>${pages.map((p, i) => p.replace('__PG__', `${i + 1}/${pages.length}`)).join('')}</body></html>`;
const PDF_NAME = `${P.projectCode}_תיק_ייצור.pdf`;
fs.writeFileSync(path.join(OUT, 'production.html'), html);

// ---------------- DXF ללייזר ----------------
function dxf(entities) {
  const h = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  for (const e of entities) {
    if (e.t === 'L') h.push('0', 'LINE', '8', e.layer || 'CUT', '10', e.a[0], '20', e.a[1], '30', 0, '11', e.b[0], '21', e.b[1], '31', 0);
    else h.push('0', 'CIRCLE', '8', e.layer || 'CUT', '10', e.c[0], '20', e.c[1], '30', 0, '40', e.r);
  }
  h.push('0', 'ENDSEC', '0', 'EOF');
  return h.join('\r\n') + '\r\n';
}
const rectDXF = (S) => { const q = sq(0, 0, S); return q.map((a, i) => ({ t: 'L', a, b: q[(i + 1) % 4] })); };
{
  const S = BP.size, e = BP.holeEdge;
  const ents = rectDXF(S);
  for (const [x, y] of [[e, e], [S - e, e], [S - e, S - e], [e, S - e]]) ents.push({ t: 'C', c: [x, y], r: BP.holeD / 2 });
  if (BP.centerHoleD) ents.push({ t: 'C', c: [S / 2, S / 2], r: BP.centerHoleD / 2 });
  fs.writeFileSync(path.join(OUT, 'DXF', `P03_base_${S}x${S}x${BP.t}_qty4.dxf`), dxf(ents));
  const e4 = rectDXF(C.b); if (CP.ventD) e4.push({ t: 'C', c: [C.b / 2, C.b / 2], r: CP.ventD / 2 });
  fs.writeFileSync(path.join(OUT, 'DXF', `P04_cap_${C.b}x${C.b}x${CP.t}_qty4.dxf`), dxf(e4));
}

// ---------------- BOM (CSV לאקסל) ----------------
{
  const L = [['מק"ט', 'תיאור', 'פרופיל/חומר', 'כמות', 'אורך/מידות', 'עיבוד', 'ק"ג ליח', 'ק"ג סה"כ']];
  for (const p of parts) L.push([p.code, p.name, p.spec, p.qty, p.len || p.size, p.proc, kg(p.kg), kg(p.kg * p.qty)]);
  for (const b of buy) L.push([b.code, b.name, b.spec, b.qty, '', 'רכש', '', '']);
  L.push(['', 'סה"כ', '', totalPcs, '', '', '', kg(totalKg)]);
  fs.writeFileSync(path.join(OUT, `${P.projectCode}_BOM.csv`), '﻿' + L.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n'));
}

// ---------------- מאקרו SolidWorks ----------------
{
  const vbs = `' ===========================================================
' ${P.projectCode} - Pergola ${U.name} ${LX}x${LY} - SolidWorks macro
' Generated from params.json on ${new Date().toISOString().slice(0, 10)}
' Run: SolidWorks > Tools > Macro > Run... > choose this .swb file
' Creates folder ${P.projectCode}_Pergola next to the macro, with 4 part files + assembly.
' Coordinates: SolidWorks Y = up. Plan (Top view) X = east, -Z = north. Origin = outer SW frame corner at floor.
' ===========================================================
Option Explicit
Dim swApp As Object
Dim OutDir As String
Dim MacroLog As String

' ---- parameters (mm) - edit here and re-run ----
Const LX As Double = ${LX}
Const LY As Double = ${LY}
Const UH As Double = ${U.h}
Const UB As Double = ${U.b}
Const UTW As Double = ${U.tw}
Const UTF As Double = ${U.tf}
Const CB As Double = ${C.b}
Const CT As Double = ${C.t}
Const BPS As Double = ${BP.size}
Const BPT As Double = ${BP.t}
Const BPH As Double = ${BP.holeD}
Const BPE As Double = ${BP.holeEdge}
Const BPC As Double = ${BP.centerHoleD || 0}
Const CPT As Double = ${CP.t}
Const CPV As Double = ${CP.ventD || 0}
Const HTOP As Double = ${P.topHeight}

Function M(ByVal v As Double) As Double
  M = v / 1000#
End Function

Sub main()
  Set swApp = Application.SldWorks
  OutDir = swApp.GetCurrentMacroPathFolder & "\\${P.projectCode}_Pergola\\"
  If Dir(OutDir, vbDirectory) = "" Then MkDir OutDir
  Dim oldInput As Boolean: oldInput = swApp.GetUserPreferenceToggle(10)
  swApp.SetUserPreferenceToggle 10, False

  Dim LC As Double: LC = HTOP - UH - CPT - BPT
  Dim fBX As String, fBY As String, fCol As String, fBase As String, fCap As String
  fBX = MakeBeam("P01", LX)
  If LY <> LX Then fBY = MakeBeam("P01B", LY) Else fBY = fBX
  fCol = MakeColumn("P02", LC)
  fBase = MakePlate("P03", "Base plate", BPS, BPT, True)
  fCap = MakePlate("P04", "Cap plate", CB, CPT, False)
  MakeAssembly fBX, fBY, fCol, fBase, fCap, LC

  swApp.SetUserPreferenceToggle 10, oldInput
  If MacroLog = "" Then
    MsgBox "Pergola built: " & OutDir
  Else
    MsgBox "Pergola built with warnings:" & vbCrLf & MacroLog
  End If
End Sub

' ---------- helpers ----------
Function NewPart() As Object
  Set NewPart = swApp.NewDocument(swApp.GetUserPreferenceStringValue(8), 0, 0, 0)
  If NewPart Is Nothing Then MsgBox "No default part template (Tools > Options > Default Templates)": End
End Function

Function StdPlane(Part As Object, k As Integer) As Object
  Dim f As Object, n As Integer
  Set f = Part.FirstFeature
  Do While Not f Is Nothing
    If f.GetTypeName2 = "RefPlane" Then
      n = n + 1
      If n = k Then Set StdPlane = f: Exit Function
    End If
    Set f = f.GetNextFeature
  Loop
End Function

' closed polyline from flat array x1,y1,x2,y2,... (mm, sketch coordinates); merges the corners
Sub PolyLine(Part As Object, pts As Variant)
  Dim SM As Object: Set SM = Part.SketchManager
  Dim n As Long, i As Long, j As Long
  n = (UBound(pts) - LBound(pts) + 1) / 2
  Dim seg() As Object: ReDim seg(n - 1)
  For i = 0 To n - 1
    j = (i + 1) Mod n
    Set seg(i) = SM.CreateLine(M(pts(2 * i)), M(pts(2 * i + 1)), 0, M(pts(2 * j)), M(pts(2 * j + 1)), 0)
  Next
  For i = 0 To n - 1
    j = (i + 1) Mod n
    If Not seg(i) Is Nothing And Not seg(j) Is Nothing Then
      Part.ClearSelection2 True
      seg(i).GetEndPoint2.Select4 False, Nothing
      seg(j).GetStartPoint2.Select4 True, Nothing
      Part.SketchAddConstraints "sgMERGEPOINTS"
    End If
  Next
  Part.ClearSelection2 True
End Sub

Sub BeginSketch(Part As Object, k As Integer)
  Part.ClearSelection2 True
  StdPlane(Part, k).Select2 False, 0
  Part.SketchManager.InsertSketch True
  Part.SketchManager.AddToDB = True
End Sub

Function EndSketch(Part As Object) As Object
  Part.SketchManager.AddToDB = False
  Part.SketchManager.InsertSketch True
  Set EndSketch = Part.FeatureByPositionReverse(0)
End Function

Function Extrude(Part As Object, sk As Object, d As Double, nm As String) As Object
  Part.ClearSelection2 True
  sk.Select2 False, 0
  Set Extrude = Part.FeatureManager.FeatureExtrusion3(True, False, False, 0, 0, M(d), 0, False, False, False, False, 0, 0, False, False, False, False, True, True, True, 0, 0, False)
  If Extrude Is Nothing Then MacroLog = MacroLog & nm & ": extrude failed" & vbCrLf Else Extrude.Name = nm
End Function

Sub Props(Part As Object, code As String, desc As String, lenTxt As String)
  On Error Resume Next
  Part.SetMaterialPropertyName2 "", "SOLIDWORKS Materials", "Plain Carbon Steel"
  Dim cpm As Object: Set cpm = Part.Extension.CustomPropertyManager("")
  cpm.Add3 "PartNo", 30, code, 1
  cpm.Add3 "Description", 30, desc, 1
  cpm.Add3 "Length", 30, lenTxt, 1
  cpm.Add3 "Material", 30, "${P.material}", 1
  cpm.Add3 "Finish", 30, "HDG + paint", 1
  cpm.Add3 "Project", 30, "${P.projectCode}", 1
End Sub

Function SavePart(Part As Object, fname As String) As String
  Dim e As Long, w As Long
  Part.ForceRebuild3 False
  Part.ShowNamedView2 "*Isometric", 7
  Part.ViewZoomtofit2
  Part.Extension.SaveAs OutDir & fname, 0, 1, Nothing, e, w
  If e <> 0 Then MacroLog = MacroLog & fname & ": save error " & e & vbCrLf
  SavePart = OutDir & fname
End Function

' ---------- P01: UPN beam, mitered 45/45 ----------
' local: profile on Front plane (x = width into frame, y = up, web back at x=0), length along +Z
Function MakeBeam(code As String, L As Double) As String
  Dim Part As Object: Set Part = NewPart()
  BeginSketch Part, 1
  PolyLine Part, Array(0, 0, UB, 0, UB, UTF, UTW, UTF, UTW, UH - UTF, UB, UH - UTF, UB, UH, 0, UH)
  Extrude Part, EndSketch(Part), L, "UPN profile"
  ' miter cuts: Top plane sketch (sketch x = X, sketch y = -Z). Remove z < x at start, z > L - x at end
  BeginSketch Part, 2
  Dim g As Double: g = 20
  PolyLine Part, Array(-g, g, UB + g, -(UB + g), UB + g, g)
  PolyLine Part, Array(-g, -(L + g), UB + g, -(L - UB - g), UB + g, -(L + g))
  Dim sk As Object: Set sk = EndSketch(Part)
  Part.ClearSelection2 True
  sk.Select2 False, 0
  Dim cut As Object
  Set cut = Part.FeatureManager.FeatureCut4(False, False, False, 1, 1, 0.01, 0.01, False, False, False, False, 0, 0, False, False, False, False, False, True, True, True, True, False, 0, 0, False, False)
  If cut Is Nothing Then MacroLog = MacroLog & code & ": miter cut failed" & vbCrLf Else cut.Name = "Miter 45 both ends"
  Props Part, code, "Frame beam ${U.name} miter 45/45", CStr(L)
  MakeBeam = SavePart(Part, code & "_${U.name.replace(' ', '')}_L" & L & ".SLDPRT")
End Function

' ---------- P02: RHS column ----------
Function MakeColumn(code As String, L As Double) As String
  Dim Part As Object: Set Part = NewPart()
  BeginSketch Part, 2
  Part.SketchManager.CreateCornerRectangle 0, 0, 0, M(CB), -M(CB), 0
  Part.SketchManager.CreateCornerRectangle M(CT), -M(CT), 0, M(CB - CT), -M(CB - CT), 0
  Extrude Part, EndSketch(Part), L, "RHS"
  Props Part, code, "Column ${C.name}", CStr(L)
  MakeColumn = SavePart(Part, code & "_${C.name.replace(/ /g, '')}_L" & L & ".SLDPRT")
End Function

' ---------- P03 / P04: plates (footprint X 0..S, Z 0..S, thickness along +Y) ----------
Function MakePlate(code As String, desc As String, S As Double, t As Double, isBase As Boolean) As String
  Dim Part As Object: Set Part = NewPart()
  Dim SM As Object
  BeginSketch Part, 2
  Set SM = Part.SketchManager
  SM.CreateCornerRectangle 0, 0, 0, M(S), -M(S), 0
  If isBase Then
    SM.CreateCircleByRadius M(BPE), -M(BPE), 0, M(BPH / 2)
    SM.CreateCircleByRadius M(S - BPE), -M(BPE), 0, M(BPH / 2)
    SM.CreateCircleByRadius M(S - BPE), -M(S - BPE), 0, M(BPH / 2)
    SM.CreateCircleByRadius M(BPE), -M(S - BPE), 0, M(BPH / 2)
    If BPC > 0 Then SM.CreateCircleByRadius M(S / 2), -M(S / 2), 0, M(BPC / 2)
  Else
    If CPV > 0 Then SM.CreateCircleByRadius M(S / 2), -M(S / 2), 0, M(CPV / 2)
  End If
  Extrude Part, EndSketch(Part), t, "Plate"
  Props Part, code, desc & " " & S & "x" & S & "x" & t, ""
  MakePlate = SavePart(Part, code & "_" & Replace(desc, " ", "_") & "_" & S & "x" & S & "x" & t & ".SLDPRT")
End Function

' ---------- assembly ----------
' Place a component with rotation rows (images of local x, y, z axes) and translation (mm, SW coords)
Sub Place(Asm As Object, fn As String, r As Variant, x As Double, y As Double, z As Double)
  Dim comp As Object
  Set comp = Asm.AddComponent5(fn, 0, "", False, "", M(x), M(y), M(z))
  If comp Is Nothing Then MacroLog = MacroLog & "insert failed: " & fn & vbCrLf: Exit Sub
  Dim d(15) As Double, i As Integer
  For i = 0 To 8: d(i) = r(i): Next
  d(9) = M(x): d(10) = M(y): d(11) = M(z): d(12) = 1
  Dim v As Variant: v = d
  Asm.ClearSelection2 True
  comp.Select4 False, Nothing, False
  Asm.UnfixComponent
  comp.Transform2 = swApp.GetMathUtility.CreateTransform(v)
  Asm.ClearSelection2 True
  comp.Select4 False, Nothing, False
  Asm.FixComponent
  Asm.ClearSelection2 True
End Sub

Sub MakeAssembly(fBX As String, fBY As String, fCol As String, fBase As String, fCap As String, LC As Double)
  Dim Asm As Object
  Set Asm = swApp.NewDocument(swApp.GetUserPreferenceStringValue(9), 0, 0, 0)
  If Asm Is Nothing Then MsgBox "No default assembly template": End
  Dim I3 As Variant: I3 = Array(1, 0, 0, 0, 1, 0, 0, 0, 1)
  Dim yFr As Double: yFr = BPT + LC + CPT
  ' columns, base plates, cap plates at the 4 corners (plan x,y -> SW X = x, SW Z = -y)
  Dim cx As Variant, cy As Variant, k As Integer
  cx = Array(0, LX - CB, LX - CB, 0)
  cy = Array(0, 0, LY - CB, LY - CB)
  For k = 0 To 3
    Place Asm, fBase, I3, cx(k) + CB / 2 - BPS / 2, 0, -(cy(k) + CB / 2 + BPS / 2)
    Place Asm, fCol, I3, cx(k), BPT, -(cy(k) + CB)
    Place Asm, fCap, I3, cx(k), BPT + LC, -(cy(k) + CB)
  Next
  ' beams: south, north (length LX), west, east (length LY)
  Place Asm, fBX, Array(0, 0, -1, 0, 1, 0, 1, 0, 0), 0, yFr, 0
  Place Asm, fBX, Array(0, 0, 1, 0, 1, 0, -1, 0, 0), LX, yFr, -LY
  Place Asm, fBY, Array(1, 0, 0, 0, 1, 0, 0, 0, 1), 0, yFr, -LY
  Place Asm, fBY, Array(-1, 0, 0, 0, 1, 0, 0, 0, -1), LX, yFr, 0
  Asm.ForceRebuild3 False
  Asm.ShowNamedView2 "*Isometric", 7
  Asm.ViewZoomtofit2
  Dim e As Long, w As Long
  Asm.Extension.SaveAs OutDir & "${P.projectCode}_Pergola.SLDASM", 0, 1, Nothing, e, w
  If e <> 0 Then MacroLog = MacroLog & "assembly save error " & e & vbCrLf
End Sub
`;
  fs.writeFileSync(path.join(OUT, `${P.projectCode}_Pergola_SW.swb`), vbs.replace(/\n/g, '\r\n'));
}

// ---------------- הדפסה ל-PDF ----------------
const { chromium } = require('playwright');
const browser = await chromium.launch();
const pg = await browser.newPage();
await pg.goto('file://' + path.join(OUT, 'production.html'));
await pg.pdf({ path: path.join(OUT, PDF_NAME), width: '420mm', height: '297mm', printBackground: true });
if (process.env.PREVIEW) {
  await pg.setViewportSize({ width: 1587, height: 1123 });
  const n = await pg.locator('section.page').count();
  for (let i = 0; i < n; i++) await pg.locator('section.page').nth(i).screenshot({ path: path.join(process.env.PREVIEW, `p${i + 1}.png`) });
}
await browser.close();
console.log(JSON.stringify({ LC, totalKg: kg(totalKg), totalPcs, pages: pages.length, out: OUT }, null, 0));
