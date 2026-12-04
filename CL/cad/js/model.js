// מודל החלק: מישורים, סקיצות ופיצ'רים של נפחים + בנייה מחדש עם Manifold
import Module from '../lib/manifold.js';
import { Sketch } from './sketch.js';

export let M = null; // wasm
export async function initKernel() {
  M = await Module();
  M.setup();
  return M;
}

// ---------- וקטורים ----------
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};

export const STD = {
  front: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] },
  top: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0] },
  right: { o: [0, 0, 0], u: [0, 0, -1], v: [0, 1, 0], n: [1, 0, 0] },
};

export const toWorld = (f, x, y) => [f.o[0] + f.u[0] * x + f.v[0] * y, f.o[1] + f.u[1] * x + f.v[1] * y, f.o[2] + f.u[2] * x + f.v[2] * y];
export const toLocal = (f, p) => { const d = v3.sub(p, f.o); return [v3.dot(d, f.u), v3.dot(d, f.v), v3.dot(d, f.n)]; };
export const frameMat = (f) => [...f.u, 0, ...f.v, 0, ...f.n, 0, ...f.o, 1];

export const MATERIALS = [
  { key: 'none', density: 1000 },
  { key: 'steel', density: 7850 },
  { key: 'stainless', density: 8000 },
  { key: 'aluminum', density: 2700 },
  { key: 'brass', density: 8500 },
  { key: 'copper', density: 8960 },
  { key: 'abs', density: 1050 },
  { key: 'pla', density: 1240 },
  { key: 'nylon', density: 1150 },
  { key: 'wood', density: 600 },
];

export function newDoc(name) {
  return { v: 1, name: name || 'Part1', features: [], rollback: null, material: 'none', color: '#c8ccd4', nid: 1 };
}

export function featureById(doc, id) { return doc.features.find((f) => f.id === id); }

export function refFrame(doc, ref, frames) {
  if (!ref) return null;
  if (ref.kind === 'std') return STD[ref.which];
  if (ref.kind === 'frame') return ref.frame;
  if (ref.kind === 'feat') return frames.get(ref.id) || null;
  return null;
}

function planeFrame(base, offset, flip) {
  const n = flip ? v3.mul(base.n, -1) : base.n;
  const u = flip ? v3.mul(base.u, -1) : base.u;
  return { o: v3.add(base.o, v3.mul(base.n, offset || 0)), u, v: base.v, n };
}

// ---------- המרת סקיצה לחתך דו-ממדי ----------
export function sketchSection(sk) {
  const { loops, warnings } = sk.profiles();
  if (!loops.length) return { cs: null, warnings: [...warnings, 'noProfile'] };
  const cs = new M.CrossSection(loops, 'EvenOdd');
  if (cs.isEmpty()) return { cs: null, warnings: [...warnings, 'noProfile'] };
  return { cs, warnings };
}

function bigSize(body, frame) {
  let s = 100;
  if (body && !body.isEmpty()) { const b = body.boundingBox(); for (const v of [...b.min, ...b.max]) s = Math.max(s, Math.abs(v)); }
  for (const v of frame.o) s = Math.max(s, Math.abs(v));
  return s * 6;
}

export function extrudeTool(f, sk, frame, body) {
  const { cs, warnings } = sketchSection(sk);
  if (!cs) throw new Error(warnings.includes('open') ? 'openProfile' : 'noProfile');
  const big = bigSize(body, frame);
  const seg = (end, depth) => (end === 'through' ? big : Math.max(1e-4, +depth || 0));
  let z0, z1;
  const d1 = seg(f.end, f.depth);
  // חיתוך: כברירת מחדל לתוך החומר (נגד נורמל המישור), כמו בסולידוורקס
  const rev = f.op === 'cut' ? !f.rev : !!f.rev;
  if (f.end === 'throughBoth') { const b = bigSize(body, frame); z0 = -b; z1 = b; }
  else if (f.end === 'mid') { z0 = -d1 / 2; z1 = d1 / 2; }
  else if (rev) { z0 = -d1; z1 = 0; } else { z0 = 0; z1 = d1; }
  if (f.end !== 'mid' && f.end !== 'throughBoth' && f.dir2) {
    const d2 = seg(f.end2, f.depth2);
    if (rev) z1 = d2; else z0 = -d2;
  }
  const ex = cs.extrude(z1 - z0).translate([0, 0, z0]);
  const tool = ex.transform(frameMat(frame));
  cs.delete(); ex.delete();
  return tool;
}

export function revolveTool(f, sk, frame) {
  const axisEnt = sk.ent(f.axis) || sk.entities.find((e) => e.t === 'line' && e.cons);
  if (!axisEnt || axisEnt.t !== 'line') throw new Error('noAxis');
  const A = sk.pt(axisEnt.a), B = sk.pt(axisEnt.b);
  let d = [B.x - A.x, B.y - A.y]; const L = Math.hypot(d[0], d[1]) || 1; d = [d[0] / L, d[1] / L];
  let xp = [d[1], -d[0]];
  // הפרופיל ללא קו הציר אם הוא קו בנייה
  const { loops } = sk.profiles();
  if (!loops.length) throw new Error('noProfile');
  let sum = 0, cnt = 0;
  for (const lp of loops) for (const p of lp) { sum += (p[0] - A.x) * xp[0] + (p[1] - A.y) * xp[1]; cnt++; }
  if (sum < 0) xp = [-xp[0], -xp[1]];
  const loc = loops.map((lp) => lp.map((p) => { const q = [p[0] - A.x, p[1] - A.y]; return [q[0] * xp[0] + q[1] * xp[1], q[0] * d[0] + q[1] * d[1]]; }));
  const cs = new M.CrossSection(loc, 'EvenOdd');
  const ang = Math.min(360, Math.max(0.01, +f.angle || 360));
  const segs = Math.max(8, Math.round((96 * ang) / 360));
  let rv = cs.revolve(segs, ang);
  let start = 0;
  if (ang < 360) { if (f.mid) start = -ang / 2; else if (f.rev) start = -ang; }
  if (start) { const r2 = rv.rotate([0, 0, start]); rv.delete(); rv = r2; }
  const X = v3.norm(v3.add(v3.mul(frame.u, xp[0]), v3.mul(frame.v, xp[1])));
  const Z = v3.norm(v3.add(v3.mul(frame.u, d[0]), v3.mul(frame.v, d[1])));
  const Y = v3.cross(Z, X);
  const O = toWorld(frame, A.x, A.y);
  const tool = rv.transform([...X, 0, ...Y, 0, ...Z, 0, ...O, 1]);
  cs.delete(); rv.delete();
  return tool;
}

// ---------- רשת: עזר לחיפוש פאות סמוכות לצלע ----------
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

function edgeTool(body, mesh, edge, r, kind, scale) {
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

function axisOf(ax) {
  if (!ax) return null;
  if (ax.kind === 'axis') return { o: [0, 0, 0], d: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[ax.name] };
  return { o: ax.o, d: v3.norm(ax.d) };
}

function rotAbout(o, d, ang) {
  // מטריצת סיבוב סביב ציר (עמודות)
  const [x, y, z] = d, c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  const R = [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
  const Ro = [R[0][0] * o[0] + R[0][1] * o[1] + R[0][2] * o[2], R[1][0] * o[0] + R[1][1] * o[1] + R[1][2] * o[2], R[2][0] * o[0] + R[2][1] * o[1] + R[2][2] * o[2]];
  const tr = v3.sub(o, Ro);
  return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, tr[0], tr[1], tr[2], 1];
}

function applyOp(body, tool, op) {
  const r = op === 'cut' ? body.subtract(tool) : body.add(tool);
  return r;
}

// ---------- בנייה מחדש ----------
// opts: {upto: מספר פיצ'רים לבנות, extra: פיצ'ר זמני לתצוגה מקדימה}
export function rebuild(doc, opts = {}) {
  const frames = new Map();
  const sketches = new Map();
  const tools = new Map();
  const errors = new Map();
  const consumed = new Set();
  const trash = [];
  let bodies = [];
  let body = M.Manifold.compose([]);
  const recompose = () => {
    if (body && !bodies.includes(body)) trash.push(body);
    body = bodies.length === 0 ? M.Manifold.compose([]) : bodies.length === 1 ? bodies[0] : M.Manifold.compose(bodies);
  };
  const bbOverlap = (a, b, eps) => a.min.every((v, i) => v <= b.max[i] + eps) && a.max.every((v, i) => v >= b.min[i] - eps);
  const applyTool = (t, newBody) => {
    const tb = t.tool.boundingBox(); const eps = 1e-6 * scale;
    const hit = (b) => bbOverlap(b.boundingBox(), tb, eps);
    if (t.op === 'cut') {
      bodies = bodies.map((b) => { if (!hit(b)) return b; const r = b.subtract(t.tool); trash.push(b); return r; }).filter((b) => { if (b.isEmpty()) { trash.push(b); return false; } return true; });
    } else if (newBody || !bodies.some(hit)) {
      bodies.push(t.tool.translate([0, 0, 0]));
    } else {
      const hits = bodies.filter(hit);
      const u = M.Manifold.union([t.tool, ...hits]);
      hits.forEach((h) => trash.push(h));
      bodies = bodies.filter((b) => !hits.includes(b)).concat([u]);
    }
    recompose();
  };
  // גוף לפי נקודה (הקטן ביותר שתיבתו מכילה את הנקודה)
  const bodyAt = (pt) => {
    let best = -1, bv = Infinity;
    bodies.forEach((b, i) => { const bb = b.boundingBox(); const e = 1e-3 * scale; if (pt.every((v, k) => v >= bb.min[k] - e && v <= bb.max[k] + e)) { const vol = [0, 1, 2].reduce((a, k) => a * (bb.max[k] - bb.min[k] + 1e-9), 1); if (vol < bv) { bv = vol; best = i; } } });
    return best;
  };
  const limit = opts.upto ?? (doc.rollback ?? doc.features.length);
  const list = doc.features.slice(0, limit);
  if (opts.extra) list.push(opts.extra);
  let previewTools = null;
  let scale = 100;
  for (const f of list) {
    if (f.suppressed) continue;
    try {
      if (f.type === 'plane') {
        const base = refFrame(doc, f.ref, frames);
        if (!base) throw new Error('missingRef');
        frames.set(f.id, planeFrame(base, f.offset, f.flip));
        continue;
      }
      if (f.type === 'sketch') {
        const base = refFrame(doc, f.ref, frames);
        if (!base) throw new Error('missingRef');
        frames.set(f.id, base);
        sketches.set(f.id, new Sketch(f.data));
        continue;
      }
      let ftools = [];
      if (f.type === 'pushpull') {
        const fr = f.face; const d = +f.dist || 0;
        if (Math.abs(d) < 1e-6) throw new Error('zeroDist');
        const cs = new M.CrossSection(f.face.loops, 'EvenOdd');
        const ex = cs.extrude(Math.abs(d)).translate([0, 0, d < 0 ? d : 0]);
        const tool = ex.transform(frameMat(fr)); cs.delete(); ex.delete();
        ftools = [{ tool, op: d < 0 ? 'cut' : 'add' }];
      } else if (f.type === 'loft' || f.type === 'sweep') {
        const tool = f.type === 'loft' ? loftTool(f, sketches, frames) : sweepTool(f, sketches, frames);
        if (f.type === 'loft') { consumed.add(f.a); consumed.add(f.b); } else { consumed.add(f.profile); consumed.add(f.path); }
        ftools = [{ tool, op: f.op === 'cut' ? 'cut' : 'add' }];
      } else if (f.type === 'import') {
        // גוף מיובא (STEP/STL): רשתות שמורות כ-base64
        for (const part of f.parts || []) {
          const mesh = new M.Mesh({ numProp: 3, vertProperties: b64ToF32(part.v), triVerts: b64ToU32(part.t) });
          mesh.merge();
          let man;
          try { man = new M.Manifold(mesh); } catch (e) { throw new Error('notSolid'); }
          ftools.push({ tool: man, op: 'add' });
        }
        if (!ftools.length) throw new Error('noBody');
      } else if (f.type === 'extrude' || f.type === 'revolve') {
        const sk = sketches.get(f.sketch); const fr = frames.get(f.sketch);
        if (!sk) throw new Error('missingSketch');
        consumed.add(f.sketch);
        const tool = f.type === 'extrude' ? extrudeTool(f, sk, fr, body) : revolveTool(f, sk, fr);
        ftools = [{ tool, op: f.op }];
      } else if (f.type === 'fillet' || f.type === 'chamfer') {
        if (body.isEmpty()) throw new Error('noBody');
        const mesh = meshOf(body);
        const r = Math.max(1e-3, +(f.type === 'fillet' ? f.r : f.d) || 1);
        for (const e of f.edges || []) ftools.push(edgeTool(body, mesh, e, r, f.type, scale));
        if (!ftools.length) throw new Error('noEdges');
      } else if (f.type === 'lpattern' || f.type === 'cpattern' || f.type === 'mirror') {
        const src = [];
        for (const id of f.feats || []) { const t = tools.get(id); if (t) src.push(...t); }
        if (!src.length) throw new Error('noSeed');
        const mats = [];
        if (f.type === 'lpattern') {
          const a1 = axisOf(f.dir); if (!a1) throw new Error('noDir');
          const d1 = v3.mul(a1.d, f.rev ? -1 : 1);
          const a2 = f.dir2on ? axisOf(f.dir2) : null;
          const d2 = a2 ? v3.mul(a2.d, f.rev2 ? -1 : 1) : null;
          const n1 = Math.max(1, Math.round(f.count || 2)), n2 = a2 ? Math.max(1, Math.round(f.count2 || 2)) : 1;
          for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) {
            if (!i && !j) continue;
            let t = v3.mul(d1, (f.spacing || 10) * i);
            if (d2) t = v3.add(t, v3.mul(d2, (f.spacing2 || 10) * j));
            mats.push([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...t, 1]);
          }
        } else if (f.type === 'cpattern') {
          const ax = axisOf(f.axis); if (!ax) throw new Error('noAxis');
          const n = Math.max(2, Math.round(f.count || 4));
          const total = ((f.angle || 360) * Math.PI) / 180;
          const step = f.equal !== false ? (Math.abs((f.angle || 360) - 360) < 1e-6 ? total / n : total / (n - 1)) : total;
          for (let i = 1; i < n; i++) mats.push(rotAbout(ax.o, ax.d, (f.rev ? -1 : 1) * step * i));
        } else {
          const fr = refFrame(doc, f.plane, frames); if (!fr) throw new Error('noPlane');
          const n = v3.norm(fr.n); const k = v3.dot(n, fr.o);
          // שיקוף: x' = x - 2(n·x - k)n
          const Mm = [
            1 - 2 * n[0] * n[0], -2 * n[1] * n[0], -2 * n[2] * n[0], 0,
            -2 * n[0] * n[1], 1 - 2 * n[1] * n[1], -2 * n[2] * n[1], 0,
            -2 * n[0] * n[2], -2 * n[1] * n[2], 1 - 2 * n[2] * n[2], 0,
            2 * k * n[0], 2 * k * n[1], 2 * k * n[2], 1,
          ];
          mats.push(Mm);
        }
        for (const m of mats) for (const s of src) ftools.push({ tool: s.tool.transform(m), op: s.op });
      }
      if (f.type === 'move' || f.type === 'combine' || f.type === 'shell') {
        // פעולות על גופים קיימים
        if (!bodies.length) throw new Error('noBody');
        if (f.type === 'move') {
          const i = f.pick ? bodyAt(f.pick) : 0; if (i < 0) throw new Error('noBody');
          const m = moveMatrix(f);
          const moved = bodies[i].transform(m);
          if (f.copy) bodies.push(moved); else { trash.push(bodies[i]); bodies[i] = moved; }
          ftools = [{ tool: moved.translate([0, 0, 0]), op: 'add', moved: true }];
        } else if (f.type === 'combine') {
          const i = f.main ? bodyAt(f.main) : 0; if (i < 0) throw new Error('noBody');
          const others = (f.tools || []).map(bodyAt).filter((j) => j >= 0 && j !== i);
          if (!others.length) throw new Error('noSeed');
          const main = bodies[i]; const tl = others.map((j) => bodies[j]);
          const res = f.mode === 'subtract' ? M.Manifold.difference([main, ...tl]) : f.mode === 'common' ? M.Manifold.intersection([main, ...tl]) : M.Manifold.union([main, ...tl]);
          const drop = new Set([i, ...others]);
          bodies.forEach((b, k) => drop.has(k) && trash.push(b));
          bodies = bodies.filter((_, k) => !drop.has(k)).concat(res.isEmpty() ? [] : [res]);
        } else {
          const i = f.pick ? bodyAt(f.pick) : 0; if (i < 0) throw new Error('noBody');
          const tool = shellTool(bodies[i], f);
          const r = bodies[i].subtract(tool); trash.push(bodies[i]); bodies[i] = r;
          ftools = [{ tool, op: 'cut' }];
        }
        recompose();
      } else {
        for (const t of ftools) applyTool(t, !!f.newBody);
      }
      if (f.type === 'extrude' && f.op === 'cut' || f.type === 'revolve' && f.op === 'cut') {
        // חיתוך שלא חתך כלום = שגיאה כמו בסולידוורקס
      }
      tools.set(f.id, ftools);
      if (f === opts.extra) previewTools = ftools;
      if (!body.isEmpty()) { const b = body.boundingBox(); scale = Math.max(1, ...b.max.map((v, i) => v - b.min[i])); }
    } catch (err) {
      errors.set(f.id, err.message || String(err));
    }
  }
  for (const t of trash) try { t.delete(); } catch (e) { /* */ }
  return { body, bodies: bodies.slice(), frames, sketches, tools, errors, consumed, previewTools };
}

export function freeResult(res) {
  if (!res) return;
  try { res.body.delete(); } catch (e) { /* */ }
  if (res.bodies && res.bodies.length > 1) for (const b of res.bodies) try { b.delete(); } catch (e) { /* */ }
  for (const [, arr] of res.tools) for (const t of arr) try { t.tool.delete(); } catch (e) { /* */ }
}

// ---------- תכונות מסה ----------
export function massProps(body, density) {
  const m = meshOf(body);
  let vol = 0, area = 0; const c = [0, 0, 0];
  const nt = m.tris.length / 3;
  const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.verts.length; i += 3) for (let k = 0; k < 3; k++) { bmin[k] = Math.min(bmin[k], m.verts[i + k]); bmax[k] = Math.max(bmax[k], m.verts[i + k]); }
  for (let t = 0; t < nt; t++) {
    const a = V(m, m.tris[t * 3]), b = V(m, m.tris[t * 3 + 1]), d = V(m, m.tris[t * 3 + 2]);
    const v = v3.dot(a, v3.cross(b, d)) / 6;
    vol += v;
    for (let k = 0; k < 3; k++) c[k] += v * (a[k] + b[k] + d[k]) / 4;
    area += v3.len(v3.cross(v3.sub(b, a), v3.sub(d, a))) / 2;
  }
  const com = vol ? c.map((x) => x / vol) : [0, 0, 0];
  return { volume: vol, area, mass: (vol * 1e-9) * density, com, bmin, bmax, bodies: body.decompose ? (() => { const parts = body.decompose(); const n = parts.length; parts.forEach((p) => p.delete()); return n; })() : 1 };
}

// ---------- ייצוא STL ----------
export function toSTL(body) {
  const m = meshOf(body);
  const nt = m.tris.length / 3;
  const buf = new ArrayBuffer(84 + nt * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, nt, true);
  let o = 84;
  for (let t = 0; t < nt; t++) {
    const n = triNormal(m, t);
    for (const x of n) { dv.setFloat32(o, x, true); o += 4; }
    for (let k = 0; k < 3; k++) { const p = V(m, m.tris[t * 3 + k]); for (const x of p) { dv.setFloat32(o, x, true); o += 4; } }
    o += 2;
  }
  return new Blob([buf], { type: 'model/stl' });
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
// איחוד קודקודים כפולים (STL) לפני שמירה — מקטין את הקובץ
export function weldMesh(pos, idx) {
  const map = new Map(); const out = []; const tri = new Uint32Array(idx ? idx.length : pos.length / 3);
  const n = idx ? idx.length : pos.length / 3;
  for (let k = 0; k < n; k++) {
    const i = idx ? idx[k] : k;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const key = Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' + Math.round(z * 1e4);
    let j = map.get(key); if (j === undefined) { j = out.length / 3; out.push(x, y, z); map.set(key, j); }
    tri[k] = j;
  }
  return { v: f32ToB64(out), t: u32ToB64(tri), nTri: n / 3 };
}

// ---------- Move / Copy ----------
export function moveMatrix(f) {
  let m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  if (f.rot && Math.abs(+f.rot.angle || 0) > 1e-9) m = rotAbout(f.rot.center || [0, 0, 0], v3.norm(f.rot.axis || [0, 1, 0]), ((+f.rot.angle) * Math.PI) / 180);
  const t = f.t || [0, 0, 0];
  m[12] += t[0]; m[13] += t[1]; m[14] += t[2];
  return m;
}

// ---------- Shell לחלקים פריזמטיים (פרופיל קבוע לאורך ציר) ----------
function shellTool(b, f) {
  const th = Math.max(1e-3, +f.t || 1);
  const mesh = meshOf(b); const nt = mesh.tris.length / 3;
  const normals = []; for (let t = 0; t < nt; t++) normals.push(triNormal(mesh, t));
  const cands = [];
  if (f.open && f.open.length) cands.push(v3.norm(f.open[0].n));
  cands.push([0, 0, 1], [0, 1, 0], [1, 0, 0]);
  for (const n of normals) if (!cands.some((c) => Math.abs(v3.dot(c, n)) > 0.9999)) cands.push(n);
  const vol = b.volume();
  for (const ax of cands) {
    if (!normals.every((n) => { const d = Math.abs(v3.dot(n, ax)); return d > 0.9999 || d < 1e-4; })) continue;
    // מסגרת שבה הציר הוא Z
    const X = v3.norm(Math.abs(ax[0]) < 0.9 ? v3.cross([1, 0, 0], ax) : v3.cross([0, 1, 0], ax)); const Y = v3.cross(ax, X);
    const toL = [X[0], Y[0], ax[0], 0, X[1], Y[1], ax[1], 0, X[2], Y[2], ax[2], 0, 0, 0, 0, 1];
    const toW = [...X, 0, ...Y, 0, ...ax, 0, 0, 0, 0, 1];
    const loc = b.transform(toL); const bb = loc.boundingBox(); const z0 = bb.min[2], z1 = bb.max[2];
    const sec = loc.slice((z0 + z1) / 2);
    const area = sec.area();
    if (Math.abs(area * (z1 - z0) - vol) > 0.01 * vol) { loc.delete(); sec.delete(); continue; }
    const inner = sec.offset(-th, 'Miter');
    if (inner.isEmpty()) { loc.delete(); sec.delete(); throw new Error('shellThin'); }
    let a = z0 + th, c = z1 - th;
    for (const o of f.open || []) { const s2 = v3.dot(v3.norm(o.n), ax); if (s2 > 0.5) c = z1 + 1; else if (s2 < -0.5) a = z0 - 1; }
    if (c <= a) throw new Error('shellThin');
    const ex = inner.extrude(c - a).translate([0, 0, a]);
    const tool = ex.transform(toW);
    loc.delete(); sec.delete(); inner.delete(); ex.delete();
    return tool;
  }
  throw new Error('shellShape');
}

// ---------- Loft / Sweep: בניית רשת מטבעות ----------
function loopOf(sk, fr) {
  const { loops } = sk.profiles(128);
  if (!loops.length) throw new Error('noProfile');
  let best = loops[0], ba = 0;
  for (const l of loops) { let A = 0; for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; A += p[0] * q[1] - q[0] * p[1]; } if (Math.abs(A) > ba) { ba = Math.abs(A); best = l; } }
  let A = 0; for (let i = 0; i < best.length; i++) { const p = best[i], q = best[(i + 1) % best.length]; A += p[0] * q[1] - q[0] * p[1]; }
  const pts2 = A < 0 ? best.slice().reverse() : best;
  return { pts2, world: pts2.map(([x, y]) => toWorld(fr, x, y)) };
}
function resampleClosed(pts, n) {
  const L = [0]; for (let i = 1; i <= pts.length; i++) L.push(L[i - 1] + v3.len(v3.sub(pts[i % pts.length], pts[i - 1])));
  const tot = L[L.length - 1]; const out = []; let j = 0;
  for (let k = 0; k < n; k++) {
    const s = (tot * k) / n; while (L[j + 1] < s && j < pts.length - 1) j++;
    const a = pts[j], b = pts[(j + 1) % pts.length]; const tt = (s - L[j]) / Math.max(1e-12, L[j + 1] - L[j]);
    out.push(v3.add(a, v3.mul(v3.sub(b, a), tt)));
  }
  return out;
}
function meshFromRings(rings, capA2, capB2) {
  // rings: מערך טבעות (כל אחת n נקודות), capA2/capB2: נקודות דו-ממדיות לטריאנגולציה של המכסים
  const n = rings[0].length, R = rings.length;
  const pos = []; for (const r of rings) for (const p of r) pos.push(...p);
  const tris = [];
  for (let i = 0; i < R - 1; i++) for (let k = 0; k < n; k++) {
    const a = i * n + k, b = i * n + (k + 1) % n, c = (i + 1) * n + k, d = (i + 1) * n + (k + 1) % n;
    tris.push(a, b, d, a, d, c);
  }
  const capTris = (pts2, off, flip) => { const tr = M.triangulate([pts2]); for (const t of tr) { if (flip) tris.push(off + t[0], off + t[2], off + t[1]); else tris.push(off + t[0], off + t[1], off + t[2]); } };
  capTris(capA2, 0, true); capTris(capB2, (R - 1) * n, false);
  let mesh = new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(pos), triVerts: Uint32Array.from(tris) });
  mesh.merge();
  let man;
  try { man = new M.Manifold(mesh); } catch (e) { throw new Error('loftFail'); }
  if (man.volume() < 0) {
    for (let i = 0; i < tris.length; i += 3) { const t = tris[i + 1]; tris[i + 1] = tris[i + 2]; tris[i + 2] = t; }
    mesh = new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(pos), triVerts: Uint32Array.from(tris) }); mesh.merge();
    man = new M.Manifold(mesh);
  }
  return man;
}
function loftTool(f, sketches, frames) {
  const ska = sketches.get(f.a), skb = sketches.get(f.b);
  if (!ska || !skb) throw new Error('missingSketch');
  const A = loopOf(ska, frames.get(f.a)), B = loopOf(skb, frames.get(f.b));
  const n = 96;
  const ra = resampleClosed(A.world, n); let rb = resampleClosed(B.world, n);
  // אותו כיוון סיבוב ביחס לכיוון הלופט
  const ca = ra.reduce((s, p) => v3.add(s, p), [0, 0, 0]).map((v) => v / n), cb = rb.reduce((s, p) => v3.add(s, p), [0, 0, 0]).map((v) => v / n);
  const nrm = (r, c) => { let acc = [0, 0, 0]; for (let i = 0; i < r.length; i++) acc = v3.add(acc, v3.cross(v3.sub(r[i], c), v3.sub(r[(i + 1) % r.length], c))); return acc; };
  if (v3.dot(nrm(ra, ca), nrm(rb, cb)) < 0) rb = rb.reverse();
  // יישור נקודת ההתחלה (מינימום מרחק כולל)
  let bestS = 0, bd = Infinity;
  for (let sft = 0; sft < n; sft++) { let d = 0; for (let i = 0; i < n; i += 4) d += v3.len(v3.sub(v3.sub(ra[i], ca), v3.sub(rb[(i + sft) % n], cb))); if (d < bd) { bd = d; bestS = sft; } }
  rb = rb.map((_, i) => rb[(i + bestS) % n]);
  const fa = frames.get(f.a), fb = frames.get(f.b);
  const to2 = (fr, p) => { const l = toLocal(fr, p); return [l[0], l[1]]; };
  return meshFromRings([ra, rb], ra.map((p) => to2(fa, p)), rb.map((p) => to2(fb, p)));
}
function pathOf(sk, fr) {
  // שרשור קווים/קשתות למסלול רציף
  const ents = sk.entities.filter((e) => (e.t === 'line' || e.t === 'arc') && !e.ref);
  if (!ents.length) throw new Error('noPath');
  const segs = ents.map((e) => ({ e, a: e.a, b: e.b, pts: sk.polyline(e, 48) }));
  const deg = new Map(); for (const g of segs) { deg.set(g.a, (deg.get(g.a) || 0) + 1); deg.set(g.b, (deg.get(g.b) || 0) + 1); }
  let start = segs[0].a; for (const [k, v] of deg) if (v === 1) { start = k; break; }
  const used = new Set(); const out = []; let cur = start;
  for (let it = 0; it < segs.length; it++) {
    const g = segs.find((x) => !used.has(x) && (x.a === cur || x.b === cur)); if (!g) break;
    used.add(g); const pts = g.a === cur ? g.pts : g.pts.slice().reverse();
    for (let i = out.length ? 1 : 0; i < pts.length; i++) out.push(toWorld(fr, pts[i][0], pts[i][1]));
    cur = g.a === cur ? g.b : g.a;
  }
  // דילול נקודות כפולות
  return out.filter((p, i) => i === 0 || v3.len(v3.sub(p, out[i - 1])) > 1e-6);
}
function sweepTool(f, sketches, frames) {
  const skp = sketches.get(f.profile), skr = sketches.get(f.path);
  if (!skp || !skr) throw new Error('missingSketch');
  const fp = frames.get(f.profile);
  const prof = loopOf(skp, fp);
  const path = pathOf(skr, frames.get(f.path));
  if (path.length < 2) throw new Error('noPath');
  const n = 64;
  const ring0 = resampleClosed(prof.world, n);
  // מסגרת התחלתית: T לאורך המסלול, N ו-B מהמישור של הפרופיל
  let T = v3.norm(v3.sub(path[1], path[0]));
  let N = v3.sub(fp.u, v3.mul(T, v3.dot(fp.u, T))); if (v3.len(N) < 1e-6) N = v3.sub(fp.v, v3.mul(T, v3.dot(fp.v, T)));
  N = v3.norm(N); let B = v3.cross(T, N);
  const P0 = path[0];
  const local = ring0.map((p) => { const d = v3.sub(p, P0); return [v3.dot(d, N), v3.dot(d, B), v3.dot(d, T)]; });
  const rings = [];
  for (let i = 0; i < path.length; i++) {
    if (i > 0) {
      const Tn = v3.norm(i < path.length - 1 ? v3.sub(path[i + 1], path[i - 1]) : v3.sub(path[i], path[i - 1]));
      // העברה מקבילה (Rotation Minimizing Frame)
      const ax = v3.cross(T, Tn); const s = v3.len(ax);
      if (s > 1e-9) { const ang = Math.atan2(s, v3.dot(T, Tn)); const R = rotAbout([0, 0, 0], v3.mul(ax, 1 / s), ang); const rot = (w) => [R[0] * w[0] + R[4] * w[1] + R[8] * w[2], R[1] * w[0] + R[5] * w[1] + R[9] * w[2], R[2] * w[0] + R[6] * w[1] + R[10] * w[2]]; N = v3.norm(rot(N)); B = v3.cross(Tn, N); }
      T = Tn;
    }
    const P = path[i];
    rings.push(local.map(([x, y, z]) => v3.add(P, v3.add(v3.mul(N, x), v3.add(v3.mul(B, y), v3.mul(T, z))))));
  }
  const cap2 = local.map(([x, y]) => [x, y]);
  return meshFromRings(rings, cap2, cap2);
}
