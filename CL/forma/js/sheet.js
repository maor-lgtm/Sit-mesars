// פח מכופף (Sheet Metal) + תוכניות ייצור: פריסה שטוחה ל-DXF (חיתוך לייזר) ושרטוט PDF עם מידות
import * as THREE from 'three';
import { v3 } from './geo.js';
import { toWorld, csOf, extrudeCS, frameFor, faceLoops } from './kernel.js';
import { fmt } from './app.js';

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

// ---------- PDF (וקטורי, A4 לרוחב) ----------
class Pdf {
  constructor() { this.pages = []; this.images = []; }
  page() { this.cur = { ops: [], imgs: [] }; this.pages.push(this.cur); return this; }
  o(s) { this.cur.ops.push(s); return this; }
  n(x) { return (+x).toFixed(2); }
  lw(w) { return this.o(`${this.n(w)} w`); }
  color(c) { return this.o(`${c.map((x) => (x / 255).toFixed(3)).join(' ')} RG ${c.map((x) => (x / 255).toFixed(3)).join(' ')} rg`); }
  dash(on) { return this.o(on ? `[${on.join(' ')}] 0 d` : '[] 0 d'); }
  line(a, b) { return this.o(`${this.n(a[0])} ${this.n(a[1])} m ${this.n(b[0])} ${this.n(b[1])} l S`); }
  poly(P, close, fill) { if (!P.length) return this; let s = `${this.n(P[0][0])} ${this.n(P[0][1])} m`; for (let i = 1; i < P.length; i++) s += ` ${this.n(P[i][0])} ${this.n(P[i][1])} l`; return this.o(s + (fill ? ' h f' : close ? ' h S' : ' S')); }
  rect(x, y, w, h, fill) { return this.o(`${this.n(x)} ${this.n(y)} ${this.n(w)} ${this.n(h)} re ${fill ? 'f' : 'S'}`); }
  text(s, x, y, size = 8, opts = {}) {
    const a = ((opts.rot || 0) * Math.PI) / 180; const w = Pdf.tw(s, size, opts.bold);
    const ax = opts.align === 'c' ? -w / 2 : opts.align === 'r' ? -w : 0; const ay = opts.mid ? -size * 0.35 : 0;
    const c = Math.cos(a), sn = Math.sin(a); const X = x + ax * c - ay * sn, Y = y + ax * sn + ay * c;
    const esc = String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    return this.o(`BT /${opts.bold ? 'F2' : 'F1'} ${size} Tf ${c.toFixed(4)} ${sn.toFixed(4)} ${(-sn).toFixed(4)} ${c.toFixed(4)} ${this.n(X)} ${this.n(Y)} Tm (${esc}) Tj ET`);
  }
  static tw(s, size, bold) { return String(s).length * size * (bold ? 0.56 : 0.52); }
  image(jpeg, w, h, x, y, dw, dh) { const id = 'Im' + (this.images.length + 1); this.images.push({ id, jpeg, w, h }); this.cur.imgs.push(id); return this.o(`q ${this.n(dw)} 0 0 ${this.n(dh)} ${this.n(x)} ${this.n(y)} cm /${id} Do Q`); }
  // חץ מידה: קו עם ראשי חצים ומלל במרכז
  dim(a, b, off, label, opts = {}) {
    const d = D2.norm(D2.sub(b, a)); const nrm = D2.left(d); const o = D2.mul(nrm, off);
    const A = D2.add(a, o), B = D2.add(b, o); const ex = D2.mul(nrm, Math.sign(off) * 3);
    this.lw(0.35).color([40, 44, 52]);
    this.line(D2.add(a, D2.mul(nrm, Math.sign(off) * 1.5)), D2.add(A, ex)); this.line(D2.add(b, D2.mul(nrm, Math.sign(off) * 1.5)), D2.add(B, ex));
    this.line(A, B);
    const ah = (P, dir) => { const q = D2.add(P, D2.mul(dir, 5)); this.poly([P, D2.add(q, D2.mul(nrm, 1.5)), D2.sub(q, D2.mul(nrm, 1.5))], true, true); };
    ah(A, d); ah(B, D2.mul(d, -1));
    let rot = deg(Math.atan2(d[1], d[0])); if (rot > 90.01 || rot < -89.99) rot += 180;
    // המלל תמיד בצד החיצוני של קו המידה, לא חוצה אותו
    const sz = opts.size || 8; const ra = (rot * Math.PI) / 180; const up = [-Math.sin(ra), Math.cos(ra)]; const outw = D2.mul(nrm, Math.sign(off) || 1);
    const mid = D2.mul(D2.add(A, B), 0.5); const tp = D2.add(mid, D2.mul(outw, D2.dot(up, outw) > 0 ? 2.2 : 2.2 + sz * 0.72));
    this.text(label, tp[0], tp[1], sz, { align: 'c', rot });
    return this;
  }
  bytes() {
    const enc = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); u[i] = c < 256 ? c : 63; } return u; };
    const parts = []; const offs = []; let pos = 0; const push = (u) => { parts.push(u); pos += u.length; };
    const objs = []; // [מחרוזת, תמונה אופציונלית]
    const np = this.pages.length; const fontF1 = 3, fontF2 = 4; const imgBase = 5; const pageBase = imgBase + this.images.length;
    objs[1] = `<< /Type /Catalog /Pages 2 0 R >>`;
    objs[2] = `<< /Type /Pages /Kids [${this.pages.map((_, i) => `${pageBase + i * 2} 0 R`).join(' ')}] /Count ${np} >>`;
    objs[3] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`;
    objs[4] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`;
    const xo = this.images.map((im, i) => `/${im.id} ${imgBase + i} 0 R`).join(' ');
    this.pages.forEach((pg, i) => {
      const content = pg.ops.join('\n');
      objs[pageBase + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 ${fontF1} 0 R /F2 ${fontF2} 0 R >> /XObject << ${xo} >> >> /Contents ${pageBase + i * 2 + 1} 0 R >>`;
      objs[pageBase + i * 2 + 1] = { stream: enc(content) };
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
    const me = this; let t = me._sheetT || 2, r = me._sheetR ?? 2, k = me._sheetK || 0.44, w = me._sheetW || 100, mode = 'out';
    const pick = () => {
      const cs = me.sel.filter((s) => s.kind === 'curve'); if (!cs.length) return { err: 'Select the lines of the profile (e.g. an L for an angle)' };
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
      return { ...p, side, prof: sheetProfile(p.pts, side, t, r, k) };
    };
    const op = {
      title: 'Sheet Metal', icon: 'sheet', pickKinds: ['curve'], isZero: () => false,
      need: () => { const p = pick(); return p.err || ''; },
      fields: [
        { label: 'Thickness', unit: 'mm', get: () => t, set: (v) => { if (v > 0) t = me._sheetT = v; } },
        { label: 'Inner radius', unit: 'mm', get: () => r, set: (v) => { if (v >= 0) r = me._sheetR = v; } },
        { label: 'Length', unit: 'mm', get: () => w, set: (v) => { if (Math.abs(v) > 0) w = me._sheetW = v; } },
        { label: 'K-factor', unit: '', get: () => k, set: (v) => { if (v > 0 && v <= 0.5) k = me._sheetK = v; } },
      ],
      chips: [{ label: 'Lines are', options: [['out', 'Outside'], ['in', 'Inside']], get: () => mode, set: (v) => { mode = v; } }],
      gizmo: () => { let g; try { g = geom(); } catch (e) { return null; } const m = D2.mul(D2.add(g.pts[0], g.pts[1]), 0.5); return { kind: 'arrow', origin: toWorld(g.sk.frame, m[0], m[1]), dir: g.sk.frame.n, value: () => w, set: (v) => { if (Math.abs(v) > 0.01) w = me._sheetW = v; } }; },
      compute: () => {
        if (pick().err) return null;
        const g = geom(); const cs = csOf([[g.prof.poly]]);
        const tool = extrudeCS(cs, g.sk.frame, 0, w);
        const bodies = me.cloneBodies(); const id = me.newId('b');
        bodies.push({ id, name: 'Bent part ' + (bodies.filter((b) => b.sheet).length + 1), mf: tool, sheet: { frame: g.sk.frame, pts: g.pts, side: g.side, t, r, k, w, vol: g.prof.area * Math.abs(w) } });
        return { bodies, ghosts: [{ mf: tool, kind: 'add' }] };
      },
      after: () => { const p = pick(); if (!p.err) p.sk.hidden = true; },
    };
    return op;
  };

  // ======================= תוכניות ייצור =======================
  P.sheetOf = function (b) {
    const s = b.sheet; if (!s) return null;
    try { const v = b.mf.volume(); if (Math.abs(v - s.vol) > s.vol * 0.01) return null; return { ...s, prof: sheetProfile(s.pts, s.side, s.t, s.r, s.k) }; } catch (e) { return null; }
  };
  // DXF: פח → פריסה שטוחה עם קווי כיפוף; גוף אחר → קו המתאר של הפאה השטוחה הגדולה (פלטה)
  P.dxfOf = function (b) {
    const sh = this.sheetOf(b); const E = [];
    if (sh) {
      const L = sh.prof.flatL, W = Math.abs(sh.w);
      for (const [a, c] of [[[0, 0], [L, 0]], [[L, 0], [L, W]], [[L, W], [0, W]], [[0, W], [0, 0]]]) E.push({ t: 'line', layer: 'CUT', a, b: c });
      for (const ln of sh.prof.lines) {
        E.push({ t: 'line', layer: 'BEND', a: [ln.x, 0], b: [ln.x, W] });
        E.push({ t: 'text', layer: 'NOTES', p: [ln.x - 1.5, W * 0.1], h: Math.min(4, W / 25), rot: 90, s: `${ln.b.up ? 'UP' : 'DOWN'} ${fmt(deg(ln.b.th), 1)}° R${fmt(sh.r, 2)}` });
      }
      return { text: dxfDoc(E), kind: 'flat', L, W };
    }
    const bv = this.scene.bodyViews.get(b.id); if (!bv) return null;
    let best = null;
    for (const f of bv.info.faces) if (f.planar && (!best || f.area > best.area)) best = f;
    if (best) best = { loops: faceLoops(bv.pos, bv.tris, best.tris, frameFor(best.normal, best.point)) };
    if (!best) return null;
    let mn = [Infinity, Infinity]; for (const l of best.loops) for (const p of l) { mn = [Math.min(mn[0], p[0]), Math.min(mn[1], p[1])]; }
    for (const l of best.loops) for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; E.push({ t: 'line', layer: 'CUT', a: D2.sub(p, mn), b: D2.sub(q, mn) }); }
    return { text: dxfDoc(E), kind: 'face' };
  };

  // תמונה איזומטרית של גוף אחד (JPEG על רקע לבן)
  P.isoShot = async function (b, W = 720, H = 480) {
    const S = this.scene; const bv = S.bodyViews.get(b.id); if (!bv) return null;
    const save = { yaw: S.yaw, pitch: S.pitch, t: S.target.clone(), h: S.viewH }; const vis = [];
    for (const [id, v] of S.bodyViews) { vis.push([v, v.group.visible]); v.group.visible = id === b.id; }
    const box = new THREE.Box3().setFromObject(bv.mesh);
    // בוחרים את זווית המבט שבה החלק נראה הכי גדול (שטח ההיטל)
    let best = -1, by = -Math.PI / 4 - 0.35; const pos = bv.pos; const stp = Math.max(3, Math.floor(pos.length / 3 / 1500) * 3);
    for (let q = 0; q < 8; q++) {
      const yaw = (q * Math.PI) / 4 + Math.PI / 8; const cy = Math.cos(yaw), sy = Math.sin(yaw), sp = Math.sin(0.5), cp = Math.cos(0.5);
      let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
      for (let i = 0; i < pos.length; i += stp) { const x = pos[i], y = pos[i + 1], z = pos[i + 2]; const u = -x * sy + y * cy, v = -(x * cy + y * sy) * sp + z * cp; mnx = Math.min(mnx, u); mxx = Math.max(mxx, u); mny = Math.min(mny, v); mxy = Math.max(mxy, v); }
      const w2 = mxx - mnx, h2 = mxy - mny; const a = Math.min(w2 / 1.5, h2) * Math.min(w2, h2 * 1.5); if (a > best) { best = a; by = yaw; }
    }
    S.yaw = by; S.pitch = 0.5; const f = S.fitParams(box, S.yaw, S.pitch); S.target.fromArray(f.c); S.viewH = f.h * 0.9; S.updateCamera();
    const url = S.thumbnail(W, H);
    for (const [v, on] of vis) v.group.visible = on; S.yaw = save.yaw; S.pitch = save.pitch; S.target.copy(save.t); S.viewH = save.h; S.updateCamera(); S.needs = true;
    const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = url; });
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0);
    const bin = atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return { jpeg: u, w: W, h: H };
  };

  // דף שרטוט לגוף אחד
  P.drawPage = async function (pdf, b, idx, total) {
    pdf.page();
    const sh = this.sheetOf(b); const mf = b.mf; const bb = mf.boundingBox();
    const size = [0, 1, 2].map((i) => bb.max[i] - bb.min[i]);
    // מסגרת + טבלת כותרת
    pdf.lw(1).color([30, 32, 38]).rect(14, 14, 814, 567);
    const tx = 548, ty = 14, tw = 280, th = 74; pdf.lw(0.8).rect(tx, ty, tw, th);
    pdf.lw(0.4).line([tx, ty + 44], [tx + tw, ty + 44]).line([tx, ty + 22], [tx + tw, ty + 22]).line([tx + 140, ty], [tx + 140, ty + 44]);
    pdf.text(b.name || 'Part', tx + 8, ty + 54, 14, { bold: true });
    pdf.text('Project: ' + (this.doc.name || ''), tx + 8, ty + 29, 8);
    pdf.text('Date: ' + new Date().toLocaleDateString('en-GB'), tx + 148, ty + 29, 8);
    pdf.text(sh ? `Sheet t = ${fmt(sh.t, 2)} mm` : `Size ${fmt(size[0], 1)} × ${fmt(size[1], 1)} × ${fmt(size[2], 1)} mm`, tx + 8, ty + 7, 8);
    pdf.text(`Units: mm · Sheet ${idx}/${total} · Forma`, tx + 148, ty + 7, 8);
    const iso = await this.isoShot(b);
    if (sh) {
      const pr = sh.prof;
      const box2 = (P2) => { let a = [Infinity, Infinity], c = [-Infinity, -Infinity]; for (const p of P2) { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1])]; c = [Math.max(c[0], p[0]), Math.max(c[1], p[1])]; } return { a, c, w: c[0] - a[0], h: c[1] - a[1] }; };
      // מידה שתמיד יוצאת החוצה מהצורה (לפי המרכז שלה)
      const dimOut = (a, b, dist, label, ctr) => { const nrm = D2.left(D2.norm(D2.sub(b, a))); const out = D2.sub(D2.mul(D2.add(a, b), 0.5), ctr); pdf.dim(a, b, D2.dot(nrm, out) >= 0 ? dist : -dist, label); };
      // ---- מבט צד: הפרופיל המכופף ----
      const pb = box2([...pr.poly, ...pr.pts]);
      const sc1 = pickScale(Math.min(400 / (pb.w * MM || 1), 158 / (pb.h * MM || 1))); const k1 = sc1 * MM;
      const ox = 60 + (420 - pb.w * k1) / 2 - pb.a[0] * k1, oy = 380 + (160 - pb.h * k1) / 2 - pb.a[1] * k1; const T = (p) => [ox + p[0] * k1, oy + p[1] * k1];
      pdf.color([20, 22, 28]).text('SIDE VIEW (PROFILE)', 40, 560, 9, { bold: true }).text(`Scale ${scaleTxt(sc1)}`, 520, 560, 8, { align: 'r' });
      pdf.lw(1.1).color([20, 22, 28]).poly(pr.poly.map(T), true);
      const n = pr.pts.length - 1;
      for (let i = 0; i < n; i++) pdf.dim(T(pr.pts[i]), T(pr.pts[i + 1]), -sh.side * (16 + sh.t * k1), fmt(pr.L[i], 2));
      for (let i = 0; i < n - 1; i++) {
        const P0 = T(pr.pts[i + 1]); const bis = D2.norm(D2.add(D2.mul(pr.d[i], -1), pr.d[i + 1]));
        const inside = D2.dot(bis, D2.mul(pr.nl[i], sh.side)) >= 0 || true; const q = D2.add(P0, D2.mul(bis, sh.t * k1 + 18));
        pdf.color([61, 107, 255]).text(`${fmt(180 - deg(pr.bends[i].th), 1)}°`, q[0], q[1], 9, { align: 'c', mid: true, bold: true });
      }
      const outside = pr.bends.reduce((s, b) => s + b.sg, 0) * sh.side >= 0;
      pdf.color([60, 64, 72]).text(`Thickness ${fmt(sh.t, 2)} mm  ·  Inside radius R${fmt(sh.r, 2)}  ·  K-factor ${fmt(sh.k, 2)}  ·  ${outside ? 'Outside' : 'Inside'} dimensions to virtual sharp`, 40, 342, 7.5);
      // ---- פריסה שטוחה (הצלע הארוכה לרוחב הדף) ----
      const L = pr.flatL, flatW = Math.abs(sh.w); const rot = flatW > L;
      const fw = rot ? flatW : L, fh = rot ? L : flatW;
      const sc2 = pickScale(Math.min(400 / (fw * MM), 150 / (fh * MM))); const k2 = sc2 * MM;
      const fx = 70 + (400 - fw * k2) / 2, fy = 135 + (150 - fh * k2) / 2;
      const F = (x, y) => (rot ? [fx + y * k2, fy + (L - x) * k2] : [fx + x * k2, fy + y * k2]);
      const ctr = F(L / 2, flatW / 2);
      pdf.color([20, 22, 28]).text(`FLAT PATTERN  ${fmt(L, 2)} × ${fmt(flatW, 2)} mm`, 40, 318, 9, { bold: true }).text(`Scale ${scaleTxt(sc2)}`, 520, 318, 8, { align: 'r' });
      pdf.lw(1.1).color([20, 22, 28]).poly([F(0, 0), F(L, 0), F(L, flatW), F(0, flatW)], true);
      pdf.lw(0.6).color([214, 40, 40]).dash([5, 3]); for (const ln of pr.lines) pdf.line(F(ln.x, 0), F(ln.x, flatW)); pdf.dash(null);
      for (const ln of pr.lines) { const m = F(ln.x, flatW / 2); pdf.color([214, 40, 40]).text(`${ln.b.up ? 'UP' : 'DOWN'} ${fmt(deg(ln.b.th), 1)}° R${fmt(sh.r, 2)}`, m[0] + (rot ? 0 : -3), m[1] + (rot ? 3 : 0), 7, { rot: rot ? 0 : 90, align: 'c' }); }
      dimOut(F(0, 0), F(L, 0), 16, fmt(L, 2), ctr); dimOut(F(0, 0), F(0, flatW), 16, fmt(flatW, 2), ctr);
      let lvl = 0; for (const ln of pr.lines) { lvl++; dimOut(F(0, flatW), F(ln.x, flatW), 14 + lvl * 13, fmt(ln.x, 2), ctr); }
      pdf.color([60, 64, 72]).text('Dashed red = bend line (middle of the bend). UP/DOWN as seen on this view. DXF layers: CUT, BEND, NOTES.', 40, 100, 7.5);
      // ---- טבלת כיפופים ----
      const bx = 548, top = 285; pdf.color([20, 22, 28]).text('BENDS', bx, top, 9, { bold: true });
      const cols = [0, 26, 84, 146, 200]; const hdr = ['#', 'Angle', 'Direction', 'Inner R', 'Allowance'];
      const rowsN = pr.lines.length; pdf.lw(0.4).rect(bx, top - 22 - rowsN * 14, 280, 16 + rowsN * 14).line([bx, top - 22], [bx + 280, top - 22]);
      hdr.forEach((s2, i2) => pdf.text(s2, bx + cols[i2] + 5, top - 17, 7.5, { bold: true }));
      pr.lines.forEach((ln, i2) => { const y = top - 33 - i2 * 14; [String(i2 + 1), `${fmt(deg(ln.b.th), 1)}°`, ln.b.up ? 'UP' : 'DOWN', `R${fmt(sh.r, 2)}`, `${fmt(ln.b.ba, 3)} mm`].forEach((s2, j2) => pdf.text(s2, bx + cols[j2] + 5, y, 7.5)); });
      if (iso) pdf.image(iso.jpeg, iso.w, iso.h, 548, 310, 270, 180).text('3D VIEW', 548, 560, 9, { bold: true });
      return;
    }
    // ---- גוף רגיל: 3 מבטים + מידות כלליות ----
    const bv = this.scene.bodyViews.get(b.id); const E = bv ? bv.edges : [];
    // סידור: FRONT למעלה משמאל, RIGHT מימינו, TOP מתחתיו — מיושרים, עם מרווח למידות
    const [X, Y, Z] = size; const G = 70;
    const sc = pickScale(Math.min((470 - G) / ((X + Y) * MM || 1), (420 - G) / ((Z + Y) * MM || 1))); const k = sc * MM;
    const fx0 = 70, fyTop = 530; const front = { x: fx0, y: fyTop - Z * k }; const right = { x: fx0 + X * k + G, y: front.y }; const topv = { x: fx0, y: front.y - G - Y * k };
    const views = [{ name: 'FRONT', u: 0, v: 2, ...front }, { name: 'RIGHT', u: 1, v: 2, ...right }, { name: 'TOP', u: 0, v: 1, ...topv }];
    for (const V of views) {
      const T = (p) => [V.x + (p[V.u] - bb.min[V.u]) * k, V.y + (p[V.v] - bb.min[V.v]) * k];
      const w0 = bb.max[V.u] - bb.min[V.u], h0 = bb.max[V.v] - bb.min[V.v];
      pdf.color([20, 22, 28]).text(V.name, V.x, V.y + h0 * k + 10, 9, { bold: true });
      pdf.lw(0.8).color([20, 22, 28]);
      for (let i = 0; i < E.length; i += 6) { const a = T([E[i], E[i + 1], E[i + 2]]), c = T([E[i + 3], E[i + 4], E[i + 5]]); if (Math.hypot(a[0] - c[0], a[1] - c[1]) > 0.05) pdf.line(a, c); }
      pdf.dim([V.x, V.y], [V.x + w0 * k, V.y], -14, fmt(w0, 2)); pdf.dim([V.x, V.y + h0 * k], [V.x, V.y], -14, fmt(h0, 2));
    }
    pdf.color([60, 64, 72]).text(`Scale ${scaleTxt(sc)}  ·  All edges shown (including hidden)`, 40, 560, 8);
    if (iso) pdf.image(iso.jpeg, iso.w, iso.h, 548, 300, 270, 180).text('3D VIEW', 548, 560, 9, { bold: true });
  };

  // לחיצה אחת: PDF עם שרטוט לכל חלק + DXF לחיתוך לכל חלק
  P.exportMfg = async function () {
    const ids = new Set(this.sel.filter((s) => s.bodyId).map((s) => s.bodyId));
    const list = this.doc.bodies.filter((b) => !b.hidden && (!ids.size || ids.has(b.id)));
    if (!list.length) { this.toast('Nothing to export'); return; }
    this.toast('Preparing drawings…', 20000);
    const pdf = new Pdf(); let i = 0; for (const b of list) await this.drawPage(pdf, b, ++i, list.length);
    const safe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '_');
    const files = [new File([pdf.bytes()], safe(this.doc.name) + ' - drawings.pdf', { type: 'application/pdf' })];
    for (const b of list) { const d = this.dxfOf(b); if (d) files.push(new File([d.text], safe(b.name || 'part') + (d.kind === 'flat' ? ' - flat' : '') + '.dxf', { type: 'application/dxf' })); }
    this._lastMfg = files;
    await this.saveFiles(files);
    this.toast(`Exported ${files.length} files`, 2200);
  };
}

export { Pdf, dxfDoc };
