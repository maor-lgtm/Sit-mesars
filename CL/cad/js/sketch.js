// מודל הסקיצה: נקודות, ישויות (קו/מעגל/קשת/נקודה), יחסים ומידות + פתרון ופרופילים
import { solveLM, analyzeDOF } from './solver.js';

const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function emptySketchData() {
  return { points: [{ id: 'O', x: 0, y: 0, fixed: true }], entities: [], cons: [], nid: 1 };
}

const angNorm = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };

export class Sketch {
  constructor(data) {
    this.data = data || emptySketchData();
    if (!this.data.points.find((p) => p.id === 'O')) this.data.points.unshift({ id: 'O', x: 0, y: 0, fixed: true });
    this.status = { state: 'under', dof: 0, pts: {}, bad: new Set() };
    this.reindex();
  }
  reindex() {
    this.P = new Map(this.data.points.map((p) => [p.id, p]));
    this.E = new Map(this.data.entities.map((e) => [e.id, e]));
  }
  nid(prefix) { return prefix + this.data.nid++; }
  get points() { return this.data.points; }
  get entities() { return this.data.entities; }
  get cons() { return this.data.cons; }

  addPoint(x, y) { const p = { id: this.nid('p'), x, y }; this.data.points.push(p); this.P.set(p.id, p); return p.id; }
  addEntity(e) { e.id = this.nid('e'); this.data.entities.push(e); this.E.set(e.id, e); return e.id; }
  addLine(a, b, construction = false) { return this.addEntity({ t: 'line', a, b, cons: construction || undefined }); }
  addCircle(c, r, construction = false) { return this.addEntity({ t: 'circle', c, r, cons: construction || undefined }); }
  addArc(c, a, b, construction = false) { return this.addEntity({ t: 'arc', c, a, b, cons: construction || undefined }); }
  addPointEnt(p) { return this.addEntity({ t: 'point', p }); }
  addCons(c) { c.id = this.nid('c'); this.data.cons.push(c); return c.id; }

  pt(id) { return this.P.get(id); }
  ent(id) { return this.E.get(id); }
  radius(e) { if (e.t === 'circle') return e.r; const c = this.pt(e.c), a = this.pt(e.a); return Math.hypot(a.x - c.x, a.y - c.y); }

  entPoints(e) {
    if (e.t === 'line') return [e.a, e.b];
    if (e.t === 'circle') return [e.c];
    if (e.t === 'arc') return [e.c, e.a, e.b];
    if (e.t === 'point') return [e.p];
    return [];
  }
  consRefs(c) {
    const pts = [], ents = [];
    for (const k of ['a', 'b', 'p']) if (c[k] !== undefined) pts.push(c[k]);
    for (const k of ['l', 'l1', 'l2', 'e', 'e1', 'e2']) if (c[k] !== undefined) ents.push(c[k]);
    return { pts, ents };
  }
  pointUsers(pid) { return this.entities.filter((e) => this.entPoints(e).includes(pid)); }

  deleteItems(entIds = [], consIds = [], pointIds = []) {
    const es = new Set(entIds), cs = new Set(consIds);
    // נקודות בודדות שנמחקו: מוחקים ישויות נקודה וכל מה שמתייחס אליהן
    for (const pid of pointIds) {
      if (pid === 'O') continue;
      for (const e of this.pointUsers(pid)) es.add(e.id);
    }
    this.data.entities = this.entities.filter((e) => !es.has(e.id));
    this.reindex();
    const used = new Set(['O']);
    for (const e of this.entities) this.entPoints(e).forEach((p) => used.add(p));
    this.data.points = this.points.filter((p) => used.has(p.id));
    this.reindex();
    this.data.cons = this.cons.filter((c) => {
      if (cs.has(c.id)) return false;
      const r = this.consRefs(c);
      return r.pts.every((p) => this.P.has(p)) && r.ents.every((e) => this.E.has(e));
    });
  }

  // ---------- פתרון ----------
  buildVars() {
    const vars = [];
    const idx = new Map();
    for (const p of this.points) {
      if (p.fixed) continue;
      idx.set(p.id, vars.length); vars.push(p.x, p.y);
    }
    const ridx = new Map();
    for (const e of this.entities) if (e.t === 'circle') { ridx.set(e.id, vars.length); vars.push(e.r); }
    return { vars, idx, ridx };
  }

  makeF(layout, consList, extra) {
    const { idx, ridx } = layout;
    const self = this;
    return (x) => {
      const P = (id) => {
        const i = idx.get(id);
        if (i === undefined) { const p = self.P.get(id); return [p.x, p.y]; }
        return [x[i], x[i + 1]];
      };
      const R = (eid) => {
        const e = self.E.get(eid);
        if (e.t === 'circle') return x[ridx.get(eid)];
        const c = P(e.c), a = P(e.a);
        return Math.hypot(a[0] - c[0], a[1] - c[1]);
      };
      const C = (eid) => { const e = self.E.get(eid); return P(e.t === 'point' ? e.p : e.c); };
      const L = (eid) => { const e = self.E.get(eid); return [P(e.a), P(e.b)]; };
      const out = [];
      // אילוץ מובנה של קשת: רדיוס זהה בשני הקצוות
      for (const e of self.entities) {
        if (e.t === 'arc') {
          const c = P(e.c), a = P(e.a), b = P(e.b);
          out.push(Math.hypot(a[0] - c[0], a[1] - c[1]) - Math.hypot(b[0] - c[0], b[1] - c[1]));
        }
      }
      for (const c of consList) {
        if (c.driven) continue;
        try { residual(c, P, R, C, L, out); } catch (err) { /* הפניה שבורה */ }
      }
      if (extra) extra(P, out);
      return out;
    };
  }

  writeBack(layout, x) {
    for (const [id, i] of layout.idx) { const p = this.P.get(id); p.x = x[i]; p.y = x[i + 1]; }
    for (const [id, i] of layout.ridx) { const e = this.E.get(id); e.r = Math.abs(x[i]); }
  }

  // drag: [{pid, x, y}] — יעד רך לגרירה
  solve(drag) {
    const layout = this.buildVars();
    if (drag && drag.length) {
      const W = 0.05;
      const F1 = this.makeF(layout, this.cons, (P, out) => {
        for (const d of drag) { const p = P(d.pid); out.push(W * (p[0] - d.x), W * (p[1] - d.y)); }
      });
      const r1 = solveLM(F1, layout.vars, { maxIter: 25 });
      layout.vars = Array.from(r1.x);
    }
    const F = this.makeF(layout, this.cons);
    const res = solveLM(F, layout.vars, { maxIter: 80 });
    this.writeBack(layout, res.x);
    return res.ok;
  }

  // ניתוח מצב הגדרה: under / full / over
  analyze() {
    const layout = this.buildVars();
    const F = this.makeF(layout, this.cons);
    const r = F(Float64Array.from(layout.vars));
    let cost = 0; for (const v of r) cost += v * v;
    const bad = new Set();
    if (cost > 1e-8) {
      // מאתרים אילוצים לא מסופקים
      for (const c of this.cons) {
        if (c.driven) continue;
        const one = this.makeF(layout, [c]);
        const rr = one(Float64Array.from(layout.vars));
        const nArc = this.entities.filter((e) => e.t === 'arc').length;
        let s = 0; for (let i = nArc; i < rr.length; i++) s += rr[i] * rr[i];
        if (s > 1e-8) bad.add(c.id);
      }
    }
    const a = analyzeDOF(F, layout.vars);
    const det = {};
    for (const p of this.points) det[p.id] = !!p.fixed;
    for (const [id, i] of layout.idx) det[id] = a.determined[i] && a.determined[i + 1];
    const rdet = {};
    for (const [id, i] of layout.ridx) rdet[id] = a.determined[i];
    const entDef = {};
    for (const e of this.entities) {
      let ok = this.entPoints(e).every((p) => det[p]);
      if (e.t === 'circle') ok = ok && rdet[e.id];
      entDef[e.id] = ok;
    }
    let state = a.dof === 0 ? 'full' : 'under';
    if (bad.size) state = 'over';
    this.status = { state, dof: a.dof, pts: det, ents: entDef, bad, redundant: a.redundant };
    return this.status;
  }

  // בדיקה אם אילוץ חדש מיותר/סותר (כדי להציע מידה מונעת כמו בסולידוורקס)
  wouldOverDefine(c) {
    const layout = this.buildVars();
    const F0 = this.makeF(layout, this.cons);
    const a0 = analyzeDOF(F0, layout.vars);
    const F1 = this.makeF(layout, [...this.cons, c]);
    const a1 = analyzeDOF(F1, layout.vars);
    return a1.rank === a0.rank;
  }

  // ---------- גאומטריה לתצוגה ----------
  arcAngles(e) {
    const c = this.pt(e.c), a = this.pt(e.a), b = this.pt(e.b);
    const a0 = Math.atan2(a.y - c.y, a.x - c.x);
    let sw = angNorm(Math.atan2(b.y - c.y, b.x - c.x) - a0);
    if (sw < 1e-9) sw = TAU;
    return { a0, sw, r: Math.hypot(a.x - c.x, a.y - c.y), c };
  }
  polyline(e, segPerTurn = 96) {
    if (e.t === 'line') { const a = this.pt(e.a), b = this.pt(e.b); return [[a.x, a.y], [b.x, b.y]]; }
    if (e.t === 'circle') {
      const c = this.pt(e.c), n = segPerTurn, out = [];
      for (let i = 0; i <= n; i++) { const t = (i / n) * TAU; out.push([c.x + e.r * Math.cos(t), c.y + e.r * Math.sin(t)]); }
      return out;
    }
    if (e.t === 'arc') {
      const { a0, sw, r, c } = this.arcAngles(e);
      const n = Math.max(4, Math.ceil((sw / TAU) * segPerTurn));
      const out = [];
      for (let i = 0; i <= n; i++) { const t = a0 + (i / n) * sw; out.push([c.x + r * Math.cos(t), c.y + r * Math.sin(t)]); }
      const a = this.pt(e.a), b = this.pt(e.b);
      out[0] = [a.x, a.y]; out[out.length - 1] = [b.x, b.y];
      return out;
    }
    return [];
  }
  bbox() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const e of this.entities) for (const [x, y] of this.polyline(e, 24)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x0 === Infinity) return null;
    return { x0, y0, x1, y1 };
  }

  // ---------- בחירה ----------
  distToEnt(e, x, y) {
    if (e.t === 'point') { const p = this.pt(e.p); return Math.hypot(p.x - x, p.y - y); }
    if (e.t === 'line') { const a = this.pt(e.a), b = this.pt(e.b); return segDist(x, y, a.x, a.y, b.x, b.y); }
    if (e.t === 'circle') { const c = this.pt(e.c); return Math.abs(Math.hypot(x - c.x, y - c.y) - e.r); }
    if (e.t === 'arc') {
      const { a0, sw, r, c } = this.arcAngles(e);
      const t = angNorm(Math.atan2(y - c.y, x - c.x) - a0);
      if (t <= sw) return Math.abs(Math.hypot(x - c.x, y - c.y) - r);
      const a = this.pt(e.a), b = this.pt(e.b);
      return Math.min(Math.hypot(a.x - x, a.y - y), Math.hypot(b.x - x, b.y - y));
    }
    return Infinity;
  }
  // נקודות "חמות" שאפשר להיצמד אליהן
  pickPoint(x, y, tol, exclude) {
    let best = null, bd = tol;
    const visible = new Set(['O']);
    for (const e of this.entities) this.entPoints(e).forEach((p) => visible.add(p));
    for (const pid of visible) {
      if (exclude && exclude.has(pid)) continue;
      const p = this.pt(pid); if (!p) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = pid; }
    }
    return best;
  }
  pickEntity(x, y, tol, exclude) {
    let best = null, bd = tol;
    for (const e of this.entities) {
      if (e.t === 'point') continue;
      if (exclude && exclude.has(e.id)) continue;
      const d = this.distToEnt(e, x, y);
      if (d < bd) { bd = d; best = e.id; }
    }
    return best;
  }
  // הקרנה של נקודה על ישות (להיצמדות "על הישות")
  projectOn(e, x, y) {
    if (e.t === 'line') {
      const a = this.pt(e.a), b = this.pt(e.b);
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L2));
      return [a.x + t * dx, a.y + t * dy];
    }
    if (e.t === 'circle' || e.t === 'arc') {
      const c = this.pt(e.c), r = this.radius(e);
      const ang = Math.atan2(y - c.y, x - c.x);
      return [c.x + r * Math.cos(ang), c.y + r * Math.sin(ang)];
    }
    return [x, y];
  }

  // ---------- פרופילים סגורים לשיחול/סיבוב ----------
  profiles(segPerTurn = 96) {
    const loops = [];
    const warnings = [];
    const ents = this.entities.filter((e) => !e.cons && e.t !== 'point');
    for (const e of ents) if (e.t === 'circle') loops.push(this.polyline(e, segPerTurn).slice(0, -1));
    const edges = ents.filter((e) => e.t === 'line' || e.t === 'arc');
    if (!edges.length) return { loops, warnings };
    // איחוד נקודות חופפות
    const key = new Map();
    const reps = [];
    const rep = (pid) => {
      if (key.has(pid)) return key.get(pid);
      const p = this.pt(pid);
      for (const r of reps) { if (Math.hypot(r.x - p.x, r.y - p.y) < 1e-6) { key.set(pid, r.k); return r.k; } }
      const k = 'n' + reps.length; reps.push({ k, x: p.x, y: p.y }); key.set(pid, k); return k;
    };
    let E = edges.map((e) => {
      const poly = this.polyline(e, segPerTurn);
      return { e, u: rep(e.a), v: rep(e.b), poly };
    }).filter((ed) => ed.u !== ed.v || ed.e.t === 'arc');
    // גיזום קצוות פתוחים
    let changed = true;
    while (changed) {
      changed = false;
      const deg = new Map();
      for (const ed of E) { deg.set(ed.u, (deg.get(ed.u) || 0) + 1); deg.set(ed.v, (deg.get(ed.v) || 0) + 1); }
      const keep = E.filter((ed) => deg.get(ed.u) > 1 && deg.get(ed.v) > 1);
      if (keep.length !== E.length) { changed = true; warnings.push('open'); E = keep; }
    }
    if (!E.length) return { loops, warnings };
    // חצאי-צלעות ומעבר על פאות (בחירת הפנייה הימנית ביותר)
    const half = [];
    E.forEach((ed, i) => {
      const p = ed.poly;
      half.push({ i, from: ed.u, to: ed.v, pts: p, dir: Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]) });
      const rp = p.slice().reverse();
      half.push({ i, from: ed.v, to: ed.u, pts: rp, dir: Math.atan2(rp[1][1] - rp[0][1], rp[1][0] - rp[0][0]) });
    });
    half.forEach((h, j) => (h.twin = j ^ 1));
    const out = new Map();
    half.forEach((h, j) => { if (!out.has(h.from)) out.set(h.from, []); out.get(h.from).push(j); });
    for (const [, arr] of out) arr.sort((a, b) => half[a].dir - half[b].dir);
    const used = new Array(half.length).fill(false);
    const faces = [];
    for (let s = 0; s < half.length; s++) {
      if (used[s]) continue;
      const face = [];
      let j = s, guard = 0;
      while (!used[j] && guard++ < 100000) {
        used[j] = true;
        face.push(j);
        const h = half[j];
        const arr = out.get(h.to);
        const tw = h.twin;
        const k = arr.indexOf(tw);
        j = arr[(k - 1 + arr.length) % arr.length];
      }
      faces.push(face);
    }
    // פאה עם שטח שלילי = גבול חיצוני של רכיב
    for (const f of faces) {
      const pts = [];
      for (const j of f) { const hp = half[j].pts; for (let k = 0; k < hp.length - 1; k++) pts.push(hp[k]); }
      let A = 0;
      for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }
      if (A < -1e-12) loops.push(pts);
    }
    return { loops, warnings };
  }

  // ---------- חיתוכים (לגזירה) ----------
  intersectParams(e, other) {
    // מחזיר נקודות חיתוך [x,y]
    const res = [];
    const L = (en) => { const a = this.pt(en.a), b = this.pt(en.b); return [a.x, a.y, b.x, b.y]; };
    const onArc = (en, x, y) => {
      if (en.t !== 'arc') return true;
      const { a0, sw, c } = this.arcAngles(en);
      return angNorm(Math.atan2(y - c.y, x - c.x) - a0) <= sw + 1e-9;
    };
    const onSeg = (s, x, y) => { const [x1, y1, x2, y2] = s; const t = ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2); return t >= -1e-9 && t <= 1 + 1e-9; };
    if (e.t === 'line' && other.t === 'line') {
      const [x1, y1, x2, y2] = L(e), [x3, y3, x4, y4] = L(other);
      const d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
      if (Math.abs(d) < 1e-12) return res;
      const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / d;
      const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / d;
      if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) res.push([x1 + t * (x2 - x1), y1 + t * (y2 - y1)]);
      return res;
    }
    const lineCirc = (s, cen, r) => {
      const [x1, y1, x2, y2] = s; const dx = x2 - x1, dy = y2 - y1;
      const fx = x1 - cen.x, fy = y1 - cen.y;
      const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), Cc = fx * fx + fy * fy - r * r;
      const disc = B * B - 4 * A * Cc; if (disc < 0) return [];
      const sq = Math.sqrt(disc); const o = [];
      for (const t of [(-B - sq) / (2 * A), (-B + sq) / (2 * A)]) if (t >= -1e-9 && t <= 1 + 1e-9) o.push([x1 + t * dx, y1 + t * dy]);
      return o;
    };
    const isC = (en) => en.t === 'circle' || en.t === 'arc';
    if (e.t === 'line' && isC(other)) return lineCirc(L(e), this.pt(other.c), this.radius(other)).filter(([x, y]) => onArc(other, x, y));
    if (isC(e) && other.t === 'line') { const s = L(other); return lineCirc(s, this.pt(e.c), this.radius(e)).filter(([x, y]) => onArc(e, x, y) && onSeg(s, x, y)); }
    if (isC(e) && isC(other)) {
      const c1 = this.pt(e.c), c2 = this.pt(other.c), r1 = this.radius(e), r2 = this.radius(other);
      const d = Math.hypot(c2.x - c1.x, c2.y - c1.y);
      if (d < 1e-12 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return res;
      const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d); const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
      const mx = c1.x + (a * (c2.x - c1.x)) / d, my = c1.y + (a * (c2.y - c1.y)) / d;
      const pts = [[mx + (h * (c2.y - c1.y)) / d, my - (h * (c2.x - c1.x)) / d], [mx - (h * (c2.y - c1.y)) / d, my + (h * (c2.x - c1.x)) / d]];
      return pts.filter(([x, y]) => onArc(e, x, y) && onArc(other, x, y));
    }
    return res;
  }
}

export function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// שאריות לכל סוג אילוץ
function residual(c, P, R, C, L, out) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const len = (v) => Math.hypot(v[0], v[1]);
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const ldir = (id) => { const [a, b] = L(id); return sub(b, a); };
  switch (c.t) {
    case 'coincident': { const a = P(c.a), b = P(c.b); out.push(a[0] - b[0], a[1] - b[1]); break; }
    case 'onLine': { const p = P(c.p); const [a, b] = L(c.l); const d = sub(b, a); out.push(cross(sub(p, a), d) / (len(d) || 1)); break; }
    case 'onCircle': { const p = P(c.p), cc = C(c.e); out.push(len(sub(p, cc)) - R(c.e)); break; }
    case 'horizontal': { const [a, b] = L(c.l); out.push(a[1] - b[1]); break; }
    case 'vertical': { const [a, b] = L(c.l); out.push(a[0] - b[0]); break; }
    case 'horizontalPts': { out.push(P(c.a)[1] - P(c.b)[1]); break; }
    case 'verticalPts': { out.push(P(c.a)[0] - P(c.b)[0]); break; }
    case 'parallel': { const d1 = ldir(c.l1), d2 = ldir(c.l2); out.push(cross(d1, d2) / (Math.sqrt(len(d1) * len(d2)) || 1)); break; }
    case 'perpendicular': { const d1 = ldir(c.l1), d2 = ldir(c.l2); out.push(dot(d1, d2) / (Math.sqrt(len(d1) * len(d2)) || 1)); break; }
    case 'collinear': {
      const [a, b] = L(c.l1); const [p, q] = L(c.l2); const d = sub(b, a); const n = len(d) || 1;
      out.push(cross(sub(p, a), d) / n, cross(sub(q, a), d) / n); break;
    }
    case 'equal': {
      if (c.kind === 'len') out.push(len(ldir(c.e1)) - len(ldir(c.e2)));
      else out.push(R(c.e1) - R(c.e2));
      break;
    }
    case 'tangentLC': {
      const [a, b] = L(c.l); const d = sub(b, a); const cc = C(c.e);
      out.push(Math.abs(cross(sub(cc, a), d)) / (len(d) || 1) - R(c.e)); break;
    }
    case 'tangentCC': {
      const d = len(sub(C(c.e1), C(c.e2)));
      out.push(c.internal ? d - Math.abs(R(c.e1) - R(c.e2)) : d - (R(c.e1) + R(c.e2))); break;
    }
    case 'midpoint': { const p = P(c.p); const [a, b] = L(c.l); out.push(p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2); break; }
    case 'concentric': { const a = C(c.e1), b = C(c.e2); out.push(a[0] - b[0], a[1] - b[1]); break; }
    case 'fix': { const p = P(c.p); out.push(p[0] - c.x, p[1] - c.y); break; }
    case 'symmetric': {
      const a = P(c.a), b = P(c.b); const [p, q] = L(c.l); const d = sub(q, p); const n = len(d) || 1;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      out.push(cross(sub(m, p), d) / n, dot(sub(b, a), d) / n); break;
    }
    // ---- מידות ----
    case 'dist': {
      const a = P(c.a), b = P(c.b);
      if (c.mode === 'h') out.push((c.sgn || 1) * (b[0] - a[0]) - c.value);
      else if (c.mode === 'v') out.push((c.sgn || 1) * (b[1] - a[1]) - c.value);
      else out.push(len(sub(b, a)) - c.value);
      break;
    }
    case 'pldist': { const p = P(c.p); const [a, b] = L(c.l); const d = sub(b, a); out.push((c.sgn || 1) * cross(sub(p, a), d) / (len(d) || 1) - c.value); break; }
    case 'lldist': { const [p] = L(c.l2); const [a, b] = L(c.l1); const d = sub(b, a); out.push((c.sgn || 1) * cross(sub(p, a), d) / (len(d) || 1) - c.value); break; }
    case 'diam': out.push(2 * R(c.e) - c.value); break;
    case 'rad': out.push(R(c.e) - c.value); break;
    case 'angle': {
      const d1 = ldir(c.l1).map((v) => v * (c.s1 || 1)), d2 = ldir(c.l2).map((v) => v * (c.s2 || 1));
      const n1 = len(d1) || 1, n2 = len(d2) || 1;
      const v = c.value * DEG;
      out.push((cross(d1, d2) / (n1 * n2) * Math.cos(v) - dot(d1, d2) / (n1 * n2) * Math.sin(v)) * 10);
      // מונע פתרון הפוך (θ+180)
      break;
    }
  }
}

export function isDim(c) { return ['dist', 'pldist', 'lldist', 'diam', 'rad', 'angle'].includes(c.t); }
