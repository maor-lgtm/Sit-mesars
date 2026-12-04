// ייצוא STEP (AP214) — כל גוף הופך ל-MANIFOLD_SOLID_BREP.
// משולשים שעל אותו מישור מתאחדים לפאה מישורית אחת (עם חורים), כך שגופים ישרים יוצאים נקיים.
// משטחים מעוגלים נשמרים כפאות מישוריות קטנות (פאסטים).
import { meshOf } from './geo.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : null; };

function R(x) {
  if (Math.abs(x) < 1e-9) return '0.';
  let s = (+x.toFixed(6)).toString();
  if (/e/i.test(s)) { const [m, e] = s.split(/e/i); return (m.includes('.') ? m : m + '.') + 'E' + e; }
  return s.includes('.') ? s : s + '.';
}
const str = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[^\x20-\x7e]/g, '_') + "'";

// רשת מאוחדת: מיזוג קודקודים זהים, הסרת משולשים מנוונים
function weld(mf) {
  const m = meshOf(mf); const map = new Map(); const pts = []; const idx = new Uint32Array(m.verts.length / 3);
  for (let i = 0; i < idx.length; i++) {
    const p = [m.verts[i * 3], m.verts[i * 3 + 1], m.verts[i * 3 + 2]];
    const k = p.map((x) => Math.round(x * 1e5)).join(',');
    let j = map.get(k); if (j === undefined) { j = pts.length; pts.push(p); map.set(k, j); } idx[i] = j;
  }
  const tris = [];
  for (let t = 0; t < m.tris.length; t += 3) {
    const a = idx[m.tris[t]], b = idx[m.tris[t + 1]], c = idx[m.tris[t + 2]];
    if (a === b || b === c || a === c) continue;
    tris.push([a, b, c]);
  }
  return { pts, tris };
}

// קיבוץ משולשים לפאות מישוריות ושליפת לולאות הגבול של כל פאה
function planarFaces({ pts, tris }) {
  const nT = tris.length; const nrm = new Array(nT); const area = new Float64Array(nT);
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  const scale = Math.max(len(sub(hi, lo)), 1e-6); const dTol = scale * 1e-6;
  for (let t = 0; t < nT; t++) {
    const [a, b, c] = tris[t].map((i) => pts[i]); const cr = cross(sub(b, a), sub(c, a));
    area[t] = len(cr) / 2; nrm[t] = area[t] > scale * scale * 1e-12 ? norm(cr) : null;
  }
  const edgeTri = new Map(); const ek = (a, b) => a + ',' + b;
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) edgeTri.set(ek(tris[t][k], tris[t][(k + 1) % 3]), t);
  const group = new Int32Array(nT).fill(-1); const groups = [];
  // משולשים גדולים קודם — הם קובעים את המישור
  const order = [...Array(nT).keys()].sort((x, y) => area[y] - area[x]);
  for (const s of order) {
    if (group[s] >= 0) continue;
    const g = groups.length; const n = nrm[s] || [0, 0, 1]; const o = pts[tris[s][0]];
    const members = [s]; group[s] = g; const stack = [s];
    while (stack.length) {
      const t = stack.pop();
      for (let k = 0; k < 3; k++) {
        const u = edgeTri.get(ek(tris[t][(k + 1) % 3], tris[t][k])); if (u === undefined || group[u] >= 0) continue;
        const ok = nrm[u] ? dot(nrm[u], n) > 1 - 1e-7 && tris[u].every((i) => Math.abs(dot(sub(pts[i], o), n)) < dTol) : true;
        if (ok) { group[u] = g; members.push(u); stack.push(u); }
      }
    }
    groups.push({ n, o, members });
  }
  for (const g of groups) {
    // צלעות גבול מכוונות: קיימות בפאה בלי הצלע ההפוכה
    const inG = new Set(); for (const t of g.members) for (let k = 0; k < 3; k++) inG.add(ek(tris[t][k], tris[t][(k + 1) % 3]));
    const out = new Map(); let left = 0;
    for (const t of g.members) for (let k = 0; k < 3; k++) {
      const a = tris[t][k], b = tris[t][(k + 1) % 3];
      if (inG.has(ek(b, a))) continue;
      if (!out.has(a)) out.set(a, []); out.get(a).push(b); left++;
    }
    const loops = [];
    while (left) {
      let start = null; for (const [a, l] of out) if (l.length) { start = a; break; }
      const loop = [start]; let cur = start;
      for (let guard = 0; guard < 1e7; guard++) {
        const nx = out.get(cur).pop(); left--; cur = nx;
        if (cur === start) break; loop.push(cur);
        if (!out.get(cur) || !out.get(cur).length) break;
      }
      if (loop.length >= 3) loops.push(loop);
    }
    // שטח חתום יחסית לנורמל: חיובי = גבול חיצוני
    g.loops = loops.map((lp) => { let A = [0, 0, 0]; for (let i = 0; i < lp.length; i++) A = [A[0], A[1], A[2]].map((x, k) => x + cross(pts[lp[i]], pts[lp[(i + 1) % lp.length]])[k]); return { lp, a: dot(A, g.n) / 2 }; }).sort((x, y) => y.a - x.a);
  }
  return groups.filter((g) => g.loops.length);
}

export function toSTEP(bodies, name = 'Forma') {
  const L = []; let id = 0; const E = (s) => { id++; L.push(`#${id}=${s};`); return '#' + id; };
  const dirCache = new Map(); const DIR = (d) => { const k = d.map(R).join(','); if (!dirCache.has(k)) dirCache.set(k, E(`DIRECTION('',(${k}))`)); return dirCache.get(k); };
  const PT = (p) => E(`CARTESIAN_POINT('',(${p.map(R).join(',')}))`);

  const appCtx = E("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
  E(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${appCtx})`);
  const prodCtx = E(`PRODUCT_CONTEXT('',${appCtx},'mechanical')`);
  const prod = E(`PRODUCT(${str(name)},${str(name)},'',(${prodCtx}))`);
  E(`PRODUCT_RELATED_PRODUCT_CATEGORY('part','',(${prod}))`);
  const pdf = E(`PRODUCT_DEFINITION_FORMATION('','',${prod})`);
  const pdc = E(`PRODUCT_DEFINITION_CONTEXT('part definition',${appCtx},'design')`);
  const pd = E(`PRODUCT_DEFINITION('design','',${pdf},${pdc})`);
  const pds = E(`PRODUCT_DEFINITION_SHAPE('','',${pd})`);
  const uLen = E('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))');
  const uAng = E('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))');
  const uSol = E('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
  const unc = E(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-04),${uLen},'distance_accuracy_value','confusion accuracy')`);
  const ctx = E(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${uLen},${uAng},${uSol}))REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY'))`);
  const origin = E(`AXIS2_PLACEMENT_3D('',${PT([0, 0, 0])},${DIR([0, 0, 1])},${DIR([1, 0, 0])})`);

  const items = [origin]; let faceCount = 0;
  for (const b of bodies) {
    const mesh = weld(b.mf); const faces = planarFaces(mesh); const P = mesh.pts;
    const vtx = new Map(); const V = (i) => { if (!vtx.has(i)) vtx.set(i, E(`VERTEX_POINT('',${PT(P[i])})`)); return vtx.get(i); };
    const edges = new Map();
    const EC = (a, b) => {
      const k = a < b ? a + ',' + b : b + ',' + a; let e = edges.get(k);
      if (!e) {
        const [s, t] = a < b ? [a, b] : [b, a]; const d = sub(P[t], P[s]);
        const line = E(`LINE('',${PT(P[s])},${E(`VECTOR('',${DIR(norm(d))},${R(len(d))})`)})`);
        e = { ref: E(`EDGE_CURVE('',${V(s)},${V(t)},${line},.T.)`), s }; edges.set(k, e);
      }
      return E(`ORIENTED_EDGE('',*,*,${e.ref},${e.s === a ? '.T.' : '.F.'})`);
    };
    const fRefs = [];
    for (const f of faces) {
      const bounds = f.loops.map((l, i) => {
        const oe = l.lp.map((a, j) => EC(a, l.lp[(j + 1) % l.lp.length]));
        return E(`${i === 0 ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',${E(`EDGE_LOOP('',(${oe.join(',')}))`)},.T.)`);
      });
      // כיוון ייחוס במישור: לאורך הצלע הראשונה של הגבול החיצוני
      const lp = f.loops[0].lp; let ref = null;
      for (let j = 0; j < lp.length && !ref; j++) { const d = sub(P[lp[(j + 1) % lp.length]], P[lp[j]]); const r = norm(sub(d, f.n.map((x) => x * dot(d, f.n)))); if (r) ref = r; }
      if (!ref) ref = Math.abs(f.n[0]) < 0.9 ? norm(cross(f.n, [1, 0, 0])) : norm(cross(f.n, [0, 1, 0]));
      const plane = E(`PLANE('',${E(`AXIS2_PLACEMENT_3D('',${PT(P[lp[0]])},${DIR(f.n)},${DIR(ref)})`)})`);
      fRefs.push(E(`ADVANCED_FACE('',(${bounds.join(',')}),${plane},.T.)`)); faceCount++;
    }
    const shell = E(`CLOSED_SHELL('',(${fRefs.join(',')}))`);
    items.push(E(`MANIFOLD_SOLID_BREP(${str(b.name || 'Body')},${shell})`));
  }
  const rep = E(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${items.join(',')}),${ctx})`);
  E(`SHAPE_DEFINITION_REPRESENTATION(${pds},${rep})`);

  const ts = new Date().toISOString().slice(0, 19);
  const head = ['ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('Forma model'),'2;1');",
    `FILE_NAME(${str(name + '.step')},'${ts}',(''),(''),'Forma','Forma','');`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));", 'ENDSEC;', 'DATA;'];
  const text = [...head, ...L, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n');
  return { blob: new Blob([text], { type: 'model/step' }), text, faces: faceCount };
}
