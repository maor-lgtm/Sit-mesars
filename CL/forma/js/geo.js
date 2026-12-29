// Forma — גאומטריה בסיסית: וקטורים, Manifold, פאות וצלעות של רשת, רדיוס/שיפוע לצלע
import Module from '../lib/manifold.js';

export let M = null;
export async function initKernel() { M = await Module(); M.setup(); return M; }

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};
export function meshOf(body) {
  const mesh = body.getMesh();
  const np = mesh.numProp;
  const vp = mesh.vertProperties, tv = mesh.triVerts;
  const nv = vp.length / np;
  const verts = new Float64Array(nv * 3);
  for (let i = 0; i < nv; i++) { verts[i * 3] = vp[i * np]; verts[i * 3 + 1] = vp[i * np + 1]; verts[i * 3 + 2] = vp[i * np + 2]; }
  return { verts, tris: Uint32Array.from(tv) };
}
const V = (m, i) => [m.verts[i * 3], m.verts[i * 3 + 1], m.verts[i * 3 + 2]];
function triNormal(m, t) {
  const a = V(m, m.tris[t * 3]), b = V(m, m.tris[t * 3 + 1]), c = V(m, m.tris[t * 3 + 2]);
  return v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
}

function cornerRegion(t1, t2, n1, n2, r, kind) {
  // t1,t2,n1,n2: וקטורים דו-ממדיים; מחזיר פוליגון סביב הראשית
  const cosA = Math.max(-1, Math.min(1, t1[0] * t2[0] + t1[1] * t2[1]));
  const alpha = Math.acos(cosA);
  if (alpha < 0.02 || alpha > Math.PI - 0.02) throw new Error('flatEdge');
  const convex = (n1[0] * t2[0] + n1[1] * t2[1]) < 0;
  const s = convex ? 1 : -1, eps = r * 0.02;
  const tan = r / Math.tan(alpha / 2);
  const T1 = [t1[0] * tan, t1[1] * tan], T2 = [t2[0] * tan, t2[1] * tan];
  const off = (p, n) => [p[0] + s * n[0] * eps, p[1] + s * n[1] * eps];
  const pts = [off(T1, n1), [s * (n1[0] + n2[0]) * eps, s * (n1[1] + n2[1]) * eps], off(T2, n2)];
  if (kind === 'chamfer') {
    pts.push(T2, T1);
  } else {
    let b = [t1[0] + t2[0], t1[1] + t2[1]]; const bl = Math.hypot(b[0], b[1]); b = [b[0] / bl, b[1] / bl];
    const dc = r / Math.sin(alpha / 2);
    const C = [b[0] * dc, b[1] * dc];
    const a1 = Math.atan2(T2[1] - C[1], T2[0] - C[0]);
    let a2 = Math.atan2(T1[1] - C[1], T1[0] - C[0]);
    let da = a2 - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const n = Math.max(4, Math.ceil((Math.abs(da) / Math.PI) * 32));
    for (let i = 0; i <= n; i++) { const a = a1 + (da * i) / n; pts.push([C[0] + r * Math.cos(a), C[1] + r * Math.sin(a)]); }
  }
  // כיוון חיובי
  let A = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }
  if (A < 0) pts.reverse();
  return { pts, convex };
}

// צלעות חדות של הרשת (לחיפוש צלע חלופית אחרי שינוי מידות)
function sharpSegs(mesh) {
  const edgeMap = new Map(); const nt = mesh.tris.length / 3;
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = mesh.tris[t * 3 + k], b = mesh.tris[t * 3 + (k + 1) % 3];
    const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    let arr = edgeMap.get(key); if (!arr) { arr = []; edgeMap.set(key, arr); } arr.push(t);
  }
  const out = []; const cos = Math.cos((20 * Math.PI) / 180);
  for (const [key, arr] of edgeMap) {
    if (arr.length !== 2) continue;
    if (v3.dot(triNormal(mesh, arr[0]), triNormal(mesh, arr[1])) > cos) continue;
    const a = Math.floor(key / 4294967296), b = key % 4294967296;
    out.push(...V(mesh, a), ...V(mesh, b));
  }
  return new Float32Array(out);
}
function relocateEdge(mesh, edge) {
  const segs = sharpSegs(mesh); const n = segs.length / 6;
  let best = -1, bd = Infinity;
  const mid = edge.kind === 'line' ? v3.mul(v3.add(edge.a, edge.b), 0.5) : edge.c;
  const dir = edge.kind === 'line' ? v3.norm(v3.sub(edge.b, edge.a)) : null;
  for (let i = 0; i < n; i++) {
    const a = [segs[i * 6], segs[i * 6 + 1], segs[i * 6 + 2]], b = [segs[i * 6 + 3], segs[i * 6 + 4], segs[i * 6 + 5]];
    const d = v3.norm(v3.sub(b, a));
    if (dir && Math.abs(v3.dot(d, dir)) < 0.999) continue;
    if (!dir && Math.abs(v3.dot(d, edge.ax)) > 0.2) continue;
    const m = v3.mul(v3.add(a, b), 0.5);
    let dist;
    if (dir) { const q = v3.sub(m, mid); dist = v3.len(v3.sub(q, v3.mul(dir, v3.dot(q, dir)))); }
    else dist = Math.abs(v3.len(v3.sub(m, edge.c)) - edge.r) + Math.abs(v3.dot(v3.sub(m, edge.c), edge.ax));
    if (dist < bd) { bd = dist; best = i; }
  }
  if (best < 0) return null;
  const e2 = edgeFromSegments(segs, best);
  if (e2.kind !== edge.kind) return null;
  if (e2.kind === 'arc' && (Math.abs(Math.abs(v3.dot(e2.ax, edge.ax)) - 1) > 1e-3)) return null;
  return e2;
}

export function edgeTool(body, mesh, edge, r, kind, scale) {
  try { return edgeTool0(body, mesh, edge, r, kind, scale); }
  catch (err) {
    if (err.message !== 'edgeMissing') throw err;
    const e2 = relocateEdge(mesh, edge);
    if (!e2) throw err;
    return edgeTool0(body, mesh, e2, r, kind, scale);
  }
}
function edgeTool0(body, mesh, edge, r, kind, scale) {
  const tol = 1e-4 * scale + 1e-6;
  if (edge.kind === 'line') {
    const A = edge.a, B = edge.b; const e = v3.sub(B, A); const L = v3.len(e); const ed = v3.mul(e, 1 / L);
    const clusters = [];
    const onEdge = (p) => { const q = v3.sub(p, A); const t = v3.dot(q, ed); if (t < -tol || t > L + tol) return false; return v3.len(v3.sub(q, v3.mul(ed, t))) < tol; };
    const nt = mesh.tris.length / 3;
    for (let t = 0; t < nt; t++) {
      const ids = [mesh.tris[t * 3], mesh.tris[t * 3 + 1], mesh.tris[t * 3 + 2]];
      const on = ids.map((i) => onEdge(V(mesh, i)));
      const c = on.filter(Boolean).length;
      if (c !== 2) continue;
      const third = V(mesh, ids[on.indexOf(false)]);
      const n = triNormal(mesh, t);
      let cl = clusters.find((k) => v3.dot(k.n, n) > 0.999);
      if (!cl) clusters.push({ n, third });
      if (clusters.length >= 2) break;
    }
    if (clusters.length < 2) throw new Error('edgeMissing');
    const tdir = (p) => { const q = v3.sub(p, A); return v3.norm(v3.sub(q, v3.mul(ed, v3.dot(q, ed)))); };
    const t1 = tdir(clusters[0].third), t2 = tdir(clusters[1].third);
    const X = t1; const Y = v3.norm(v3.sub(t2, v3.mul(X, v3.dot(t2, X)))); const Z = v3.cross(X, Y);
    const to2 = (w) => [v3.dot(w, X), v3.dot(w, Y)];
    const { pts, convex } = cornerRegion(to2(t1), to2(t2), to2(clusters[0].n), to2(clusters[1].n), r, kind);
    const start = v3.dot(Z, ed) > 0 ? A : B;
    const cs = new M.CrossSection([pts]);
    const ex = cs.extrude(L);
    const tool = ex.transform([...X, 0, ...Y, 0, ...Z, 0, ...start, 1]);
    cs.delete(); ex.delete();
    return { tool, op: convex ? 'cut' : 'add' };
  }
  // קשת/מעגל
  const c = edge.c, ax = v3.norm(edge.ax), R0 = edge.r;
  const u0 = v3.norm(edge.u0), w0 = v3.cross(ax, u0);
  const sweep = edge.sweep || Math.PI * 2;
  const polar = (p) => { const q = v3.sub(p, c); const z = v3.dot(q, ax); const rad = v3.sub(q, v3.mul(ax, z)); const rho = v3.len(rad); let ang = Math.atan2(v3.dot(rad, w0), v3.dot(rad, u0)); if (ang < 0) ang += Math.PI * 2; return { z, rho, ang, rd: v3.mul(rad, 1 / (rho || 1)) }; };
  const onEdge = (p) => { const k = polar(p); return Math.abs(k.z) < tol && Math.abs(k.rho - R0) < tol * 4 + R0 * 1e-3 && (sweep >= Math.PI * 2 - 1e-6 || k.ang <= sweep + 1e-3); };
  const clusters = [];
  const nt = mesh.tris.length / 3;
  for (let t = 0; t < nt; t++) {
    const ids = [mesh.tris[t * 3], mesh.tris[t * 3 + 1], mesh.tris[t * 3 + 2]];
    const on = ids.map((i) => onEdge(V(mesh, i)));
    if (on.filter(Boolean).length !== 2) continue;
    const third = V(mesh, ids[on.indexOf(false)]);
    const n = triNormal(mesh, t);
    const k = polar(third);
    const t2d = [k.rho - R0, k.z]; const tl = Math.hypot(t2d[0], t2d[1]) || 1;
    const n2d = [v3.dot(n, k.rd), v3.dot(n, ax)];
    const planar = Math.abs(n2d[1]) > 0.98;
    if (!clusters.find((q) => q.planar === planar)) clusters.push({ planar, t: [t2d[0] / tl, t2d[1] / tl], n: n2d });
    if (clusters.length >= 2) break;
  }
  if (clusters.length < 2) throw new Error('edgeMissing');
  const { pts, convex } = cornerRegion(clusters[0].t, clusters[1].t, clusters[0].n, clusters[1].n, r, kind);
  const shifted = pts.map((p) => [Math.max(0, p[0] + R0), p[1]]);
  const cs = new M.CrossSection([shifted]);
  const deg = Math.min(360, (sweep * 180) / Math.PI);
  const rv = cs.revolve(Math.max(16, Math.round(96 * deg / 360)), deg);
  const tool = rv.transform([...u0, 0, ...w0, 0, ...ax, 0, ...c, 1]);
  cs.delete(); rv.delete();
  return { tool, op: convex ? 'cut' : 'add' };
}

// ---------- כל העיגולים/הקשתות בקבוצת צלעות (למרכזים בהצמדה) ----------
// מחזיר [{c, ax, r, closed, pts}] — כל שרשרת צלעות דרך קודקודים בדרגה 2 שיושבת על עיגול
export function edgeCircles(segs) {
  const n = segs.length / 6; if (!n) return [];
  const P = (i, k) => [segs[i * 6 + k * 3], segs[i * 6 + k * 3 + 1], segs[i * 6 + k * 3 + 2]];
  const key = (p) => p.map((x) => Math.round(x * 1e4)).join(',');
  const adj = new Map();
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { const kk = key(P(i, k)); if (!adj.has(kk)) adj.set(kk, []); adj.get(kk).push([i, k]); }
  const used = new Uint8Array(n); const out = [];
  const deg2 = (p) => (adj.get(key(p)) || []).length === 2;
  for (let s0 = 0; s0 < n; s0++) {
    if (used[s0]) continue;
    // הולכים אחורה עד קצה השרשרת (או סגירה), ואז קדימה ואוספים
    let start = s0, sk = 0, guard = 0;
    { let i = s0, k = 0; while (guard++ < n) { const p = P(i, k); if (!deg2(p)) break; const nb = adj.get(key(p)).find(([j]) => j !== i); if (!nb || nb[0] === s0) break; i = nb[0]; k = 1 - nb[1]; start = i; sk = k; } }
    const pts = [P(start, sk)]; let i = start, k = sk, closed = false; guard = 0;
    while (guard++ < n) {
      used[i] = 1; const q = P(i, 1 - k); pts.push(q);
      if (!deg2(q)) break;
      const nb = adj.get(key(q)).find(([j]) => j !== i); if (!nb) break;
      if (nb[0] === start) { closed = true; pts.pop(); break; }
      if (used[nb[0]]) break;
      i = nb[0]; k = nb[1];
    }
    if (pts.length < 8) continue;
    const circ = fitCircle(pts); if (!circ) continue;
    const { c, ax, r } = circ; const tol = 2e-3 * r + 1e-5;
    if (!pts.every((p) => Math.abs(v3.len(v3.sub(p, c)) - r) < tol && Math.abs(v3.dot(v3.sub(p, c), ax)) < tol)) continue;
    out.push({ c, ax, r, closed, pts });
  }
  return out;
}

// ---------- זיהוי צלע מתוך קטעי קווים (לבחירת צלעות לרדיוס/שיפוע) ----------
export function edgeFromSegments(segs, idx) {
  // segs: Float32Array [x1,y1,z1,x2,y2,z2,...]
  const n = segs.length / 6;
  const P = (i, k) => [segs[i * 6 + k * 3], segs[i * 6 + k * 3 + 1], segs[i * 6 + k * 3 + 2]];
  const key = (p) => p.map((x) => Math.round(x * 1e4)).join(',');
  const adj = new Map();
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { const kk = key(P(i, k)); if (!adj.has(kk)) adj.set(kk, []); adj.get(kk).push([i, k]); }
  const a0 = P(idx, 0), b0 = P(idx, 1);
  const dir = v3.norm(v3.sub(b0, a0));
  const collinear = (p) => v3.len(v3.cross(v3.sub(p, a0), dir)) < 1e-4 * (1 + v3.len(v3.sub(p, a0)));
  // הליכה לאורך שרשרת צלעות דרך קודקודים בדרגה 2
  const walk = (start, stopAt) => {
    const out = []; let p = start, prev = idx, closed = false;
    for (let g = 0; g < n; g++) {
      const nb = (adj.get(key(p)) || []).filter(([i]) => i !== prev);
      if (nb.length !== 1) break;
      const [i, k] = nb[0]; const q = P(i, 1 - k);
      prev = i;
      if (key(q) === key(stopAt)) { closed = true; break; }
      out.push(q); p = q;
    }
    return { out, closed };
  };
  const fw = walk(b0, a0);
  const bw = fw.closed ? { out: [] } : walk(a0, b0);
  // קו ישר
  let A = a0, B = b0;
  for (const q of fw.out) { if (!collinear(q)) break; B = q; }
  for (const q of bw.out) { if (!collinear(q)) break; A = q; }
  const pts = [...bw.out.slice().reverse(), a0, b0, ...fw.out];
  if (pts.length >= 5) {
    const circ = fitCircle(pts);
    if (circ) {
      const { c, ax, r } = circ;
      const ok = pts.every((p) => Math.abs(v3.len(v3.sub(p, c)) - r) < 2e-3 * r + 1e-5 && Math.abs(v3.dot(v3.sub(p, c), ax)) < 2e-3 * r + 1e-5);
      if (ok && v3.len(v3.sub(B, A)) < 0.5 * r) {
        if (fw.closed) return { kind: 'arc', c, ax, r, u0: v3.norm(v3.sub(pts[0], c)), sweep: Math.PI * 2 };
        const u0 = v3.norm(v3.sub(pts[0], c));
        const angIn = (p, axx) => { const w0 = v3.cross(axx, u0); const q = v3.norm(v3.sub(p, c)); let an = Math.atan2(v3.dot(q, w0), v3.dot(q, u0)); if (an < 0) an += Math.PI * 2; return an; };
        let axx = ax;
        if (angIn(pts[1], axx) > Math.PI) axx = v3.mul(ax, -1);
        let end = angIn(pts[pts.length - 1], axx);
        if (end < 1e-6) end = Math.PI * 2;
        return { kind: 'arc', c, ax: axx, r, u0, sweep: end };
      }
    }
  }
  return { kind: 'line', a: A, b: B };
}

function fitCircle(pts) {
  const a = pts[0], b = pts[Math.floor(pts.length / 3)], c = pts[Math.floor((2 * pts.length) / 3)];
  const ab = v3.sub(b, a), ac = v3.sub(c, a);
  const nrm = v3.cross(ab, ac); const nl = v3.len(nrm);
  if (nl < 1e-9) return null;
  const ax = v3.mul(nrm, 1 / nl);
  const t1 = v3.mul(v3.cross(nrm, ab), v3.dot(ac, ac));
  const t2 = v3.mul(v3.cross(ac, nrm), v3.dot(ab, ab));
  const cen = v3.add(a, v3.mul(v3.add(t1, t2), 1 / (2 * nl * nl)));
  return { c: cen, ax, r: v3.len(v3.sub(a, cen)) };
}

// ---------- קידוד רשתות לשמירה ----------
function bytesToB64(u8) { let s = ''; const CH = 0x8000; for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return btoa(s); }
function b64ToBytes(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
export const f32ToB64 = (a) => bytesToB64(new Uint8Array(Float32Array.from(a).buffer));
export const u32ToB64 = (a) => bytesToB64(new Uint8Array(Uint32Array.from(a).buffer));
export const b64ToF32 = (b) => new Float32Array(b64ToBytes(b).buffer);
export const b64ToU32 = (b) => new Uint32Array(b64ToBytes(b).buffer);

// חלוקה לפאות: מישוריות + משטחים מעוגלים, וחישוב צלעות
export function analyzeFaces(pos, tris) {
  const nt = tris.length / 3;
  const triN = new Array(nt), triA = new Float64Array(nt), triD = new Float64Array(nt);
  const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  for (let t = 0; t < nt; t++) {
    const a = P(tris[t * 3]), b = P(tris[t * 3 + 1]), c = P(tris[t * 3 + 2]);
    const cr = v3.cross(v3.sub(b, a), v3.sub(c, a)); const l = v3.len(cr);
    triA[t] = l / 2; triN[t] = l > 0 ? v3.mul(cr, 1 / l) : [0, 0, 1]; triD[t] = v3.dot(triN[t], a);
  }
  const edgeMap = new Map();
  const ek = (a, b) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = tris[t * 3 + k], b = tris[t * 3 + (k + 1) % 3];
    const key = ek(a, b); let arr = edgeMap.get(key); if (!arr) { arr = []; edgeMap.set(key, arr); } arr.push(t);
  }
  // שלב 1: קבוצות מישוריות
  // גודל המודל (לא המרחק מהראשית) קובע מה נחשב משולש מנוון; המרחק מהראשית מוסיף רק לסבולת הדיוק
  let scale = 0, absMax = 0; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) { const k = i % 3, v = pos[i]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; absMax = Math.max(absMax, Math.abs(v)); }
  if (pos.length) scale = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const dtol = 1e-5 * (scale + 1) + 4e-7 * absMax;
  const atol = 1e-6 * (scale * scale + 1);
  const deg = new Uint8Array(nt); for (let t = 0; t < nt; t++) deg[t] = triA[t] < atol ? 1 : 0;
  const g1 = new Int32Array(nt).fill(-1); let ng = 0;
  const neighbors = (t) => { const o = []; for (let k = 0; k < 3; k++) { const arr = edgeMap.get(ek(tris[t * 3 + k], tris[t * 3 + (k + 1) % 3])); if (arr) for (const u of arr) if (u !== t) o.push(u); } return o; };
  const seedN = [];
  // כל קודקודי המשולש u על המישור של משולש הזרע t (לא השוואת d — רגישה לטעות בנורמל כשרחוק מהראשית)
  const onPlane = (u, t) => { const n = triN[t]; for (let k = 0; k < 3; k++) { const i = tris[u * 3 + k]; if (Math.abs(n[0] * pos[i * 3] + n[1] * pos[i * 3 + 1] + n[2] * pos[i * 3 + 2] - triD[t]) > dtol) return false; } return true; };
  const order = [...Array(nt).keys()].sort((a, b) => deg[a] - deg[b]);
  for (const t of order) {
    if (g1[t] >= 0) continue;
    const st = [t]; g1[t] = ng; seedN.push(triN[t]);
    while (st.length) {
      const x = st.pop();
      if (deg[t]) break;
      for (const u of neighbors(x)) if (g1[u] < 0 && !deg[u] && v3.dot(triN[u], triN[t]) > 0.99999 && onPlane(u, t)) { g1[u] = ng; st.push(u); }
    }
    ng++;
  }
  // משולשים מנוונים שנשארו לבד — מצרפים לקבוצה שכנה
  {
    const gArea = new Float64Array(ng); for (let t = 0; t < nt; t++) gArea[g1[t]] += triA[t];
    // משולש מנוון מצטרף לשכן שלאורך הצלע הארוכה שלו
    const lenE = (a, b) => v3.len(v3.sub(P(a), P(b)));
    for (let it = 0; it < 8; it++) {
      let ch = false;
      for (let t = 0; t < nt; t++) {
        if (!deg[t] || gArea[g1[t]] >= atol) continue;
        const ks = [0, 1, 2].sort((i, j) => lenE(tris[t * 3 + j], tris[t * 3 + (j + 1) % 3]) - lenE(tris[t * 3 + i], tris[t * 3 + (i + 1) % 3]));
        for (const k of ks) {
          const arr = edgeMap.get(ek(tris[t * 3 + k], tris[t * 3 + (k + 1) % 3])) || [];
          const u = arr.find((x) => x !== t && gArea[g1[x]] >= atol);
          if (u !== undefined) { g1[t] = g1[u]; ch = true; break; }
        }
      }
      if (!ch) break;
    }
  }
  // אזורים חלקים: איחוד קבוצות על פני צלעות בזווית קטנה
  const gT = Array.from({ length: ng }, () => []);
  const gA = new Float64Array(ng);
  for (let t = 0; t < nt; t++) { gT[g1[t]].push(t); gA[g1[t]] += triA[t]; }
  const smoothCos = Math.cos((11 * Math.PI) / 180);
  const rp = Array.from({ length: ng }, (_, i) => i);
  const rfind = (x) => { while (rp[x] !== x) { rp[x] = rp[rp[x]]; x = rp[x]; } return x; };
  const smoothPairs = [];
  for (const [, arr] of edgeMap) {
    if (arr.length !== 2) continue;
    const [a, b] = arr; const ga = g1[a], gb = g1[b];
    if (ga === gb) continue;
    if (v3.dot(seedN[ga], seedN[gb]) > smoothCos) { rp[rfind(ga)] = rfind(gb); smoothPairs.push([ga, gb]); }
  }
  const regA = new Map(), regN = new Map();
  for (let g = 0; g < ng; g++) { const r = rfind(g); regA.set(r, (regA.get(r) || 0) + gA[g]); regN.set(r, (regN.get(r) || 0) + 1); }
  // קבוצה קטנה בתוך אזור חלק = פאסטה של משטח מעוגל
  const facet = new Array(ng).fill(false);
  for (let g = 0; g < ng; g++) { const r = rfind(g); if (regN.get(r) > 1 && gA[g] < 0.09 * regA.get(r)) facet[g] = true; }
  const par = Array.from({ length: ng }, (_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (const [ga, gb] of smoothPairs) if (facet[ga] && facet[gb]) par[find(ga)] = find(gb);
  const faceOf = new Map(); const faces = [];
  const triFace = new Int32Array(nt);
  for (let t = 0; t < nt; t++) {
    const r = find(g1[t]);
    let f = faceOf.get(r);
    if (f === undefined) { f = faces.length; faceOf.set(r, f); faces.push({ tris: [], planar: !facet[g1[t]], normal: seedN[g1[t]], point: P(tris[t * 3]), area: 0 }); }
    faces[f].tris.push(t); faces[f].area += triA[t];
    triFace[t] = f;
  }
  for (const f of faces) if (f.planar) { const set = new Set(f.tris.map((t) => g1[t])); if (set.size > 1) f.planar = false; }
  // צלעות: בין פאות שונות; צלעות פנימיות במשטחים מעוגלים נשמרות לקווי מתאר
  const edges = [];
  const smoothE = [];
  for (const [key, arr] of edgeMap) {
    if (arr.length === 2 && triFace[arr[0]] === triFace[arr[1]]) {
      if (!faces[triFace[arr[0]]].planar && !deg[arr[0]] && !deg[arr[1]]) { const a = Math.floor(key / 4294967296), b = key % 4294967296; smoothE.push(a, b, arr[0], arr[1]); }
      continue;
    }
    if (arr.length === 2 && v3.dot(seedN[g1[arr[0]]], seedN[g1[arr[1]]]) > 0.99995) continue;
    const a = Math.floor(key / 4294967296), b = key % 4294967296;
    edges.push(...P(a), ...P(b));
  }
  return { faces, triFace, triN, triA, edges: new Float32Array(edges), smoothE: Uint32Array.from(smoothE), pos };
}
