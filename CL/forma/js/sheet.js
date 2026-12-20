// פח מכופף (Sheet Metal) + תוכניות ייצור: פריסה שטוחה ל-DXF (חיתוך לייזר) ושרטוט PDF עם מידות
import * as THREE from 'three';
import { v3 } from './geo.js';
import { toWorld, csOf, extrudeCS, frameFor, faceLoops } from './kernel.js';
import { fmt } from './app.js';
import { toSTEP } from './step.js';

const D2 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1]], add: (a, b) => [a[0] + b[0], a[1] + b[1]], mul: (a, s) => [a[0] * s, a[1] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1], cross: (a, b) => a[0] * b[1] - a[1] * b[0], len: (a) => Math.hypot(a[0], a[1]),
  norm: (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; }, left: (d) => [-d[1], d[0]],
};
const deg = (r) => (r * 180) / Math.PI;
const polyArea = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
function lineX(p1, d1, p2, d2) { const c = D2.cross(d1, d2); if (Math.abs(c) < 1e-12) return null; const t = D2.cross(D2.sub(p2, p1), d2) / c; return D2.add(p1, D2.mul(d1, t)); }

// ---------- גאומטריית הפח ----------
// pts: נקודות הקו המצויר (שרשרת פתוחה), side: +1 החומר משמאל לקו, t עובי, r רדיוס פנימי, k מקדם K
// K-factor לפי DIN 6935: k = 0.65 + 0.5·log10(R/t) (יחסית לחצי העובי) → K = k/2, בין 0.25 ל-0.5
export function rAuto(t) { const V = t <= 3 ? 8 * t : t <= 10 ? 10 * t : 12 * t; return Math.round(V * 0.156 * 10) / 10; }
export function kAuto(r, t) { if (!(t > 0)) return 0.44; const q = Math.max(r / t, 0.05); return Math.min(0.5, Math.max(0.25, (0.65 + 0.5 * Math.log10(q)) / 2)); }
export function sheetProfile(pts, side, t, r, k) {
  const n = pts.length - 1; if (n < 1) throw new Error('Select an open chain of lines');
  const d = [], nl = [], L = [];
  for (let i = 0; i < n; i++) { const v = D2.sub(pts[i + 1], pts[i]); L.push(D2.len(v)); d.push(D2.norm(v)); nl.push(D2.left(d[i])); }
  const bends = [];
  for (let i = 0; i < n - 1; i++) {
    const c = D2.cross(d[i], d[i + 1]); const th = Math.acos(Math.max(-1, Math.min(1, D2.dot(d[i], d[i + 1]))));
    if (th > Math.PI - 0.02) throw new Error('A bend of 180° is not supported');
    bends.push({ i, sg: Math.sign(c) || 1, th });
  }
  const faces = [0, side * t];
  // קו לכל פאה: קטעים ישרים + קשתות בכיפופים (פאה פנימית רדיוס r, חיצונית r+t, אותו מרכז)
  const facePts = (o) => {
    const out = [D2.add(pts[0], D2.mul(nl[0], o))];
    for (const b of bends) {
      const inner = b.sg * o >= Math.max(b.sg * faces[0], b.sg * faces[1]) - 1e-9;
      const R = inner ? r : r + t; const q = o + b.sg * R; const P = pts[b.i + 1];
      const C = lineX(D2.add(P, D2.mul(nl[b.i], q)), d[b.i], D2.add(P, D2.mul(nl[b.i + 1], q)), d[b.i + 1]);
      b.C = C;
      const T1 = D2.sub(C, D2.mul(nl[b.i], b.sg * R)); const a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]);
      const m = Math.max(4, Math.ceil(b.th / (Math.PI / 36)));
      for (let j = 0; j <= m; j++) { const a = a1 + (b.sg * b.th * j) / m; out.push([C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)]); }
    }
    out.push(D2.add(pts[n], D2.mul(nl[n - 1], o)));
    return out;
  };
  const A = facePts(faces[0]), B = facePts(faces[1]);
  // אורכים ישרים לאורך כל קטע (זהים בשתי הפאות): בין קווי המשיק של הכיפופים
  const S = [];
  for (let i = 0; i < n; i++) {
    const st = i === 0 ? 0 : D2.dot(D2.sub(bends[i - 1].C, pts[i]), d[i]);
    const en = i === n - 1 ? L[i] : D2.dot(D2.sub(bends[i].C, pts[i]), d[i]);
    S.push(en - st);
    if (en - st < -1e-6) throw new Error(`Segment ${i + 1} is too short for this radius`);
  }
  for (const b of bends) { b.ba = b.th * (r + k * t); b.up = b.sg * side > 0; }
  let poly = [...A, ...[...B].reverse()]; if (polyArea(poly) < 0) poly = poly.reverse();
  const flatL = S.reduce((s, x) => s + x, 0) + bends.reduce((s, b) => s + b.ba, 0);
  // מיקום קווי הכיפוף בפריסה: מרכז אזור הכיפוף
  const lines = []; let x = 0;
  for (let i = 0; i < n; i++) { x += S[i]; if (i < n - 1) { const b = bends[i]; lines.push({ x0: x, x: x + b.ba / 2, x1: x + b.ba, b }); x += b.ba; } }
  return { pts, d, nl, L, bends, A, B, poly, S, flatL, lines, area: Math.abs(polyArea(poly)) };
}

// סידור הקווים שנבחרו לשרשרת פתוחה אחת
function chainOf(curves, tol) {
  const segs = curves.map((c) => [c.a, c.b]); if (!segs.length) return null;
  const eq = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol;
  const chain = [segs[0][0], segs[0][1]]; const used = new Set([0]);
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = 0; i < segs.length; i++) {
      if (used.has(i)) continue; const [a, b] = segs[i];
      const h = chain[0], e = chain[chain.length - 1];
      if (eq(e, a)) chain.push(b); else if (eq(e, b)) chain.push(a); else if (eq(h, b)) chain.unshift(a); else if (eq(h, a)) chain.unshift(b); else continue;
      used.add(i); grew = true;
    }
  }
  if (used.size !== segs.length) return { err: 'The lines must form one connected chain' };
  if (eq(chain[0], chain[chain.length - 1])) return { err: 'The profile must be open (not a closed shape)' };
  // איחוד קטעים באותו כיוון
  const out = [chain[0]];
  for (let i = 1; i < chain.length - 1; i++) { const a = D2.norm(D2.sub(chain[i], out[out.length - 1])), b = D2.norm(D2.sub(chain[i + 1], chain[i])); if (D2.dot(a, b) < 0.99999) out.push(chain[i]); }
  out.push(chain[chain.length - 1]);
  return { pts: out };
}

// ---------- DXF (R12, מ"מ) ----------
function dxfDoc(ents) {
  const o = [];
  const p = (c, v) => o.push(String(c), String(v));
  p(0, 'SECTION'); p(2, 'HEADER'); p(9, '$ACADVER'); p(1, 'AC1009'); p(9, '$INSUNITS'); p(70, 4); p(0, 'ENDSEC');
  p(0, 'SECTION'); p(2, 'TABLES');
  p(0, 'TABLE'); p(2, 'LTYPE'); p(70, 2);
  p(0, 'LTYPE'); p(2, 'CONTINUOUS'); p(70, 0); p(3, 'Solid line'); p(72, 65); p(73, 0); p(40, 0);
  p(0, 'LTYPE'); p(2, 'DASHED'); p(70, 0); p(3, '__ __ __'); p(72, 65); p(73, 2); p(40, 9); p(49, 6); p(49, -3);
  p(0, 'ENDTAB');
  p(0, 'TABLE'); p(2, 'LAYER'); p(70, 3);
  for (const [nm, col, lt] of [['CUT', 7, 'CONTINUOUS'], ['BEND', 1, 'DASHED'], ['NOTES', 3, 'CONTINUOUS']]) { p(0, 'LAYER'); p(2, nm); p(70, 0); p(62, col); p(6, lt); }
  p(0, 'ENDTAB'); p(0, 'ENDSEC');
  p(0, 'SECTION'); p(2, 'ENTITIES');
  const f = (x) => (Math.abs(x) < 1e-9 ? 0 : +x.toFixed(4));
  for (const e of ents) {
    if (e.t === 'line') { p(0, 'LINE'); p(8, e.layer); p(10, f(e.a[0])); p(20, f(e.a[1])); p(30, 0); p(11, f(e.b[0])); p(21, f(e.b[1])); p(31, 0); }
    else if (e.t === 'text') { p(0, 'TEXT'); p(8, e.layer); p(10, f(e.p[0])); p(20, f(e.p[1])); p(30, 0); p(40, e.h); p(1, e.s.replace(/°/g, '%%d')); if (e.rot) p(50, e.rot); }
  }
  p(0, 'ENDSEC'); p(0, 'EOF');
  return o.join('\r\n') + '\r\n';
}

// ---------- PDF (וקטורי, A3 לרוחב כמו דף השרטוט של מוגלי) ----------
// גופנים מוטמעים: goth (דמוי Century Gothic) לערכים ומידות, heb (דמוי Arial, כולל עברית) לכותרות בעברית
const isHeb = (c) => c >= 0x590 && c <= 0x5ff;
// סידור ויזואלי פשוט (bidi) לשורה אחת: מחזיר רצף תווים בסדר שבו הם מצוירים משמאל לימין
function visual(s) {
  s = String(s); const cs = [...s];
  if (!cs.some((ch) => isHeb(ch.codePointAt(0)))) return s;
  const cls = cs.map((ch, i) => { const c = ch.codePointAt(0); if (isHeb(c)) return 'R'; if (/[A-Za-z0-9\u00b0\u00b2\u00b3]/.test(ch)) return 'L'; if (/[±+\-]/.test(ch) && /[0-9]/.test(cs[i + 1] || '')) return 'L'; return 'N'; });
  // ניטרלי בין שני L (כמו נקודה עשרונית, x, /) נשאר L
  for (let i = 0; i < cls.length; i++) if (cls[i] === 'N') { let a = i - 1; while (a >= 0 && cls[a] === 'N') a--; let b = i + 1; while (b < cls.length && cls[b] === 'N') b++; cls[i] = a >= 0 && b < cls.length && cls[a] === 'L' && cls[b] === 'L' ? 'L' : 'R'; }
  const runs = []; for (let i = 0; i < cs.length; i++) { const l = runs[runs.length - 1]; if (l && l.t === cls[i]) l.s.push(cs[i]); else runs.push({ t: cls[i], s: [cs[i]] }); }
  const mir = { '(': ')', ')': '(', '[': ']', ']': '[', '<': '>', '>': '<' };
  return runs.reverse().map((r) => (r.t === 'R' ? r.s.reverse().map((ch) => mir[ch] || ch) : r.s).join('')).join('');
}
class Pdf {
  constructor(size = [1190.55, 841.89]) { this.pages = []; this.images = []; this.W = size[0]; this.H = size[1]; }
  static async loadFonts(base = './fonts/') {
    if (Pdf.F) return Pdf.F;
    const m = await (await fetch(base + 'metrics.json')).json();
    for (const k of Object.keys(m)) m[k].bytes = new Uint8Array(await (await fetch(base + m[k].file)).arrayBuffer());
    try { const r = await fetch(base + 'mogli-logo.jpg'); if (r.ok) Pdf.logo = { jpeg: new Uint8Array(await r.arrayBuffer()), w: 603, h: 189 }; } catch (e) {}
    Pdf.F = m; return m;
  }
  page() { this.cur = { ops: [], imgs: [] }; this.pages.push(this.cur); return this; }
  o(s) { this.cur.ops.push(s); return this; }
  n(x) { return (+x).toFixed(2); }
  lw(w) { return this.o(`${this.n(w)} w`); }
  color(c) { return this.o(`${c.map((x) => (x / 255).toFixed(3)).join(' ')} RG ${c.map((x) => (x / 255).toFixed(3)).join(' ')} rg`); }
  fill(c) { return this.o(`${c.map((x) => (x / 255).toFixed(3)).join(' ')} rg`); }
  dash(on) { return this.o(on ? `[${on.join(' ')}] 0 d` : '[] 0 d'); }
  line(a, b) { return this.o(`${this.n(a[0])} ${this.n(a[1])} m ${this.n(b[0])} ${this.n(b[1])} l S`); }
  poly(P, close, fill) { if (!P.length) return this; let s = `${this.n(P[0][0])} ${this.n(P[0][1])} m`; for (let i = 1; i < P.length; i++) s += ` ${this.n(P[i][0])} ${this.n(P[i][1])} l`; return this.o(s + (fill ? ' h f' : close ? ' h S' : ' S')); }
  rect(x, y, w, h, fill) { return this.o(`${this.n(x)} ${this.n(y)} ${this.n(w)} ${this.n(h)} re ${fill ? 'f' : 'S'}`); }
  // מפרק מחרוזת (בסדר ויזואלי) לקטעים לפי גופן — תו שאין בגופן המבוקש עובר לגופן השני
  static segs(s, font) {
    const F = Pdf.F; const out = []; const other = font === 'heb' ? 'goth' : 'heb';
    for (const ch of visual(s)) {
      const c = ch.codePointAt(0); let f = font; let g = F[f].cmap[c];
      if (g === undefined) { f = other; g = F[f].cmap[c]; } if (g === undefined) { f = font; g = F[f].cmap[63] || 0; }
      const l = out[out.length - 1]; if (l && l.f === f) l.g.push(g); else out.push({ f, g: [g] });
    }
    return out;
  }
  static tw(s, size, font = 'goth') { let w = 0; for (const sg of Pdf.segs(s, font)) for (const g of sg.g) w += Pdf.F[sg.f].w[g] || 0; return (w * size) / 1000; }
  text(s, x, y, size = 8, opts = {}) {
    s = String(s ?? ''); if (!s) return this; const font = opts.font || 'goth';
    const a = ((opts.rot || 0) * Math.PI) / 180; const w = Pdf.tw(s, size, font);
    const ax = opts.align === 'c' ? -w / 2 : opts.align === 'r' ? -w : 0; const ay = opts.mid ? -size * 0.35 : 0;
    const c = Math.cos(a), sn = Math.sin(a); const X = x + ax * c - ay * sn, Y = y + ax * sn + ay * c;
    let body = ''; for (const sg of Pdf.segs(s, font)) body += `/${sg.f === 'heb' ? 'FH' : 'FG'} ${size} Tf <${sg.g.map((g) => g.toString(16).padStart(4, '0')).join('')}> Tj `;
    const bold = opts.bold ? `2 Tr ${(size * 0.035).toFixed(3)} w ` : '';
    return this.o(`q BT ${bold}${c.toFixed(4)} ${sn.toFixed(4)} ${(-sn).toFixed(4)} ${c.toFixed(4)} ${this.n(X)} ${this.n(Y)} Tm ${body}ET Q`);
  }
  image(jpeg, w, h, x, y, dw, dh) { const id = 'Im' + (this.images.length + 1); this.images.push({ id, jpeg, w, h }); this.cur.imgs.push(id); return this.o(`q ${this.n(dw)} 0 0 ${this.n(dh)} ${this.n(x)} ${this.n(y)} cm /${id} Do Q`); }
  // חץ מידה: קו עם ראשי חצים ומלל במרכז
  dim(a, b, off, label, opts = {}) {
    const d = D2.norm(D2.sub(b, a)); const nrm = D2.left(d); const o = D2.mul(nrm, off);
    const A = D2.add(a, o), B = D2.add(b, o); const ex = D2.mul(nrm, Math.sign(off) * 3);
    this.lw(0.4).color([0, 0, 0]);
    this.line(D2.add(a, D2.mul(nrm, Math.sign(off) * 2)), D2.add(A, ex)); this.line(D2.add(b, D2.mul(nrm, Math.sign(off) * 2)), D2.add(B, ex));
    this.line(A, B);
    const ah = (P, dir) => { const q = D2.add(P, D2.mul(dir, 7)); this.poly([P, D2.add(q, D2.mul(nrm, 1.6)), D2.sub(q, D2.mul(nrm, 1.6))], true, true); };
    ah(A, d); ah(B, D2.mul(d, -1));
    let rot = deg(Math.atan2(d[1], d[0])); if (rot > 90.01 || rot < -89.99) rot += 180;
    // המלל תמיד בצד החיצוני של קו המידה, לא חוצה אותו
    const sz = opts.size || 11; const ra = (rot * Math.PI) / 180; const up = [-Math.sin(ra), Math.cos(ra)]; const outw = D2.mul(nrm, Math.sign(off) || 1);
    const mid = D2.mul(D2.add(A, B), 0.5); const tp = D2.add(mid, D2.mul(outw, D2.dot(up, outw) > 0 ? 2.5 : 2.5 + sz * 0.74));
    this.text(label, tp[0], tp[1], sz, { align: 'c', rot });
    return this;
  }
  bytes() {
    const enc = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); u[i] = c < 256 ? c : 63; } return u; };
    const parts = []; const offs = []; let pos = 0; const push = (u) => { parts.push(u); pos += u.length; };
    const objs = []; const F = Pdf.F;
    // גופן Type0/CIDFontType2 עם Identity-H: מזהה התו = מספר הגליף
    let nx = 3; const fontRef = {};
    for (const [key, tag] of [['heb', 'FH'], ['goth', 'FG']]) {
      const m = F[key]; const base = nx; nx += 5; fontRef[tag] = base;
      const inv = {}; for (const [u, g] of Object.entries(m.cmap)) if (inv[g] === undefined) inv[g] = +u;
      const bf = Object.entries(inv).map(([g, u]) => `<${(+g).toString(16).padStart(4, '0')}> <${u.toString(16).padStart(4, '0')}>`);
      let cm = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n';
      for (let i = 0; i < bf.length; i += 100) { const ch = bf.slice(i, i + 100); cm += `${ch.length} beginbfchar\n${ch.join('\n')}\nendbfchar\n`; }
      cm += 'endcmap CMapName currentdict /CMap defineresource pop end end';
      objs[base] = `<< /Type /Font /Subtype /Type0 /BaseFont /${m.name} /Encoding /Identity-H /DescendantFonts [${base + 1} 0 R] /ToUnicode ${base + 4} 0 R >>`;
      objs[base + 1] = `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${m.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${base + 2} 0 R /CIDToGIDMap /Identity /DW 500 /W [0 [${m.w.join(' ')}]] >>`;
      objs[base + 2] = `<< /Type /FontDescriptor /FontName /${m.name} /Flags 32 /FontBBox [${m.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${m.asc} /Descent ${m.dsc} /CapHeight ${m.cap} /StemV 80 /FontFile2 ${base + 3} 0 R >>`;
      objs[base + 3] = { dict: `/Length1 ${m.bytes.length}`, stream: m.bytes };
      objs[base + 4] = { stream: enc(cm) };
    }
    const imgBase = nx; const pageBase = imgBase + this.images.length; const np = this.pages.length;
    objs[1] = `<< /Type /Catalog /Pages 2 0 R >>`;
    objs[2] = `<< /Type /Pages /Kids [${this.pages.map((_, i) => `${pageBase + i * 2} 0 R`).join(' ')}] /Count ${np} >>`;
    const xo = this.images.map((im, i) => `/${im.id} ${imgBase + i} 0 R`).join(' ');
    this.pages.forEach((pg, i) => {
      objs[pageBase + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.n(this.W)} ${this.n(this.H)}] /Resources << /Font << /FH ${fontRef.FH} 0 R /FG ${fontRef.FG} 0 R >> /XObject << ${xo} >> >> /Contents ${pageBase + i * 2 + 1} 0 R >>`;
      objs[pageBase + i * 2 + 1] = { stream: enc(pg.ops.join('\n')) };
    });
    this.images.forEach((im, i) => { objs[imgBase + i] = { dict: `/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, stream: im.jpeg }; });
    push(enc('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
    for (let i = 1; i < objs.length; i++) {
      offs[i] = pos; const ob = objs[i];
      if (typeof ob === 'string') push(enc(`${i} 0 obj\n${ob}\nendobj\n`));
      else { push(enc(`${i} 0 obj\n<< ${ob.dict ? ob.dict + ' ' : ''}/Length ${ob.stream.length} >>\nstream\n`)); push(ob.stream); push(enc('\nendstream\nendobj\n')); }
    }
    const xref = pos; let x = `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < objs.length; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    x += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`; push(enc(x));
    const out = new Uint8Array(pos); let k = 0; for (const u of parts) { out.set(u, k); k += u.length; } return out;
  }
}

// קנה מידה סטנדרטי שמתאים לחלון
const SCALES = [5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 25, 1 / 50, 1 / 100, 1 / 200];
const MM = 72 / 25.4; // נקודות PDF למ"מ
function pickScale(need) { for (const s of SCALES) if (s <= need) return s; return SCALES[SCALES.length - 1]; }
const scaleTxt = (s) => (s >= 1 ? `${s}:1` : `1:${Math.round(1 / s)}`);

export function installSheet(P) {
  // ======================= פעולה: פח מכופף =======================
  P.op_sheet = function () {
    const me = this; let t = me._sheetT || 2, r0 = me._sheetR ?? 2, k0 = me._sheetK || 0.44, w = me._sheetW || 100, mode = 'out', auto = me._sheetAuto ?? true;
    // Auto: כיפוף באוויר — פתיחת מטריצה V לפי העובי, רדיוס פנימי ≈ 0.156·V, ו-K לפי DIN 6935 מתוך R/t
    const R = () => (auto ? rAuto(t) : r0); const K = () => (auto ? kAuto(R(), t) : k0);
    // לחיצה על Sheet Metal בלי בחירה: בוחרים לבד את קווי הפרופיל (השרשרת הפתוחה האחרונה שצוירה)
    if (!me.sel.some((s) => s.kind === 'curve')) { const auto0 = me.autoProfile(); if (auto0) { me.sel = auto0; me.softSel = true; } }
    const pick = () => {
      const cs = me.sel.filter((s) => s.kind === 'curve'); if (!cs.length) return { err: 'Draw the profile lines first (e.g. an L for an angle)' };
      const skId = cs[0].skId; if (cs.some((s) => s.skId !== skId)) return { err: 'All lines must be in one sketch' };
      const sk = me.sk(skId); const curves = cs.map((s) => sk.curves.find((c) => c.id === s.cid)).filter(Boolean);
      if (curves.some((c) => c.t !== 'line')) return { err: 'Use straight lines only' };
      const ch = chainOf(curves, 1e-3); if (!ch || ch.err) return { err: ch ? ch.err : 'Select lines' };
      return { sk, pts: ch.pts };
    };
    const geom = () => {
      const p = pick(); if (p.err) throw new Error(p.err);
      let sum = 0; for (let i = 0; i < p.pts.length - 2; i++) sum += Math.sign(D2.cross(D2.sub(p.pts[i + 1], p.pts[i]), D2.sub(p.pts[i + 2], p.pts[i + 1])));
      let side = sum >= 0 ? 1 : -1; if (mode === 'in') side = -side;
      return { ...p, side, prof: sheetProfile(p.pts, side, t, R(), K()) };
    };
    const op = {
      title: 'Sheet Metal', icon: 'sheet', pickKinds: ['curve'], isZero: () => false,
      need: () => { const p = pick(); return p.err || ''; },
      fields: [
        { label: 'Thickness', unit: 'mm', get: () => t, set: (v) => { if (v > 0) t = me._sheetT = v; } },
        { label: 'Inner radius', unit: 'mm', get: () => +R().toFixed(3), set: (v) => { if (v >= 0) { r0 = me._sheetR = v; if (auto) { k0 = me._sheetK = +K().toFixed(3); auto = me._sheetAuto = false; } } } },
        { label: 'Length', unit: 'mm', get: () => w, set: (v) => { if (Math.abs(v) > 0) w = me._sheetW = v; } },
        { label: 'K-factor', unit: '', get: () => +K().toFixed(3), set: (v) => { if (v > 0 && v <= 0.5) { k0 = me._sheetK = v; if (auto) { r0 = me._sheetR = R(); auto = me._sheetAuto = false; } } } },
      ],
      chips: [{ label: 'Lines are', options: [['out', 'Outside'], ['in', 'Inside']], get: () => mode, set: (v) => { mode = v; } }, { label: 'Radius & K', options: [['auto', 'Auto'], ['manual', 'Manual']], get: () => (auto ? 'auto' : 'manual'), set: (v) => { if (v === 'manual' && auto) { r0 = me._sheetR = R(); k0 = me._sheetK = +K().toFixed(3); } auto = me._sheetAuto = v === 'auto'; } }],
      gizmo: () => { let g; try { g = geom(); } catch (e) { return null; } const m = D2.mul(D2.add(g.pts[0], g.pts[1]), 0.5); return { kind: 'arrow', origin: toWorld(g.sk.frame, m[0], m[1]), dir: g.sk.frame.n, value: () => w, set: (v) => { if (Math.abs(v) > 0.01) w = me._sheetW = v; } }; },
      compute: () => {
        if (pick().err) return null;
        const g = geom(); const cs = csOf([[g.prof.poly]]);
        const tool = extrudeCS(cs, g.sk.frame, 0, w);
        const bodies = me.cloneBodies(); const id = me.newId('b');
        bodies.push({ id, name: 'Bent part ' + (bodies.filter((b) => b.sheet).length + 1), mf: tool, sheet: { frame: g.sk.frame, pts: g.pts, side: g.side, t, r: R(), k: K(), auto, w, vol: g.prof.area * Math.abs(w) } });
        return { bodies, ghosts: [{ mf: tool, kind: 'add' }] };
      },
      after: () => { const p = pick(); if (!p.err) p.sk.hidden = true; },
    };
    return op;
  };

  // השרשרת הפתוחה של קווים ישרים שנוצרה אחרונה בסקיצה גלויה
  P.autoProfile = function () {
    const sks = this.doc.sketches.filter((sk) => !sk.hidden);
    for (let si = sks.length - 1; si >= 0; si--) {
      const sk = sks[si]; const lines = sk.curves.filter((c) => c.t === 'line'); if (!lines.length) continue;
      const key = (p) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`; const par = new Map();
      const f = (x) => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
      for (const c of lines) for (const p of [c.a, c.b]) if (!par.has(key(p))) par.set(key(p), key(p));
      for (const c of lines) par.set(f(key(c.a)), f(key(c.b)));
      const comps = new Map(); lines.forEach((c, i) => { const r = f(key(c.a)); if (!comps.has(r)) comps.set(r, { cs: [], last: -1 }); const g = comps.get(r); g.cs.push(c); g.last = Math.max(g.last, sk.curves.indexOf(c)); });
      const ok = [...comps.values()].filter((g) => { const ch = chainOf(g.cs, 1e-3); return ch && !ch.err && ch.pts.length >= 2; }).sort((a, b) => b.last - a.last);
      if (ok.length) return ok[0].cs.map((c) => ({ kind: 'curve', skId: sk.id, cid: c.id }));
    }
    return null;
  };

  // ======================= עריכת חלק פח קיים: עובי, רדיוס, K, אורך ואורכי הכנפיים =======================
  P.op_sheetEdit = function (opts) {
    const me = this; const b0 = me.doc.bodies.find((b) => b.id === opts.bodyId); const sh = b0 && me.sheetOf(b0);
    if (!sh) { me.toast('This part was changed after it was bent — it can not be edited as sheet metal'); return null; }
    if (sh.modified) { me.toast('This part has holes or cuts — edit it before adding them (Undo), or they will be lost'); return null; }
    const shift = sh.shift; // אם החלק הוזז אחרי שנוצר — שומרים על ההזזה
    let t = sh.t, r0 = sh.r, k0 = sh.k, w = sh.w, auto = !!sh.auto;
    const L = sh.prof.L.slice(); const d = sh.prof.d.map((x) => x.slice());
    const R = () => (auto ? rAuto(t) : r0); const K = () => (auto ? kAuto(R(), t) : k0);
    // הכיפוף הראשון נשאר במקום: כנף 1 מתקצרת מהקצה החופשי שלה, השאר מהצד השני
    const pts = () => {
      if (L.length === 1) return [sh.pts[0].slice(), D2.add(sh.pts[0], D2.mul(d[0], L[0]))];
      const P2 = [D2.sub(sh.pts[1], D2.mul(d[0], L[0])), sh.pts[1].slice()]; for (let i = 1; i < L.length; i++) P2.push(D2.add(P2[i], D2.mul(d[i], L[i]))); return P2;
    };
    const flanges = L.map((_, i) => ({ label: L.length === 1 ? 'Width' : `Flange ${i + 1}`, unit: 'mm', get: () => +L[i].toFixed(3), set: (v) => { if (v > 0) L[i] = v; } }));
    const build = () => { const P2 = pts(); const prof = sheetProfile(P2, sh.side, t, R(), K()); let mf = extrudeCS(csOf([[prof.poly]]), sh.frame, 0, w); if (shift.some((x) => Math.abs(x) > 1e-6)) mf = mf.translate(shift); return { P2, prof, mf }; };
    return {
      title: 'Edit Sheet Metal', icon: 'sheet', pickKinds: [], isZero: () => false,
      fields: [
        { label: 'Length', unit: 'mm', get: () => +Math.abs(w).toFixed(3), set: (v) => { if (v > 0) w = Math.sign(w || 1) * v; } },
        ...flanges,
        { label: 'Thickness', unit: 'mm', get: () => t, set: (v) => { if (v > 0) t = v; } },
        { label: 'Inner radius', unit: 'mm', get: () => +R().toFixed(3), set: (v) => { if (v >= 0) { r0 = v; if (auto) { k0 = +K().toFixed(3); auto = false; } } } },
        { label: 'K-factor', unit: '', get: () => +K().toFixed(3), set: (v) => { if (v > 0 && v <= 0.5) { k0 = v; if (auto) { r0 = R(); auto = false; } } } },
      ],
      chips: [{ label: 'Radius & K', options: [['auto', 'Auto'], ['manual', 'Manual']], get: () => (auto ? 'auto' : 'manual'), set: (v) => { if (v === 'manual' && auto) { r0 = R(); k0 = +K().toFixed(3); } auto = v === 'auto'; } }],
      gizmo: () => { const P2 = pts(); const m = D2.mul(D2.add(P2[0], P2[1]), 0.5); const o = toWorld(sh.frame, m[0], m[1]); const n = sh.frame.n; const sg = Math.sign(w || 1); return { kind: 'arrow', origin: [o[0] + shift[0], o[1] + shift[1], o[2] + shift[2]], dir: [n[0] * sg, n[1] * sg, n[2] * sg], value: () => Math.abs(w), set: (v) => { if (v > 0.01) w = sg * v; } }; },
      compute: () => {
        const g = build(); const bodies = me.cloneBodies(); const i = bodies.findIndex((b) => b.id === b0.id); if (i < 0) return null;
        bodies[i] = { ...bodies[i], mf: g.mf, sheet: { frame: sh.frame, pts: g.P2, side: sh.side, t, r: R(), k: K(), auto, w, vol: g.prof.area * Math.abs(w) } };
        return { bodies, ghosts: [{ mf: g.mf, kind: 'add' }] };
      },
    };
  };

  // ======================= תוכניות ייצור =======================
  // חלק פח: בודקים שהגוף עדיין חלק הפח (מותר חורים וחיתוכים — לא הגדלה, לא סיבוב)
  const _shc = new WeakMap();
  P.sheetOf = function (b) {
    const s = b.sheet; if (!s) return null;
    if (_shc.has(b.mf) && _shc.get(b.mf).s === s) return _shc.get(b.mf).r;
    let r = null;
    try {
      const prof = sheetProfile(s.pts, s.side, s.t, s.r, s.k); const v = b.mf.volume();
      if (v <= s.vol * 1.0005 && v >= s.vol * 0.2) {
        const ideal = extrudeCS(csOf([[prof.poly]]), s.frame, 0, s.w).boundingBox(); const cur = b.mf.boundingBox();
        const shift = [0, 1, 2].map((i) => cur.min[i] - ideal.min[i]);
        const same = [0, 1, 2].every((i) => Math.abs((cur.max[i] - cur.min[i]) - (ideal.max[i] - ideal.min[i])) < 0.05);
        if (same || v < s.vol * 0.9995) r = { ...s, prof, shift: same ? shift : [0, 0, 0], modified: v < s.vol * 0.9995 };
      }
    } catch (e) { r = null; }
    _shc.set(b.mf, { s, r }); return r;
  };

  // פריסה אמיתית: ממפים כל נקודה של הגוף אל הפח השטוח (x לאורך הציר הנייטרלי, y לאורך השיחול)
  // ולוקחים את גבול הפאה שעליה צוירו הקווים — כך יוצאים קו המתאר, חורים וחיתוכים
  P.flatLoops = function (b, sh) {
    const pr = sh.prof, s = sh, f = s.frame; const n = pr.d.length; const sgw = Math.sign(s.w) || 1;
    const Xs = []; let acc = 0; for (let i = 0; i < n; i++) { Xs.push(acc); acc += pr.S[i] + (i < n - 1 ? pr.bends[i].ba : 0); }
    const st = (i) => (i === 0 ? 0 : D2.dot(D2.sub(pr.bends[i - 1].C, pr.pts[i]), pr.d[i]));
    const eps = Math.max(0.01, s.t * 0.01);
    const map = (P3) => {
      const p = [P3[0] - sh.shift[0] - f.o[0], P3[1] - sh.shift[1] - f.o[1], P3[2] - sh.shift[2] - f.o[2]];
      const q = [p[0] * f.u[0] + p[1] * f.u[1] + p[2] * f.u[2], p[0] * f.v[0] + p[1] * f.v[1] + p[2] * f.v[2]]; const wc = p[0] * f.n[0] + p[1] * f.n[1] + p[2] * f.n[2];
      let best = null;
      for (let i = 0; i < n; i++) {
        const rel = D2.sub(q, pr.pts[i]); const sv = D2.dot(rel, pr.d[i]); const o = D2.dot(rel, pr.nl[i]); const s0 = st(i);
        if (sv < s0 - eps || sv > s0 + pr.S[i] + eps) continue;
        const c = { x: Xs[i] + Math.min(pr.S[i], Math.max(0, sv - s0)), off: Math.abs(o) }; if (!best || c.off < best.off) best = c;
      }
      for (let i = 0; i < n - 1; i++) {
        const bd = pr.bends[i]; const RA = bd.sg * s.side * s.t <= 0 ? s.r : s.r + s.t; const rel = D2.sub(q, bd.C); const rho = D2.len(rel);
        const a1 = Math.atan2(-pr.nl[i][1] * bd.sg, -pr.nl[i][0] * bd.sg); let phi = (Math.atan2(rel[1], rel[0]) - a1) * bd.sg;
        while (phi < -Math.PI) phi += 2 * Math.PI; while (phi > Math.PI) phi -= 2 * Math.PI;
        if (phi < -1e-3 || phi > bd.th + 1e-3) continue;
        const c = { x: Xs[i] + pr.S[i] + (Math.min(bd.th, Math.max(0, phi)) / bd.th) * bd.ba, off: Math.abs(rho - RA) }; if (!best || c.off < best.off) best = c;
      }
      return best && best.off < eps ? [best.x, wc * sgw] : null;
    };
    const m = b.mf.getMesh(); const np = m.numProp, vp = m.vertProperties, tv = m.triVerts; const nv = vp.length / np;
    const fm = new Array(nv); for (let i = 0; i < nv; i++) fm[i] = map([vp[i * np], vp[i * np + 1], vp[i * np + 2]]);
    // מיזוג קודקודים כפולים (אותו מקום) כדי שהגבול ייסגר
    const kk = (P2) => `${Math.round(P2[0] * 200)},${Math.round(P2[1] * 200)}`; const id = new Map(); const pt = [];
    const vid = (i) => { const k = kk(fm[i]); if (!id.has(k)) { id.set(k, pt.length); pt.push(fm[i]); } return id.get(k); };
    const cnt = new Map();
    for (let t = 0; t < tv.length; t += 3) {
      const a = tv[t], c = tv[t + 1], d = tv[t + 2]; if (!fm[a] || !fm[c] || !fm[d]) continue;
      const A = vid(a), B = vid(c), Cc = vid(d); if (A === B || B === Cc || A === Cc) continue;
      for (const [x, y] of [[A, B], [B, Cc], [Cc, A]]) { const k = x < y ? `${x}_${y}` : `${y}_${x}`; cnt.set(k, (cnt.get(k) || 0) + 1); }
    }
    const adj = new Map(); const add = (x, y) => { if (!adj.has(x)) adj.set(x, []); adj.get(x).push(y); };
    for (const [k, c] of cnt) if (c === 1) { const [x, y] = k.split('_').map(Number); add(x, y); add(y, x); }
    const used = new Set(); const loops = [];
    for (const s0 of adj.keys()) {
      if (used.has(s0)) continue; const lp = [s0]; used.add(s0); let prev = -1, cur = s0;
      for (;;) { const nx = (adj.get(cur) || []).find((v) => v !== prev && !used.has(v)); if (nx === undefined) break; used.add(nx); lp.push(nx); prev = cur; cur = nx; }
      if (lp.length >= 3) {
        // איחוד נקודות על אותו קו ישר
        let P2 = lp.map((i) => pt[i]); const out = [];
        for (let i = 0; i < P2.length; i++) { const a = P2[(i - 1 + P2.length) % P2.length], c = P2[i], d = P2[(i + 1) % P2.length]; { const u1 = D2.sub(c, a), u2 = D2.sub(d, c); if (Math.abs(D2.cross(u1, u2)) > 1e-4 * D2.len(u1) * D2.len(u2) || D2.dot(u1, u2) < 0) out.push(c); } }
        loops.push(out.length >= 3 ? out : P2);
      }
    }
    if (!loops.length) return null;
    loops.sort((a, c) => Math.abs(polyArea(c)) - Math.abs(polyArea(a)));
    const outer = loops[0]; const holes = loops.slice(1).filter((l) => Math.abs(polyArea(l)) > 1e-4).map((l) => {
      const c = l.reduce((s2, p) => D2.add(s2, p), [0, 0]).map((v) => v / l.length); const rs = l.map((p) => D2.len(D2.sub(p, c))); const mr = rs.reduce((x, y) => x + y, 0) / rs.length;
      const round = l.length >= 8 && rs.every((r2) => Math.abs(r2 - mr) < Math.max(0.05, mr * 0.04));
      let mn = [Infinity, Infinity], mx = [-Infinity, -Infinity]; for (const p of l) { mn = [Math.min(mn[0], p[0]), Math.min(mn[1], p[1])]; mx = [Math.max(mx[0], p[0]), Math.max(mx[1], p[1])]; }
      return { loop: l, c: round ? c : [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2], d: round ? 2 * mr : null, w: mx[0] - mn[0], h: mx[1] - mn[1] };
    });
    return { outer, holes };
  };
  // DXF: פח → פריסה שטוחה עם קווי כיפוף; גוף אחר → קו המתאר של הפאה השטוחה הגדולה (פלטה)
  P.dxfOf = function (b) {
    const sh = this.sheetOf(b); const E = [];
    if (sh) {
      const L = sh.prof.flatL, W = Math.abs(sh.w);
      const fl = sh.modified ? this.flatLoops(b, sh) : null;
      if (fl) { for (const l of [fl.outer, ...fl.holes.map((h2) => h2.loop)]) for (let i = 0; i < l.length; i++) E.push({ t: 'line', layer: 'CUT', a: l[i], b: l[(i + 1) % l.length] }); }
      else for (const [a, c] of [[[0, 0], [L, 0]], [[L, 0], [L, W]], [[L, W], [0, W]], [[0, W], [0, 0]]]) E.push({ t: 'line', layer: 'CUT', a, b: c });
      for (const ln of sh.prof.lines) {
        E.push({ t: 'line', layer: 'BEND', a: [ln.x, 0], b: [ln.x, W] });
        E.push({ t: 'text', layer: 'NOTES', p: [ln.x - 1.5, W * 0.1], h: Math.min(4, W / 25), rot: 90, s: `${ln.b.up ? 'UP' : 'DOWN'} ${fmt(deg(ln.b.th), 1)}° R${fmt(sh.r, 2)}` });
      }
      const tag = b.part && /^[\x20-\x7e]+$/.test(b.part.name) ? b.part.name : null;
      if (tag) E.push({ t: 'text', layer: 'NOTES', p: [Math.min(5, L * 0.05), Math.min(5, W * 0.1)], h: Math.max(2, Math.min(8, W / 12)), rot: 0, s: tag });
      return { text: dxfDoc(E), kind: 'flat', L, W };
    }
    const bv = this.scene.bodyViews.get(b.id); if (!bv) return null;
    let best = null;
    for (const f of bv.info.faces) if (f.planar && (!best || f.area > best.area)) best = f;
    if (best) best = { loops: faceLoops(bv.pos, bv.tris, best.tris, frameFor(best.normal, best.point)) };
    if (!best) return null;
    let mn = [Infinity, Infinity]; for (const l of best.loops) for (const p of l) { mn = [Math.min(mn[0], p[0]), Math.min(mn[1], p[1])]; }
    for (const l of best.loops) for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; E.push({ t: 'line', layer: 'CUT', a: D2.sub(p, mn), b: D2.sub(q, mn) }); }
    const tag = b.part && /^[\x20-\x7e]+$/.test(b.part.name) ? b.part.name : null;
    if (tag) E.push({ t: 'text', layer: 'NOTES', p: [5, 5], h: 5, rot: 0, s: tag });
    return { text: dxfDoc(E), kind: 'face' };
  };

  // תמונה איזומטרית של גוף אחד (JPEG על רקע לבן)
  P.isoShot = async function (b, W = 720, H = 480) {
    const S = this.scene; const bv = S.bodyViews.get(b.id); if (!bv) return null;
    const save = { yaw: S.yaw, pitch: S.pitch, t: S.target.clone(), h: S.viewH }; const vis = [];
    for (const [id, v] of S.bodyViews) { vis.push([v, v.group.visible]); v.group.visible = id === b.id; }
    // בוחרים זווית מבט לפי המצלמה האמיתית: החלק גדול וממלא, ובפח — רואים גם את הפרופיל המכופף
    let best = -1, by = S.yaw; const pos = bv.pos; const stp = Math.max(3, Math.floor(pos.length / 3 / 1500) * 3);
    const sn = b.sheet && b.sheet.frame && b.sheet.frame.n ? new THREE.Vector3(...b.sheet.frame.n).normalize() : null; const dir = new THREE.Vector3(); const pq = new THREE.Vector3();
    for (let k = 0; k < 8; k++) {
      S.yaw = (k * Math.PI) / 4 + Math.PI / 8; S.pitch = 0.5; S.updateCamera(); const iq = S.camera.quaternion.clone().invert();
      let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
      for (let i = 0; i < pos.length; i += stp) { pq.set(pos[i], pos[i + 1], pos[i + 2]).applyQuaternion(iq); mnx = Math.min(mnx, pq.x); mxx = Math.max(mxx, pq.x); mny = Math.min(mny, pq.y); mxy = Math.max(mxy, pq.y); }
      const w2 = mxx - mnx, h2 = mxy - mny; let sc = Math.min(w2 / 1.5, h2) * Math.min(w2, h2 * 1.5);
      if (sn) { S.camera.getWorldDirection(dir); sc *= 0.3 + Math.abs(dir.dot(sn)); }
      if (sc > best) { best = sc; by = S.yaw; }
    }
    // התאמה הדוקה לפי הקודקודים עצמם, ובהתחשב בחיתוך של התמונה מהמסך (אייפד לאורך / לרוחב)
    S.yaw = by; S.pitch = 0.5; S.updateCamera();
    const inv = S.camera.quaternion.clone().invert(); const q = new THREE.Vector3();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = 0;
    for (let i = 0; i < pos.length; i += 3) { q.set(pos[i], pos[i + 1], pos[i + 2]).applyQuaternion(inv); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); z0 += q.z; }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; z0 /= pos.length / 3;
    S.target.copy(new THREE.Vector3(cx, cy, z0).applyQuaternion(S.camera.quaternion));
    const A = W / H, a = S.w / S.h; const need = Math.max(y1 - y0, (x1 - x0) / A, 1) * 1.12;
    S.viewH = need / Math.min(1, a / A); S.updateCamera();
    const url = S.thumbnail(W, H);
    for (const [v, on] of vis) v.group.visible = on; S.yaw = save.yaw; S.pitch = save.pitch; S.target.copy(save.t); S.viewH = save.h; S.updateCamera(); S.needs = true;
    const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = url; });
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0);
    const bin = atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return { jpeg: u, w: W, h: H };
  };

  // ---------- נתונים לטבלת הכותרת ----------
  P.partStats = function (b) {
    const m = b.mf.getMesh(); const np = m.numProp, vp = m.vertProperties, tv = m.triVerts; let A = 0, V = 0;
    for (let i = 0; i < tv.length; i += 3) {
      const a = tv[i] * np, c = tv[i + 1] * np, d = tv[i + 2] * np;
      const ux = vp[c] - vp[a], uy = vp[c + 1] - vp[a + 1], uz = vp[c + 2] - vp[a + 2], wx = vp[d] - vp[a], wy = vp[d + 1] - vp[a + 1], wz = vp[d + 2] - vp[a + 2];
      const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx; A += Math.hypot(cx, cy, cz) / 2;
      V += (vp[a] * (vp[c + 1] * vp[d + 2] - vp[c + 2] * vp[d + 1]) - vp[a + 1] * (vp[c] * vp[d + 2] - vp[c + 2] * vp[d]) + vp[a + 2] * (vp[c] * vp[d + 1] - vp[c + 1] * vp[d])) / 6;
    }
    return { area: A, vol: Math.abs(V) };
  };
  const MATS = [['Aluminium 5052', '5052-O', 2.68], ['Aluminium 6061', 'Alloy 6061', 2.7], ['Aluminium 1050', 'AL 1050', 2.71], ['Steel', 'ST-37', 7.85], ['Galvanized steel', 'Galvanized', 7.85], ['Stainless 304', 'SS 304', 7.93], ['Stainless 316', 'SS 316', 8.0], ['Corten', 'Corten', 7.85]];
  const DEF_NOTES = 'כל המידות במ"מ\nטולרנס ±0.1 מ"מ';
  P.mfgSettings = function () {
    let g = {}; try { g = JSON.parse(localStorage.getItem('forma-mfg') || '{}'); } catch (e) {}
    const d = this.doc.mfg || {};
    return { project: d.project ?? this.doc.name ?? '', assembly: d.assembly ?? '', architect: d.architect ?? g.architect ?? '', color: d.color ?? '', mat: d.mat ?? g.mat ?? 0, notes: g.notes ?? DEF_NOTES, prefix: d.prefix ?? g.prefix ?? 'P', stepMode: g.stepMode ?? (g.step === false ? 'none' : 'model') };
  };
  // שם גנרי לכל חלק שעוד אין לו: P-01, P-02 ...
  P.ensurePartNames = function (list, prefix) {
    const used = new Set(this.doc.bodies.map((b) => b.part && b.part.name).filter(Boolean)); let n = 1;
    for (const b of list) {
      if (!b.part) b.part = { qty: 1 };
      if (!b.part.name) { let nm; do { nm = `${prefix || 'P'}-${String(n++).padStart(2, '0')}`; } while (used.has(nm)); b.part.name = nm; used.add(nm); }
      if (!(b.part.qty >= 1)) b.part.qty = 1;
    }
  };

  // ---------- טבלת הכותרת — אחד לאחד כמו דף ה-Production של מוגלי (A3) ----------
  P.titleBlock = function (pdf, t) {
    const H = pdf.H; const Y = (top) => H - top; // מידות נמדדו מלמעלה
    const x0 = 163.5, cw = 223.75, gap = 3, rh = 19.6, pitch = 22.6, firstTop = 815.6 - rh - 3 * pitch;
    const GREY = [216, 216, 216], INK = [0, 0, 0];
    const colX = (i) => x0 + i * (cw + gap);
    // שורה 1: עמודות 0-2 מאוחדות
    for (let r = 0; r < 4; r++) {
      const top = firstTop + r * pitch; pdf.fill(GREY);
      if (r === 0) { pdf.rect(colX(0), Y(top + rh), cw * 3 + gap * 2, rh, true); pdf.rect(colX(3), Y(top + rh), cw, rh, true); }
      else for (let c = 0; c < 4; c++) pdf.rect(colX(c), Y(top + rh), cw, rh, true);
    }
    const base = (r) => Y(firstTop + r * pitch + 14.6);
    const L = (r, c, s) => pdf.color(INK).text(s, colX(c) + cw - 3.5, base(r), 13, { font: 'heb', align: 'r' });
    const V = (r, c, s) => pdf.color(INK).text(s, colX(c) + 4.5, base(r), 12.5, { font: 'goth' });
    // ימין לשמאל, כמו במקור
    L(0, 3, 'שם פרוייקט'); V(0, 3, t.project); L(0, 2, 'קיים בהרכבה'); V(0, 0, t.assembly);
    L(1, 3, 'תאריך'); V(1, 3, t.date); L(1, 2, 'חומר'); V(1, 2, t.material); L(1, 1, 'שטח כללי'); V(1, 1, t.area); L(1, 0, 'פריסה/אורך'); V(1, 0, t.size);
    L(2, 3, 'שם חלק'); V(2, 3, t.name); L(2, 2, 'תיאור'); V(2, 2, t.desc); L(2, 1, 'גוון'); V(2, 1, t.color); L(2, 0, 'משקל ק"ג'); V(2, 0, t.weight);
    L(3, 3, 'אדריכל'); V(3, 3, t.architect); L(3, 2, 'עובי'); V(3, 2, t.thick); L(3, 1, 'תהליך ייצור'); V(3, 1, t.process); L(3, 0, 'כמות'); V(3, 0, t.qty);
    // צד שמאל: Production / A3 / הערות
    pdf.color(INK).text('Production', 83.4, Y(745.5), 22, { font: 'heb', align: 'c' }).text('A3', 83.4, Y(761.8), 10.9, { font: 'heb', align: 'c' });
    String(t.notes || '').split('\n').slice(0, 6).forEach((ln, i) => pdf.text(ln, 83.4, Y(775.6 + i * 10.4), 10.9, { font: 'heb', align: 'c' }));
    // לוגו
    if (Pdf.logo) pdf.image(Pdf.logo.jpeg, Pdf.logo.w, Pdf.logo.h, 1083.35, Y(797.17), 89.86, 28.17);
    // עמוד X מתוך Y
    const fy = Y(832.6); pdf.text('עמוד', 654.8, fy, 8.5, { font: 'heb', align: 'r' }).text(String(t.page), 617.2, fy, 12.5, { align: 'c' }).text('מתוך', 602.9, fy, 8.5, { font: 'heb', align: 'r' }).text(String(t.pages), 567.3, fy, 12.5, { align: 'c' });
  };

  // דף שרטוט לגוף אחד (A3 לרוחב)
  P.drawPage = async function (pdf, b, idx, total, S) {
    pdf.page();
    const sh = this.sheetOf(b); const mf = b.mf; const bb = mf.boundingBox();
    const size = [0, 1, 2].map((i) => bb.max[i] - bb.min[i]);
    const st = this.partStats(b); const mat = MATS[S.mat] || MATS[0];
    const sorted = [...size].sort((a, c) => c - a); const isPlate = !sh && sorted[2] > 0 && sorted[2] <= 50 && sorted[2] * 3 <= sorted[1];
    // עובי: בפח — עובי הפח; בכל חלק אחר — המידה הקטנה ביותר (עובי הלוח/החומר)
    const thick = sh ? sh.t : sorted[2] > 0 ? sorted[2] : null;
    const r0 = (v) => fmt(v, v >= 100 ? 0 : 1);
    const t = {
      project: S.project, assembly: S.assembly, architect: S.architect, color: S.color, notes: S.notes,
      date: new Date().toLocaleDateString('en-GB'), material: mat[1], area: fmt(st.area / 1e6, 3),
      size: sh ? `${r0(sh.prof.flatL)} x ${r0(Math.abs(sh.w))}` : isPlate ? `${r0(sorted[0])} x ${r0(sorted[1])}` : `${r0(size[0])} x ${r0(size[1])} x ${r0(size[2])}`,
      name: b.part.name, desc: sh || isPlate ? 'SHEETMETAL' : 'PART', weight: fmt((st.vol * mat[2]) / 1e6, 3) + 'kg',
      thick: thick ? fmt(thick, 2) : '', process: sh ? (sh.prof.lines.length ? 'LASER + BEND' : 'LASER') : isPlate ? 'LASER' : '', qty: String(b.part.qty), page: idx, pages: total,
    };
    this.titleBlock(pdf, t);
    const INK = [0, 0, 0]; const HEAD = 12;
    const iso = await this.isoShot(b);
    if (sh) {
      const pr = sh.prof;
      const box2 = (P2) => { let a = [Infinity, Infinity], c = [-Infinity, -Infinity]; for (const p of P2) { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1])]; c = [Math.max(c[0], p[0]), Math.max(c[1], p[1])]; } return { a, c, w: c[0] - a[0], h: c[1] - a[1] }; };
      const dimOut = (a, b2, dist, label, ctr) => { const nrm = D2.left(D2.norm(D2.sub(b2, a))); const out = D2.sub(D2.mul(D2.add(a, b2), 0.5), ctr); pdf.dim(a, b2, D2.dot(nrm, out) >= 0 ? dist : -dist, label); };
      // ---- מבט צד: הפרופיל המכופף ----
      const pb = box2([...pr.poly, ...pr.pts]);
      const sc1 = pickScale(Math.min(520 / (pb.w * MM || 1), 200 / (pb.h * MM || 1))); const k1 = sc1 * MM;
      const ox = 80 + (560 - pb.w * k1) / 2 - pb.a[0] * k1, oy = 540 + (220 - pb.h * k1) / 2 - pb.a[1] * k1; const T = (p) => [ox + p[0] * k1, oy + p[1] * k1];
      pdf.color(INK).text(`SIDE VIEW   SCALE ${scaleTxt(sc1).replace(':', ' : ')}`, 360, 800, HEAD, { align: 'c' });
      pdf.lw(1).color(INK).poly(pr.poly.map(T), true);
      const n = pr.pts.length - 1;
      for (let i = 0; i < n; i++) pdf.dim(T(pr.pts[i]), T(pr.pts[i + 1]), -sh.side * (20 + sh.t * k1), fmt(pr.L[i], 2));
      for (let i = 0; i < n - 1; i++) {
        const P0 = T(pr.pts[i + 1]); const bis = D2.norm(D2.add(D2.mul(pr.d[i], -1), pr.d[i + 1])); const q = D2.add(P0, D2.mul(bis, sh.t * k1 + 22));
        pdf.color(INK).text(`${fmt(180 - deg(pr.bends[i].th), 1)}°`, q[0], q[1], 11, { align: 'c', mid: true });
      }
      const outside = pr.bends.reduce((s, b2) => s + b2.sg, 0) * sh.side >= 0;
      pdf.color(INK).text(`t = ${fmt(sh.t, 2)}   R${fmt(sh.r, 2)} (inside)   K = ${fmt(sh.k, 3)}${sh.auto ? ' (DIN 6935)' : ''}   ${outside ? 'outside' : 'inside'} dimensions`, 360, 505, 10, { align: 'c' });
      // ---- פריסה שטוחה ----
      const L = pr.flatL, flatW = Math.abs(sh.w); const rot = flatW > L;
      const fw = rot ? flatW : L, fh = rot ? L : flatW;
      const sc2 = pickScale(Math.min(520 / (fw * MM), 230 / (fh * MM))); const k2 = sc2 * MM;
      const fx = 100 + (520 - fw * k2) / 2, fy = 175 + (250 - fh * k2) / 2;
      const F = (x, y) => (rot ? [fx + y * k2, fy + (L - x) * k2] : [fx + x * k2, fy + y * k2]);
      const ctr = F(L / 2, flatW / 2);
      pdf.color(INK).text(`FLAT PATTERN   SCALE ${scaleTxt(sc2).replace(':', ' : ')}`, 360, 470, HEAD, { align: 'c' });
      const fl = sh.modified ? this.flatLoops(b, sh) : null;
      if (fl) {
        pdf.lw(1).color(INK).poly(fl.outer.map((p2) => F(p2[0], p2[1])), true);
        fl.holes.forEach((h2, hi) => {
          pdf.lw(0.8).color(INK).poly(h2.loop.map((p2) => F(p2[0], p2[1])), true);
          const c2 = F(h2.c[0], h2.c[1]); const rr = h2.d ? (h2.d / 2) * k2 : (Math.max(h2.w, h2.h) * k2) / 2;
          // סימון מרכז (צלב קו-נקודה) + תווית קוטר/מידה
          const e = rr + 4; pdf.lw(0.3).dash([4, 1.5, 1, 1.5]).line([c2[0] - e, c2[1]], [c2[0] + e, c2[1]]).line([c2[0], c2[1] - e], [c2[0], c2[1] + e]).dash(null);
          const lbl = `${hi + 1}: ${h2.d ? `Ø${fmt(h2.d, 2)}` : `${fmt(rot ? h2.h : h2.w, 2)} x ${fmt(rot ? h2.w : h2.h, 2)}`}`;
          const a45 = [c2[0] + rr * 0.72, c2[1] + rr * 0.72], tip = [a45[0] + 10, a45[1] + 10];
          pdf.lw(0.4).line(a45, tip).line(tip, [tip[0] + Pdf.tw(lbl, 9) + 3, tip[1]]); pdf.text(lbl, tip[0] + 1.5, tip[1] + 2, 9);
        });
      } else pdf.lw(1).color(INK).poly([F(0, 0), F(L, 0), F(L, flatW), F(0, flatW)], true);
      pdf.lw(0.5).dash([8, 3, 2, 3]); for (const ln of pr.lines) pdf.line(F(ln.x, 0), F(ln.x, flatW)); pdf.dash(null);
      for (const ln of pr.lines) { const m = F(ln.x, flatW / 2); pdf.color(INK).text(`${ln.b.up ? 'UP' : 'DOWN'} ${fmt(deg(ln.b.th), 1)}° R${fmt(sh.r, 2)}`, m[0] + (rot ? 0 : -4), m[1] + (rot ? 4 : 0), 9, { rot: rot ? 0 : 90, align: 'c' }); }
      const nHx = fl && fl.holes.length ? Math.min(6, new Set(fl.holes.map((h2) => h2.c[0].toFixed(1))).size) : 0;
      dimOut(F(0, 0), F(L, 0), 20 + nHx * 17, fmt(L, 2), ctr); dimOut(F(0, 0), F(0, flatW), 20, fmt(flatW, 2), ctr);
      let lvl = 0; for (const ln of pr.lines) { lvl++; dimOut(F(0, flatW), F(ln.x, flatW), 18 + lvl * 17, fmt(ln.x, 2), ctr); }
      // מידות מיקום לחורים: X מהקצה (0) לאורך הצלע התחתונה, Y מהצלע התחתונה לאורך הצלע הימנית — כל ערך פעם אחת
      if (fl && fl.holes.length) {
        const uniq = (arr) => { const out = []; for (const v of arr.sort((a, c) => a - c)) if (!out.some((u) => Math.abs(u - v) < 0.05)) out.push(v); return out; };
        const xs = uniq(fl.holes.map((h2) => h2.c[0])).slice(0, 6), ys = uniq(fl.holes.map((h2) => h2.c[1])).slice(0, 6);
        xs.forEach((x, i) => { dimOut(F(0, 0), F(x, 0), 20 + i * 17, fmt(x, 2), ctr); });
        ys.forEach((y, i) => { dimOut(F(L, 0), F(L, y), 20 + i * 17, fmt(y, 2), ctr); });
        // קווי עזר דקים ממרכז החור אל הצלע שממנה נמדד
        pdf.lw(0.25).color([90, 90, 90]).dash([2, 2]);
        for (const h2 of fl.holes) { pdf.line(F(h2.c[0], h2.c[1]), F(h2.c[0], 0)); pdf.line(F(h2.c[0], h2.c[1]), F(L, h2.c[1])); }
        pdf.dash(null).color(INK);
      }
      // ---- טבלת כיפופים ----
      const bx = 740, top = 430, tw2 = 410; pdf.color(INK).text('BEND TABLE', bx + tw2 / 2, top + 8, HEAD, { align: 'c' });
      const cols = [0, 40, 120, 210, 300]; const hdr = ['#', 'ANGLE', 'DIRECTION', 'RADIUS', 'ALLOWANCE'];
      const rowsN = pr.lines.length; pdf.lw(0.5).color(INK).rect(bx, top - 20 - rowsN * 18, tw2, 20 + rowsN * 18).line([bx, top - 20], [bx + tw2, top - 20]);
      hdr.forEach((s2, i2) => pdf.text(s2, bx + cols[i2] + 8, top - 14, 10));
      pr.lines.forEach((ln, i2) => { const y = top - 34 - i2 * 18; [String(i2 + 1), `${fmt(deg(ln.b.th), 1)}°`, ln.b.up ? 'UP' : 'DOWN', `R${fmt(sh.r, 2)}`, `${fmt(ln.b.ba, 3)}`].forEach((s2, j2) => pdf.text(s2, bx + cols[j2] + 8, y, 10.5)); });
      // טבלת חורים / חיתוכים: מיקום מהפינה השמאלית-תחתונה של הפריסה (לפני סיבוב)
      if (fl && fl.holes.length) {
        const hy = top - 20 - rowsN * 18 - 34; const hn = Math.min(fl.holes.length, 12);
        pdf.color(INK).text('HOLE TABLE   (X, Y from flat corner 0,0)', bx + tw2 / 2, hy + 8, HEAD, { align: 'c' });
        const hc = [0, 40, 140, 240]; pdf.lw(0.5).rect(bx, hy - 20 - hn * 18, tw2, 20 + hn * 18).line([bx, hy - 20], [bx + tw2, hy - 20]);
        ['#', 'X', 'Y', 'SIZE'].forEach((s2, i2) => pdf.text(s2, bx + hc[i2] + 8, hy - 14, 10));
        fl.holes.slice(0, hn).forEach((h2, i2) => { const y = hy - 34 - i2 * 18; [String(i2 + 1), fmt(h2.c[0], 2), fmt(h2.c[1], 2), h2.d ? `Ø${fmt(h2.d, 2)}` : `${fmt(h2.w, 2)} x ${fmt(h2.h, 2)}`].forEach((s2, j2) => pdf.text(s2, bx + hc[j2] + 8, y, 10.5)); });
        if (fl.holes.length > hn) pdf.text(`+ ${fl.holes.length - hn} more (see DXF)`, bx, hy - 34 - hn * 18, 10);
      }
      if (iso) pdf.image(iso.jpeg, iso.w, iso.h, 740, 470, 420, 280);
      return;
    }
    // ---- גוף רגיל: 3 מבטים + מידות כלליות ----
    const bv = this.scene.bodyViews.get(b.id); const E = bv ? bv.edges : [];
    const [X, Y, Z] = size; const G = 90;
    const sc = pickScale(Math.min((640 - G) / ((X + Y) * MM || 1), (600 - G) / ((Z + Y) * MM || 1))); const k = sc * MM;
    const fx0 = 90, fyTop = 790; const front = { x: fx0, y: fyTop - Z * k }; const right = { x: fx0 + X * k + G, y: front.y }; const topv = { x: fx0, y: front.y - G - Y * k };
    const views = [{ name: 'FRONT', u: 0, v: 2, ...front }, { name: 'RIGHT', u: 1, v: 2, ...right }, { name: 'TOP', u: 0, v: 1, ...topv }];
    for (const Vw of views) {
      const T = (p) => [Vw.x + (p[Vw.u] - bb.min[Vw.u]) * k, Vw.y + (p[Vw.v] - bb.min[Vw.v]) * k];
      const w0 = bb.max[Vw.u] - bb.min[Vw.u], h0 = bb.max[Vw.v] - bb.min[Vw.v];
      pdf.color(INK).text(Vw.name, Vw.x + (w0 * k) / 2, Vw.y - 42, 11, { align: 'c' });
      pdf.lw(0.8).color(INK);
      for (let i = 0; i < E.length; i += 6) { const a = T([E[i], E[i + 1], E[i + 2]]), c = T([E[i + 3], E[i + 4], E[i + 5]]); if (Math.hypot(a[0] - c[0], a[1] - c[1]) > 0.05) pdf.line(a, c); }
      pdf.dim([Vw.x, Vw.y], [Vw.x + w0 * k, Vw.y], -18, fmt(w0, 2)); pdf.dim([Vw.x, Vw.y + h0 * k], [Vw.x, Vw.y], -18, fmt(h0, 2));
    }
    pdf.color(INK).text(`SCALE ${scaleTxt(sc).replace(':', ' : ')}`, 1150, 800, 11, { align: 'r' });
    if (iso) pdf.image(iso.jpeg, iso.w, iso.h, 740, 420, 420, 280);
  };

  // ---------- חלון לפני הייצוא: שם וכמות לכל חלק + פרטי הפרויקט ----------
  P.mfgDialog = function (list, S) {
    return new Promise((res) => {
      const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'cls') e.className = v; else if (k.startsWith('on')) e[k] = v; else e.setAttribute(k, v); } for (const c of kids) if (c != null) e.append(c); return e; };
      const inp = (v, attrs = {}) => { const i = el('input', attrs); i.value = v ?? ''; return i; };
      const wrap = el('div', { cls: 'mfgback' }); const box = el('div', { cls: 'mfgbox' }); wrap.append(box);
      const f = { project: inp(S.project), assembly: inp(S.assembly, { placeholder: 'e.g. M16 500' }), architect: inp(S.architect), color: inp(S.color, { placeholder: 'e.g. RAL 9005' }), prefix: inp(S.prefix, { maxlength: 6 }) };
      const mat = el('select'); MATS.forEach((m, i) => { const o = el('option', { value: i }, m[0] + ' — ' + m[1]); if (i === +S.mat) o.selected = true; mat.append(o); });
      const notes = el('textarea', { rows: 5, dir: 'auto' }); notes.value = S.notes;
      const fld = (lbl, x) => el('label', { cls: 'mfgf' }, el('span', {}, lbl), x);
      const rows = list.map((b) => ({ b, name: inp(b.part.name, { dir: 'auto' }), qty: inp(b.part.qty, { type: 'number', min: 1, step: 1, inputmode: 'numeric' }) }));
      const table = el('div', { cls: 'mfgparts' }, el('div', { cls: 'mfgrow mfghd' }, el('span', {}, '#'), el('span', {}, 'Part name'), el('span', {}, 'Qty'), el('span', {}, 'Body')));
      rows.forEach((r, i) => {
        const minus = el('button', { cls: 'mfgq', onclick: () => { r.qty.value = Math.max(1, (+r.qty.value || 1) - 1); } }, '−');
        const plus = el('button', { cls: 'mfgq', onclick: () => { r.qty.value = (+r.qty.value || 0) + 1; } }, '+');
        table.append(el('div', { cls: 'mfgrow' }, el('span', { cls: 'mfgi' }, String(i + 1)), r.name, el('span', { cls: 'mfgqty' }, minus, r.qty, plus), el('span', { cls: 'mfgb' }, r.b.name || '')));
      });
      // STEP: קובץ אחד של כל המודל (ברירת מחדל), קובץ לכל חלק, שניהם, או בלי
      let stepMode = S.stepMode || 'model';
      const STEPS = [['model', 'One file — full model'], ['parts', 'One file per part'], ['both', 'Both'], ['none', 'No STEP']];
      const stepBtns = STEPS.map(([k, lbl]) => { const b = el('button', { cls: 'mfgchip' + (k === stepMode ? ' on' : ''), onclick: () => { stepMode = k; stepBtns.forEach((x, i) => x.classList.toggle('on', STEPS[i][0] === k)); } }, lbl); return b; });
      const stepRow = el('div', { cls: 'mfgstep' }, el('span', {}, 'STEP (3D)'), el('div', { cls: 'mfgchips' }, ...stepBtns));
      const regen = el('button', { cls: 'mfglink', onclick: () => { rows.forEach((r, i) => { r.name.value = `${f.prefix.value || 'P'}-${String(i + 1).padStart(2, '0')}`; }); } }, 'Rename all with prefix');
      const close = (ok) => {
        wrap.remove(); if (!ok) return res(null);
        const d = { project: f.project.value, assembly: f.assembly.value, architect: f.architect.value, color: f.color.value, mat: +mat.value, prefix: f.prefix.value || 'P' };
        this.doc.mfg = d; try { localStorage.setItem('forma-mfg', JSON.stringify({ architect: d.architect, mat: d.mat, notes: notes.value, prefix: d.prefix, stepMode })); } catch (e) {}
        rows.forEach((r, i) => { r.b.part = { name: r.name.value.trim() || `${d.prefix}-${String(i + 1).padStart(2, '0')}`, qty: Math.max(1, Math.round(+r.qty.value || 1)) }; });
        this.scheduleSave && this.scheduleSave();
        res({ ...d, notes: notes.value, stepMode });
      };
      box.append(
        el('div', { cls: 'mfghead' }, el('b', {}, 'Drawings: PDF + DXF + STEP'), el('span', {}, `${list.length} part${list.length > 1 ? 's' : ''} · A3 · MOGLI sheet`)),
        el('div', { cls: 'mfggrid' }, fld('Project', f.project), fld('Assembly', f.assembly), fld('Architect', f.architect), fld('Material', mat), fld('Color', f.color), fld('Name prefix', f.prefix)),
        table, regen, stepRow,
        el('details', { cls: 'mfgnotes' }, el('summary', {}, 'Sheet notes (left side)'), notes),
        el('div', { cls: 'mfgbtns' }, el('button', { cls: 'mfgcancel', onclick: () => close(false) }, 'Cancel'), el('button', { cls: 'mfgok', onclick: () => close(true) }, 'Export')),
      );
      document.body.append(wrap);
    });
  };

  // לחיצה אחת: PDF עם שרטוט לכל חלק + DXF לחיתוך לכל חלק
  P.exportMfg = async function (opts = {}) {
    const ids = new Set(this.sel.filter((s) => s.bodyId).map((s) => s.bodyId));
    const list = this.doc.bodies.filter((b) => !b.hidden && (!ids.size || ids.has(b.id)));
    if (!list.length) { this.toast('Nothing to export'); return; }
    let S = this.mfgSettings(); this.ensurePartNames(list, S.prefix);
    if (!opts.noDialog) { S = await this.mfgDialog(list, S); if (!S) return; }
    this.toast('Preparing drawings…', 20000);
    await Pdf.loadFonts();
    const pdf = new Pdf(); let i = 0; for (const b of list) await this.drawPage(pdf, b, ++i, list.length, S);
    const safe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '_');
    const files = [new File([pdf.bytes()], safe(S.project || this.doc.name) + ' - drawings.pdf', { type: 'application/pdf' })];
    for (const b of list) { const d = this.dxfOf(b); if (d) files.push(new File([d.text], safe(b.part.name) + (b.part.qty > 1 ? ` x${b.part.qty}` : '') + '.dxf', { type: 'application/dxf' })); }
    const sm = S.stepMode || 'model';
    if (sm === 'model' || sm === 'both') { const f = this.modelStepFile(list, safe(S.project || this.doc.name || 'Forma')); if (f) files.push(f); }
    if (sm === 'parts' || sm === 'both') files.push(...this.stepFiles(list));
    this._lastMfg = files;
    await this.saveFiles(files);
    this.toast(`Exported ${files.length} files`, 2200);
  };
  // קובץ STEP נפרד לכל חלק, בשם החלק (והכמות)
  const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '_');
  P.stepFiles = function (list) {
    const out = [];
    for (const b of list) {
      try { const r = toSTEP([{ mf: b.mf, name: b.part.name }], b.part.name); out.push(new File([r.blob], safeName(b.part.name) + (b.part.qty > 1 ? ` x${b.part.qty}` : '') + '.step', { type: 'model/step' })); }
      catch (e) { console.error(e); this.toast('STEP failed for ' + b.part.name); }
    }
    return out;
  };
  // קובץ STEP אחד של כל המודל — כל גוף כ-solid נפרד בשם החלק
  P.modelStepFile = function (list, name) {
    try { const r = toSTEP(list.map((b) => ({ mf: b.mf, name: (b.part && b.part.name) || b.name })), name); return new File([r.blob], name + '.step', { type: 'model/step' }); }
    catch (e) { console.error(e); this.toast('STEP export failed'); return null; }
  };
  // כפתור STEP: קובץ אחד רגיל של החלקים הנבחרים (או כל המודל)
  P.exportModelSTEP = async function () {
    const ids = new Set(this.sel.filter((s) => s.bodyId).map((s) => s.bodyId));
    const list = this.doc.bodies.filter((b) => !b.hidden && (!ids.size || ids.has(b.id)));
    if (!list.length) { this.toast('Nothing to export'); return; }
    this.ensurePartNames(list, this.mfgSettings().prefix); this.scheduleSave && this.scheduleSave();
    const nm = safeName(list.length === 1 ? list[0].part.name : (this.doc.mfg?.project || this.doc.name || 'Forma'));
    const f = this.modelStepFile(list, nm); if (!f) return;
    this._lastStep = [f]; await this.saveFiles([f]);
    this.toast('Exported STEP', 2200);
  };
  // קובץ STEP נפרד לכל חלק (מתפריט הייצוא)
  P.exportPartsSTEP = async function () {
    const ids = new Set(this.sel.filter((s) => s.bodyId).map((s) => s.bodyId));
    const list = this.doc.bodies.filter((b) => !b.hidden && (!ids.size || ids.has(b.id)));
    if (!list.length) { this.toast('Nothing to export'); return; }
    this.ensurePartNames(list, this.mfgSettings().prefix); this.scheduleSave && this.scheduleSave();
    const files = this.stepFiles(list); if (!files.length) return;
    this._lastStep = files; await this.saveFiles(files);
    this.toast(`Exported ${files.length} STEP file${files.length > 1 ? 's' : ''}`, 2200);
  };
}

export { Pdf, dxfDoc };
