// Forma — פעולות מידול: Extrude, Revolve, Fillet/Chamfer, Shell, Move/Rotate, Mirror, Pattern, בוליאנים, מדידה
import { M, v3, meshOf, edgeTool, edgeFromSegments } from './geo.js';
import { toWorld, toLocal, frameFor, faceLoops, csOf, extrudeCS, revolveCS, pointInLoops, curvePts, sameFrame, arcEnds } from './kernel.js';
import { THREE, segDT } from './scene.js';
import { $, h, fmt, edgePts } from './app.js';
import { I } from './icons.js';
import { solveSketch } from './solver.js';

const nice = (x) => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, x)))); const m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
const EPS = 0.02;
function inside(mf, p) {
  const c = M.Manifold.cube([EPS, EPS, EPS], true).translate(p);
  const r = mf.intersect(c); const v = r.volume(); c.delete(); r.delete();
  return v > EPS * EPS * EPS * 0.4;
}
function overlaps(a, b) { const r = a.intersect(b); const v = r.volume(); r.delete(); return v > 1e-6 * Math.max(1, Math.min(a.volume(), b.volume())); }
function unionAll(list) { let u = list[0]; for (let i = 1; i < list.length; i++) u = u.add(list[i]); return u; }
function rotAbout(o, d, ang) {
  const [x, y, z] = v3.norm(d), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  const R = [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
  const Ro = [0, 1, 2].map((i) => R[i][0] * o[0] + R[i][1] * o[1] + R[i][2] * o[2]); const tr = v3.sub(o, Ro);
  return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, tr[0], tr[1], tr[2], 1];
}
function mul4(a, b) { const r = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; }
const SVG_ARROW = '<svg viewBox="0 0 24 24"><path d="M12 1.8 L20.5 11.2 H15.2 V21.6 H8.8 V11.2 H3.5 Z" fill="#fff" stroke="#1b2130" stroke-width="1.7" stroke-linejoin="round"/></svg>';
const SVG_DBL = '<svg viewBox="0 0 40 22"><path d="M1.6 11 L11.5 2.2 V7.4 H28.5 V2.2 L38.4 11 L28.5 19.8 V14.6 H11.5 V19.8 Z" fill="#3f6df6" stroke="#16224d" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.5 8.6 H27.5" stroke="#9db8ff" stroke-width="1.4" stroke-linecap="round"/></svg>';
const SVG_DBL_W = '<svg viewBox="0 0 40 22"><path d="M1.6 11 L11.5 2.2 V7.4 H28.5 V2.2 L38.4 11 L28.5 19.8 V14.6 H11.5 V19.8 Z" fill="#ffffff" stroke="#1b1c20" stroke-width="1.8" stroke-linejoin="round"/></svg>';
const SVG_ROT = '<svg viewBox="0 0 32 24"><path d="M6.5 15.5 Q16 4.5 25.5 15.5" fill="none" stroke="#1b2130" stroke-width="6.4" stroke-linecap="round"/><path d="M1.6 19.8 L5 10.2 L11.6 17.4 Z M30.4 19.8 L27 10.2 L20.4 17.4 Z" fill="#fff" stroke="#1b2130" stroke-width="1.7" stroke-linejoin="round"/><path d="M6.5 15.5 Q16 4.5 25.5 15.5" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/></svg>';
function mirrorMat(o, n) {
  n = v3.norm(n); const d = 2 * v3.dot(o, n);
  return [1 - 2 * n[0] * n[0], -2 * n[1] * n[0], -2 * n[2] * n[0], 0, -2 * n[0] * n[1], 1 - 2 * n[1] * n[1], -2 * n[2] * n[1], 0, -2 * n[0] * n[2], -2 * n[1] * n[2], 1 - 2 * n[2] * n[2], 0, d * n[0], d * n[1], d * n[2], 1];
}
const center = (mf) => { const b = mf.boundingBox(); return [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2); };
const MODE = [['auto', 'Auto'], ['new', 'New body'], ['add', 'Union'], ['cut', 'Subtract']];

// פינות קמורות שבהן 3 צלעות עם פילט נפגשות: מרכז הכדור (במרחק r מ-3 הפאות) ואזור הפינה (חרוט מהמרכז)
const det3 = (a, b, c) => v3.dot(a, v3.cross(b, c));
const solve3 = (A, B, C, d) => { const D = det3(A, B, C); if (Math.abs(D) < 1e-12) return null; const rows = [A, B, C]; const cols = [0, 1, 2].map((k) => rows.map((r) => r[k])); const D0 = det3(cols[0], cols[1], cols[2]); const rep = (k) => { const cc = cols.map((c) => [...c]); cc[k] = d; return det3(cc[0], cc[1], cc[2]) / D0; }; return [rep(0), rep(1), rep(2)]; };
function filletCorners(m, edges, r, scale) {
  const tol = 1e-4 * scale + 1e-6; const K = (p) => p.map((x) => Math.round(x / tol)).join(',');
  const at = new Map();
  for (const e of edges) { if (e.kind !== 'line') continue; for (const [v, o] of [[e.a, e.b], [e.b, e.a]]) { const k = K(v); if (!at.has(k)) at.set(k, { v, u: [] }); at.get(k).u.push(v3.norm(v3.sub(o, v))); } }
  const out = [];
  for (const { v, u } of at.values()) {
    if (u.length !== 3) continue;
    // נורמלים של הפאות שנוגעות בקודקוד
    const ns = [];
    for (let t = 0; t < m.tris.length / 3; t++) {
      let touch = false; for (let k = 0; k < 3; k++) { const i = m.tris[t * 3 + k]; if (Math.abs(m.verts[i * 3] - v[0]) < tol && Math.abs(m.verts[i * 3 + 1] - v[1]) < tol && Math.abs(m.verts[i * 3 + 2] - v[2]) < tol) touch = true; }
      if (!touch) continue;
      const P = (k) => { const i = m.tris[t * 3 + k]; return [m.verts[i * 3], m.verts[i * 3 + 1], m.verts[i * 3 + 2]]; };
      const cr = v3.cross(v3.sub(P(1), P(0)), v3.sub(P(2), P(0))); if (v3.len(cr) < 1e-12) continue; const n = v3.norm(cr);
      if (!ns.some((q) => v3.dot(q, n) > 0.999)) ns.push(n);
    }
    if (ns.length !== 3) continue;
    if (u.some((ui) => ns.some((n) => v3.dot(n, ui) > 1e-3))) continue; // לא קמורה
    const c = solve3(ns[0], ns[1], ns[2], ns.map((n) => v3.dot(n, v) - r)); if (!c) continue;
    const e = u.map((ui) => v3.mul(ui, -1)); // כיוון אל הקודקוד
    let w = [v3.cross(e[1], e[2]), v3.cross(e[2], e[0]), v3.cross(e[0], e[1])].map((x, j) => (v3.dot(x, e[j]) < 0 ? v3.mul(x, -1) : x));
    if (w.some((x) => v3.len(x) < 1e-9)) continue; w = w.map(v3.norm);
    const al = solve3([w[0][0], w[1][0], w[2][0]], [w[0][1], w[1][1], w[2][1]], [w[0][2], w[1][2], w[2][2]], v3.sub(v, c)); if (!al || al.some((x) => !(x > 0))) continue;
    const B = Math.max(...al) * 1.25 + r * 0.05; const pts = [];
    for (let i = 0; i < 8; i++) pts.push(v3.add(c, v3.add(v3.mul(w[0], i & 1 ? B : 0), v3.add(v3.mul(w[1], i & 2 ? B : 0), v3.mul(w[2], i & 4 ? B : 0)))));
    out.push({ para: M.Manifold.hull(pts), ball: M.Manifold.sphere(r, 64).translate(c) });
  }
  return out;
}
export function installOps(P) {
  P.startOp = function (name, opts) {
    this.endDraw(); if (this.op) this.cancelOp(true);
    if (this.tool && this.tool !== 'measure') this.tool = null;
    this.measure = null;
    const op = this['op_' + name](opts || {});
    if (!op) return;
    op.name = name; op.auto = !!(opts && opts.auto); this.op = op; this.hov = null;
    this.setHint(''); this.opChanged();
  };
  P.cancelOp = function (silent) {
    if (!this.op) return;
    this.op = null; this.previewBodies = null; this.gzDrag = null;
    if (this.sketchMode && !this.tool) this.tool = 'line'; // במצב סקיצה חוזרים לכלי הקו
    this.scene.clear('gizmo'); this.scene.setPreview([]); this.scene.beginLabels('gz:'); this.scene.endLabels('gz:');
    $('#oppanel').classList.remove('on');
    if (!silent) this.refreshAll();
  };
  P.commitOp = function () {
    const op = this.op; if (!op) return;
    if (op.noCommit) { this.cancelOp(true); this.sel = []; this.refreshAll(); return; }
    let r; try { r = op.compute(true); } catch (e) { this.toast(e.message || 'Could not complete'); return; }
    if (!r) { this.toast(op.prompt || 'Nothing to apply'); return; }
    this.pushUndo();
    this.doc.bodies = r.bodies;
    if (op.after) op.after();
    this.cancelOp(true); this.sel = []; this.changed();
  };
  // הקשה מחוץ לפעולה = אישור (כמו ✓). אם אין עדיין מה להחיל — ביטול
  P.tapCommit = function () {
    const op = this.op; if (!op) return;
    if (op.noCommit || op.sketchEdit) { this.cancelOp(true); this.sel = []; this.refreshAll(); return; }
    const zero = op.isZero ? op.isZero() : false;
    if (!zero && this.previewBodies && !op.err) { this.commitOp(); this.sel = []; this.refreshAll(); }
    else this.cancelAll();
  };
  P.opChanged = function () {
    if (this._opRaf) return;
    this._opRaf = requestAnimationFrame(() => { this._opRaf = null; this.opRecompute(); });
  };
  P.opRecompute = function () {
    const op = this.op; if (!op) return;
    op.err = null; let r = null;
    try { r = op.compute(false); } catch (e) { op.err = e.message || String(e); }
    this.previewBodies = r ? r.bodies : null;
    if (!op.light) this.scene.setBodies(this.previewBodies || this.doc.bodies);
    this.scene.setPreview(r && r.ghosts ? r.ghosts : []);
    if (r && r.lines && r.lines.length) this.scene.groups.preview.add(this.scene.segs(r.lines, 0x3d6bff, 2.4, { depthTest: false, order: 20 }));
    this.scene.setHighlight(this.sel.filter((s) => s.kind === 'edge' || (s.kind === 'body' && op.name === 'move')).map((s) => (s.kind === 'edge' ? { kind: 'edge', pts: s.pts } : { kind: 'body', bodyId: s.bodyId })));
    this.drawGizmo(); this.renderOp(); this.renderCtx(); this.renderToolbar(); this.renderDims(); this.renderCons();
  };
  P.opTap = function (ev) {
    const op = this.op;
    if (this.gizmoHit(ev)) return;
    if (op.tap) { op.tap(ev); return; }
    // עריכה ישירה בסקיצה (גרירת סקיצה וכו'): הקשה סוגרת את הפעולה (השינויים כבר נשמרו) ומעבירה את ההקשה הלאה
    if (op.sketchEdit) {
      this.cancelOp(true); this.sel = []; this.refreshAll();
      if (ev.type === 'touch') { this.fingerSketchTap(ev); return; }
      if (this.penSelectTap(ev)) return;
      if (this.penExtrudeTap(ev)) return;
      return;
    }
    if (op.auto) {
      // מצב ישיר: הקשה על אזור/פאה מוסיפה, על משהו אחר — עוברת לבחירה רגילה
      const it = this.pickAt(ev.sx, ev.sy);
      const ok = it && (it.kind === 'region' || (it.kind === 'face' && it.planar));
      if (!it) { this.tapCommit(); return; }
      if (!ok) { this.tapCommit(); this.sel = [it]; this.refreshAll(); return; }
      const k = this.itemKey(it); const i = this.sel.findIndex((s) => this.itemKey(s) === k);
      if (i >= 0) {
        if (it.kind === 'face' && op.isZero()) { this.cancelOp(true); this.sel = [{ kind: 'body', bodyId: it.bodyId }]; this.refreshAll(); return; }
        this.sel.splice(i, 1);
        if (!this.sel.length) { this.cancelOp(true); this.refreshAll(); return; }
      } else this.sel.push(it);
      this.refreshSketches(); this.opChanged(); return;
    }
    if (!op.pickKinds || !op.pickKinds.length) return;
    let it = this.pickAt(ev.sx, ev.sy, op.pickKinds.map((k) => (k === 'body' ? 'face' : k)));
    if (it && op.pickKinds.includes('body') && it.kind === 'face' && !op.pickKinds.includes('face')) it = { kind: 'body', bodyId: it.bodyId };
    if (!it) { this.tapCommit(); return; }
    if (op.onPick) op.onPick(it); else {
      const k = this.itemKey(it); const i = this.sel.findIndex((s) => this.itemKey(s) === k);
      if (i >= 0) this.sel.splice(i, 1); else this.sel.push(it);
      if (op.resync) op.resync();
    }
    this.refreshSketches(); this.opChanged();
  };

  // ---------- פאנל הפעולה ----------
  P.renderOp = function () {
    const op = this.op; const el = $('#oppanel'); el.innerHTML = '';
    if (!op) { el.classList.remove('on'); return; }
    el.classList.add('on');
    const rows = [];
    const folded = op.compact && !op.expanded;
    rows.push(h('div', { cls: 'oph' }, h('span', { cls: 'opi', html: I[op.icon || op.name] }), h('b', {}, op.title),
      op.compact ? h('button', { cls: 'ib sm', title: folded ? 'Show values' : 'Hide values', html: I.more, onclick: () => { op.expanded = !op.expanded; this.renderOp(); } }) : null,
      h('button', { cls: 'ib sm', title: 'Cancel', html: I.close, onclick: () => this.cancelOp() }),
      h('button', { cls: 'okb', title: 'Apply', html: I.check, onclick: () => this.commitOp() })));
    if (op.need && op.need()) rows.push(h('div', { cls: 'opmsg' }, op.need()));
    if (folded) { el.append(...rows); return; }
    for (const f of op.fields || []) {
      if (f.show && !f.show()) continue;
      rows.push(h('div', { cls: 'opf' }, h('span', {}, f.label), h('button', { cls: 'val', onclick: () => this.numpad(f.label, f.get(), f.unit, (v) => { f.set(v); this.opChanged(); }) }, fmt(f.get(), 3), h('small', {}, f.unit || ''))));
    }
    for (const c of op.chips || []) {
      if (c.show && !c.show()) continue;
      rows.push(h('div', { cls: 'opc' }, c.label ? h('span', {}, c.label) : null, h('div', { cls: 'seg' }, ...c.options.map(([v, l]) => h('button', { cls: c.get() === v ? 'on' : '', onclick: () => { c.set(v); this.opChanged(); } }, l)))));
    }
    if (op.err) rows.push(h('div', { cls: 'operr' }, op.err));
    el.append(...rows);
  };

  // ---------- Gizmo ----------
  P.drawGizmo = function () {
    const S = this.scene; S.clear('gizmo'); S.beginLabels('gz:');
    if (this.op && this.op.decorate) this.op.decorate(S);
    const g = this.op && this.op.gizmo && this.op.gizmo(); this.gz = g || null;
    if (!g) { S.endLabels('gz:'); return; }
    const L = S.wpp * 95; g.handles = [];
    const arrow = (o, d, col, key, len = L) => {
      const tip = v3.add(o, v3.mul(d, len));
      S.groups.gizmo.add(S.segs([...o, ...tip], col, 11, { depthTest: false, order: 29, opacity: 0.16 }));
      S.groups.gizmo.add(S.segs([...o, ...tip], col, 3, { depthTest: false, order: 30 }));
      const hl = S.wpp * 18;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(hl * 0.42, hl, 24), new THREE.MeshBasicMaterial({ color: col, depthTest: false }));
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...d)); cone.position.set(...v3.add(tip, v3.mul(d, hl / 2))); cone.renderOrder = 31; S.groups.gizmo.add(cone);
      g.handles.push({ key, a: o, b: v3.add(tip, v3.mul(d, hl)), d, len });
      return tip;
    };
    const ball = (p, col = 0xffffff) => { const m = new THREE.Mesh(new THREE.SphereGeometry(S.wpp * 6, 20, 14), new THREE.MeshBasicMaterial({ color: col, depthTest: false })); m.position.set(...p); m.renderOrder = 32; S.groups.gizmo.add(m); };
    if (g.kind === 'arrow') {
      // ידית בסגנון Shapr3D: חץ דו-כיווני כחול שיושב על הפאה עצמה. קו מידה מקווקו דק רק כשיש מרחק
      const base = v3.add(g.origin, v3.mul(g.dir, g.value() * (g.k || 1)));
      const tip = v3.add(base, v3.mul(g.dir, S.wpp * 40));
      const act = this.gzDrag && this.gzDrag.hd && this.gzDrag.hd.key === 'arrow';
      g.handles.push({ key: 'arrow', pt: base, a: base, b: tip, d: g.dir, len: S.wpp * 40 });
      const hEl = S.label('gz:h', '<div class="ico">' + (g.white !== false ? SVG_DBL_W : SVG_DBL) + '</div>', base, 'gzico gzx' + (g.white !== false ? ' w' : '') + (act ? ' act' : ''));
      hEl._seg = [base, tip]; hEl._rot0 = 0;
      const far = v3.len(v3.sub(base, g.origin)) > S.wpp * 4;
      if (far) S.groups.gizmo.add(S.segs([...g.origin, ...base], 0x1b1c20, 1.3, { depthTest: false, order: 30, dashed: true, dash: 5, gap: 4 }));
      const v = g.value();
      const vEl = S.label('gz:val', `${g.tag ? `<em>${g.tag()}</em>` : ''}<b>${fmt(g.abs ? Math.abs(v) : v, 2)}</b><small>${g.unit || 'mm'}</small>`, far ? v3.mul(v3.add(g.origin, base), 0.5) : base, 'gzval', (el) => { el.addEventListener('pointerdown', (e) => e.stopPropagation()); el.addEventListener('click', () => this.gzType()); });
      vEl._dim = far ? [g.origin, base] : null;
      this.placeGizmoLabels();
    } else if (g.kind === 'move') {
      // ידיות בסגנון אייקונים: 3 חיצי הזזה, 3 ידיות סיבוב, כפתור Copy
      const c = g.center; const cols = [0xe5484d, 0x30a46c, 0x3d6bff]; const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      const LM = S.wpp * 92; const toCam = v3.norm(S.viewDir().toArray());
      const sc = S.project(c); const drag = this.gzDrag && this.gzDrag.hd;
      ax.forEach((a0, i) => {
        // כיוון החץ: לצד שפונה למצלמה, כדי שלא יוסתר
        const a = v3.dot(a0, toCam) < -0.35 ? v3.mul(a0, -1) : a0;
        const tip = v3.add(c, v3.mul(a, LM)); const st = S.project(tip);
        if (Math.hypot(st[0] - sc[0], st[1] - sc[1]) < LM / S.wpp * 0.28) return; // ציר שמצביע אל המצלמה
        S.groups.gizmo.add(S.segs([...c, ...v3.add(c, v3.mul(a, LM * 0.78))], cols[i], 2, { depthTest: false, order: 30, opacity: drag && drag.key === 'ax' + i ? 1 : 0.55 }));
        g.handles.push({ key: 'ax' + i, a: c, b: v3.add(c, v3.mul(a, LM * 1.15)), d: a0, len: LM });
        const el = S.label('gz:a' + i, '<div class="ico">' + SVG_ARROW + '</div>', tip, 'gzico' + (drag && drag.key === 'ax' + i ? ' act' : ''));
        el._seg = [c, tip]; el._rot0 = 90;
      });
      ax.forEach((a, i) => {
        let u = ax[(i + 1) % 3], w = ax[(i + 2) % 3];
        if (v3.dot(u, toCam) < 0) u = v3.mul(u, -1); if (v3.dot(w, toCam) < 0) w = v3.mul(w, -1);
        const r = LM * 0.62; const dir = v3.norm(v3.add(u, w)); const p = v3.add(c, v3.mul(dir, r));
        const tan = v3.norm(v3.cross(a, dir));
        const sp = S.project(p), stn = S.project(v3.add(p, v3.mul(tan, S.wpp * 20)));
        if (Math.hypot(stn[0] - sp[0], stn[1] - sp[1]) < 6) return; // ידית שרואים מהצד
        const act = drag && drag.key === 'rot' + i;
        if (act) { const pts = []; let prev = null; for (let k = 0; k <= 72; k++) { const an = (k / 72) * Math.PI * 2; const q = v3.add(c, v3.add(v3.mul(u, r * Math.cos(an)), v3.mul(v3.cross(a, u), r * Math.sin(an)))); if (prev) pts.push(...prev, ...q); prev = q; } S.groups.gizmo.add(S.segs(pts, cols[i], 2.4, { depthTest: false, order: 30, opacity: 0.85 })); }
        g.handles.push({ key: 'rot' + i, icon: p, axis: a, center: c });
        const el = S.label('gz:r' + i, '<div class="ico rot">' + SVG_ROT + '</div>', p, 'gzico' + (act ? ' act' : ''));
        el._seg = [p, v3.add(p, tan)]; el._rot0 = 0;
      });
      S.label('gz:base', '<i></i>', c, 'gzbase');
      if (g.copy) {
        const el = S.label('gz:copy', g.copy() ? 'Copy ✓' : 'Copy', c, 'gzcopy' + (g.copy() ? ' on' : ''), (e) => { e.addEventListener('pointerdown', (ev) => ev.stopPropagation()); e.addEventListener('click', () => { this.gz && this.gz.toggleCopy && this.gz.toggleCopy(); this.opChanged(); }); });
      }
      if (!this.op.isZero || !this.op.isZero()) S.label('gz:val', g.label(), c, 'gzval info');
      this.placeGizmoLabels();
    }
    S.endLabels('gz:'); S.render();
  };
  // מסובב את ידית הקפסולה כך שתהיה מיושרת לכיוון החץ על המסך
  P.placeGizmoLabels = function () {
    const S = this.scene; let maxY = -1e9, cx = null;
    for (const [k, el] of S.labels) {
      if (!k.startsWith('gz:') || !el._seg) continue;
      const a = S.project(el._seg[0]), b = S.project(el._seg[1]);
      if (k.startsWith('gz:a') || k.startsWith('gz:r')) { maxY = Math.max(maxY, a[1]); }
      const dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy);
      const deg = (L < 1e-6 ? 0 : (Math.atan2(dy, dx) * 180) / Math.PI) + (el._rot0 ?? 90);
      const ch = el.firstChild; if (ch) ch.style.rotate = deg.toFixed(1) + 'deg';
      if (k === 'gz:h') {
        const val = S.labels.get('gz:val');
        if (val && val._dim) {
          const p = S.project(val._dim[0]), q = S.project(val._dim[1]); const L2 = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (L2 > 110) { let a = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI; if (a > 90) a -= 180; if (a < -90) a += 180; val.style.translate = '-50% -50%'; val._rot = a; continue; }
          val._rot = 0;
        }
        if (val && !val._dim) val._rot = 0;
        if (val) { const nx = L < 4 ? 1 : -dy / L, ny = L < 4 ? 0 : dx / L; const sgn = nx >= 0 ? 1 : -1; val.style.translate = `calc(-50% + ${(sgn * nx * 58).toFixed(1)}px) calc(-50% + ${(sgn * ny * 58).toFixed(1)}px)`; }
      }
    }
    // כפתור Copy מתחת לכל הידיות
    const cp = S.labels.get('gz:copy');
    if (cp && cp._world) { const c = S.project(cp._world); const off = Math.max(56, maxY - c[1] + 46); cp.style.translate = `-50% ${off.toFixed(0)}px`; const v = S.labels.get('gz:val'); if (v) v.style.translate = `-50% ${(off + 42).toFixed(0)}px`; }
  };
  P.gzType = function () { const f = this.op && this.op.fields && this.op.fields[0]; if (f) this.numpad(f.label, f.get(), f.unit, (v) => { f.set(v); this.opChanged(); }); };
  P.gizmoHit = function (ev) {
    const g = this.gz; if (!g || !g.handles) return null; const S = this.scene;
    const tol = ev.type === 'touch' ? 30 : 18; let best = null, bd = tol;
    for (const hd of g.handles) {
      if (hd.icon || hd.pt) { const q = S.project(hd.icon || hd.pt); const d = Math.hypot(q[0] - ev.sx, q[1] - ev.sy) - (hd.pt ? 14 : 6); if (d < bd + 8) { bd = d; best = hd; } }
      else if (hd.ring) { for (let k = 0; k < hd.ring.length - 1; k++) { const { d } = segDT(ev.sx, ev.sy, S.project(hd.ring[k]), S.project(hd.ring[k + 1])); if (d < bd) { bd = d; best = hd; } } }
      else { const { d } = segDT(ev.sx, ev.sy, S.project(hd.a), S.project(hd.b)); if (d - 8 < bd) { bd = d - 8; best = hd; } }
    }
    return best;
  };
  P.gizmoGrab = function (ev, anywhere) {
    const g = this.gz; if (!g) return false; const S = this.scene;
    let hd = this.gizmoHit(ev);
    if (!hd && anywhere && ev.type !== 'touch' && g.kind === 'arrow') hd = g.handles[0];
    if (!hd) return false;
    if (hd.ring || hd.icon) {
      const c = S.project(hd.center); const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(S.camera.quaternion);
      // סיבוב לפי תנועה משיקית ברדיוס מינימלי — ידית קרובה למרכז לא גורמת לקפיצות של עשרות מעלות
      let rx = ev.sx - c[0], ry = ev.sy - c[1]; let rl = Math.hypot(rx, ry); if (rl < 1) { rx = 1; ry = 0; rl = 1; }
      this.gzDrag = { hd, c, sx: ev.sx, sy: ev.sy, tan: [-ry / rl, rx / rl], R: Math.max(rl, 110), v0: g.getRot(hd.axis), sign: new THREE.Vector3(...hd.axis).dot(camDir) > 0 ? 1 : -1 };
    }
    else { const a = S.project(hd.a), b = S.project(hd.b); this.gzDrag = { hd, sx: ev.sx, sy: ev.sy, dx: b[0] - a[0], dy: b[1] - a[1], L: v3.len(v3.sub(hd.b, hd.a)), v0: g.kind === 'arrow' ? g.value() : [...g.t()] }; }
    return true;
  };
  P.gizmoDrag = function (ev) {
    const d = this.gzDrag, g = this.gz; if (!d || !g) return;
    if (d.hd.ring || d.hd.icon) {
      const a = ((ev.sx - d.sx) * d.tan[0] + (ev.sy - d.sy) * d.tan[1]) / d.R;
      g.setRot(d.hd.axis, Math.round((d.v0 + d.sign * (-a * 180) / Math.PI) / 5) * 5);
    } else {
      const L2 = d.dx * d.dx + d.dy * d.dy || 1; const tt = (((ev.sx - d.sx) * d.dx + (ev.sy - d.sy) * d.dy) / L2) * d.L;
      const inc = nice(this.scene.wpp * 4);
      if (g.kind === 'arrow') g.set(Math.round((d.v0 + tt / (g.k || 1)) / inc) * inc);
      else { const i = +d.hd.key.slice(2); const sg = v3.dot(v3.sub(d.hd.b, d.hd.a), d.hd.d) < 0 ? -1 : 1; /* חץ שהתהפך כדי לפנות למצלמה */ const nt = [...d.v0]; nt[i] = Math.round((d.v0[i] + sg * tt) / inc) * inc; g.setT(nt); }
    }
    this.opChanged();
  };

  // ---------- עזר: מקורות לאקסטרוד ----------
  P.extrudeSources = function () {
    const out = [];
    for (const it of this.sel) {
      if (it.kind === 'region') {
        const sk = this.sk(it.skId); const r = sk && this.regionsOf(sk).find((x) => x.key === it.key); if (!r) continue;
        out.push({ frame: sk.frame, loops: r.loops, c: r.c, skId: sk.id, label: 'region' });
      } else if (it.kind === 'face' && it.planar) {
        const bv = this.scene.bodyViews.get(it.bodyId); const b0 = this.body(it.bodyId); if (!bv || !b0) continue;
        if (!it.loops) { const fr = frameFor(it.normal, it.point); it.frame = fr; it.loops = faceLoops(bv.pos, bv.tris, bv.info.faces[it.face].tris, fr); const l = toLocal(fr, it.point); it.c = [l[0], l[1]]; }
        out.push({ frame: it.frame, loops: it.loops, c: it.c, bodyId: it.bodyId, label: 'face' });
      }
    }
    return out;
  };
  // החלת כלי על רשימת גופים לפי מצב
  P.applyTool = function (bodies, tool, mode, probe, hint) {
    const ghosts = [];
    const n = probe ? probe.n : null;
    if (mode === 'auto' && probe) {
      const ahead = v3.add(probe.p, v3.mul(n, EPS * 3)), behind = v3.sub(probe.p, v3.mul(n, EPS * 3));
      const cutB = bodies.find((b) => !b.hidden && inside(b.mf, ahead));
      if (cutB) mode = 'cut'; else { const addB = bodies.find((b) => !b.hidden && inside(b.mf, behind)); mode = addB ? 'add' : hint || 'new'; }
    } else if (mode === 'auto') mode = bodies.some((b) => !b.hidden && overlaps(b.mf, tool)) ? 'cut' : 'new';
    if (mode === 'new') { bodies.push({ id: this.newId('b'), name: this.nextBodyNameIn(bodies), mf: tool }); ghosts.push({ mf: tool, kind: 'add' }); return { bodies, ghosts, mode }; }
    if (mode === 'cut') {
      let hit = false;
      for (const b of bodies) if (!b.hidden && overlaps(b.mf, tool)) { b.mf = b.mf.subtract(tool); hit = true; }
      ghosts.push({ mf: tool, kind: 'cut' });
      if (!hit) throw new Error('Nothing to subtract from here');
      return { bodies: bodies.filter((b) => !b.mf.isEmpty()), ghosts, mode };
    }
    // add: לגוף שנוגע/חופף
    const behind = probe ? v3.sub(probe.p, v3.mul(n, EPS * 3)) : null;
    let t = bodies.find((b) => !b.hidden && ((behind && inside(b.mf, behind)) || overlaps(b.mf, tool)));
    if (!t) { bodies.push({ id: this.newId('b'), name: this.nextBodyNameIn(bodies), mf: tool }); return { bodies, ghosts, mode: 'new' }; }
    t.mf = t.mf.add(tool);
    // איחוד גופים נוספים שהכלי נוגע בהם
    for (const b of bodies) if (b !== t && !b.hidden && overlaps(b.mf, tool)) { t.mf = t.mf.add(b.mf); b.mf = null; }
    return { bodies: bodies.filter((b) => b.mf), ghosts, mode };
  };
  P.nextBodyNameIn = function (bodies) { let n = 1; while (bodies.some((b) => b.name === 'Body ' + n)) n++; return 'Body ' + n; };
  P.cloneBodies = function () { return this.doc.bodies.map((b) => ({ ...b })); };

  // ======================= Extrude =======================
  P.op_extrude = function (opts) {
    const me = this; let d = opts.auto ? 0 : null; let mode = 'auto'; let sym = 'one';
    const srcs = () => me.extrudeSources();
    // החץ יושב בדיוק איפה שהקישו (אם ההקשה בתוך האזור/הפאה), אחרת במרכז
    const tap = me._tapPt; me._tapPt = null; let tapKey = null, tapW = null;
    const arrowAt = (s) => {
      const k = s.frame.o.join() + '|' + s.frame.n.join();
      if (tap && (tapKey === null || tapKey === k)) {
        if (tapKey === null) { const q = me.scene.toPlane(s.frame, tap[0], tap[1]); if (q && pointInLoops([q.x, q.y], s.loops)) { tapW = toWorld(s.frame, q.x, q.y); } tapKey = k; }
        if (tapW) return tapW;
      }
      return toWorld(s.frame, s.c[0], s.c[1]);
    };
    const op = {
      title: 'Extrude', pickKinds: ['region', 'face'], isZero: () => !d,
      need: () => (srcs().length ? '' : 'Select a closed region or a flat face'),
      fields: [{ label: 'Distance', unit: 'mm', get: () => d ?? 0, set: (v) => { d = v; } }],
      chips: [{ options: [['one', 'One side'], ['sym', 'Symmetric']], get: () => sym, set: (v) => { sym = v; } }, { options: MODE, get: () => mode, set: (v) => { mode = v; } }],
      gizmo: () => { const s = srcs()[0]; if (!s) return null; return { kind: 'arrow', origin: arrowAt(s), dir: s.frame.n, value: () => (sym === 'sym' ? d / 2 : d) || 0, set: (v) => { d = sym === 'sym' ? v * 2 : v; } }; },
      compute: () => {
        const S = srcs(); if (!S.length) return null;
        if (d === null) { const onBody = S.some((s) => s.label === 'region' && me.sk(s.skId)?.bodyId && me.body(me.sk(s.skId).bodyId)); d = onBody ? -nice(me.modelSize() * 0.05) : nice(me.modelSize() * (S[0].label === 'face' ? 0.08 : 0.15)); }
        if (Math.abs(d) < 1e-6) return null;
        let bodies = me.cloneBodies(); let ghosts = [];
        for (const s of S) {
          const cs = csOf([s.loops]);
          const tool = sym === 'sym' ? extrudeCS(cs, s.frame, -Math.abs(d) / 2, Math.abs(d) / 2) : extrudeCS(cs, s.frame, 0, d);
          const p0 = toWorld(s.frame, s.c[0], s.c[1]);
          const r = me.applyTool(bodies, tool, mode, sym === 'sym' ? null : { p: p0, n: v3.mul(s.frame.n, Math.sign(d)) }, s.bodyId ? 'add' : null);
          bodies = r.bodies; ghosts = ghosts.concat(r.ghosts);
        }
        return { bodies, ghosts };
      },
      after: () => { for (const s of srcs()) if (s.skId) { const sk = me.sk(s.skId); if (sk) sk.hidden = true; } },
    };
    return op;
  };

  // ======================= Revolve =======================

  // ======================= Offset Edge =======================
  // קווים/אזור/פאה → עותק מוסט במרחק קבוע על אותו מישור (פינות חדות)
  P.op_offset = function () {
    const me = this; let d = 0;
    const area = (P2) => { let a = 0; for (let i = 0; i < P2.length; i++) { const p = P2[i], q = P2[(i + 1) % P2.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
    const clean = (P2, closed) => {
      let out = [];
      for (const p of P2) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 1e-7) out.push(p);
      if (closed && out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-7) out.pop();
      // הסרת נקודות על קו ישר
      let ch = true;
      while (ch && out.length > (closed ? 3 : 2)) {
        ch = false;
        for (let i = closed ? 0 : 1; i < (closed ? out.length : out.length - 1); i++) {
          const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
          const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]);
          if (Math.abs(cr) < 1e-9 * (1 + L)) { out.splice(i, 1); ch = true; break; }
        }
      }
      return out;
    };
    const offPoly = (P2, closed, dd) => {
      const n = P2.length; const segs = closed ? n : n - 1; const N = [];
      for (let i = 0; i < segs; i++) { const a = P2[i], b = P2[(i + 1) % n]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; N.push([-(b[1] - a[1]) / L, (b[0] - a[0]) / L]); }
      const out = [];
      for (let j = 0; j < n; j++) {
        const i0 = closed ? (j - 1 + segs) % segs : j - 1, i1 = closed ? j % segs : j;
        if (!closed && j === 0) { out.push([P2[0][0] + N[0][0] * dd, P2[0][1] + N[0][1] * dd]); continue; }
        if (!closed && j === n - 1) { out.push([P2[j][0] + N[segs - 1][0] * dd, P2[j][1] + N[segs - 1][1] * dd]); continue; }
        const n0 = N[i0], n1 = N[i1]; const s = n0[0] * n1[0] + n0[1] * n1[1];
        const bis = [n0[0] + n1[0], n0[1] + n1[1]]; const k = dd / Math.max(0.2, 1 + s);
        out.push([P2[j][0] + bis[0] * k, P2[j][1] + bis[1] * k]);
      }
      return out;
    };
    // מקורות: { frame, sk (או null = סקיצה חדשה על הפאה), chains: [{pts, closed, sign}], rounds: [curve] }
    const sources = () => {
      const out = [];
      const curves = me.sel.filter((x) => x.kind === 'curve');
      if (curves.length) {
        const sk = me.sk(curves[0].skId); if (!sk) return out;
        const cs = curves.map((x) => sk.curves.find((c) => c.id === x.cid)).filter(Boolean);
        const lines = cs.filter((c) => c.t === 'line'); const rounds = cs.filter((c) => c.t === 'circle' || c.t === 'arc');
        const eq = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6 * (1 + Math.abs(p[0]) + Math.abs(p[1]));
        const left = [...lines]; const chains = [];
        while (left.length) {
          const l = left.shift(); const pts = [l.a, l.b];
          let grow = true;
          while (grow) {
            grow = false;
            for (let i = 0; i < left.length; i++) {
              const c = left[i]; const e = pts[pts.length - 1], b0 = pts[0];
              if (eq(c.a, e)) pts.push(c.b); else if (eq(c.b, e)) pts.push(c.a); else if (eq(c.b, b0)) pts.unshift(c.a); else if (eq(c.a, b0)) pts.unshift(c.b); else continue;
              left.splice(i, 1); grow = true; break;
            }
          }
          const closed = pts.length > 3 && eq(pts[0], pts[pts.length - 1]);
          const P2 = clean(pts, closed);
          chains.push({ pts: P2, closed, sign: closed ? (area(P2) > 0 ? -1 : 1) : 1 });
        }
        out.push({ frame: sk.frame, sk, chains, rounds });
        return out;
      }
      for (const s of me.extrudeSources()) {
        const loops = s.loops.map((l) => clean(l, true)).filter((l) => l.length >= 3);
        if (!loops.length) continue;
        let oi = 0; loops.forEach((l, i) => { if (Math.abs(area(l)) > Math.abs(area(loops[oi]))) oi = i; });
        const chains = loops.map((l, i) => ({ pts: l, closed: true, sign: (area(l) > 0 ? -1 : 1) * (i === oi ? 1 : -1) }));
        const sk = s.skId ? me.sk(s.skId) : null;
        out.push({ frame: s.frame, sk, bodyId: s.bodyId, chains, rounds: [] });
      }
      return out;
    };
    const build = () => {
      const res = [];
      for (const src of sources()) {
        const cur = [];
        for (const ch of src.chains) {
          const o = offPoly(ch.pts, ch.closed, d * ch.sign);
          const m = ch.closed ? o.length : o.length - 1;
          for (let i = 0; i < m; i++) cur.push({ t: 'line', a: o[i], b: o[(i + 1) % o.length] });
        }
        for (const c of src.rounds) { const r = c.r + d; if (r > 1e-6) cur.push(c.t === 'circle' ? { t: 'circle', c: [...c.c], r } : { t: 'arc', c: [...c.c], r, a0: c.a0, a1: c.a1 }); }
        res.push({ src, cur });
      }
      return res;
    };
    return {
      title: 'Offset Edge', icon: 'offset', pickKinds: ['curve', 'region', 'face'], isZero: () => Math.abs(d) < 1e-9,
      need: () => (sources().length ? '' : 'Select sketch curves, a region or a flat face'),
      fields: [{ label: 'Distance', unit: 'mm', get: () => d, set: (v) => { d = v; } }],
      gizmo: () => {
        const src = sources()[0]; if (!src) return null;
        let o, n2;
        if (src.chains.length) { const ch = src.chains[0]; const a = ch.pts[0], b = ch.pts[1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; o = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; n2 = [-(b[1] - a[1]) / L * ch.sign, (b[0] - a[0]) / L * ch.sign]; }
        else if (src.rounds.length) { const c = src.rounds[0]; const an = c.t === 'arc' ? (c.a0 + c.a1) / 2 : Math.PI / 4; n2 = [Math.cos(an), Math.sin(an)]; o = [c.c[0] + n2[0] * c.r, c.c[1] + n2[1] * c.r]; }
        else return null;
        const O = toWorld(src.frame, o[0], o[1]); const D = v3.norm(v3.sub(toWorld(src.frame, o[0] + n2[0], o[1] + n2[1]), O));
        return { kind: 'arrow', origin: O, dir: D, value: () => d, set: (v) => { d = v; } };
      },
      compute: (final) => {
        const res = build(); if (!res.length) return null;
        const lines = [];
        for (const { src, cur } of res) for (const c of cur) { const P2 = curvePts(c); for (let i = 0; i + 1 < P2.length; i++) lines.push(...toWorld(src.frame, P2[i][0], P2[i][1]), ...toWorld(src.frame, P2[i + 1][0], P2[i + 1][1])); }
        if (final && Math.abs(d) < 1e-9) return null;
        return { bodies: me.doc.bodies, ghosts: [], lines };
      },
      after: () => {
        for (const { src, cur } of build()) {
          let sk = src.sk || me.doc.sketches.find((x) => sameFrame(x.frame, src.frame));
          if (!sk) { let k = 1; while (me.doc.sketches.some((x) => x.name === 'Sketch ' + k)) k++; sk = { id: me.newId('s'), name: 'Sketch ' + k, frame: { ...src.frame }, curves: [], bodyId: src.bodyId || null, groups: {} }; me.doc.sketches.push(sk); }
          const map = (p) => { const w = toWorld(src.frame, p[0], p[1]); const l = toLocal(sk.frame, w); return [l[0], l[1]]; };
          for (const c of cur) {
            const nc = { ...c, id: me.newId('c') };
            if (c.t === 'line') { nc.a = map(c.a); nc.b = map(c.b); } else { nc.c = map(c.c); }
            sk.curves.push(nc);
          }
        }
        if (me._regCache) me._regCache = null;
      },
    };
  };

  P.op_revolve = function () {
    const me = this; let ang = 360; let mode = 'auto'; let axis = null;
    const regions = () => me.extrudeSources().filter((s) => s.skId);
    const findAxis = () => {
      if (axis) return axis;
      const R = regions(); if (!R.length) return null; const sk = me.sk(R[0].skId);
      const cur = me.sel.find((s) => s.kind === 'curve' && s.skId === sk.id && sk.curves.find((c) => c.id === s.cid)?.t === 'line');
      const c = cur ? sk.curves.find((x) => x.id === cur.cid) : sk.curves.find((x) => x.t === 'line' && x.cons);
      return c ? { a: c.a, b: c.b } : null;
    };
    return {
      title: 'Revolve', pickKinds: ['region', 'curve', 'edge'],
      need: () => (!regions().length ? 'Select a closed region' : !findAxis() ? 'Tap a line or an edge to use as the axis' : ''),
      onPick: (it) => {
        const R = regions();
        if (it.kind === 'region') { const k = me.itemKey(it); const i = me.sel.findIndex((s) => me.itemKey(s) === k); if (i >= 0) me.sel.splice(i, 1); else me.sel.push(it); return; }
        if (!R.length) return; const fr = R[0].frame;
        if (it.kind === 'curve') { const c = me.sk(it.skId).curves.find((x) => x.id === it.cid); if (c && c.t === 'line') { const A = toLocal(fr, toWorld(me.sk(it.skId).frame, ...c.a)), B = toLocal(fr, toWorld(me.sk(it.skId).frame, ...c.b)); axis = { a: [A[0], A[1]], b: [B[0], B[1]] }; } }
        if (it.kind === 'edge' && it.edge.kind === 'line') { const A = toLocal(fr, it.edge.a), B = toLocal(fr, it.edge.b); if (Math.abs(A[2]) < 0.01 && Math.abs(B[2]) < 0.01) axis = { a: [A[0], A[1]], b: [B[0], B[1]] }; else me.toast('The axis must lie in the sketch plane'); }
      },
      fields: [{ label: 'Angle', unit: '°', get: () => ang, set: (v) => { ang = Math.max(-360, Math.min(360, v)); } }],
      chips: [{ options: MODE, get: () => mode, set: (v) => { mode = v; } }],
      compute: () => {
        const R = regions(); const ax = findAxis(); if (!R.length || !ax) return null;
        const tool = revolveCS(R.map((s) => s.loops), R[0].frame, ax.a, ax.b, ang);
        return me.applyTool(me.cloneBodies(), tool, mode, null);
      },
      after: () => { for (const s of regions()) { const sk = me.sk(s.skId); if (sk) sk.hidden = true; } },
    };
  };

  // ======================= Fillet / Chamfer =======================
  P.op_fillet = function () { return this.edgeOp('fillet'); };
  P.op_chamfer = function () { return this.edgeOp('chamfer'); };
  // בחירת צלע: חץ אחד — גרירה החוצה = Fillet, גרירה פנימה = Chamfer
  P.op_edge = function () { return this.edgeOp('edge'); };
  // כל הצלעות החדות של פאה (face !== null) או של גוף שלם — כפריטי בחירה
  P.edgeItemsOf = function (bodyId, face) {
    const bv = this.scene.bodyViews.get(bodyId); if (!bv) return [];
    const s = bv.edges; const n = s.length / 6; const K = (x, y, z) => Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' + Math.round(z * 1e4);
    let cand = [...Array(n).keys()];
    if (face !== null && face !== undefined) {
      const vs = new Set(); for (const t of bv.info.faces[face].tris) for (let k = 0; k < 3; k++) { const vi = bv.tris[t * 3 + k]; vs.add(K(bv.pos[vi * 3], bv.pos[vi * 3 + 1], bv.pos[vi * 3 + 2])); }
      cand = cand.filter((i) => vs.has(K(s[i * 6], s[i * 6 + 1], s[i * 6 + 2])) && vs.has(K(s[i * 6 + 3], s[i * 6 + 4], s[i * 6 + 5])));
    }
    const onEdge = (p, e) => {
      if (e.kind === 'line') { const d = v3.sub(e.b, e.a), L = v3.len(d) || 1, u = v3.mul(d, 1 / L), q = v3.sub(p, e.a), t = v3.dot(q, u); return t > -1e-4 && t < L + 1e-4 && v3.len(v3.sub(q, v3.mul(u, t))) < 1e-4 * (1 + L); }
      const q = v3.sub(p, e.c); return Math.abs(v3.dot(q, e.ax)) < 2e-3 * e.r + 1e-5 && Math.abs(v3.len(q) - e.r) < 2e-3 * e.r + 1e-5;
    };
    const done = new Set(); const out = [];
    for (const i of cand) {
      if (done.has(i)) continue; let e; try { e = edgeFromSegments(s, i); } catch (er) { done.add(i); continue; }
      for (const j of cand) if (!done.has(j) && onEdge([s[j * 6], s[j * 6 + 1], s[j * 6 + 2]], e) && onEdge([s[j * 6 + 3], s[j * 6 + 4], s[j * 6 + 5]], e)) done.add(j);
      done.add(i);
      out.push({ kind: 'edge', bodyId, edge: e, pts: edgePts(e), point: [(s[i * 6] + s[i * 6 + 3]) / 2, (s[i * 6 + 1] + s[i * 6 + 4]) / 2, (s[i * 6 + 2] + s[i * 6 + 5]) / 2] });
    }
    return out;
  };
  // הוספת צלעות לבחירה (או הסרה, אם כולן כבר בחורות)
  // מפתח גיאומטרי לצלע (בלי תלות בכיוון ובייצוג) — כדי שאותה צלע לא תיבחר פעמיים
  const edgeKey = (it) => {
    if (it.kind !== 'edge' || !it.edge) return null;
    const p = edgePts(it.edge); const r = (i) => [p[i], p[i + 1], p[i + 2]].map((x) => Math.round(x * 100) / 100).join(',');
    const a = r(0), b = r(p.length - 3), m = r(Math.floor(p.length / 6) * 3);
    return it.bodyId + '|' + [a, b].sort().join('|') + '|' + (p.length > 6 ? m : '');
  };
  const kOf = (me, x) => edgeKey(x) || me.itemKey(x);
  P.toggleEdges = function (items, forceAdd) {
    const keys = new Set(this.sel.map((x) => kOf(this, x)));
    const all = items.every((it) => keys.has(kOf(this, it)));
    if (all && !forceAdd) { const rm = new Set(items.map((it) => kOf(this, it))); this.sel = this.sel.filter((x) => !rm.has(kOf(this, x))); }
    else for (const it of items) { const k = kOf(this, it); if (!keys.has(k)) { keys.add(k); this.sel.push(it); } }
  };
  P.edgeOp = function (kind0) {
    const me = this; const both = kind0 === 'edge'; let r = both ? 0 : null; let kind = both ? 'fillet' : kind0;
    const edges = () => me.sel.filter((s) => s.kind === 'edge');
    const signed = () => (kind === 'chamfer' ? -(r || 0) : r || 0);
    // רדיוס מקסימלי: חצי מהעובי הקטן של הגוף (אחרת שני פילטים נחתכים זה בזה ונוצרים "שקעים")
    const maxR = () => { let m = Infinity; for (const e of edges()) { const b = me.body(e.bodyId); if (!b) continue; const bb = b.mf.boundingBox(); for (let k = 0; k < 3; k++) m = Math.min(m, (bb.max[k] - bb.min[k]) / 2); } return isFinite(m) ? m * 0.98 : Infinity; };
    const cap = (v) => { const m = maxR(); if (v > m) { if (!me._capT || performance.now() - me._capT > 2500) { me._capT = performance.now(); me.toast('Max radius for this body: ' + fmt(m) + ' mm', 1400); } return m; } return v; };
    const setSigned = (v) => { if (v < 0) { kind = 'chamfer'; r = cap(-v); } else { if (v > 0) kind = 'fillet'; r = cap(v); } };
    return {
      get title() { return kind === 'fillet' ? 'Fillet' : 'Chamfer'; }, get icon() { return kind; }, pickKinds: ['edge'],
      need: () => (edges().length ? '' : 'Tap the edges to round'),
      fields: [{ get label() { return kind === 'fillet' ? 'Radius' : 'Distance'; }, unit: 'mm', get: () => r ?? 0, set: (v) => { r = cap(Math.max(0, v)); } }],
      chips: both ? [{ options: [['fillet', 'Fillet'], ['chamfer', 'Chamfer']], get: () => kind, set: (v) => { kind = v; } }] : undefined,
      isZero: both ? () => !r : undefined,
      // בזמן פילט/צ'מפר: הקשה על צלע מוסיפה אותה (באותו רדיוס), על פאה — את כל הצלעות שלה, הקשה כפולה — כל הגוף
      tap: (ev) => {
        // בזמן תצוגה מקדימה הגוף על המסך כבר מעוגל — בוחרים מול הגוף המקורי
        if (r) me.scene.setBodies(me.doc.bodies);
        const it = me.pickAt(ev.sx, ev.sy, ['edge', 'face']);
        if (!it) { me.tapCommit(); return; }
        if (it.kind === 'edge') me.toggleEdges([it]);
        else if (it.kind === 'face') me.toggleEdges(me.edgeItemsOf(it.bodyId, it.face));
        // גם אם לא נשארו צלעות — הפעולה נשארת פתוחה (אולי זו הקשה ראשונה מתוך הקשה כפולה = כל הגוף)
        me.refreshSketches(); me.opChanged(); me.renderInfo();
      },
      selectBody: (bodyId) => { if (r) me.scene.setBodies(me.doc.bodies); me.toggleEdges(me.edgeItemsOf(bodyId, null), true); me.refreshSketches(); me.opChanged(); me.renderInfo(); me.toast('All edges of the body', 1000); },
      gizmo: () => {
        const e = edges()[0]; if (!e) return null; const b = me.body(e.bodyId); if (!b) return null;
        const c = center(b.mf); const ed = e.edge.kind === 'line' ? v3.norm(v3.sub(e.edge.b, e.edge.a)) : e.edge.ax;
        let dir = v3.sub(e.point, c); dir = v3.norm(v3.sub(dir, v3.mul(ed, v3.dot(dir, ed))));
        if (both) return { kind: 'arrow', origin: e.point, dir, value: () => signed(), set: (v) => setSigned(v), tag: () => (r ? (kind === 'fillet' ? 'Fillet' : 'Chamfer') : 'Fillet ↑ · Chamfer ↓'), abs: true };
        return { kind: 'arrow', origin: e.point, dir, value: () => r || 0, set: (v) => { r = cap(Math.max(0, v)); } };
      },
      compute: () => {
        const E = edges(); if (!E.length) return null;
        if (r === null) r = nice(me.modelSize() * 0.03);
        if (!r || r <= 0) return null;
        const bodies = me.cloneBodies();
        const byBody = new Map(); for (const e of E) { if (!byBody.has(e.bodyId)) byBody.set(e.bodyId, []); byBody.get(e.bodyId).push(e); }
        for (const [bid, list] of byBody) {
          const b = bodies.find((x) => x.id === bid); if (!b) continue;
          const m = meshOf(b.mf); const bb = b.mf.boundingBox(); const scale = Math.max(...bb.max.map((x, k) => Math.abs(x - bb.min[k])), 1);
          const cuts = [], adds = [];
          // קצוות משותפים בין צלעות ישרות שנבחרו (לחיבור "מיטר" בפינה)
          const PK = (p) => p.map((x) => Math.round(x * 1e3)).join(',');
          const ends = new Map(); for (const e of list) if (e.edge.kind === 'line') for (const k of ['a', 'b']) { const key = PK(e.edge[k]); if (!ends.has(key)) ends.set(key, []); ends.get(key).push(e); }
          for (const e of list) {
            let t; try { t = edgeTool(b.mf, m, e.edge, r, kind, scale); } catch (er) { throw new Error(er.message === 'flatEdge' ? 'This edge is smooth — pick a sharp edge' : 'This edge can’t be rounded'); }
            let tool = t.tool;
            // פינה שבה נפגשות שתי צלעות: מאריכים את הכלי מעבר לפינה וחותכים באלכסון (מיטר) — אחרת נשארת "מדרגה" חדה בפינה (למשל בחור מלבני)
            if (e.edge.kind === 'line') {
              const A = e.edge.a, B = e.edge.b, L = v3.len(v3.sub(B, A)), ed = v3.norm(v3.sub(B, A));
              for (const [V, out] of [[A, v3.mul(ed, -1)], [B, ed]]) {
                const nb = (ends.get(PK(V)) || []).filter((x) => x !== e); if (nb.length !== 1) continue;
                const o = nb[0].edge; const W = PK(o.a) === PK(V) ? o.b : o.a; const d2 = v3.norm(v3.sub(W, V)); const d1 = v3.mul(out, -1);
                if (Math.abs(v3.dot(d1, d2)) > 0.999) continue;
                const mn = v3.norm(v3.sub(d1, d2)); const sh = Math.min(L, r * 2);
                try {
                  let ext = tool.translate(v3.mul(out, sh));
                  ext = ext.trimByPlane(mn, v3.dot(mn, V)).trimByPlane(out, v3.dot(out, V));
                  if (!ext.isEmpty()) tool = tool.add(ext);
                } catch (er) { console.warn('miter', er); }
              }
            }
            (t.op === 'cut' ? cuts : adds).push(tool);
          }
          let res = b.mf; if (cuts.length) res = res.subtract(unionAll(cuts)); if (adds.length) res = res.add(unionAll(adds));
          // פינה שבה נפגשים 3 פילטים: כדור חלק במקום המפגש החד של שלושת הגלילים (כמו ב-Shapr3D)
          if (kind === 'fillet') for (const cn of filletCorners(m, list.map((e) => e.edge), r, scale)) {
            try { res = res.subtract(cn.para).add(cn.ball.intersect(cn.para).intersect(b.mf)); } catch (er) { console.warn('corner', er); }
          }
          if (res.isEmpty()) throw new Error('Radius too large'); b.mf = res;
        }
        return { bodies, ghosts: [] };
      },
    };
  };

  // ======================= Fillet בסקיצה =======================
  // הקשה על פינות (מפגש של שני קווים) → קשת משיקה ברדיוס אחד; החץ (בעיפרון) מגדיל/מקטין
  P.op_skfillet = function () {
    const me = this; let r = 0; const picked = []; // [{skId, key}]
    const corners = () => {
      const out = [];
      for (const sk of me.doc.sketches) {
        if (sk.hidden) continue; const m = new Map(); const K = (p) => Math.round(p[0] * 1e4) + ',' + Math.round(p[1] * 1e4);
        for (const c of sk.curves) if (c.t === 'line' && !c.cons) for (const e of ['a', 'b']) { const k = K(c[e]); if (!m.has(k)) m.set(k, []); m.get(k).push({ c, e }); }
        for (const [k, L] of m) {
          if (L.length !== 2) continue;
          const P = L[0].c[L[0].e]; const o = (x) => x.c[x.e === 'a' ? 'b' : 'a'];
          const A = o(L[0]), B = o(L[1]); const la = Math.hypot(A[0] - P[0], A[1] - P[1]), lb = Math.hypot(B[0] - P[0], B[1] - P[1]); if (la < 1e-9 || lb < 1e-9) continue;
          const u1 = [(A[0] - P[0]) / la, (A[1] - P[1]) / la], u2 = [(B[0] - P[0]) / lb, (B[1] - P[1]) / lb];
          const cs = u1[0] * u2[0] + u1[1] * u2[1]; if (cs > 0.999 || cs < -0.999) continue;
          out.push({ skId: sk.id, sk, key: k, P, L, u1, u2, la, lb, th: Math.acos(cs) });
        }
      }
      return out;
    };
    const sel = () => { const C = corners(); return picked.map((p) => C.find((c) => c.skId === p.skId && c.key === p.key)).filter(Boolean); };
    const geo = (c, rr) => {
      const t = rr / Math.tan(c.th / 2); let b = [c.u1[0] + c.u2[0], c.u1[1] + c.u2[1]]; const bl = Math.hypot(b[0], b[1]); b = [b[0] / bl, b[1] / bl];
      const dc = rr / Math.sin(c.th / 2);
      return { t, T1: [c.P[0] + c.u1[0] * t, c.P[1] + c.u1[1] * t], T2: [c.P[0] + c.u2[0] * t, c.P[1] + c.u2[1] * t], C: [c.P[0] + b[0] * dc, c.P[1] + b[1] * dc], b };
    };
    const check = (S) => {
      // כל קו: סכום הקיצורים בשני קצותיו קטן מאורכו
      const use = new Map();
      for (const c of S) { const g = geo(c, r); for (const x of c.L) { const k = c.skId + ':' + x.c.id; use.set(k, (use.get(k) || 0) + g.t); } }
      for (const c of S) for (const x of c.L) { const len = Math.hypot(x.c.b[0] - x.c.a[0], x.c.b[1] - x.c.a[1]); if (use.get(c.skId + ':' + x.c.id) > len + 1e-6) throw new Error('Radius too large'); }
    };
    const arcOf = (g) => {
      const a1 = Math.atan2(g.T1[1] - g.C[1], g.T1[0] - g.C[0]), a2 = Math.atan2(g.T2[1] - g.C[1], g.T2[0] - g.C[0]);
      let sw = a2 - a1; while (sw <= 0) sw += 2 * Math.PI;
      return sw < Math.PI ? { a0: a1, a1: a2 } : { a0: a2, a1: a1 };
    };
    const maxR = () => { const S = sel(); if (!S.length) return 0; return Math.min(...S.map((c) => Math.min(c.la, c.lb) * Math.tan(c.th / 2))); };
    // פינה אחת מתוך שני קווים שנבחרו מראש
    const pre = me.sel.filter((x) => x.kind === 'curve');
    if (pre.length === 2 && pre[0].skId === pre[1].skId) { const C = corners().find((c) => c.skId === pre[0].skId && c.L.every((x) => pre.some((q) => q.cid === x.c.id))); if (C) { picked.push({ skId: C.skId, key: C.key }); r = nice(maxR() * 0.3); } }
    me.sel = [];
    return {
      title: 'Sketch Fillet', icon: 'fillet', pickKinds: [], compact: false,
      need: () => (picked.length ? '' : 'Tap the corners to round'),
      fields: [{ label: 'Radius', unit: 'mm', get: () => r, set: (v) => { r = Math.max(0, v); } }],
      isZero: () => !picked.length || !r,
      tap: (ev) => {
        const S = me.scene; const tol = ev.type === 'touch' ? 30 : 20; let best = null, bd = tol;
        for (const c of corners()) { const q = S.project(toWorld(c.sk.frame, c.P[0], c.P[1])); const d = Math.hypot(q[0] - ev.sx, q[1] - ev.sy); if (d < bd) { bd = d; best = c; } }
        if (!best) { if (picked.length && r > 0) me.commitOp(); else me.cancelAll(); return; }
        const i = picked.findIndex((p) => p.skId === best.skId && p.key === best.key);
        if (i >= 0) picked.splice(i, 1); else { picked.push({ skId: best.skId, key: best.key }); if (!r) r = nice(maxR() * 0.3); }
        me.opChanged();
      },
      decorate: (S) => {
        for (const c of corners()) {
          const on = picked.some((p) => p.skId === c.skId && p.key === c.key);
          S.label('gz:cn' + c.skId + c.key, '', toWorld(c.sk.frame, c.P[0], c.P[1]), 'skcorner' + (on ? ' on' : ''));
        }
      },
      gizmo: () => {
        const S = sel(); if (!S.length) return null; const c = S[0]; const g = geo(c, 1); const f = c.sk.frame;
        // הידית יושבת על אמצע הקשת: מרחק מהפינה = r·(1/sin(θ/2) − 1); גרירה פנימה = רדיוס גדול יותר
        const dir = v3.norm(v3.sub(toWorld(f, c.P[0] + g.b[0], c.P[1] + g.b[1]), toWorld(f, c.P[0], c.P[1])));
        return { kind: 'arrow', origin: toWorld(f, c.P[0], c.P[1]), dir, k: 1 / Math.sin(c.th / 2) - 1, value: () => r, set: (v) => { r = Math.max(0, v); }, tag: () => 'R' };
      },
      compute: () => {
        const S = sel(); if (!S.length || !r) return null; check(S);
        const lines = [];
        for (const c of S) {
          const g = geo(c, r); const a = arcOf(g); const f = c.sk.frame;
          const pts = curvePts({ t: 'arc', c: g.C, r, a0: a.a0, a1: a.a1 });
          for (let i = 0; i + 1 < pts.length; i++) lines.push(...toWorld(f, ...pts[i]), ...toWorld(f, ...pts[i + 1]));
        }
        return { bodies: me.doc.bodies, ghosts: [], lines };
      },
      after: () => {
        const S = sel(); const touched = new Set();
        for (const c of S) {
          const g = geo(c, r); const a = arcOf(g);
          c.L[0].c[c.L[0].e] = g.T1; c.L[1].c[c.L[1].e] = g.T2;
          for (const x of c.L) { touched.add(x.c.id); delete x.c.g; }
          c.sk.curves.push({ id: me.newId('c'), t: 'arc', c: g.C, r, a0: a.a0, a1: a.a1 });
        }
        // אילוצי אורך/שוויון על הקווים שקוצרו כבר לא נכונים
        for (const sk of new Set(S.map((c) => c.sk))) if (sk.rules) sk.rules = sk.rules.filter((ru) => !(['len', 'eq'].includes(ru.t) && ru.refs.some((x) => touched.has(x.split(':')[0]))));
      },
    };
  };

  // ======================= הזזת קו בסקיצה עם חץ =======================
  // הקשת עיפרון על קו → חץ כפול באמצע הקו, ניצב לו; גרירה מזיזה את הקו (והקווים המחוברים נמתחים) — כמו ב-Shapr3D
  P.op_skline = function () {
    const me = this; const it = me.sel.find((x) => x.kind === 'curve'); if (!it) return null;
    const sk = me.sk(it.skId); const c = sk && sk.curves.find((x) => x.id === it.cid); if (!c || c.t !== 'line' || c.lock) return null;
    const L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]); if (L < 1e-9) return null;
    let n = [-(c.b[1] - c.a[1]) / L, (c.b[0] - c.a[0]) / L];
    const mid = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2];
    // החוצה מהצורה = הגדלה
    const pts = me.shapeOf(sk, c).flatMap((x) => [x.a, x.b, x.c].filter(Boolean));
    if (pts.length > 2) { const cx = pts.reduce((s2, p) => s2 + p[0], 0) / pts.length, cy = pts.reduce((s2, p) => s2 + p[1], 0) / pts.length; if ((mid[0] - cx) * n[0] + (mid[1] - cy) * n[1] < 0) n = [-n[0], -n[1]]; }
    const f = sk.frame; const W = (p) => toWorld(f, p[0], p[1]);
    const dirW = v3.norm(v3.sub(W([mid[0] + n[0], mid[1] + n[1]]), W(mid)));
    let d = 0, pushed = false;
    const setD = (v) => {
      if (!isFinite(v)) return; const dv = v - d; if (Math.abs(dv) < 1e-9) return;
      if (!pushed) { me.pushUndo(); pushed = true; }
      const na = [c.a[0] + n[0] * dv, c.a[1] + n[1] * dv], nb = [c.b[0] + n[0] * dv, c.b[1] + n[1] * dv];
      me.setEnd(sk, c, 'a', na); me.setEnd(sk, c, 'b', nb);
      // אורך קבוע לקווים שנמתחו כבר לא נכון — מוותרים עליו רק אם הפותר נכשל
      const res = solveSketch(sk, [c.id]); if (!res.ok) { sk.rules = (sk.rules || []).filter((r) => r.t !== 'len' || r.refs[0] === c.id); solveSketch(sk, [c.id]); }
      d = v; me.refreshSketches(); me.renderDims(); me.scheduleSave();
    };
    return {
      title: 'Move Line', icon: 'move', pickKinds: [], sketchEdit: true, compact: true,
      fields: [{ label: 'Offset', unit: 'mm', get: () => d, set: (v) => setD(v) }],
      isZero: () => !d,
      need: () => '',
      gizmo: () => ({ kind: 'arrow', origin: v3.sub(W([(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2]), v3.mul(dirW, d)), dir: dirW, value: () => d, set: (v) => setD(v), abs: true, white: true }),
      tap: (ev) => {
        me.cancelOp(true);
        if (ev.type === 'touch') { me.fingerSketchTap(ev); return; }
        if (me.penSelectTap(ev)) return;
        me.sel = []; me.refreshSketches();
        if (me.penExtrudeTap(ev)) return;
        me.drawTap(ev);
      },
      compute: () => ({ bodies: me.doc.bodies, ghosts: [] }),
    };
  };

  // ======================= Section View: חץ שמזיז את מישור החתך =======================
  P.op_section = function () {
    const me = this; const sc = me.sec; if (!sc) return null;
    const dir = v3.mul(v3.norm(sc.n), -1);
    const setD = (v) => { if (!isFinite(v)) return; sc.d = v; me.scene.setSection(sc); };
    return {
      title: 'Section View', icon: 'section', pickKinds: [], compact: true, noCommit: true, light: true,
      fields: [{ label: 'Depth', unit: 'mm', get: () => sc.d, set: (v) => setD(v) }],
      isZero: () => false, need: () => '',
      gizmo: () => ({ kind: 'arrow', origin: sc.p, dir, value: () => sc.d, set: (v) => setD(v), white: true }),
      compute: () => null,
    };
  };

  // ======================= גרירת סקיצה שלמה =======================
  // הקשה כפולה על קו → כל הסקיצה נבחרת; גרירה בעיפרון מזיזה אותה, ונקודות שלה נצמדות לנקודות קיימות (פינות הפאה, ראשית, ...)
  P.op_skmove = function (opts) {
    const me = this; const sk = me.sk(opts.skId); if (!sk || !sk.curves.length) return null;
    if (sk.curves.some((c) => c.lock)) { me.toast('This sketch has locked curves'); return null; }
    const f = sk.frame; let off = [0, 0], drag = null, pushed = false, snapAt = null;
    me.sel = sk.curves.map((c) => ({ kind: 'curve', skId: sk.id, cid: c.id })); me.softSel = false;
    const keyPts = () => { const out = []; for (const c of sk.curves) { if (c.a) out.push(c.a, c.b, [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2]); if (c.c) out.push(c.c); if (c.t === 'arc') out.push(...arcEnds(c)); if (c.pts) out.push(c.pts[0], c.pts[c.pts.length - 1]); } return out; };
    const moveBy = (dv) => {
      if (Math.hypot(dv[0], dv[1]) < 1e-12) return;
      const done = new Set(); const mv = (p) => { if (!p || done.has(p)) return; done.add(p); p[0] += dv[0]; p[1] += dv[1]; };
      for (const c of sk.curves) { mv(c.a); mv(c.b); mv(c.c); if (c.pts) c.pts.forEach(mv); }
      if (sk.groups) for (const g of Object.values(sk.groups)) { if (g.c) mv(g.c); if (g.anchor) mv(g.anchor); }
      for (const r of sk.rules || []) { if (r.t === 'at' && r.p) { /* נקודה קשורה לגוף — הקשר מתבטל כשמזיזים ידנית */ r._drop = true; } }
      sk.rules = (sk.rules || []).filter((r) => !r._drop);
      off = [off[0] + dv[0], off[1] + dv[1]];
    };
    return {
      title: 'Move Sketch', icon: 'move', pickKinds: [], sketchEdit: true, compact: true,
      need: () => 'Drag the sketch with the Pencil',
      fields: [{ label: 'X', unit: 'mm', get: () => off[0], set: (v) => { if (!pushed) { me.pushUndo(); pushed = true; } moveBy([v - off[0], 0]); me.refreshSketches(); me.scheduleSave(); } },
        { label: 'Y', unit: 'mm', get: () => off[1], set: (v) => { if (!pushed) { me.pushUndo(); pushed = true; } moveBy([0, v - off[1]]); me.refreshSketches(); me.scheduleSave(); } }],
      isZero: () => !off[0] && !off[1],
      gizmo: () => null,
      dragStart: (ev) => {
        const q = me.scene.toPlane(f, ev.sx, ev.sy); if (!q) return false;
        if (!pushed) { me.pushUndo(); pushed = true; }
        const cands = me.snapCands(f, null).pts.map((x) => x.p);
        // נקודות של סקיצות אחרות על אותו מישור
        for (const o of me.doc.sketches) if (o !== sk && !o.hidden && sameFrame(o.frame, f)) for (const c of o.curves) { if (c.a) cands.push(c.a, c.b); if (c.c) cands.push(c.c); }
        drag = { q0: [q.x, q.y], off0: [...off], pts0: keyPts().map((p) => [p[0] - off[0], p[1] - off[1]]), cands: cands.map((p) => [...p]) };
        return true;
      },
      drag: (ev) => {
        if (!drag) return; const q = me.scene.toPlane(f, ev.sx, ev.sy); if (!q) return;
        let want = [drag.off0[0] + q.x - drag.q0[0], drag.off0[1] + q.y - drag.q0[1]];
        // הצמדה: הנקודה של הסקיצה הכי קרובה (על המסך) לנקודה קיימת
        const S = me.scene; const P = (p) => S.project(toWorld(f, p[0], p[1])); let best = null, bd = ev.type === 'touch' ? 22 : 16;
        for (const p of drag.pts0) { const pp = [p[0] + want[0], p[1] + want[1]]; const s1 = P(pp); for (const t of drag.cands) { const s2 = P(t); const dd = Math.hypot(s1[0] - s2[0], s1[1] - s2[1]); if (dd < bd) { bd = dd; best = { p, t }; } } }
        if (best) want = [best.t[0] - best.p[0], best.t[1] - best.p[1]];
        snapAt = best ? best.t : null;
        moveBy([want[0] - off[0], want[1] - off[1]]);
        S.beginLabels('gz:snap'); if (snapAt) S.label('gz:snap', '', toWorld(f, snapAt[0], snapAt[1]), 'skcorner on'); S.endLabels('gz:snap');
        me.refreshSketches(); me.renderDims();
      },
      dragEnd: () => { drag = null; snapAt = null; me.scene.beginLabels('gz:snap'); me.scene.endLabels('gz:snap'); try { solveSketch(sk, sk.curves.map((c) => c.id)); } catch (e) { /* */ } me.refreshSketches(); me.scheduleSave(); me.renderOp && me.renderOp(); },
      tap: (ev) => {
        me.cancelOp(true); me.sel = []; me.refreshSketches(); me.refreshUI();
        if (ev.type === 'touch') { me.fingerSketchTap(ev); return; }
        if (me.penSelectTap(ev)) return;
        if (me.penExtrudeTap(ev)) return;
        me.drawTap(ev);
      },
      compute: () => ({ bodies: me.doc.bodies, ghosts: [] }),
    };
  };

  // ======================= Shell =======================
  P.op_shell = function () {
    const me = this; let t = null;
    const faces = () => me.sel.filter((s) => s.kind === 'face' || s.kind === 'body');
    return {
      title: 'Shell', pickKinds: ['face'],
      need: () => (faces().length ? '' : 'Tap the face(s) to open, or a body to hollow'),
      fields: [{ label: 'Thickness', unit: 'mm', get: () => t ?? 0, set: (v) => { t = Math.max(0.01, v); } }],
      compute: () => {
        const F = faces(); if (!F.length) return null;
        if (t === null) t = nice(me.modelSize() * 0.02);
        const bodies = me.cloneBodies(); const b = bodies.find((x) => x.id === F[0].bodyId); if (!b) return null;
        b.mf = b.mf.subtract(shellCore(b.mf, t, F.filter((f) => f.kind === 'face').map((f) => f.normal)));
        return { bodies, ghosts: [] };
      },
    };
  };

  // ======================= Move / Rotate =======================
  P.op_move = function () {
    const me = this; let T = [0, 0, 0]; let rot = { axis: [0, 0, 1], angle: 0 }; let copy = 'move';
    const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; let R0 = ID; // סיבובים קודמים שנאפו
    const sameAx = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
    const ids = () => [...new Set(me.sel.filter((s) => s.bodyId).map((s) => s.bodyId))];
    const ctr = () => { const b = new THREE.Box3(); for (const id of ids()) { const bb = me.body(id)?.mf.boundingBox(); if (bb) { b.expandByPoint(new THREE.Vector3(...bb.min)); b.expandByPoint(new THREE.Vector3(...bb.max)); } } return b.isEmpty() ? [0, 0, 0] : b.getCenter(new THREE.Vector3()).toArray(); };
    let C0 = null;
    return {
      title: 'Move / Rotate', pickKinds: ['body'], compact: true,
      need: () => (ids().length ? '' : 'Tap the bodies to move'),
      fields: [
        { label: 'X', unit: 'mm', get: () => T[0], set: (v) => { T[0] = v; } }, { label: 'Y', unit: 'mm', get: () => T[1], set: (v) => { T[1] = v; } }, { label: 'Z', unit: 'mm', get: () => T[2], set: (v) => { T[2] = v; } },
        { label: 'Rotate', unit: '°', get: () => rot.angle, set: (v) => { rot.angle = v; } },
      ],
      chips: [{ label: 'Axis', options: [['x', 'X'], ['y', 'Y'], ['z', 'Z']], get: () => ['x', 'y', 'z'][rot.axis.indexOf(1)], set: (v) => { rot.axis = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[v]; } }, { options: [['move', 'Move'], ['copy', 'Copy']], get: () => copy, set: (v) => { copy = v; } }],
      resync: () => { C0 = null; },
      isZero: () => !T.some((x) => Math.abs(x) > 1e-9) && !rot.angle && R0 === ID,
      gizmo: () => { if (!ids().length) return null; if (!C0) C0 = ctr(); return { kind: 'move', center: v3.add(C0, T), t: () => T, setT: (nt) => { T = nt; }, getRot: (axis) => (!axis || sameAx(axis, rot.axis) ? rot.angle : 0), setRot: (axis, deg) => { if (!sameAx(axis, rot.axis) && rot.angle) { if (!C0) C0 = ctr(); R0 = mul4(rotAbout(C0, rot.axis, (rot.angle * Math.PI) / 180), R0); } rot = { axis, angle: deg }; }, copy: () => copy === 'copy', toggleCopy: () => { copy = copy === 'copy' ? 'move' : 'copy'; }, label: () => `Δ ${T.map((x) => fmt(x, 1)).join(', ')}${rot.angle ? ` · ${fmt(rot.angle)}°` : ''}` }; },
      compute: () => {
        const I2 = ids(); if (!I2.length) return null; if (!C0) C0 = ctr();
        let m = mul4(rot.angle ? rotAbout(C0, rot.axis, (rot.angle * Math.PI) / 180) : ID, R0);
        m = m.slice(); m[12] += T[0]; m[13] += T[1]; m[14] += T[2];
        const bodies = me.cloneBodies();
        for (const id of I2) { const b = bodies.find((x) => x.id === id); if (!b) continue; const nm = b.mf.transform(m); if (copy === 'copy') bodies.push({ id: me.newId('b'), name: b.name + ' copy', mf: nm, color: b.color }); else b.mf = nm; }
        return { bodies, ghosts: [] };
      },
    };
  };

  // ======================= Mirror =======================
  P.op_mirror = function () {
    const me = this; let plane = 'yz'; let merge = 'copy'; let facePlane = null;
    const ids = () => [...new Set(me.sel.filter((s) => s.kind === 'body' || (s.kind === 'face' && !facePlane)).map((s) => s.bodyId))];
    return {
      title: 'Mirror', pickKinds: ['body', 'face'],
      need: () => (ids().length ? (plane === 'face' && !facePlane ? 'Tap a flat face to mirror about' : '') : 'Tap the bodies to mirror'),
      onPick: (it) => {
        if (plane === 'face' && it.kind === 'face' && it.planar) { facePlane = { o: it.point, n: it.normal }; return; }
        const b = { kind: 'body', bodyId: it.bodyId }; const i = me.sel.findIndex((s) => s.bodyId === it.bodyId); if (i >= 0) me.sel.splice(i, 1); else me.sel.push(b);
      },
      chips: [{ label: 'Plane', options: [['yz', 'YZ'], ['xz', 'XZ'], ['xy', 'XY'], ['face', 'Face']], get: () => plane, set: (v) => { plane = v; } }, { options: [['copy', 'Copy'], ['merge', 'Merge']], get: () => merge, set: (v) => { merge = v; } }],
      compute: () => {
        const I2 = ids(); if (!I2.length) return null;
        let o = [0, 0, 0], n = { yz: [1, 0, 0], xz: [0, 1, 0], xy: [0, 0, 1] }[plane];
        if (plane === 'face') { if (!facePlane) return null; o = facePlane.o; n = facePlane.n; }
        const m = mirrorMat(o, n); const bodies = me.cloneBodies();
        for (const id of I2) { const b = bodies.find((x) => x.id === id); if (!b) continue; const nm = b.mf.transform(m); if (merge === 'merge') b.mf = b.mf.add(nm); else bodies.push({ id: me.newId('b'), name: b.name + ' mirror', mf: nm, color: b.color }); }
        return { bodies, ghosts: [] };
      },
    };
  };

  // ======================= Pattern =======================
  P.op_pattern = function () {
    const me = this; let type = 'lin'; let n = 3; let sp = null; let dir = 'x'; let ang = 360; let merge = 'sep';
    const ids = () => [...new Set(me.sel.filter((s) => s.bodyId).map((s) => s.bodyId))];
    return {
      title: 'Pattern', pickKinds: ['body'],
      need: () => (ids().length ? '' : 'Tap the bodies to repeat'),
      fields: [
        { label: 'Count', unit: '', get: () => n, set: (v) => { n = Math.max(2, Math.min(200, Math.round(v))); } },
        { label: 'Spacing', unit: 'mm', get: () => sp ?? 0, set: (v) => { sp = v; }, show: () => type === 'lin' },
        { label: 'Total angle', unit: '°', get: () => ang, set: (v) => { ang = v; }, show: () => type === 'circ' },
      ],
      chips: [{ options: [['lin', 'Linear'], ['circ', 'Circular']], get: () => type, set: (v) => { type = v; } }, { label: type === 'lin' ? 'Direction' : 'Axis', options: [['x', 'X'], ['y', 'Y'], ['z', 'Z']], get: () => dir, set: (v) => { dir = v; } }, { options: [['sep', 'Separate'], ['merge', 'Merge']], get: () => merge, set: (v) => { merge = v; } }],
      compute: () => {
        const I2 = ids(); if (!I2.length) return null; const bodies = me.cloneBodies();
        const D = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[dir];
        for (const id of I2) {
          const b = bodies.find((x) => x.id === id); if (!b) continue;
          if (sp === null) { const bb = b.mf.boundingBox(); sp = nice((bb.max[0] - bb.min[0]) * 1.5); }
          for (let i = 1; i < n; i++) {
            let nm;
            if (type === 'lin') nm = b.mf.translate(v3.mul(D, sp * i));
            else { const step = Math.abs(ang) >= 360 ? ang / n : ang / (n - 1); nm = b.mf.transform(rotAbout([0, 0, 0], D, (step * i * Math.PI) / 180)); }
            if (merge === 'merge') b.mf = b.mf.add(nm); else bodies.push({ id: me.newId('b'), name: `${b.name} (${i + 1})`, mf: nm, color: b.color });
          }
        }
        return { bodies, ghosts: [] };
      },
    };
  };

  // ======================= בוליאנים =======================
  P.op_union = function () { return this.boolOp('union'); };
  P.op_subtract = function () { return this.boolOp('subtract'); };
  P.op_intersect = function () { return this.boolOp('intersect'); };
  P.boolOp = function (kind) {
    const me = this; let keep = 'no';
    const ids = () => [...new Set(me.sel.filter((s) => s.bodyId).map((s) => s.bodyId))];
    return {
      title: kind[0].toUpperCase() + kind.slice(1), pickKinds: ['body'],
      need: () => (ids().length < 2 ? (kind === 'subtract' ? 'Tap the target body first, then the bodies to subtract' : 'Tap two or more bodies') : ''),
      chips: kind === 'subtract' ? [{ label: 'Keep tools', options: [['no', 'No'], ['yes', 'Yes']], get: () => keep, set: (v) => { keep = v; } }] : [],
      compute: () => {
        const I2 = ids(); if (I2.length < 2) return null; const bodies = me.cloneBodies();
        const [t, ...rest] = I2.map((id) => bodies.find((b) => b.id === id));
        for (const b of rest) { t.mf = kind === 'union' ? t.mf.add(b.mf) : kind === 'subtract' ? t.mf.subtract(b.mf) : t.mf.intersect(b.mf); }
        if (t.mf.isEmpty()) throw new Error('The result is empty');
        const drop = new Set(kind === 'subtract' && keep === 'yes' ? [] : rest.map((b) => b.id));
        return { bodies: bodies.filter((b) => !drop.has(b.id)), ghosts: kind === 'subtract' && keep === 'yes' ? [] : rest.map((b) => ({ mf: b.mf, kind: kind === 'subtract' ? 'cut' : 'ghost' })) };
      },
    };
  };

  // ======================= מדידה =======================
  P.measureTap = function (ev) {
    const it = this.pickAt(ev.sx, ev.sy, ['curve', 'edge', 'face', 'scan']);
    const m = this.measure || (this.measure = { picks: [] });
    if (!it) { this.cancelAll(); return; }
    if (m.picks.length >= 2) m.picks = [];
    m.picks.push(it); this.sel = [...m.picks];
    m.text = this.measureText(m.picks);
    this.refreshSketches(); this.refreshUI();
  };
  P.measureText = function (P2) {
    const pt = (it) => it.point || (it.edge && it.edge.kind === 'line' ? v3.mul(v3.add(it.edge.a, it.edge.b), 0.5) : it.edge ? it.edge.c : null);
    if (P2.length === 1) { const e = P2[0].edge; return e && e.kind === 'arc' ? (e.sweep > 6.28 ? `Ø ${fmt(2 * e.r, 3)} mm` : `R ${fmt(e.r, 3)} mm`) + ' · next tap: distance from center' : ''; }
    const [a, b] = P2;
    if (a.kind === 'face' && b.kind === 'face' && a.planar && b.planar && Math.abs(v3.dot(a.normal, b.normal)) > 0.9999) return `Distance ${fmt(Math.abs(v3.dot(v3.sub(b.point, a.point), a.normal)), 3)} mm`;
    if (a.kind === 'edge' && b.kind === 'edge' && a.edge.kind === 'line' && b.edge.kind === 'line') {
      const da = v3.norm(v3.sub(a.edge.b, a.edge.a)), db = v3.norm(v3.sub(b.edge.b, b.edge.a));
      if (Math.abs(v3.dot(da, db)) > 0.9999) { const w = v3.sub(b.edge.a, a.edge.a); return `Distance ${fmt(v3.len(v3.sub(w, v3.mul(da, v3.dot(w, da)))), 3)} mm`; }
      return `Angle ${fmt((Math.acos(Math.min(1, Math.abs(v3.dot(da, db)))) * 180) / Math.PI, 2)}°`;
    }
    if (a.kind === 'edge' && b.kind === 'edge' && a.edge.kind === 'arc' && b.edge.kind === 'arc') return `Center distance ${fmt(v3.len(v3.sub(a.edge.c, b.edge.c)), 3)} mm`;
    const pa = pt(a), pb = pt(b); if (pa && pb) return `Distance ${fmt(v3.len(v3.sub(pa, pb)), 3)} mm`;
    return '';
  };
}

// גרעין ל-Shell: חלקים עם חתך קבוע לאורך ציר (קופסאות, פרופילים משוכים, גלילים)
function shellCore(mf, th, openNormals) {
  const mesh = meshOf(mf); const nt = mesh.tris.length / 3; const normals = [];
  for (let t = 0; t < nt; t++) { const P = (k) => { const i = mesh.tris[t * 3 + k]; return [mesh.verts[i * 3], mesh.verts[i * 3 + 1], mesh.verts[i * 3 + 2]]; }; const a = P(0), b = P(1), c = P(2); normals.push(v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)))); }
  const cands = []; if (openNormals.length) cands.push(v3.norm(openNormals[0])); cands.push([0, 0, 1], [0, 1, 0], [1, 0, 0]);
  for (const n of normals) if (!cands.some((c) => Math.abs(v3.dot(c, n)) > 0.9999)) cands.push(n);
  const vol = mf.volume();
  for (const ax of cands) {
    if (!normals.every((n) => { const d = Math.abs(v3.dot(n, ax)); return d > 0.9999 || d < 1e-3; })) continue;
    const X = v3.norm(Math.abs(ax[0]) < 0.9 ? v3.cross([1, 0, 0], ax) : v3.cross([0, 1, 0], ax)); const Y = v3.cross(ax, X);
    const toL = [X[0], Y[0], ax[0], 0, X[1], Y[1], ax[1], 0, X[2], Y[2], ax[2], 0, 0, 0, 0, 1]; const toW = [...X, 0, ...Y, 0, ...ax, 0, 0, 0, 0, 1];
    const loc = mf.transform(toL); const bb = loc.boundingBox(); const z0 = bb.min[2], z1 = bb.max[2];
    const sec = loc.slice((z0 + z1) / 2); const area = sec.area();
    if (Math.abs(area * (z1 - z0) - vol) > 0.01 * vol) continue;
    const inner = sec.offset(-th, 'Miter'); if (inner.isEmpty()) throw new Error('Thickness is too large');
    let a = z0 + th, c = z1 - th;
    for (const o of openNormals) { const s = v3.dot(v3.norm(o), ax); if (s > 0.5) c = z1 + 1; else if (s < -0.5) a = z0 - 1; }
    if (c <= a) throw new Error('Thickness is too large');
    return inner.extrude(c - a).translate([0, 0, a]).transform(toW);
  }
  throw new Error('Shell works on parts with a constant cross-section (boxes, extrusions, cylinders)');
}
