// Forma — קרנל מידול ישיר: סקיצות על מישורים, אזורים סגורים, אקסטרוד, סיבוב, פאות של גופים
import { M, v3, meshOf } from './geo.js';

export const GROUND = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
export const toWorld = (f, x, y) => [f.o[0] + f.u[0] * x + f.v[0] * y, f.o[1] + f.u[1] * x + f.v[1] * y, f.o[2] + f.u[2] * x + f.v[2] * y];
export const toLocal = (f, p) => { const d = v3.sub(p, f.o); return [v3.dot(d, f.u), v3.dot(d, f.v), v3.dot(d, f.n)]; };
export const frameMat = (f) => [...f.u, 0, ...f.v, 0, ...f.n, 0, ...f.o, 1];

// מסגרת למישור עם נורמל נתון (u אופקי ככל האפשר)
export function frameFor(n, p) {
  n = v3.norm(n);
  let u;
  if (Math.abs(n[2]) > 0.999) u = [Math.sign(n[2]) || 1, 0, 0];
  else u = v3.norm(v3.cross([0, 0, 1], n));
  if (Math.abs(n[2]) > 0.999 && n[2] < 0) u = [-1, 0, 0];
  const v = v3.cross(n, u);
  // מקור: הקרנת הראשית על המישור (כך מישורים זהים מקבלים אותה מסגרת)
  const d = v3.dot(p, n);
  return { o: v3.mul(n, d), u, v, n };
}
export function sameFrame(a, b, tol = 1e-4) {
  return v3.dot(a.n, b.n) > 1 - 1e-6 && Math.abs(v3.dot(v3.sub(b.o, a.o), a.n)) < tol;
}

// ---------- עקומות ----------
function segsFor(r, sweep, fine = 1) {
  const full = r > 0.01 ? Math.PI / Math.acos(Math.max(-1, 1 - 0.01 / (r * fine))) : 48;
  return Math.round(Math.max(48, Math.min(360, full)) * sweep / (2 * Math.PI));
}
export function curvePts(c, fine = 1) {
  if (c.t === 'line') return [c.a, c.b];
  if (c.t === 'circle') {
    // מספר קטעים לפי סטייה של עד ~0.01 מ"מ מהעיגול האמיתי (48 עד 360)
    const n = segsFor(c.r, 2 * Math.PI, fine);
    const out = []; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; out.push([c.c[0] + c.r * Math.cos(a), c.c[1] + c.r * Math.sin(a)]); }
    out[n] = out[0]; return out;
  }
  if (c.t === 'arc') {
    let sw = c.a1 - c.a0; while (sw <= 0) sw += Math.PI * 2;
    const n = Math.max(6, segsFor(c.r, sw, fine));
    const out = []; for (let i = 0; i <= n; i++) { const a = c.a0 + (sw * i) / n; out.push([c.c[0] + c.r * Math.cos(a), c.c[1] + c.r * Math.sin(a)]); }
    return out;
  }
  if (c.t === 'spline') return c.pts;
  return [];
}
export function arcEnds(c) { return [[c.c[0] + c.r * Math.cos(c.a0), c.c[1] + c.r * Math.sin(c.a0)], [c.c[0] + c.r * Math.cos(c.a1), c.c[1] + c.r * Math.sin(c.a1)]]; }
// קשת דרך 3 נקודות (התחלה, סוף, נקודה על הקשת)
export function arc3(p1, p2, p3) {
  const ax = p1[0], ay = p1[1], bx = p2[0], by = p2[1], cx = p3[0], cy = p3[1];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  const A1 = Math.atan2(ay - uy, ax - ux), A2 = Math.atan2(by - uy, bx - ux), A3 = Math.atan2(cy - uy, cx - ux);
  const ccw = (s, e, m) => { const n = (x) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); return n(m - s) < n(e - s); };
  if (ccw(A1, A2, A3)) return { t: 'arc', c: [ux, uy], r, a0: A1, a1: A2 };
  return { t: 'arc', c: [ux, uy], r, a0: A2, a1: A1 };
}

const area2 = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
function inPoly(pt, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1] + 1e-300) + a[0]) c = !c;
  }
  return c;
}
export function pointInLoops(pt, loops) { let w = 0; for (const L of loops) if (inPoly(pt, L)) w++; return w % 2 === 1; }

// ---------- אזורים סגורים (כמו ב-Shapr3D: קווים חוצים מחלקים אזורים) ----------
export function sketchRegions(sk) {
  const segs = [];
  let scale = 1;
  for (const c of sk.curves) {
    if (c.cons) continue;
    const pts = curvePts(c);
    for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
  }
  if (segs.length < 2) return [];
  // סבולות לפי גודל השרטוט (לא המרחק מהראשית) — אחרת עיגולים קטנים רחוק מהראשית מתמזגים
  { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, am = 0; for (const s of segs) { x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); y0 = Math.min(y0, s[1], s[3]); y1 = Math.max(y1, s[1], s[3]); am = Math.max(am, Math.abs(s[0]), Math.abs(s[1]), Math.abs(s[2]), Math.abs(s[3])); } scale = Math.max(1, x1 - x0, y1 - y0) + 1e-3 * am; }
  const tol = 1e-7 * scale + 1e-9, q = 1e-5 * scale;
  const cuts = segs.map(() => [0, 1]);
  // חלוקה בנקודות חיתוך
  for (let i = 0; i < segs.length; i++) {
    const [x1, y1, x2, y2] = segs[i];
    const minx = Math.min(x1, x2) - q, maxx = Math.max(x1, x2) + q, miny = Math.min(y1, y2) - q, maxy = Math.max(y1, y2) + q;
    for (let j = i + 1; j < segs.length; j++) {
      const [x3, y3, x4, y4] = segs[j];
      if (Math.max(x3, x4) < minx || Math.min(x3, x4) > maxx || Math.max(y3, y4) < miny || Math.min(y3, y4) > maxy) continue;
      const dx1 = x2 - x1, dy1 = y2 - y1, dx2 = x4 - x3, dy2 = y4 - y3;
      const den = dx1 * dy2 - dy1 * dx2;
      const L1 = Math.hypot(dx1, dy1), L2 = Math.hypot(dx2, dy2);
      if (Math.abs(den) < 1e-12 * L1 * L2) {
        // מקבילים — חפיפה על אותו קו
        const dist = Math.abs((x3 - x1) * dy1 - (y3 - y1) * dx1) / (L1 || 1);
        if (dist > q) continue;
        const pr = (x, y, ax, ay, dx, dy, L2_) => ((x - ax) * dx + (y - ay) * dy) / L2_;
        for (const [x, y] of [[x3, y3], [x4, y4]]) { const t = pr(x, y, x1, y1, dx1, dy1, L1 * L1); if (t > 0 && t < 1) cuts[i].push(t); }
        for (const [x, y] of [[x1, y1], [x2, y2]]) { const t = pr(x, y, x3, y3, dx2, dy2, L2 * L2); if (t > 0 && t < 1) cuts[j].push(t); }
        continue;
      }
      const t = ((x3 - x1) * dy2 - (y3 - y1) * dx2) / den;
      const u = ((x3 - x1) * dy1 - (y3 - y1) * dx1) / den;
      const et = q / (L1 || 1), eu = q / (L2 || 1);
      if (t < -et || t > 1 + et || u < -eu || u > 1 + eu) continue;
      cuts[i].push(Math.max(0, Math.min(1, t))); cuts[j].push(Math.max(0, Math.min(1, u)));
    }
  }
  // קודקודים וצלעות
  const vkey = new Map(); const V = [];
  const vid = (x, y) => {
    const kx = Math.round(x / q), ky = Math.round(y / q);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const k = (kx + dx) + ',' + (ky + dy); const id = vkey.get(k); if (id !== undefined && Math.hypot(V[id][0] - x, V[id][1] - y) < q * 1.5) return id; }
    const id = V.length; V.push([x, y]); vkey.set(kx + ',' + ky, id); return id;
  };
  const E = new Map();
  segs.forEach((s, i) => {
    const ts = [...new Set(cuts[i])].sort((a, b) => a - b);
    let prev = vid(s[0], s[1]);
    for (let k = 1; k < ts.length; k++) {
      const t = ts[k]; const id = vid(s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t);
      if (id !== prev) { const key = prev < id ? prev + '_' + id : id + '_' + prev; if (!E.has(key)) E.set(key, [prev, id]); }
      prev = id;
    }
  });
  // גיזום קצוות פתוחים
  const adj = V.map(() => new Set());
  for (const [a, b] of E.values()) { adj[a].add(b); adj[b].add(a); }
  const stack = []; adj.forEach((s, i) => { if (s.size === 1) stack.push(i); });
  while (stack.length) { const i = stack.pop(); if (adj[i].size !== 1) continue; const [j] = adj[i]; adj[i].delete(j); adj[j].delete(i); if (adj[j].size === 1) stack.push(j); }
  const out = V.map((p, i) => [...adj[i]].map((j) => ({ to: j, ang: Math.atan2(V[j][1] - p[1], V[j][0] - p[0]) })).sort((a, b) => a.ang - b.ang));
  // רכיבים קשירים
  const par = V.map((_, i) => i); const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  out.forEach((l, i) => l.forEach((e) => { par[find(i)] = find(e.to); }));
  // מעבר על חצאי צלעות
  const seen = new Set(); const faces = [];
  for (let a = 0; a < V.length; a++) for (const e0 of out[a]) {
    const k0 = a + '>' + e0.to; if (seen.has(k0)) continue;
    const loop = []; let u = a, v = e0.to, guard = 0;
    while (guard++ < 100000) {
      const k = u + '>' + v; if (seen.has(k)) break; seen.add(k); loop.push(u);
      const L = out[v]; const idx = L.findIndex((x) => x.to === u);
      const nx = L[(idx - 1 + L.length) % L.length].to; u = v; v = nx;
    }
    const P = loop.map((i) => V[i]);
    const A = area2(P);
    if (A > tol * scale) faces.push({ P, A, comp: find(a) });
  }
  // אזורים עם חורים
  const regions = [];
  for (const F of faces) {
    const holes = faces.filter((G) => G !== F && G.comp !== F.comp && G.A < F.A && inPoly(G.P[0], F.P));
    let cs = new M.CrossSection([F.P], 'Positive');
    if (holes.length) { const hs = new M.CrossSection(holes.map((h) => h.P), 'Positive'); const c2 = cs.subtract(hs); cs.delete(); hs.delete(); cs = c2; }
    const loops = cs.toPolygons().map((L) => L.map((p) => [p[0], p[1]]));
    const area = cs.area(); cs.delete();
    if (area < tol * scale) continue;
    // נקודה פנימית לתווית/חץ
    let cx = 0, cy = 0; for (const p of F.P) { cx += p[0]; cy += p[1]; } cx /= F.P.length; cy /= F.P.length;
    if (!pointInLoops([cx, cy], loops)) { const c = interiorPoint(loops); cx = c[0]; cy = c[1]; }
    regions.push({ key: `${cx.toFixed(3)},${cy.toFixed(3)},${area.toFixed(2)}`, loops, area, c: [cx, cy] });
  }
  return regions;
}
function interiorPoint(loops) {
  // חיפוש גס על רשת בתוך תיבת הגבול
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const L of loops) for (const p of L) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  let best = loops[0][0], bd = -1;
  for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
    const p = [x0 + ((x1 - x0) * i) / 24, y0 + ((y1 - y0) * j) / 24];
    if (!pointInLoops(p, loops)) continue;
    let d = Infinity; for (const L of loops) for (let k = 0; k < L.length; k++) { const a = L[k], b = L[(k + 1) % L.length]; d = Math.min(d, segD(p, a, b)); }
    if (d > bd) { bd = d; best = p; }
  }
  return best;
}
export function segD(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
export function triangulateLoops(loops) {
  try { return M.triangulate(loops); } catch (e) { return []; }
}

// ---------- גופים ----------
export function csOf(loopSets) {
  let cs = null;
  for (const loops of loopSets) { const c = new M.CrossSection(loops, 'Positive'); if (!cs) cs = c; else { const u = cs.add(c); cs.delete(); c.delete(); cs = u; } }
  return cs;
}
// אקסטרוד של חתך במסגרת, מ-d0 עד d1 לאורך הנורמל
export function extrudeCS(cs, frame, d0, d1) {
  const lo = Math.min(d0, d1), hi = Math.max(d0, d1);
  const ex = cs.extrude(Math.max(1e-4, hi - lo)); const t1 = ex.translate([0, 0, lo]); ex.delete();
  const t2 = t1.transform(frameMat(frame)); t1.delete();
  return t2;
}
// סיבוב חתך סביב ציר (נקודות דו-ממדיות a,b במסגרת) בזווית במעלות
export function revolveCS(loopSets, frame, A, B, deg) {
  let d = [B[0] - A[0], B[1] - A[1]]; const L = Math.hypot(d[0], d[1]) || 1; d = [d[0] / L, d[1] / L];
  let xp = [d[1], -d[0]];
  let sum = 0; for (const loops of loopSets) for (const lp of loops) for (const p of lp) sum += (p[0] - A[0]) * xp[0] + (p[1] - A[1]) * xp[1];
  if (sum < 0) xp = [-xp[0], -xp[1]];
  const loc = loopSets.map((loops) => loops.map((lp) => lp.map((p) => { const q = [p[0] - A[0], p[1] - A[1]]; return [Math.max(0, q[0] * xp[0] + q[1] * xp[1]), q[0] * d[0] + q[1] * d[1]]; })));
  // אם המיפוי הופך כיוון — להפוך את הלולאות כדי שלא ייעלמו
  if (xp[0] * d[1] - xp[1] * d[0] < 0) for (const loops of loc) for (const lp of loops) lp.reverse();
  const cs = csOf(loc);
  const ang = Math.max(-360, Math.min(360, deg));
  const segs = Math.max(8, Math.round((96 * Math.abs(ang)) / 360));
  let rv = cs.revolve(segs, Math.abs(ang)); cs.delete();
  if (ang < 0) { const r2 = rv.rotate([0, 0, ang]); rv.delete(); rv = r2; }
  const X = v3.norm(v3.add(v3.mul(frame.u, xp[0]), v3.mul(frame.v, xp[1])));
  const Z = v3.norm(v3.add(v3.mul(frame.u, d[0]), v3.mul(frame.v, d[1])));
  const Y = v3.cross(Z, X);
  const O = toWorld(frame, A[0], A[1]);
  const t = rv.transform([...X, 0, ...Y, 0, ...Z, 0, ...O, 1]); rv.delete();
  return t;
}

// לולאות הגבול של פאה (רשימת משולשים) במסגרת של הפאה
export function faceLoops(pos, tris, triList, frame) {
  const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  let scale = 1; for (const t of triList) for (let k = 0; k < 3; k++) { const p = P(tris[t * 3 + k]); scale = Math.max(scale, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])); }
  const q = 1e-5 * scale;
  const key = (i) => { const p = P(i); return Math.round(p[0] / q) + ',' + Math.round(p[1] / q) + ',' + Math.round(p[2] / q); };
  const cnt = new Map(); const dir = [];
  for (const t of triList) for (let k = 0; k < 3; k++) {
    const a = tris[t * 3 + k], b = tris[t * 3 + (k + 1) % 3]; const ka = key(a), kb = key(b);
    const uk = ka < kb ? ka + '|' + kb : kb + '|' + ka; cnt.set(uk, (cnt.get(uk) || 0) + 1); dir.push([ka, kb, a, b, uk]);
  }
  const next = new Map(); const pt = new Map();
  for (const [ka, kb, a, b, uk] of dir) if (cnt.get(uk) === 1) { next.set(ka, kb); pt.set(ka, a); pt.set(kb, b); }
  const loops = []; const used = new Set();
  for (const s of next.keys()) {
    if (used.has(s)) continue;
    const L = []; let k = s, g = 0;
    while (k && !used.has(k) && g++ < 1e6) { used.add(k); const l = toLocal(frame, P(pt.get(k))); L.push([l[0], l[1]]); k = next.get(k); }
    if (L.length >= 3) loops.push(L);
  }
  return loops;
}

// ---------- שמירה ----------
function b64(u8) { let s = ''; const CH = 0x8000; for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return btoa(s); }
function unb64(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
export function packBody(mf) {
  const m = mf.getMesh(); const np = m.numProp; const nv = m.vertProperties.length / np;
  const v = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) { v[i * 3] = m.vertProperties[i * np]; v[i * 3 + 1] = m.vertProperties[i * np + 1]; v[i * 3 + 2] = m.vertProperties[i * np + 2]; }
  return { v: b64(new Uint8Array(v.buffer)), t: b64(new Uint8Array(Uint32Array.from(m.triVerts).buffer)) };
}
export function unpackBody(p) {
  const mesh = new M.Mesh({ numProp: 3, vertProperties: new Float32Array(unb64(p.v).buffer), triVerts: new Uint32Array(unb64(p.t).buffer) });
  mesh.merge();
  return new M.Manifold(mesh);
}
export function meshFromTriangles(pos) {
  // pos: Float32Array של משולשים (STL)
  const n = pos.length / 3; const map = new Map(); const vp = []; const tv = new Uint32Array(n);
  for (let i = 0; i < n; i++) { const k = Math.round(pos[i * 3] * 1e4) + ',' + Math.round(pos[i * 3 + 1] * 1e4) + ',' + Math.round(pos[i * 3 + 2] * 1e4); let id = map.get(k); if (id === undefined) { id = vp.length / 3; map.set(k, id); vp.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); } tv[i] = id; }
  const mesh = new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(vp), triVerts: tv }); mesh.merge();
  return new M.Manifold(mesh);
}
export function toSTL(mfs) {
  const parts = mfs.map((mf) => meshOf(mf));
  const nt = parts.reduce((s, m) => s + m.tris.length / 3, 0);
  const buf = new ArrayBuffer(84 + nt * 50); const dv = new DataView(buf); dv.setUint32(80, nt, true);
  let o = 84;
  for (const m of parts) for (let t = 0; t < m.tris.length / 3; t++) {
    const P = (k) => { const i = m.tris[t * 3 + k]; return [m.verts[i * 3], m.verts[i * 3 + 1], m.verts[i * 3 + 2]]; };
    const a = P(0), b = P(1), c = P(2); const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
    for (const x of [...n, ...a, ...b, ...c]) { dv.setFloat32(o, x, true); o += 4; }
    o += 2;
  }
  return new Blob([buf], { type: 'model/stl' });
}
export function parseSTL(buf) {
  const dv = new DataView(buf);
  const n = dv.getUint32(80, true);
  if (84 + n * 50 === buf.byteLength) {
    const pos = new Float32Array(n * 9); let o = 84;
    for (let t = 0; t < n; t++) { o += 12; for (let k = 0; k < 9; k++) { pos[t * 9 + k] = dv.getFloat32(o, true); o += 4; } o += 2; }
    return pos;
  }
  const txt = new TextDecoder().decode(buf); const out = [];
  for (const m of txt.matchAll(/vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g)) out.push(+m[1], +m[2], +m[3]);
  return Float32Array.from(out);
}
