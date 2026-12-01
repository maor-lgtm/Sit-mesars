// ייבוא קבצים: STL (בינארי/טקסט), STEP/IGES (דרך occt-import-js), DXF (לסקיצה)

// ---------- STL ----------
export function parseSTL(buf) {
  const dv = new DataView(buf);
  const n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const isBinary = buf.byteLength === 84 + n * 50;
  if (isBinary) {
    const pos = new Float32Array(n * 9);
    let o = 84;
    for (let t = 0; t < n; t++) {
      o += 12; // נורמל
      for (let k = 0; k < 9; k++) { pos[t * 9 + k] = dv.getFloat32(o, true); o += 4; }
      o += 2;
    }
    return [{ pos, idx: null }];
  }
  const text = new TextDecoder().decode(buf);
  const re = /vertex\s+([-+\deE.]+)\s+([-+\deE.]+)\s+([-+\deE.]+)/g;
  const out = []; let m;
  while ((m = re.exec(text))) out.push(+m[1], +m[2], +m[3]);
  if (!out.length) throw new Error('Not a valid STL file');
  return [{ pos: Float32Array.from(out), idx: null }];
}

// ---------- STEP / IGES ----------
let occtP = null;
function loadOCCT() {
  if (occtP) return occtP;
  occtP = new Promise((res, rej) => {
    const go = () => window.occtimportjs({ locateFile: (p) => 'lib/occt/' + p }).then(res, rej);
    if (window.occtimportjs) { go(); return; }
    const s = document.createElement('script'); s.src = 'lib/occt/occt-import-js.js';
    s.onload = go; s.onerror = () => { occtP = null; rej(new Error('STEP reader could not load (internet needed the first time)')); };
    document.head.append(s);
  });
  return occtP;
}
export async function readCAD(buf, ext) {
  const occt = await loadOCCT();
  const params = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.12 };
  const data = new Uint8Array(buf);
  const r = ext === 'igs' || ext === 'iges' ? occt.ReadIgesFile(data, params) : occt.ReadStepFile(data, params);
  if (!r || !r.success || !r.meshes.length) throw new Error('The file could not be read');
  return r.meshes.map((m) => ({ pos: Float32Array.from(m.attributes.position.array), idx: Uint32Array.from(m.index.array), name: m.name }));
}

// ---------- DXF (קווים, מעגלים, קשתות, פולי-ליין, נקודות) ----------
export function parseDXF(text) {
  const L = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < L.length; i += 2) pairs.push([parseInt(L[i].trim(), 10), L[i + 1].trim()]);
  let scale = 1;
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === 9 && pairs[i][1] === '$INSUNITS' && pairs[i + 1]) {
      const u = +pairs[i + 1][1]; scale = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 }[u] || 1;
    }
  }
  const out = { lines: [], circles: [], arcs: [], points: [] };
  const addBulge = (p1, p2, b) => {
    if (!b || Math.abs(b) < 1e-9) { out.lines.push([p1[0], p1[1], p2[0], p2[1]]); return; }
    const th = 4 * Math.atan(b); const dx = p2[0] - p1[0], dy = p2[1] - p1[1]; const c = Math.hypot(dx, dy);
    if (c < 1e-12) return;
    const r = c / (2 * Math.sin(Math.abs(th) / 2));
    const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
    const h = Math.sqrt(Math.max(0, r * r - (c / 2) ** 2)) * (Math.abs(th) > Math.PI ? -1 : 1);
    const nx = -dy / c, ny = dx / c; const sgn = b > 0 ? 1 : -1;
    const cx = mx + nx * h * sgn, cy = my + ny * h * sgn;
    const a1 = Math.atan2(p1[1] - cy, p1[0] - cx), a2 = Math.atan2(p2[1] - cy, p2[0] - cx);
    if (b > 0) out.arcs.push([cx, cy, r, a1, a2]); else out.arcs.push([cx, cy, r, a2, a1]);
  };
  // מעבר על הישויות
  let i = pairs.findIndex((p, k) => p[0] === 2 && p[1] === 'ENTITIES' && pairs[k - 1] && pairs[k - 1][1] === 'SECTION');
  if (i < 0) i = 0;
  const readEnt = (start) => { const e = { type: pairs[start][1], g: [] }; let k = start + 1; while (k < pairs.length && pairs[k][0] !== 0) { e.g.push(pairs[k]); k++; } return { e, next: k }; };
  const val = (e, code, def = 0) => { const p = e.g.find((x) => x[0] === code); return p ? +p[1] : def; };
  let polyOpen = null;
  for (let k = i; k < pairs.length;) {
    if (pairs[k][0] !== 0) { k++; continue; }
    if (pairs[k][1] === 'ENDSEC' && k > i) break;
    const { e, next } = readEnt(k); k = next;
    const layer = ((e.g.find((x) => x[0] === 8) || [])[1] || '').toUpperCase();
    if (/^DIM|DEFPOINTS|DIMENSION/.test(layer)) continue; // שכבות מידות — לא גאומטריה
    out.cons = out.cons || [];
    const mark = /CONSTR|CENTER|AXIS/.test(layer);
    const before = out.lines.length + out.circles.length + out.arcs.length;
    switch (e.type) {
      case 'LINE': out.lines.push([val(e, 10), val(e, 20), val(e, 11), val(e, 21)]); break;
      case 'CIRCLE': out.circles.push([val(e, 10), val(e, 20), val(e, 40)]); break;
      case 'ARC': out.arcs.push([val(e, 10), val(e, 20), val(e, 40), (val(e, 50) * Math.PI) / 180, (val(e, 51) * Math.PI) / 180]); break;
      case 'POINT': out.points.push([val(e, 10), val(e, 20)]); break;
      case 'LWPOLYLINE': {
        const closed = (val(e, 70) & 1) === 1; const vs = [];
        for (const [c, v] of e.g) { if (c === 10) vs.push([+v, 0, 0]); else if (c === 20 && vs.length) vs[vs.length - 1][1] = +v; else if (c === 42 && vs.length) vs[vs.length - 1][2] = +v; }
        for (let j = 0; j < vs.length - 1; j++) addBulge(vs[j], vs[j + 1], vs[j][2]);
        if (closed && vs.length > 2) addBulge(vs[vs.length - 1], vs[0], vs[vs.length - 1][2]);
        break;
      }
      case 'POLYLINE': polyOpen = { closed: (val(e, 70) & 1) === 1, vs: [] }; break;
      case 'VERTEX': if (polyOpen) polyOpen.vs.push([val(e, 10), val(e, 20), val(e, 42)]); break;
      case 'SEQEND':
        if (polyOpen) { const vs = polyOpen.vs; for (let j = 0; j < vs.length - 1; j++) addBulge(vs[j], vs[j + 1], vs[j][2]); if (polyOpen.closed && vs.length > 2) addBulge(vs[vs.length - 1], vs[0], vs[vs.length - 1][2]); polyOpen = null; }
        break;
    }
    if (mark) { for (const arr of [out.lines, out.circles, out.arcs]) for (const it of arr) if (it.cons === undefined) it.cons = true; }
    else { for (const arr of [out.lines, out.circles, out.arcs]) for (const it of arr) if (it.cons === undefined) it.cons = false; }
    void before;
  }
  if (scale !== 1) {
    for (const l of out.lines) for (let j = 0; j < 4; j++) l[j] *= scale;
    for (const c of out.circles) for (let j = 0; j < 3; j++) c[j] *= scale;
    for (const a of out.arcs) for (let j = 0; j < 3; j++) a[j] *= scale;
    for (const p of out.points) { p[0] *= scale; p[1] *= scale; }
  }
  return out;
}
