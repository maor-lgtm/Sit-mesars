// מצב סקיצה: כלי ציור, היצמדות והסקת יחסים, מידה חכמה, יחסים, גזירה ורדיוס בסקיצה
import * as THREE from 'three';
import { Sketch, isDim, DEG } from './sketch.js';
import { toWorld, toLocal, v3, edgeFromSegments } from './model.js';
import { COLORS } from './view.js';
import { t, getLang } from './i18n.js';
import { ICONS } from './icons.js';
import { h, evalNum } from './util.js';
import { dimAnchor, dimText, dimGeometry, arrowSegs } from './dimgeom.js';

const TAU = Math.PI * 2;
const fmt = (x, d = 2) => { const v = Math.abs(x) < 1e-9 ? 0 : x; return (+v.toFixed(d)).toString(); };
const REL_GLYPH = { horizontal: '—', vertical: '|', horizontalPts: '—', verticalPts: '|', parallel: '∥', perpendicular: '⊥', equal: '=', collinear: '⋯', tangentLC: '◠', tangentCC: '◠', midpoint: '½', concentric: '◎', fix: '⚓', symmetric: '⇹', onLine: '◇', onCircle: '◇', coincident: '◉' };

export class Sketcher {
  constructor(app, feat, frame, isNew, insertIndex) {
    this.app = app; this.view = app.view;
    this.feat = feat; this.frame = frame; this.isNew = isNew; this.insertIndex = insertIndex;
    this.sk = new Sketch(feat.data);
    this.tool = null; this.ts = {};
    this.sel = new Set();
    this.hov = null;
    this.undoStack = []; this.redoStack = [];
    this.dirty = false;
    this.preview = null;
    this.toolOpts = { sides: 6, fr: 5, cons: false, lpN: 3, lpS: 20, lpA: 0, lp2: false, lpN2: 2, lpS2: 20, lpA2: 90, cpN: 6, cpAng: 360, cpEq: true, cpCenter: 'O' };
    this.sk.solve(); this.sk.analyze();
  }

  // ---------- עזר ----------
  get tolPx() { return this._lastType === 'touch' ? 26 : 16; }
  get tol() { return this.tolPx * this.view.wpp; }
  local(ev) { this._lastType = ev.type; return this.view.toPlane(this.frame, ev.sx, ev.sy); }
  W(x, y) { return toWorld(this.frame, x, y); }
  push() {
    this.undoStack.push(JSON.stringify(this.sk.data));
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = []; this.dirty = true;
    this.app.updateUndoBtns();
  }
  restore(s) { this.feat.data = JSON.parse(s); this.sk = new Sketch(this.feat.data); this.sel.clear(); this.sk.analyze(); this.draw(); this.app.updateStatus(); this.app.updateUndoBtns(); }
  undo() { const s = this.undoStack.pop(); if (!s) return; this.redoStack.push(JSON.stringify(this.sk.data)); this.cancelState(); this.restore(s); }
  redo() { const s = this.redoStack.pop(); if (!s) return; this.undoStack.push(JSON.stringify(this.sk.data)); this.restore(s); }
  commit() {
    this.sk.solve();
    this.sk.analyze();
    this.dirty = true;
    this.draw();
    this.app.updateStatus();
    if (this.app.pm && this.app.pm.sketchProps) this.app.renderPM();
  }

  setTool(name) {
    this.cancelTool();
    this.tool = name;
    this.ts = {};
    if (!['lskpattern', 'cskpattern'].includes(name)) this.sel.clear();
    if (name === 'cskpattern' && !this.toolOpts.cpCenter) this.toolOpts.cpCenter = 'O';
    if (name) this.showToolPM(); else this.showProps();
    this.app.renderCmd();
    this.hint();
    this.draw();
  }
  cancelTool() { this.ts = {}; this.preview = null; this.closeModify(); }
  cancelState() { this.ts = {}; this.preview = null; }
  hint() {
    const he = getLang() === 'he';
    const H = {
      line: he ? 'הקש נקודת התחלה ואז נקודות נוספות (שרשרת). הקשה על נקודה קיימת או Esc מסיימת' : 'Tap start point, then next points. Tap an existing point or Esc to end',
      centerline: he ? 'צייר קו מרכז (משמש כציר לסיבוב)' : 'Draw a centerline (axis for revolve)',
      rect: he ? 'הקש פינה ראשונה ואז פינה נגדית' : 'Tap first corner, then opposite corner',
      crect: he ? 'הקש מרכז ואז פינה' : 'Tap center, then a corner',
      circle: he ? 'הקש מרכז ואז נקודה על ההיקף' : 'Tap center, then a point on the circle',
      carc: he ? 'הקש מרכז, נקודת התחלה ונקודת סיום' : 'Tap center, start and end',
      arc3: he ? 'הקש התחלה, סוף ונקודה על הקשת' : 'Tap start, end, then a point on the arc',
      tarc: he ? 'הקש על נקודת קצה של קו/קשת ואז על נקודת הסיום' : 'Tap an endpoint, then the end point',
      slot: he ? 'הקש מרכז ראשון, מרכז שני ואז רוחב' : 'Tap first center, second center, then width',
      polygon: he ? 'הקש מרכז ואז קודקוד' : 'Tap center, then a vertex',
      point: he ? 'הקש למיקום נקודה' : 'Tap to place a point',
      smartDim: t('placeDim'),
      skfillet: he ? 'הקש על פינה (נקודה בין שני קווים)' : 'Tap a corner between two lines',
      trim: he ? 'הקש על קטע של ישות כדי לגזור אותו' : 'Tap the segment to trim',
      lskpattern: he ? 'בחר ישויות, קבע מספר עותקים, מרווח וזווית, ואשר ✓' : 'Select entities, set instances, spacing and angle, then ✓',
      cskpattern: he ? 'בחר ישויות ומרכז (ברירת מחדל: הראשית), קבע מספר עותקים, ואשר ✓' : 'Select entities and a center (default: origin), set instances, then ✓',
    };
    this.app.setMsg(this.tool ? H[this.tool] || '' : '');
  }

  // ---------- היצמדות והסקה ----------
  snap(ev, opts = {}) {
    const p = this.local(ev); if (!p) return null;
    let [x, y] = p;
    const tol = this.tol;
    const ex = opts.exclude || new Set();
    const pid = this.sk.pickPoint(x, y, tol, ex);
    if (pid) { const q = this.sk.pt(pid); return { x: q.x, y: q.y, pid, kind: 'pt' }; }
    // פינות של הגוף
    if (!opts.noBody) { const bv = this.bodyVertexAt(ev); if (bv) return { x: bv[0], y: bv[1], kind: 'pt', bodyV: true }; }
    // נקודות אמצע
    for (const e of this.sk.entities) {
      if (e.t !== 'line' || (opts.exEnt && opts.exEnt.has(e.id))) continue;
      const a = this.sk.pt(e.a), b = this.sk.pt(e.b); const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (Math.hypot(mx - x, my - y) < tol * 0.8) return { x: mx, y: my, kind: 'mid', ent: e.id };
    }
    const eid = this.sk.pickEntity(x, y, tol * 0.85, opts.exEnt);
    if (eid) { const [px, py] = this.sk.projectOn(this.sk.ent(eid), x, y); return { x: px, y: py, kind: 'on', ent: eid }; }
    // צלעות של הגוף
    if (!opts.noBody) { const be = this.bodyEdgeAt(ev, x, y); if (be) return { x: be[0], y: be[1], kind: 'on', bodyE: true }; }
    const out = { x, y, kind: 'free' };
    // אופקי/אנכי מנקודת ייחוס
    if (opts.from) {
      const dx = x - opts.from.x, dy = y - opts.from.y; const L = Math.hypot(dx, dy);
      if (L > tol) {
        const ang = Math.abs(Math.atan2(dy, dx));
        const near = (a) => Math.abs(ang - a) < 4 * DEG;
        if (near(0) || near(Math.PI)) { out.y = opts.from.y; out.hv = 'h'; }
        else if (near(Math.PI / 2)) { out.x = opts.from.x; out.hv = 'v'; }
      }
    }
    // יישור לנקודות קיימות (קווי הסקה)
    out.guides = [];
    for (const q of this.sk.points) {
      if (ex.has(q.id) || (opts.from && opts.from.pid === q.id)) continue;
      if (!out.hv && Math.abs(q.x - out.x) < tol * 0.5) { out.x = q.x; out.guides.push([q.x, q.y]); }
      else if (!out.hv && Math.abs(q.y - out.y) < tol * 0.5) { out.y = q.y; out.guides.push([q.x, q.y]); }
    }
    return out;
  }
  // פינות הגוף (קודקודים שאינם באמצע קו ישר/קשת), מוקרנות למישור הסקיצה
  bodyCorners() {
    const segs = this.view.edgeSegs; if (!segs) return [];
    if (this._bcSegs === segs) return this._bc;
    const map = new Map(); const key = (p) => p.map((v) => Math.round(v * 1e4)).join(',');
    for (let i = 0; i < segs.length / 6; i++) {
      const a = [segs[i * 6], segs[i * 6 + 1], segs[i * 6 + 2]], b = [segs[i * 6 + 3], segs[i * 6 + 4], segs[i * 6 + 5]];
      const d = v3.norm(v3.sub(b, a));
      for (const [p, dd] of [[a, d], [b, v3.mul(d, -1)]]) { const k = key(p); let e = map.get(k); if (!e) { e = { p, dirs: [] }; map.set(k, e); } e.dirs.push(dd); }
    }
    const out = [];
    for (const [, e] of map) if (e.dirs.length !== 2 || v3.dot(e.dirs[0], e.dirs[1]) > -0.94) out.push(e.p);
    this._bcSegs = segs; this._bc = out;
    return out;
  }
  bodyVertexAt(ev) {
    let best = null, bd = this.tolPx;
    for (const p of this.bodyCorners()) {
      const s = this.view.project(p); const d = Math.hypot(s[0] - ev.sx, s[1] - ev.sy);
      if (d < bd) { bd = d; best = p; }
    }
    if (!best) return null;
    const l = toLocal(this.frame, best); return [l[0], l[1]];
  }
  bodyEdgeAt(ev, x, y) {
    const v = this.view; if (!v.edgeSegs) return null;
    const i = v.pickEdge(ev.sx, ev.sy, this.tolPx * 0.8); if (i === null) return null;
    const s = v.edgeSegs;
    const A = toLocal(this.frame, [s[i * 6], s[i * 6 + 1], s[i * 6 + 2]]), B = toLocal(this.frame, [s[i * 6 + 3], s[i * 6 + 4], s[i * 6 + 5]]);
    const dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy;
    if (L2 < 1e-12) return [A[0], A[1]];
    const t = Math.max(0, Math.min(1, ((x - A[0]) * dx + (y - A[1]) * dy) / L2));
    return [A[0] + t * dx, A[1] + t * dy];
  }
  resolve(s, noConstraint) {
    if (s.pid) return s.pid;
    if (s.bodyV) return this.refPoint([s.x, s.y], true).id;
    const pid = this.sk.addPoint(s.x, s.y);
    if (!noConstraint && s.ent) {
      const e = this.sk.ent(s.ent);
      if (s.kind === 'mid' && e.t === 'line') this.sk.addCons({ t: 'midpoint', p: pid, l: e.id });
      else if (e.t === 'line') this.sk.addCons({ t: 'onLine', p: pid, l: e.id });
      else if (e.t === 'circle' || e.t === 'arc') this.sk.addCons({ t: 'onCircle', p: pid, e: e.id });
    }
    return pid;
  }

  // ---------- אירועים ----------
  onHover(ev) {
    if (!ev) { this.hov = null; this.preview = null; this.draw(); return; }
    const p = this.local(ev); if (!p) return;
    $sbXY(p);
    if (this.tool) { this.updatePreview(ev); return; }
    const pid = this.sk.pickPoint(p[0], p[1], this.tol);
    const eid = pid ? null : this.sk.pickEntity(p[0], p[1], this.tol);
    const hov = pid ? 'p:' + pid : eid ? 'e:' + eid : null;
    if (hov !== this.hov) { this.hov = hov; this.draw(); }
  }
  onTap(ev) {
    this.closeModify();
    if (!this.tool) return this.selectTap(ev);
    const fn = this['tap_' + this.tool];
    if (fn) fn.call(this, ev);
    this.updatePreview(ev);
  }
  onContext(ev) {
    const r = this.view.canvas.getBoundingClientRect();
    const items = [];
    if (this.tool) items.push({ label: t('endChain'), fn: () => { this.cancelState(); this.draw(); } }, { label: t('select'), fn: () => this.setTool(null) });
    items.push({ label: t('exitSketch'), icon: 'exitSketch', fn: () => this.app.exitSketch(true) }, { label: t('normalTo'), icon: 'normalTo', fn: () => this.view.normalTo(this.frame) }, { label: t('zoomFit'), icon: 'zoomFit', fn: () => this.app.zoomFit() });
    if (this.sel.size) items.unshift({ label: t('delete'), icon: 'cancel', fn: () => this.deleteSel() }, { label: t('construction'), icon: 'construction', fn: () => this.toggleConstruction() }, { sep: 1 });
    this.app.popupAt(r.left + ev.sx, r.top + ev.sy, items);
  }
  onKey(e) {
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (this.modifyEl) { this.closeModify(); return true; }
      if (this.tool && Object.keys(this.ts).length) { this.cancelState(); this.draw(); return true; }
      if (this.tool) { this.setTool(null); return true; }
      if (this.sel.size) { this.sel.clear(); this.draw(); this.showProps(); return true; }
      return true;
    }
    if (k === 'delete' || k === 'backspace') { this.deleteSel(); return true; }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const map = { l: 'line', c: 'circle', r: 'rect', d: 'smartDim', a: 'tarc', t: 'trim', p: 'point' };
    if (map[k]) { this.setTool(this.tool === map[k] ? null : map[k]); return true; }
    return false;
  }
  onDragStart(ev) {
    this.closeModify();
    const p = this.local(ev); if (!p) return false;
    if (this.tool) {
      if (['line', 'centerline', 'rect', 'crect', 'circle', 'polygon', 'slot', 'carc', 'arc3'].includes(this.tool)) {
        this.dragTool = true;
        this.onTap(ev);
        return true;
      }
      return false;
    }
    const pid = this.sk.pickPoint(p[0], p[1], this.tol);
    if (pid && pid !== 'O') {
      this.push();
      this.drag = { kind: 'pts', pids: [pid], start: p, orig: [[this.sk.pt(pid).x, this.sk.pt(pid).y]] };
      return true;
    }
    const eid = this.sk.pickEntity(p[0], p[1], this.tol);
    if (eid) {
      const e = this.sk.ent(eid);
      this.push();
      if (e.t === 'circle') { this.drag = { kind: 'radius', e }; return true; }
      const pids = [...new Set(this.sk.entPoints(e))].filter((q) => !this.sk.pt(q).fixed);
      this.drag = { kind: 'pts', pids, start: p, orig: pids.map((q) => [this.sk.pt(q).x, this.sk.pt(q).y]) };
      return true;
    }
    // בחירת חלון
    this.drag = { kind: 'box', start: p, cur: p };
    return true;
  }
  onDrag(ev) {
    if (this.dragTool) { this.updatePreview(ev); return; }
    const d = this.drag; if (!d) return;
    const p = this.local(ev); if (!p) return;
    if (d.kind === 'pts') {
      const dx = p[0] - d.start[0], dy = p[1] - d.start[1];
      this.sk.solve(d.pids.map((pid, i) => ({ pid, x: d.orig[i][0] + dx, y: d.orig[i][1] + dy })));
      this.draw();
    } else if (d.kind === 'radius') {
      const c = this.sk.pt(d.e.c); d.e.r = Math.max(1e-3, Math.hypot(p[0] - c.x, p[1] - c.y)); this.sk.solve(); this.draw();
    } else if (d.kind === 'box') { d.cur = p; this.draw(); }
  }
  onDragEnd(ev, cancel) {
    if (this.dragTool) {
      this.dragTool = false;
      if (!cancel) { this.onTap(ev); if (this.tool === 'line' || this.tool === 'centerline') { this.cancelState(); } }
      this.draw();
      return;
    }
    const d = this.drag; this.drag = null;
    if (!d) return;
    if (d.kind === 'box') {
      const x0 = Math.min(d.start[0], d.cur[0]), x1 = Math.max(d.start[0], d.cur[0]), y0 = Math.min(d.start[1], d.cur[1]), y1 = Math.max(d.start[1], d.cur[1]);
      const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
      for (const e of this.sk.entities) if (this.sk.polyline(e, 24).every(([x, y]) => inside(x, y))) this.sel.add('e:' + e.id);
      this.draw(); this.showProps();
      return;
    }
    this.commit();
  }

  // ---------- בחירה ----------
  selectTap(ev) {
    const p = this.local(ev); if (!p) return;
    const pid = this.sk.pickPoint(p[0], p[1], this.tol);
    const eid = pid ? null : this.sk.pickEntity(p[0], p[1], this.tol);
    const key = pid ? 'p:' + pid : eid ? 'e:' + eid : null;
    if (!key) { if (this.sel.size) { this.sel.clear(); this.draw(); this.showProps(); } return; }
    if (this.sel.has(key)) this.sel.delete(key); else this.sel.add(key);
    this.draw(); this.showProps();
  }
  selEnts() { return [...this.sel].filter((k) => k.startsWith('e:')).map((k) => this.sk.ent(k.slice(2))).filter(Boolean); }
  selPts() { return [...this.sel].filter((k) => k.startsWith('p:')).map((k) => k.slice(2)).filter((id) => this.sk.pt(id)); }
  selCons() { return [...this.sel].filter((k) => k.startsWith('c:')).map((k) => k.slice(2)); }
  deleteSel() {
    if (!this.sel.size) return;
    this.push();
    this.sk.deleteItems(this.selEnts().map((e) => e.id), this.selCons(), this.selPts());
    this.sel.clear();
    this.commit(); this.showProps();
  }
  toggleConstruction() {
    const es = this.selEnts();
    if (!es.length) { this.toolOpts.cons = !this.toolOpts.cons; this.app.toast(t('construction') + (this.toolOpts.cons ? ' ✓' : ' ✕')); return; }
    this.push();
    const on = !es.every((e) => e.cons);
    for (const e of es) { if (e.t !== 'point') e.cons = on || undefined; }
    this.commit(); this.showProps();
  }

  // ---------- כלים ----------
  isCons() { return this.tool === 'centerline' || this.toolOpts.cons; }
  tap_line(ev) {
    const ts = this.ts;
    const s = this.snap(ev, ts.start ? { from: { x: this.sk.pt(ts.start).x, y: this.sk.pt(ts.start).y, pid: ts.start } } : {});
    if (!s) return;
    if (!ts.start) { this.push(); ts.start = this.resolve(s); this.draw(); return; }
    if (s.pid === ts.start) { this.cancelState(); this.draw(); return; }
    const a = this.sk.pt(ts.start);
    if (Math.hypot(s.x - a.x, s.y - a.y) < 1e-6) return;
    const pid = this.resolve(s);
    const l = this.sk.addLine(ts.start, pid, this.isCons());
    if (s.hv === 'h') this.sk.addCons({ t: 'horizontal', l }); else if (s.hv === 'v') this.sk.addCons({ t: 'vertical', l });
    else if (!s.pid) { const b = this.sk.pt(pid); if (Math.abs(b.y - a.y) < 1e-9) this.sk.addCons({ t: 'horizontal', l }); else if (Math.abs(b.x - a.x) < 1e-9) this.sk.addCons({ t: 'vertical', l }); }
    this.commit();
    if (s.pid) { this.cancelState(); } else { this.push(); ts.start = pid; }
    this.draw();
  }
  tap_centerline(ev) { this.tap_line(ev); }
  tap_point(ev) { const s = this.snap(ev); if (!s || s.pid) return; this.push(); this.sk.addPointEnt(this.resolve(s)); this.commit(); }
  rectPoints(c1, c3) { return [c1, { x: c3.x, y: c1.y }, c3, { x: c1.x, y: c3.y }]; }
  tap_rect(ev) {
    const ts = this.ts; const s = this.snap(ev); if (!s) return;
    if (!ts.p1) { ts.p1 = s; return; }
    if (Math.abs(s.x - ts.p1.x) < 1e-6 || Math.abs(s.y - ts.p1.y) < 1e-6) return;
    this.push();
    const p1 = this.resolve(ts.p1), p3 = this.resolve(s);
    const p2 = this.sk.addPoint(s.x, ts.p1.y), p4 = this.sk.addPoint(ts.p1.x, s.y);
    this.makeRect([p1, p2, p3, p4]);
    this.ts = {}; this.commit();
  }
  makeRect(P, cons) {
    const L = [];
    for (let i = 0; i < 4; i++) L.push(this.sk.addLine(P[i], P[(i + 1) % 4], cons || this.isCons()));
    this.sk.addCons({ t: 'horizontal', l: L[0] }); this.sk.addCons({ t: 'vertical', l: L[1] });
    this.sk.addCons({ t: 'horizontal', l: L[2] }); this.sk.addCons({ t: 'vertical', l: L[3] });
    return L;
  }
  tap_crect(ev) {
    const ts = this.ts; const s = this.snap(ev); if (!s) return;
    if (!ts.c) { ts.c = s; return; }
    const dx = s.x - ts.c.x, dy = s.y - ts.c.y; if (Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6) return;
    this.push();
    const c = this.resolve(ts.c);
    const p3 = this.resolve(s);
    const p1 = this.sk.addPoint(ts.c.x - dx, ts.c.y - dy), p2 = this.sk.addPoint(ts.c.x + dx, ts.c.y - dy), p4 = this.sk.addPoint(ts.c.x - dx, ts.c.y + dy);
    this.makeRect([p1, p2, p3, p4]);
    const d1 = this.sk.addLine(p1, p3, true); this.sk.addLine(p2, p4, true);
    this.sk.addCons({ t: 'midpoint', p: c, l: d1 });
    this.ts = {}; this.commit();
  }
  tap_circle(ev) {
    const ts = this.ts; const s = this.snap(ev); if (!s) return;
    if (!ts.c) { ts.c = s; return; }
    const r = Math.hypot(s.x - ts.c.x, s.y - ts.c.y); if (r < 1e-6) return;
    this.push();
    const c = this.resolve(ts.c);
    const e = this.sk.addCircle(c, r, this.isCons());
    if (s.pid) this.sk.addCons({ t: 'onCircle', p: s.pid, e });
    this.ts = {}; this.commit();
  }
  tap_carc(ev) {
    const ts = this.ts; const s = this.snap(ev); if (!s) return;
    if (!ts.c) { ts.c = s; return; }
    if (!ts.a) { if (Math.hypot(s.x - ts.c.x, s.y - ts.c.y) < 1e-6) return; ts.a = s; ts.sweep = 0; ts.lastAng = Math.atan2(s.y - ts.c.y, s.x - ts.c.x); return; }
    this.trackSweep(s);
    if (Math.abs(ts.sweep) < 1e-3) return;
    this.push();
    const c = this.resolve(ts.c); const a = this.resolve(ts.a);
    const r = Math.hypot(ts.a.x - ts.c.x, ts.a.y - ts.c.y);
    const ang = Math.atan2(s.y - ts.c.y, s.x - ts.c.x);
    const b = s.pid || this.resolve({ x: ts.c.x + r * Math.cos(ang), y: ts.c.y + r * Math.sin(ang), kind: s.kind, ent: s.ent });
    if (ts.sweep > 0) this.sk.addArc(c, a, b, this.isCons()); else this.sk.addArc(c, b, a, this.isCons());
    this.ts = {}; this.commit();
  }
  trackSweep(s) {
    const ts = this.ts;
    const ang = Math.atan2(s.y - ts.c.y, s.x - ts.c.x);
    let d = ang - ts.lastAng; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    ts.sweep += d; ts.lastAng = ang;
    ts.sweep = Math.max(-TAU + 1e-3, Math.min(TAU - 1e-3, ts.sweep));
  }
  tap_arc3(ev) {
    const ts = this.ts; const s = this.snap(ev); if (!s) return;
    if (!ts.a) { ts.a = s; return; }
    if (!ts.b) { if (Math.hypot(s.x - ts.a.x, s.y - ts.a.y) < 1e-6) return; ts.b = s; return; }
    const cc = circ3(ts.a, ts.b, s); if (!cc) return;
    this.push();
    const a = this.resolve(ts.a), b = this.resolve(ts.b);
    const c = this.sk.addPoint(cc.x, cc.y);
    const ccw = cross2(ts.a, s, ts.b) > 0;
    if (ccw) this.sk.addArc(c, a, b, this.isCons()); else this.sk.addArc(c, b, a, this.isCons());
    this.ts = {}; this.commit();
  }
  tangentAt(pid) {
    const users = this.sk.pointUsers(pid).filter((e) => e.t === 'line' || e.t === 'arc');
    if (users.length !== 1) return null;
    const e = users[0]; const p = this.sk.pt(pid);
    if (e.t === 'line') { const o = this.sk.pt(e.a === pid ? e.b : e.a); const d = [p.x - o.x, p.y - o.y]; const L = Math.hypot(...d); return { e, d: [d[0] / L, d[1] / L] }; }
    const c = this.sk.pt(e.c); const r = [p.x - c.x, p.y - c.y]; const L = Math.hypot(...r);
    // משיק בכיוון יציאה מהקשת
    const ccwT = [-r[1] / L, r[0] / L];
    return { e, d: e.b === pid ? ccwT : [-ccwT[0], -ccwT[1]] };
  }
  tap_tarc(ev) {
    const ts = this.ts;
    if (!ts.start) {
      const p = this.local(ev); if (!p) return;
      const pid = this.sk.pickPoint(p[0], p[1], this.tol);
      if (!pid) return;
      const tg = this.tangentAt(pid); if (!tg) { this.app.toast(getLang() === 'he' ? 'בחר נקודת קצה פתוחה של קו או קשת' : 'Pick an open endpoint of a line or arc'); return; }
      ts.start = pid; ts.tg = tg; return;
    }
    const s = this.snap(ev, { exclude: new Set([ts.start]) }); if (!s) return;
    const g = this.tarcGeom(s); if (!g) return;
    this.push();
    const end = this.resolve(s);
    const c = this.sk.addPoint(g.c[0], g.c[1]);
    const arc = g.ccw ? this.sk.addArc(c, ts.start, end, this.isCons()) : this.sk.addArc(c, end, ts.start, this.isCons());
    const e = ts.tg.e;
    if (e.t === 'line') this.sk.addCons({ t: 'tangentLC', l: e.id, e: arc });
    else { const c1 = this.sk.pt(e.c); const d = Math.hypot(c1.x - g.c[0], c1.y - g.c[1]); const r1 = this.sk.radius(e); this.sk.addCons({ t: 'tangentCC', e1: e.id, e2: arc, internal: Math.abs(d - Math.abs(r1 - g.r)) < Math.abs(d - (r1 + g.r)) }); }
    this.commit();
    // ממשיכים בשרשרת
    const tg = this.tangentAt(end); this.ts = tg ? { start: end, tg } : {};
  }
  tarcGeom(s) {
    const ts = this.ts; const E = this.sk.pt(ts.start); const d = ts.tg.d;
    const q = [s.x - E.x, s.y - E.y]; const n = [-d[1], d[0]];
    const qn = q[0] * n[0] + q[1] * n[1]; if (Math.abs(qn) < 1e-9) return null;
    const rho = (q[0] * q[0] + q[1] * q[1]) / (2 * qn);
    return { c: [E.x + n[0] * rho, E.y + n[1] * rho], r: Math.abs(rho), ccw: rho > 0 };
  }
  tap_slot(ev) {
    const ts = this.ts; const s = this.snap(ev, ts.p1 ? { from: ts.p1 } : {}); if (!s) return;
    if (!ts.p1) { ts.p1 = s; return; }
    if (!ts.p2) { if (Math.hypot(s.x - ts.p1.x, s.y - ts.p1.y) < 1e-6) return; ts.p2 = s; return; }
    const g = this.slotGeom(s); if (!g) return;
    this.push();
    const P1 = this.resolve(ts.p1), P2 = this.resolve(ts.p2);
    const cl = this.sk.addLine(P1, P2, true);
    if (ts.p2.hv === 'h') this.sk.addCons({ t: 'horizontal', l: cl }); else if (ts.p2.hv === 'v') this.sk.addCons({ t: 'vertical', l: cl });
    const [a1, b1, a2, b2] = g.pts.map((p) => this.sk.addPoint(p[0], p[1]));
    // a1=P1+n h, b1=P2+n h, a2=P2-n h, b2=P1-n h
    const l1 = this.sk.addLine(a1, b1), l2 = this.sk.addLine(a2, b2);
    const arc1 = this.sk.addArc(P1, a1, b2), arc2 = this.sk.addArc(P2, a2, b1);
    for (const [l, e] of [[l1, arc1], [l1, arc2], [l2, arc1], [l2, arc2]]) this.sk.addCons({ t: 'tangentLC', l, e });
    this.sk.addCons({ t: 'equal', e1: arc1, e2: arc2, kind: 'rad' });
    this.ts = {}; this.commit();
  }
  slotGeom(s) {
    const { p1, p2 } = this.ts;
    const d = [p2.x - p1.x, p2.y - p1.y]; const L = Math.hypot(...d); if (L < 1e-9) return null;
    const u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
    const hgt = Math.abs((s.x - p1.x) * n[0] + (s.y - p1.y) * n[1]); if (hgt < 1e-6) return null;
    return { h: hgt, pts: [[p1.x + n[0] * hgt, p1.y + n[1] * hgt], [p2.x + n[0] * hgt, p2.y + n[1] * hgt], [p2.x - n[0] * hgt, p2.y - n[1] * hgt], [p1.x - n[0] * hgt, p1.y - n[1] * hgt]] };
  }
  tap_polygon(ev) {
    const ts = this.ts; const s = this.snap(ev); if (!s) return;
    if (!ts.c) { ts.c = s; return; }
    const r = Math.hypot(s.x - ts.c.x, s.y - ts.c.y); if (r < 1e-6) return;
    this.push();
    const n = Math.max(3, Math.min(40, this.toolOpts.sides | 0));
    const c = this.resolve(ts.c);
    const circ = this.sk.addCircle(c, r, true);
    const a0 = Math.atan2(s.y - ts.c.y, s.x - ts.c.x);
    const P = [];
    for (let i = 0; i < n; i++) { const a = a0 + (i * TAU) / n; P.push(i === 0 && s.pid ? s.pid : this.sk.addPoint(ts.c.x + r * Math.cos(a), ts.c.y + r * Math.sin(a))); }
    const L = [];
    for (let i = 0; i < n; i++) { L.push(this.sk.addLine(P[i], P[(i + 1) % n], this.isCons())); this.sk.addCons({ t: 'onCircle', p: P[i], e: circ }); }
    for (let i = 1; i < n; i++) this.sk.addCons({ t: 'equal', e1: L[0], e2: L[i], kind: 'len' });
    this.ts = {}; this.commit();
  }
  tap_skfillet(ev) {
    const p = this.local(ev); if (!p) return;
    let pid = this.sk.pickPoint(p[0], p[1], this.tol * 1.5);
    if (!pid) return;
    const users = this.sk.pointUsers(pid).filter((e) => e.t === 'line');
    if (users.length !== 2) { this.app.toast(getLang() === 'he' ? 'בחר פינה בין שני קווים' : 'Select a corner between two lines'); return; }
    const r = Math.max(1e-3, this.toolOpts.fr);
    const P = this.sk.pt(pid);
    const [L1, L2] = users;
    const other = (l) => this.sk.pt(l.a === pid ? l.b : l.a);
    const A1 = other(L1), A2 = other(L2);
    const d1 = norm2([A1.x - P.x, A1.y - P.y]), d2 = norm2([A2.x - P.x, A2.y - P.y]);
    const cosA = d1[0] * d2[0] + d1[1] * d2[1]; const alpha = Math.acos(Math.max(-1, Math.min(1, cosA)));
    if (alpha < 0.01 || alpha > Math.PI - 0.01) return;
    const tdist = r / Math.tan(alpha / 2);
    if (tdist > Math.hypot(A1.x - P.x, A1.y - P.y) || tdist > Math.hypot(A2.x - P.x, A2.y - P.y)) { this.app.toast(getLang() === 'he' ? 'הרדיוס גדול מדי' : 'Radius too large'); return; }
    this.push();
    const T1 = this.sk.addPoint(P.x + d1[0] * tdist, P.y + d1[1] * tdist), T2 = this.sk.addPoint(P.x + d2[0] * tdist, P.y + d2[1] * tdist);
    const bis = norm2([d1[0] + d2[0], d1[1] + d2[1]]); const dc = r / Math.sin(alpha / 2);
    const C = this.sk.addPoint(P.x + bis[0] * dc, P.y + bis[1] * dc);
    if (L1.a === pid) L1.a = T1; else L1.b = T1;
    if (L2.a === pid) L2.a = T2; else L2.b = T2;
    const ccw = cross2({ x: P.x + d1[0] * tdist, y: P.y + d1[1] * tdist }, { x: P.x, y: P.y }, { x: P.x + d2[0] * tdist, y: P.y + d2[1] * tdist }) > 0;
    const arc = ccw ? this.sk.addArc(C, T1, T2) : this.sk.addArc(C, T2, T1);
    this.sk.addCons({ t: 'tangentLC', l: L1.id, e: arc }); this.sk.addCons({ t: 'tangentLC', l: L2.id, e: arc });
    this.sk.addCons({ t: 'rad', e: arc, value: r, off: [bis[0] * (dc + r), bis[1] * (dc + r)] });
    // מחיקת הנקודה הישנה אם אינה בשימוש + אילוצים שהתייחסו אליה
    this.sk.data.cons = this.sk.cons.filter((c) => !(c.a === pid || c.b === pid || c.p === pid));
    this.sk.deleteItems([], [], []);
    this.sk.reindex();
    this.commit();
  }
  tap_trim(ev) {
    const p = this.local(ev); if (!p) return;
    const eid = this.sk.pickEntity(p[0], p[1], this.tol); if (!eid) return;
    this.push();
    this.trimAt(this.sk.ent(eid), p);
    this.commit();
  }
  trimAt(e, p) {
    const sk = this.sk;
    const hits = [];
    for (const o of sk.entities) {
      if (o.id === e.id || o.t === 'point') continue;
      for (const q of sk.intersectParams(e, o)) hits.push({ q, o });
    }
    const addOn = (pid, o) => { if (o.t === 'line') sk.addCons({ t: 'onLine', p: pid, l: o.id }); else sk.addCons({ t: 'onCircle', p: pid, e: o.id }); };
    if (e.t === 'line') {
      const a = sk.pt(e.a), b = sk.pt(e.b); const dx = b.x - a.x, dy = b.y - a.y; const L2 = dx * dx + dy * dy;
      const par = (q) => ((q[0] - a.x) * dx + (q[1] - a.y) * dy) / L2;
      const tp = par(p);
      const ts = hits.map((h2) => ({ t: par(h2.q), ...h2 })).filter((x) => x.t > 1e-6 && x.t < 1 - 1e-6).sort((x, y) => x.t - y.t);
      let lo = null, hi = null;
      for (const x of ts) { if (x.t < tp) lo = x; else if (!hi) hi = x; }
      if (!lo && !hi) { sk.deleteItems([e.id]); return; }
      if (lo && hi) {
        const p1 = sk.addPoint(a.x + dx * lo.t, a.y + dy * lo.t), p2 = sk.addPoint(a.x + dx * hi.t, a.y + dy * hi.t);
        const oldB = e.b; e.b = p1; const nl = sk.addLine(p2, oldB, e.cons);
        addOn(p1, lo.o); addOn(p2, hi.o);
        sk.addCons({ t: 'collinear', l1: e.id, l2: nl });
        this.moveLineCons(e.id, nl, oldB);
      } else if (lo) { const p1 = sk.addPoint(a.x + dx * lo.t, a.y + dy * lo.t); const oldB = e.b; e.b = p1; addOn(p1, lo.o); this.dropPointCons(e.id, oldB); }
      else { const p2 = sk.addPoint(a.x + dx * hi.t, a.y + dy * hi.t); const oldA = e.a; e.a = p2; addOn(p2, hi.o); this.dropPointCons(e.id, oldA); }
      sk.deleteItems([], [], []);
      return;
    }
    if (e.t === 'circle' || e.t === 'arc') {
      const c = sk.pt(e.c); const r = sk.radius(e);
      const base = e.t === 'arc' ? sk.arcAngles(e).a0 : 0;
      const sw = e.t === 'arc' ? sk.arcAngles(e).sw : TAU;
      const angOf = (q) => { let a = Math.atan2(q[1] - c.y, q[0] - c.x) - base; a %= TAU; if (a < 0) a += TAU; return a; };
      const tp = angOf(p);
      const ts = hits.map((x) => ({ t: angOf(x.q), ...x })).filter((x) => x.t > 1e-6 && x.t < sw - 1e-6).sort((x, y) => x.t - y.t);
      if (e.t === 'circle') {
        if (ts.length < 2) { if (!ts.length) sk.deleteItems([e.id]); return; }
        let lo = ts[ts.length - 1], hi = ts[0];
        for (let i = 0; i < ts.length - 1; i++) if (tp > ts[i].t && tp < ts[i + 1].t) { lo = ts[i]; hi = ts[i + 1]; }
        // נשארת קשת מ-hi ל-lo (נגד כיוון השעון)
        const pa = sk.addPoint(c.x + r * Math.cos(hi.t), c.y + r * Math.sin(hi.t)), pb = sk.addPoint(c.x + r * Math.cos(lo.t), c.y + r * Math.sin(lo.t));
        e.t = 'arc'; e.a = pa; e.b = pb; delete e.r;
        addOn(pa, hi.o); addOn(pb, lo.o);
        sk.reindex();
        return;
      }
      let lo = null, hi = null;
      for (const x of ts) { if (x.t < tp) lo = x; else if (!hi) hi = x; }
      if (!lo && !hi) { sk.deleteItems([e.id]); return; }
      const P = (tt) => sk.addPoint(c.x + r * Math.cos(base + tt), c.y + r * Math.sin(base + tt));
      if (lo && hi) { const p1 = P(lo.t), p2 = P(hi.t); const oldB = e.b; e.b = p1; const na = sk.addArc(e.c, p2, oldB, e.cons); addOn(p1, lo.o); addOn(p2, hi.o); sk.addCons({ t: 'equal', e1: e.id, e2: na, kind: 'rad' }); }
      else if (lo) { const p1 = P(lo.t); e.b = p1; addOn(p1, lo.o); }
      else { const p2 = P(hi.t); e.a = p2; addOn(p2, hi.o); }
      sk.deleteItems([], [], []);
    }
  }
  dropPointCons(eid, pid) {
    // אם הנקודה כבר לא בשימוש — מוחקים יחסים עליה
    if (!this.sk.pointUsers(pid).length) this.sk.data.cons = this.sk.cons.filter((c) => !(c.a === pid || c.b === pid || c.p === pid));
    void eid;
  }
  moveLineCons(oldId, newId, oldB) {
    // מידות/יחסים שמתייחסים לנקודת הקצה שעברה לקו החדש — נשארים תקינים כי הנקודה נשמרה
    void oldId; void newId; void oldB;
  }

  // ---------- מערכים בסקיצה ----------
  patternSelTap(ev) {
    const p = this.local(ev); if (!p) return;
    if (this.tool === 'cskpattern' && this.ts.pickCenter) {
      const pid = this.sk.pickPoint(p[0], p[1], this.tol);
      if (pid) { this.toolOpts.cpCenter = pid; this.ts.pickCenter = false; this.app.renderPM(); this.hint(); this.draw(); }
      return;
    }
    const eid = this.sk.pickEntity(p[0], p[1], this.tol);
    if (!eid) return;
    const k = 'e:' + eid; if (this.sel.has(k)) this.sel.delete(k); else this.sel.add(k);
    this.app.renderPM(); this.draw();
  }
  tap_lskpattern(ev) { this.patternSelTap(ev); }
  tap_cskpattern(ev) { this.patternSelTap(ev); }
  patternTransforms() {
    const o = this.toolOpts; const T = [];
    if (this.tool === 'lskpattern') {
      const a1 = (o.lpA * Math.PI) / 180, a2 = (o.lpA2 * Math.PI) / 180;
      const n1 = Math.max(1, o.lpN | 0), n2 = o.lp2 ? Math.max(1, o.lpN2 | 0) : 1;
      for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) {
        if (!i && !j) continue;
        const dx = i * o.lpS * Math.cos(a1) + j * o.lpS2 * Math.cos(a2), dy = i * o.lpS * Math.sin(a1) + j * o.lpS2 * Math.sin(a2);
        T.push({ f: (x, y) => [x + dx, y + dy], rot: false });
      }
    } else if (this.tool === 'cskpattern') {
      const c = this.sk.pt(o.cpCenter) || this.sk.pt('O');
      const n = Math.max(2, o.cpN | 0); const tot = (o.cpAng * Math.PI) / 180;
      const full = Math.abs(o.cpAng - 360) < 1e-6;
      const step = o.cpEq ? (full ? tot / n : tot / (n - 1)) : tot;
      for (let k = 1; k < n; k++) {
        const a = step * k, cs = Math.cos(a), sn = Math.sin(a);
        T.push({ f: (x, y) => [c.x + (x - c.x) * cs - (y - c.y) * sn, c.y + (x - c.x) * sn + (y - c.y) * cs], rot: true });
      }
    }
    return T;
  }
  applySketchPattern() {
    const sk = this.sk;
    const ents = this.selEnts().filter((e) => e.t !== 'point' && !e.ref);
    if (!ents.length) { this.app.toast(getLang() === 'he' ? 'לא נבחרו ישויות' : 'No entities selected'); return; }
    const T = this.patternTransforms(); if (!T.length) return;
    this.push();
    const entIds = new Set(ents.map((e) => e.id));
    const ptIds = new Set(); ents.forEach((e) => sk.entPoints(e).forEach((p) => ptIds.add(p)));
    // יחסים פנימיים לקבוצה (שאינם מידות) עוברים לעותקים; אופקי/אנכי לא עוברים בסיבוב
    const internal = sk.cons.filter((c) => { if (isDim(c)) return false; const r = sk.consRefs(c); return r.ents.every((x) => entIds.has(x)) && r.pts.every((x) => ptIds.has(x) && x !== 'O'); });
    for (const tr of T) {
      const pm = new Map(), em = new Map();
      for (const pid of ptIds) { const q = sk.pt(pid); const [x, y] = tr.f(q.x, q.y); pm.set(pid, sk.addPoint(x, y)); }
      for (const e of ents) {
        const ne = { ...e }; delete ne.id;
        for (const k of ['a', 'b', 'c', 'p']) if (ne[k] !== undefined) ne[k] = pm.get(ne[k]);
        const nid = sk.addEntity(ne); em.set(e.id, nid);
        if (e.t === 'circle' || e.t === 'arc') sk.addCons({ t: 'equal', e1: e.id, e2: nid, kind: 'rad' });
        if (e.t === 'line' && !tr.rot) sk.addCons({ t: 'equal', e1: e.id, e2: nid, kind: 'len' });
      }
      for (const c of internal) {
        if (tr.rot && ['horizontal', 'vertical', 'horizontalPts', 'verticalPts'].includes(c.t)) continue;
        const nc = { ...c }; delete nc.id;
        for (const k of ['a', 'b', 'p']) if (nc[k] !== undefined) nc[k] = pm.get(nc[k]);
        for (const k of ['l', 'l1', 'l2', 'e', 'e1', 'e2']) if (nc[k] !== undefined) nc[k] = em.get(nc[k]);
        sk.addCons(nc);
      }
    }
    this.sel.clear();
    this.commit();
    this.app.toast((getLang() === 'he' ? 'נוצרו ' : 'Created ') + T.length + (getLang() === 'he' ? ' עותקים' : ' copies'));
  }
  // ---------- מידה חכמה ----------
  tap_smartDim(ev) {
    const p = this.local(ev); if (!p) return;
    const ts = this.ts; ts.items = ts.items || [];
    const pid = this.sk.pickPoint(p[0], p[1], this.tol);
    const eid = pid ? null : this.sk.pickEntity(p[0], p[1], this.tol);
    let it = pid ? { k: 'p', id: pid } : eid ? { k: 'e', id: eid } : null;
    // אם לא נבחרה ישות בסקיצה — מנסים צלע/פינה של הגוף (מידה מקצה הגוף)
    if (!it) it = this.pickBodyRef(ev);
    // כמו בסולידוורקס: הקשה על קו/מעגל יוצרת מיד מידה. הקשה מיד אחריה על ישות נוספת
    // (בלי לשנות ערך) הופכת אותה למידה בין שתי הישויות (מרחק/זווית)
    const auto = this.autoDim; this.autoDim = null;
    if (auto && !auto.edited && it && !(it.k === auto.item.k && it.id === auto.item.id)) {
      this.sk.data.cons = this.sk.cons.filter((c) => c.id !== auto.cid);
      this.undoStack.pop();
      this.createDim([auto.item, it], null);
      return;
    }
    if (!it) {
      if (ts.items.length && this.dimCandidate(ts.items, p)) this.createDim(ts.items, p);
      return;
    }
    if (ts.items.some((x) => x.k === it.k && x.id === it.id)) return;
    ts.items.push(it);
    if (ts.items.length === 1 && it.k === 'e' && !this.sk.ent(it.id).ref && this.dimCandidate(ts.items, null)) {
      const cid = this.createDim(ts.items, null);
      if (cid) this.autoDim = { cid, item: it, edited: false };
      return;
    }
    if (ts.items.length === 2) this.createDim(ts.items, null);
    this.draw();
  }
  // ---------- ייחוס לגוף: צלע/פינה של המודל מוקרנת לסקיצה כגאומטריה קבועה ----------
  pickBodyRef(ev) {
    const v = this.view; if (!v.edgeSegs || !v.edgeSegs.length) return null;
    const tolPx = ev.type === 'touch' ? 16 : 10;
    const i = v.pickEdge(ev.sx, ev.sy, tolPx); if (i === null) return null;
    const edge = edgeFromSegments(v.edgeSegs, i);
    const L = (q) => { const l = toLocal(this.frame, q); return [l[0], l[1]]; };
    this.push();
    if (edge.kind === 'line') {
      for (const q of [edge.a, edge.b]) { const s = v.project(q); if (Math.hypot(s[0] - ev.sx, s[1] - ev.sy) < tolPx) return this.refPoint(L(q)); }
      const A = L(edge.a), B = L(edge.b);
      if (Math.hypot(B[0] - A[0], B[1] - A[1]) < 1e-6) return this.refPoint(A);
      return this.refLine(A, B);
    }
    return this.refPoint(L(edge.c));
  }
  findRefPoint(P) {
    return this.sk.points.find((q) => q.ref && Math.hypot(q.x - P[0], q.y - P[1]) < 1e-6);
  }
  refPoint(P, quiet) {
    if (Math.hypot(P[0], P[1]) < 1e-6) return { k: 'p', id: 'O' };
    const ex = this.findRefPoint(P);
    if (ex) return { k: 'p', id: ex.id };
    const id = this.sk.addPoint(P[0], P[1]); const q = this.sk.pt(id); q.fixed = true; q.ref = true;
    this.sk.addEntity({ t: 'point', p: id, ref: true });
    if (!quiet) this.app.toast(getLang() === 'he' ? 'נוספה נקודת ייחוס מהגוף' : 'Reference point added from the model', 1400);
    return { k: 'p', id };
  }
  refLine(A, B) {
    const pa = this.findRefPoint(A), pb = this.findRefPoint(B);
    if (pa && pb) { const ex = this.sk.entities.find((e) => e.t === 'line' && e.ref && ((e.a === pa.id && e.b === pb.id) || (e.a === pb.id && e.b === pa.id))); if (ex) return { k: 'e', id: ex.id }; }
    const mk = (P, ex) => { if (ex) return ex.id; const id = this.sk.addPoint(P[0], P[1]); const q = this.sk.pt(id); q.fixed = true; q.ref = true; return id; };
    const ia = mk(A, pa), ib = mk(B, pb);
    const id = this.sk.addEntity({ t: 'line', a: ia, b: ib, cons: true, ref: true });
    this.app.toast(getLang() === 'he' ? 'נוסף קו ייחוס מצלע הגוף' : 'Reference line added from the model edge', 1400);
    return { k: 'e', id };
  }
  centerOf(it) { if (it.k === 'p') return it.id; const e = this.sk.ent(it.id); if (e.t === 'circle' || e.t === 'arc') return e.c; if (e.t === 'point') return e.p; return null; }
  dimCandidate(items, place) {
    const sk = this.sk;
    const E = (it) => (it.k === 'e' ? sk.ent(it.id) : null);
    if (items.length === 1) {
      const it = items[0]; const e = E(it);
      if (!e) return null;
      if (e.t === 'line') {
        const c = { t: 'dist', a: e.a, b: e.b, mode: 'al' };
        if (place) this.placeMode(c, place);
        return c;
      }
      if (e.t === 'circle') return { t: 'diam', e: e.id };
      if (e.t === 'arc') return { t: 'rad', e: e.id };
      return null;
    }
    const [i1, i2] = items; const e1 = E(i1), e2 = E(i2);
    const isL = (e) => e && e.t === 'line';
    if (isL(e1) && isL(e2)) {
      const d = (e) => { const a = sk.pt(e.a), b = sk.pt(e.b); return norm2([b.x - a.x, b.y - a.y]); };
      const u1 = d(e1), u2 = d(e2);
      const cr = u1[0] * u2[1] - u1[1] * u2[0];
      if (Math.abs(cr) < 1e-3) { const a = sk.pt(e2.a); const A = sk.pt(e1.a); const sd = (a.x - A.x) * u1[1] * -1 + (a.y - A.y) * u1[0]; return { t: 'lldist', l1: e1.id, l2: e2.id, sgn: Math.sign(sd) || 1 }; }
      return this.angleCons(e1, e2, place);
    }
    if (isL(e1) || isL(e2)) {
      const l = isL(e1) ? e1 : e2; const o = isL(e1) ? i2 : i1;
      const pid = this.centerOf(o); if (!pid) return null;
      const a = sk.pt(l.a), b = sk.pt(l.b), q = sk.pt(pid);
      const d = [b.x - a.x, b.y - a.y]; const sd = ((q.x - a.x) * d[1] - (q.y - a.y) * d[0]) / Math.hypot(...d);
      return { t: 'pldist', p: pid, l: l.id, sgn: -(Math.sign(sd) || 1) };
    }
    const p1 = this.centerOf(i1), p2 = this.centerOf(i2);
    if (!p1 || !p2 || p1 === p2) return null;
    const c = { t: 'dist', a: p1, b: p2, mode: 'al' };
    if (place) this.placeMode(c, place);
    return c;
  }
  placeMode(c, place) {
    const a = this.sk.pt(c.a), b = this.sk.pt(c.b);
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const inX = place[0] > x0 && place[0] < x1, inY = place[1] > y0 && place[1] < y1;
    if (x1 - x0 < 1e-9) c.mode = 'v'; else if (y1 - y0 < 1e-9) c.mode = 'h';
    else if (inX && !inY) c.mode = 'h'; else if (inY && !inX) c.mode = 'v'; else c.mode = 'al';
  }
  angleCons(e1, e2) {
    const sk = this.sk;
    const d = (e) => { const a = sk.pt(e.a), b = sk.pt(e.b); return [b.x - a.x, b.y - a.y]; };
    let d1 = d(e1), d2 = d(e2);
    // בוחרים כיווני קרניים מנקודת החיתוך אל מרכזי הקווים
    const X = lineX(sk, e1, e2);
    let s1 = 1, s2 = 1;
    if (X) {
      const m1 = mid(sk, e1), m2 = mid(sk, e2);
      if ((m1[0] - X[0]) * d1[0] + (m1[1] - X[1]) * d1[1] < 0) s1 = -1;
      if ((m2[0] - X[0]) * d2[0] + (m2[1] - X[1]) * d2[1] < 0) s2 = -1;
    }
    d1 = d1.map((v) => v * s1); d2 = d2.map((v) => v * s2);
    let ang = Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1]) / DEG;
    let c = { t: 'angle', l1: e1.id, l2: e2.id, s1, s2 };
    if (ang < 0) { c = { t: 'angle', l1: e2.id, l2: e1.id, s1: s2, s2: s1 }; ang = -ang; }
    c.value = ang;
    return c;
  }
  measureCons(c) {
    const sk = this.sk;
    const P = (id) => sk.pt(id);
    switch (c.t) {
      case 'dist': { const a = P(c.a), b = P(c.b); if (c.mode === 'h') { c.sgn = Math.sign(b.x - a.x) || 1; return Math.abs(b.x - a.x); } if (c.mode === 'v') { c.sgn = Math.sign(b.y - a.y) || 1; return Math.abs(b.y - a.y); } return Math.hypot(b.x - a.x, b.y - a.y); }
      case 'pldist': { const l = sk.ent(c.l); const a = P(l.a), b = P(l.b), q = P(c.p); const d = [b.x - a.x, b.y - a.y]; const v = ((q.x - a.x) * d[1] - (q.y - a.y) * d[0]) / Math.hypot(...d); c.sgn = Math.sign(v) || 1; return Math.abs(v); }
      case 'lldist': { const l1 = sk.ent(c.l1), l2 = sk.ent(c.l2); const a = P(l1.a), b = P(l1.b), q = P(l2.a); const d = [b.x - a.x, b.y - a.y]; const v = ((q.x - a.x) * d[1] - (q.y - a.y) * d[0]) / Math.hypot(...d); c.sgn = Math.sign(v) || 1; return Math.abs(v); }
      case 'diam': return 2 * sk.radius(sk.ent(c.e));
      case 'rad': return sk.radius(sk.ent(c.e));
      case 'angle': return c.value;
    }
    return 0;
  }
  createDim(items, place) {
    const c = this.dimCandidate(items, place);
    this.ts = {};
    if (!c) { this.draw(); return; }
    c.value = this.measureCons(c);
    // מיקום התווית
    const anc = this.dimAnchor(c);
    if (place) c.off = [place[0] - anc[0], place[1] - anc[1]];
    else c.off = this.defaultOff(c);
    this.push();
    if (this.sk.wouldOverDefine(c)) { c.driven = true; this.app.toast(t('overMsg'), 3200); }
    const id = this.sk.addCons(c);
    this.commit();
    if (!c.driven) this.openModify(id);
    return id;
  }
  dimAnchor(c) { return dimAnchor(this.sk, c); }
  defaultOff(c) {
    const w = this.view.wpp * 26; const sk = this.sk;
    if (c.t === 'dist') {
      const a = sk.pt(c.a), b = sk.pt(c.b);
      const bb0 = sk.bbox(); const ccx = bb0 ? (bb0.x0 + bb0.x1) / 2 : 0, ccy = bb0 ? (bb0.y0 + bb0.y1) / 2 : 0;
      if (c.mode === 'h') { const my = (a.y + b.y) / 2; return [0, my >= ccy ? w + Math.abs(a.y - b.y) / 2 : -w - Math.abs(a.y - b.y) / 2]; }
      if (c.mode === 'v') { const mx = (a.x + b.x) / 2; return [mx >= ccx ? w + Math.abs(a.x - b.x) / 2 : -w - Math.abs(a.x - b.x) / 2, 0]; }
      const d = norm2([b.x - a.x, b.y - a.y]); let n = [-d[1], d[0]];
      // מניחים את המידה מחוץ לצורה (הרחק ממרכז הסקיצה), כמו בסולידוורקס
      const bb = sk.bbox();
      if (bb) { const cxy = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2]; const mx = (a.x + b.x) / 2 - cxy[0], my = (a.y + b.y) / 2 - cxy[1]; if (mx * n[0] + my * n[1] < 0) n = [-n[0], -n[1]]; }
      return [n[0] * w, n[1] * w];
    }
    if (c.t === 'diam' || c.t === 'rad') { const r = sk.radius(sk.ent(c.e)); return [(r + w) * 0.7071, (r + w) * 0.7071]; }
    if (c.t === 'angle') { const l = sk.ent(c.l1); const a = sk.pt(l.a), b = sk.pt(l.b); const L = Math.hypot(b.x - a.x, b.y - a.y); const u1 = norm2(dirOf(sk, c.l1, c.s1)), u2 = norm2(dirOf(sk, c.l2, c.s2)); const bis = norm2([u1[0] + u2[0], u1[1] + u2[1]]); return [bis[0] * L * 0.5, bis[1] * L * 0.5]; }
    const anc = this.dimAnchor(c); void anc;
    return [w, w];
  }

  // ---------- חלון שינוי (Modify) ----------
  openModify(cid) {
    this.closeModify();
    const c = this.sk.cons.find((x) => x.id === cid); if (!c) return;
    const anc = this.dimAnchor(c);
    const wp = this.W(anc[0] + (c.off || [0, 0])[0], anc[1] + (c.off || [0, 0])[1]);
    const [sx, sy] = this.view.project(wp);
    const r = this.view.canvas.getBoundingClientRect();
    const old = c.value;
    // inputmode=none: בלי מקלדת המערכת באייפד — מקלדת מספרים משלנו
    const inp = h('input', { type: 'text', inputmode: 'none', value: fmt(c.value, 4), dir: 'ltr' });
    const apply = (v, close) => {
      if (!Number.isFinite(v) || (c.t !== 'angle' && v <= 0 && c.t !== 'pldist' && c.t !== 'lldist')) return false;
      const back = JSON.stringify(this.sk.data);
      if (Math.abs(v - old) > 1e-9 && this.autoDim && this.autoDim.cid === cid) this.autoDim.edited = true;
      c.value = v;
      const ok = this.sk.solve();
      if (!ok) { this.feat.data = JSON.parse(back); this.sk = new Sketch(this.feat.data); const cc = this.sk.cons.find((x) => x.id === cid); if (cc) cc.value = old; this.sk.solve(); this.app.toast(t('over')); }
      this.sk.analyze(); this.draw(); this.app.updateStatus();
      if (close) this.closeModify();
      return ok;
    };
    const modeBtns = c.t === 'dist' ? h('div', { cls: 'mod-modes' }, ...[['al', '⤢'], ['h', '⟷'], ['v', '↕']].map(([m, g]) => h('button', { cls: c.mode === m ? 'on' : '', title: m === 'h' ? t('horizontal') : m === 'v' ? t('vertical') : 'Aligned', onclick: () => { const cc = this.sk.cons.find((x) => x.id === cid); cc.mode = m; cc.value = this.measureCons(cc); cc.off = this.defaultOff(cc); inp.value = fmt(cc.value, 4); this.draw(); this.openModify(cid); } }, g))) : null;
    const el = h('div', { cls: 'modify' },
      h('div', { cls: 'mod-h' }, t('modify')),
      h('div', { cls: 'mod-r' }, inp,
        h('button', { cls: 'mok', title: t('ok'), onclick: () => apply(evalNum(inp.value), true), html: ICONS.ok }),
        h('button', { cls: 'mno', title: t('cancel'), onclick: () => this.closeModify(), html: ICONS.cancel })),
      modeBtns, null);
    // מקלדת מספרים
    let fresh = true;
    const live = () => {}; // הסקיצה משתנה רק אחרי אישור (✓)
    const press = (k) => {
      if (k === 'ok') { apply(evalNum(inp.value), true); return; }
      if (k === 'back') { inp.value = fresh ? '' : inp.value.slice(0, -1); fresh = false; live(); return; }
      if (k === 'clr') { inp.value = ''; fresh = false; return; }
      if (k === 'neg') { inp.value = inp.value.startsWith('-') ? inp.value.slice(1) : '-' + inp.value; fresh = false; live(); return; }
      if (fresh) { inp.value = ''; fresh = false; }
      if (k === '.' && inp.value.includes('.')) return;
      inp.value += k; live();
    };
    const keys = [['7', '8', '9', 'back'], ['4', '5', '6', 'clr'], ['1', '2', '3', 'neg'], ['0', '.', 'ok']];
    const pad = h('div', { cls: 'numpad' });
    for (const row of keys) for (const k of row) {
      const lbl = { back: '⌫', clr: 'C', neg: '±', ok: '' }[k] ?? k;
      const b = h('button', { cls: 'np' + (k === 'ok' ? ' np-ok' : '') + (['back', 'clr', 'neg'].includes(k) ? ' np-fn' : ''), html: k === 'ok' ? ICONS.ok : null }, k === 'ok' ? null : lbl);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(k); });
      pad.append(b);
    }
    el.append(pad);
    inp.addEventListener('keydown', () => { fresh = false; });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(evalNum(inp.value), true); } if (e.key === 'Escape') { this.closeModify(); } });
    document.body.append(el);
    const er = el.getBoundingClientRect();
    // החלון נצמד לפינה השמאלית של אזור הגרפיקה, בצד הרחוק מהמידה — כדי לא להסתיר ישויות שרוצים להקיש עליהן
    let x = r.left + 12;
    let y = sy < r.height / 2 ? r.top + r.height - er.height - 12 : r.top + 12;
    if (sx < er.width + 40 && r.width > er.width * 2 + 80) x = r.left + r.width - er.width - 80;
    y = Math.max(8, Math.min(innerHeight - er.height - 8, y));
    el.style.left = x + 'px'; el.style.top = y + 'px';
    this.modifyEl = el;
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  closeModify() { if (this.modifyEl) { this.modifyEl.remove(); this.modifyEl = null; } }

  // ---------- תצוגה מקדימה ----------
  updatePreview(ev) {
    const ts = this.ts; const tool = this.tool;
    const pv = { segs: [], pts: [], guides: [], label: null };
    const s = (tool === 'line' || tool === 'centerline') && ts.start ? this.snap(ev, { from: { ...this.sk.pt(ts.start), pid: ts.start } }) : (tool === 'slot' && ts.p1 && !ts.p2 ? this.snap(ev, { from: ts.p1 }) : this.snap(ev));
    if (!s) return;
    this.cursor = s;
    const seg = (a, b) => pv.segs.push([a.x, a.y, b.x, b.y]);
    const arcPts = (c, r, a0, sw) => { const n = Math.max(6, Math.ceil(Math.abs(sw) / TAU * 64)); let prev = null; for (let i = 0; i <= n; i++) { const a = a0 + (sw * i) / n; const q = { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }; if (prev) seg(prev, q); prev = q; } };
    if (tool === 'line' || tool === 'centerline') {
      if (ts.start) { const a = this.sk.pt(ts.start); seg(a, s); pv.label = { text: fmt(Math.hypot(s.x - a.x, s.y - a.y)), x: s.x, y: s.y }; }
    } else if (tool === 'rect' && ts.p1) { const P = this.rectPoints(ts.p1, s); for (let i = 0; i < 4; i++) seg(P[i], P[(i + 1) % 4]); pv.label = { text: `${fmt(Math.abs(s.x - ts.p1.x))} × ${fmt(Math.abs(s.y - ts.p1.y))}`, x: s.x, y: s.y }; }
    else if (tool === 'crect' && ts.c) { const dx = s.x - ts.c.x, dy = s.y - ts.c.y; const P = [{ x: ts.c.x - dx, y: ts.c.y - dy }, { x: ts.c.x + dx, y: ts.c.y - dy }, s, { x: ts.c.x - dx, y: ts.c.y + dy }]; for (let i = 0; i < 4; i++) seg(P[i], P[(i + 1) % 4]); pv.label = { text: `${fmt(Math.abs(2 * dx))} × ${fmt(Math.abs(2 * dy))}`, x: s.x, y: s.y }; }
    else if ((tool === 'circle' || tool === 'polygon') && ts.c) {
      const r = Math.hypot(s.x - ts.c.x, s.y - ts.c.y);
      if (tool === 'circle') arcPts(ts.c, r, 0, TAU);
      else { const n = Math.max(3, this.toolOpts.sides | 0); const a0 = Math.atan2(s.y - ts.c.y, s.x - ts.c.x); for (let i = 0; i < n; i++) { const a = a0 + (i * TAU) / n, b = a0 + ((i + 1) * TAU) / n; seg({ x: ts.c.x + r * Math.cos(a), y: ts.c.y + r * Math.sin(a) }, { x: ts.c.x + r * Math.cos(b), y: ts.c.y + r * Math.sin(b) }); } }
      pv.label = { text: 'R ' + fmt(r), x: s.x, y: s.y };
    } else if (tool === 'carc' && ts.c) {
      if (!ts.a) { seg(ts.c, s); }
      else { this.trackSweep(s); const r = Math.hypot(ts.a.x - ts.c.x, ts.a.y - ts.c.y); arcPts(ts.c, r, Math.atan2(ts.a.y - ts.c.y, ts.a.x - ts.c.x), ts.sweep); pv.label = { text: fmt(Math.abs(ts.sweep) / DEG, 1) + '°', x: s.x, y: s.y }; }
    } else if (tool === 'arc3' && ts.a) {
      if (!ts.b) seg(ts.a, s);
      else { const cc = circ3(ts.a, ts.b, s); if (cc) { const a0 = Math.atan2(ts.a.y - cc.y, ts.a.x - cc.x), a1 = Math.atan2(ts.b.y - cc.y, ts.b.x - cc.x); let sw = a1 - a0; const ccw = cross2(ts.a, s, ts.b) > 0; if (ccw) { while (sw < 0) sw += TAU; } else { while (sw > 0) sw -= TAU; } arcPts(cc, cc.r, a0, sw); pv.label = { text: 'R ' + fmt(cc.r), x: s.x, y: s.y }; } }
    } else if (tool === 'tarc' && ts.start) {
      const g = this.tarcGeom(s);
      if (g) { const E = this.sk.pt(ts.start); const c = { x: g.c[0], y: g.c[1] }; const a0 = Math.atan2(E.y - c.y, E.x - c.x); const a1 = Math.atan2(s.y - c.y, s.x - c.x); let sw = a1 - a0; if (g.ccw) { while (sw < 0) sw += TAU; } else { while (sw > 0) sw -= TAU; } arcPts(c, g.r, a0, sw); pv.label = { text: 'R ' + fmt(g.r), x: s.x, y: s.y }; }
    } else if (tool === 'slot' && ts.p1) {
      if (!ts.p2) seg(ts.p1, s);
      else { const g = this.slotGeom(s); if (g) { const [a1, b1, a2, b2] = g.pts.map(([x, y]) => ({ x, y })); seg(a1, b1); seg(a2, b2); const ang = Math.atan2(a1.y - ts.p1.y, a1.x - ts.p1.x); arcPts(ts.p1, g.h, ang, Math.PI); arcPts(ts.p2, g.h, ang + Math.PI, Math.PI); pv.label = { text: fmt(g.h * 2), x: s.x, y: s.y }; } }
    }
    if (tool === 'smartDim' && ts.items && ts.items.length) {
      const c = this.dimCandidate(ts.items, [s.x, s.y]);
      if (c) { c.value = this.measureCons(c); const anc = this.dimAnchor(c); c.off = [s.x - anc[0], s.y - anc[1]]; pv.dim = c; }
    }
    const drawing = !['smartDim', 'trim', 'skfillet'].includes(tool);
    if (!drawing) { s.guides = []; s.hv = null; }
    if (drawing && (s.pid || s.kind === 'mid' || s.kind === 'on')) pv.pts.push([s.x, s.y, s.kind]);
    if (s.hv && (ts.start || ts.p1)) { const from = ts.start ? this.sk.pt(ts.start) : ts.p1; pv.hv = s.hv; pv.guides.push([from.x, from.y, s.x, s.y]); }
    for (const g of s.guides || []) pv.guides.push([g[0], g[1], s.x, s.y]);
    pv.cursor = [s.x, s.y];
    this.preview = pv;
    this.draw();
  }

  // ---------- ציור הסקיצה ----------
  selInfo() {
    const sk = this.sk; const he = getLang() === 'he';
    const es = this.selEnts().filter((e) => e.t !== 'point'), ps = this.selPts();
    const lenOf = (e) => { if (e.t === 'line') { const a = sk.pt(e.a), b = sk.pt(e.b); return Math.hypot(b.x - a.x, b.y - a.y); } if (e.t === 'circle') return 2 * Math.PI * e.r; const g = sk.arcAngles(e); return g.r * g.sw; };
    if (es.length === 1 && !ps.length) {
      const e = es[0];
      if (e.t === 'line') { const a = sk.pt(e.a), b = sk.pt(e.b); return `${he ? 'אורך' : 'Length'}: ${fmt(lenOf(e), 2)} mm · ${fmt(Math.atan2(b.y - a.y, b.x - a.x) / DEG, 1)}°`; }
      if (e.t === 'circle') return `Ø ${fmt(2 * e.r, 2)} mm · R ${fmt(e.r, 2)} mm`;
      if (e.t === 'arc') return `R ${fmt(sk.radius(e), 2)} mm · ${he ? 'אורך קשת' : 'Arc length'} ${fmt(lenOf(e), 2)} mm`;
    }
    if (es.length > 1 && !ps.length) return `${es.length} ${he ? 'ישויות · אורך כולל' : 'entities · Total length'}: ${fmt(es.reduce((a, e) => a + lenOf(e), 0), 2)} mm`;
    if (ps.length === 2 && !es.length) { const a = sk.pt(ps[0]), b = sk.pt(ps[1]); return `${he ? 'מרחק' : 'Distance'}: ${fmt(Math.hypot(b.x - a.x, b.y - a.y), 2)} mm (ΔX ${fmt(Math.abs(b.x - a.x), 2)} · ΔY ${fmt(Math.abs(b.y - a.y), 2)})`; }
    if (ps.length === 1 && !es.length) { const a = sk.pt(ps[0]); return `X ${fmt(a.x, 2)} · Y ${fmt(a.y, 2)} mm`; }
    return '';
  }
  draw() {
    this.app.setSelInfo(this.selInfo());
    const v = this.view; const sk = this.sk; const st = sk.status;
    v.clear('active');
    v.setOrigin(this.app.show.origins, this.frame);
    const solid = [], solidC = [], dash = [], dashC = [];
    const col = (e) => {
      if (this.sel.has('e:' + e.id)) return COLORS.sel;
      if (this.hov === 'e:' + e.id) return COLORS.hover;
      const bad = [...(st.bad || [])].some((cid) => { const c = sk.cons.find((x) => x.id === cid); return c && sk.consRefs(c).ents.includes(e.id); });
      if (bad) return COLORS.over;
      if (e.ref) return 0xc2410c;
      if (e.cons) return 0x2a4fb0;
      return st.ents && st.ents[e.id] ? COLORS.full : COLORS.under;
    };
    const tc = new THREE.Color();
    for (const e of sk.entities) {
      if (e.t === 'point') continue;
      const c = col(e); tc.set(c);
      const pl = sk.polyline(e, 96);
      const P = e.cons ? dash : solid, C = e.cons ? dashC : solidC;
      for (let i = 0; i < pl.length - 1; i++) { P.push(...this.W(...pl[i]), ...this.W(...pl[i + 1])); C.push(tc.r, tc.g, tc.b, tc.r, tc.g, tc.b); }
    }
    if (solid.length) v.groups.active.add(v.segs(solid, 0xffffff, 2.2, { colors: solidC, order: 4 }));
    if (dash.length) v.groups.active.add(v.segs(dash, 0xffffff, 1.6, { colors: dashC, dashed: true, dash: 10, gap: 4, order: 4 }));
    // נקודות
    const pp = [], pc = [];
    const used = new Set();
    for (const e of sk.entities) sk.entPoints(e).forEach((p) => used.add(p));
    for (const pid of used) {
      if (pid === 'O') continue;
      const p = sk.pt(pid); if (!p) continue;
      pp.push(...this.W(p.x, p.y));
      const c = this.sel.has('p:' + pid) ? COLORS.sel : this.hov === 'p:' + pid ? COLORS.hover : st.pts && st.pts[pid] ? COLORS.full : COLORS.under;
      tc.set(c); pc.push(tc.r, tc.g, tc.b);
    }
    if (pp.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 6.5, sizeAttenuation: false, vertexColors: true, depthTest: false }));
      pts.renderOrder = 6; v.groups.active.add(pts);
    }
    // מידות ויחסים
    v.beginLabels('sk');
    if (this.app.show.dims) for (const c of sk.cons) if (isDim(c)) this.drawDim(c, false);
    if (this.app.show.relations) this.drawRelations();
    // תצוגה מקדימה
    if (this.tool === 'lskpattern' || this.tool === 'cskpattern') {
      const G = [];
      const ents = this.selEnts().filter((e) => e.t !== 'point');
      for (const tr of this.patternTransforms()) for (const e of ents) {
        const pl = sk.polyline(e, 64).map(([x, y]) => tr.f(x, y));
        for (let i = 0; i < pl.length - 1; i++) G.push(...this.W(...pl[i]), ...this.W(...pl[i + 1]));
      }
      if (G.length) v.groups.active.add(v.segs(G, 0x8b5cf6, 1.8, { dashed: true, dash: 6, gap: 3, order: 5 }));
      if (this.tool === 'cskpattern') { const c = sk.pt(this.toolOpts.cpCenter) || sk.pt('O'); v.label('sk:cpc', '', this.W(c.x, c.y), 'lbl snap pt sel'); }
    }
    const pv = this.preview;
    if (pv && this.tool) {
      const P = [];
      for (const s of pv.segs) P.push(...this.W(s[0], s[1]), ...this.W(s[2], s[3]));
      if (P.length) v.groups.active.add(v.segs(P, this.isCons() ? 0x3a5fc0 : COLORS.under, 2, { dashed: this.isCons(), order: 5 }));
      const G = [];
      for (const s of pv.guides) G.push(...this.W(s[0], s[1]), ...this.W(s[2], s[3]));
      if (G.length) v.groups.active.add(v.segs(G, 0x5b8de0, 1, { dashed: true, dash: 3, gap: 3, order: 5 }));
      for (const [i, q] of pv.pts.entries()) v.label('sk:pv' + i, q[2] === 'mid' ? '◁▷' : q[2] === 'on' ? '◇' : '', this.W(q[0], q[1]), 'lbl snap' + (q[2] === 'pt' || !q[2] ? ' pt' : ''));
      if (pv.label && pv.cursor) v.label('sk:pvl', pv.label.text + (pv.hv ? ' ' + (pv.hv === 'h' ? '—' : '|') : ''), this.W(pv.cursor[0], pv.cursor[1]), 'lbl cursorlbl');
      if (pv.dim) this.drawDim(pv.dim, true);
    }
    if (this.tool === 'smartDim' && this.ts.items) for (const it of this.ts.items) {
      if (it.k === 'e') { const e = sk.ent(it.id); const pl = sk.polyline(e, 64); const P = []; for (let i = 0; i < pl.length - 1; i++) P.push(...this.W(...pl[i]), ...this.W(...pl[i + 1])); v.groups.active.add(v.segs(P, COLORS.sel, 3, { order: 5 })); }
      else { const p = sk.pt(it.id); v.label('sk:si' + it.id, '', this.W(p.x, p.y), 'lbl snap pt sel'); }
    }
    if (this.drag && this.drag.kind === 'box') {
      const { start: a, cur: b } = this.drag;
      const c = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]].map(([x, y]) => this.W(x, y));
      v.groups.active.add(v.segs([...c[0], ...c[1], ...c[1], ...c[2], ...c[2], ...c[3], ...c[3], ...c[0]], 0x2f86ff, 1.2, { dashed: true, dash: 5, gap: 3, depthTest: false }));
    }
    v.endLabels('sk');
    v.render();
  }
  dimText(c) { return dimText(c); }
  drawDim(c, isPreview) {
    const v = this.view;
    const g = dimGeometry(this.sk, c, v.wpp); if (!g) return;
    const ar = v.wpp * 9;
    const pos = [];
    for (const l of g.lines) pos.push(...this.W(l[0], l[1]), ...this.W(l[2], l[3]));
    for (const [tip, d] of g.arrows) { const { b0, b1 } = arrowSegs(tip, d, ar); pos.push(...this.W(...tip), ...this.W(...b0), ...this.W(...tip), ...this.W(...b1), ...this.W(...b0), ...this.W(...b1)); }
    const sel = this.sel.has('c:' + c.id);
    const color = sel ? COLORS.sel : c.driven ? COLORS.driven : isPreview ? 0x5070a0 : COLORS.dim;
    if (pos.length) v.groups.active.add(v.segs(pos, color, 1.2, { order: 5 }));
    const key = isPreview ? 'sk:dpv' : 'sk:d:' + c.id;
    v.label(key, g.text, this.W(g.lp[0], g.lp[1]), 'lbl dimlbl' + (sel ? ' sel' : '') + (c.driven ? ' driven' : '') + (isPreview ? ' pv' : ''), isPreview ? null : (el) => this.bindDimLabel(el, c.id));
  }
  bindDimLabel(el, cid) {
    let start = null, moved = false, lastTap = 0;
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const c = this.sk.cons.find((x) => x.id === cid); if (!c) return;
      start = { x: e.clientX, y: e.clientY, off: [...(c.off || [0, 0])], p0: this.view.toPlane(this.frame, e.clientX - this.view.canvas.getBoundingClientRect().left, e.clientY - this.view.canvas.getBoundingClientRect().top) };
      moved = false;
    });
    el.addEventListener('pointermove', (e) => {
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) moved = true;
      if (!moved) return;
      const r = this.view.canvas.getBoundingClientRect();
      const p = this.view.toPlane(this.frame, e.clientX - r.left, e.clientY - r.top);
      const c = this.sk.cons.find((x) => x.id === cid); if (!c || !p || !start.p0) return;
      c.off = [start.off[0] + p[0] - start.p0[0], start.off[1] + p[1] - start.p0[1]];
      this.draw();
    });
    el.addEventListener('pointerup', () => {
      if (!start) return; start = null;
      if (moved) { this.dirty = true; return; }
      const now = performance.now();
      if (this.tool === 'smartDim' || now - lastTap < 400 || !this.tool) {
        // הקשה: בחירה; הקשה כפולה/עם כלי מידה — שינוי ערך
        const c = this.sk.cons.find((x) => x.id === cid);
        if (now - lastTap < 400 || this.tool === 'smartDim' || (this.sel.has('c:' + cid))) { if (c && !c.driven) this.openModify(cid); else if (c && c.driven) this.app.toast(t('driven')); }
        else { this.sel.clear(); this.sel.add('c:' + cid); this.draw(); this.showProps(); }
      }
      lastTap = now;
    });
  }
  drawRelations() {
    const sk = this.sk; const v = this.view;
    const count = new Map();
    const place = (key, base) => { const n = count.get(key) || 0; count.set(key, n + 1); const off = v.wpp * (14 + n * 16); return [base[0] + off * 0.7, base[1] - off * 0.7]; };
    for (const c of sk.cons) {
      if (isDim(c)) continue;
      const g = REL_GLYPH[c.t]; if (!g) continue;
      let base, key;
      if (c.l) { base = mid(sk, sk.ent(c.l)); key = c.l; }
      else if (c.l1) { base = mid(sk, sk.ent(c.l1)); key = c.l1; }
      else if (c.p) { const p = sk.pt(c.p); base = [p.x, p.y]; key = c.p; }
      else if (c.t === 'equal' && c.e2) { base = mid(sk, sk.ent(c.e2)); key = c.e2; }
      else if (c.e1) { base = mid(sk, sk.ent(c.e1)); key = c.e1; }
      else if (c.a) { const p = sk.pt(c.a); base = [p.x, p.y]; key = c.a; }
      if (!base) continue;
      const q = place(key, base);
      const sel = this.sel.has('c:' + c.id);
      const bad = sk.status.bad && sk.status.bad.has(c.id);
      v.label('sk:r:' + c.id, g, this.W(q[0], q[1]), 'lbl rel' + (sel ? ' sel' : '') + (bad ? ' bad' : ''), (el) => {
        el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
        el.addEventListener('pointerup', (e) => { e.stopPropagation(); const k = 'c:' + c.id; if (this.sel.has(k)) this.sel.delete(k); else this.sel.add(k); this.draw(); this.showProps(); });
      });
      if (c.l2 && !['angle'].includes(c.t)) { const q2 = place(c.l2, mid(sk, sk.ent(c.l2))); v.label('sk:r2:' + c.id, g, this.W(q2[0], q2[1]), 'lbl rel' + (sel ? ' sel' : '')); }
      if (c.e2 && c.t !== 'tangentLC' && c.t !== 'equal') { const e = sk.ent(c.e2); const pl = sk.polyline(e, 8); const m = pl[Math.floor(pl.length / 4)]; const q2 = place(c.e2, m); v.label('sk:r2:' + c.id, g, this.W(q2[0], q2[1]), 'lbl rel' + (sel ? ' sel' : '')); }
    }
  }

  // ---------- מנהל מאפיינים בסקיצה ----------
  showToolPM() {
    const app = this.app;
    const tool = this.tool;
    app.openPM({
      title: t(tool), icon: tool, sketch: true, noOk: false, flyout: false,
      onOk: () => { if (['lskpattern', 'cskpattern'].includes(tool)) this.applySketchPattern(); this.setTool(null); return false; },
      onCancel: () => { this.cancelTool(); this.tool = null; this.app.renderCmd(); this.draw(); },
      msg: null,
      render: () => {
        const out = [];
        const o = this.toolOpts; const he = getLang() === 'he';
        const redraw = (fn) => (v) => { fn(v); this.draw(); };
        if (tool === 'lskpattern' || tool === 'cskpattern') {
          const n = this.selEnts().filter((e) => e.t !== 'point').length;
          out.push(app.group(he ? 'ישויות לשכפול' : 'Entities to Pattern', h('div', { cls: 'sb-empty', dir: 'auto' }, n ? `${n} ${he ? 'ישויות נבחרו' : 'entities selected'}` : (he ? 'הקש על ישויות בסקיצה כדי לבחור' : 'Tap sketch entities to select them'))));
        }
        if (tool === 'lskpattern') {
          out.push(app.group(t('dir1'), app.num(t('instances'), o.lpN, redraw((v) => (o.lpN = v)), { unit: '', min: 1, int: true }), app.num(t('spacing'), o.lpS, redraw((v) => (o.lpS = v)), { icon: 'smartDim' }), app.num(t('angle'), o.lpA, redraw((v) => (o.lpA = v)), { unit: '°', step: 15 })));
          out.push(app.group(t('dir2'), app.check(t('dir2'), o.lp2, (v) => { o.lp2 = v; this.draw(); app.renderPM(); }),
            o.lp2 ? [app.num(t('instances'), o.lpN2, redraw((v) => (o.lpN2 = v)), { unit: '', min: 1, int: true }), app.num(t('spacing'), o.lpS2, redraw((v) => (o.lpS2 = v)), {}), app.num(t('angle'), o.lpA2, redraw((v) => (o.lpA2 = v)), { unit: '°', step: 15 })] : null));
        }
        if (tool === 'cskpattern') {
          const cname = o.cpCenter === 'O' ? t('origin') : t('point') + ' ' + o.cpCenter.slice(1);
          out.push(app.group(he ? 'מרכז' : 'Center', h('div', { cls: 'prow' }, h('span', { cls: 'sb-i', dir: 'auto' }, cname),
            h('button', { cls: 'btn sm' + (this.ts.pickCenter ? ' on' : ''), onclick: () => { this.ts.pickCenter = !this.ts.pickCenter; app.renderPM(); this.app.setMsg(he ? 'הקש על נקודה שתהיה המרכז' : 'Tap a point to use as the center'); } }, he ? 'בחר נקודה' : 'Pick point'))));
          out.push(app.group(t('parameters'), app.num(t('instances'), o.cpN, redraw((v) => (o.cpN = v)), { unit: '', min: 2, int: true }), app.num(t('angle'), o.cpAng, redraw((v) => (o.cpAng = v)), { unit: '°', min: 1, max: 360, step: 15 }), app.check(t('equalSpacing'), o.cpEq, (v) => { o.cpEq = v; this.draw(); })));
        }
        if (tool === 'polygon') out.push(app.group(t('parameters'), app.num(t('sides'), this.toolOpts.sides, (v) => (this.toolOpts.sides = v), { unit: '', min: 3, max: 40, int: true })));
        if (tool === 'skfillet') out.push(app.group(t('parameters'), app.num(t('radius'), this.toolOpts.fr, (v) => (this.toolOpts.fr = v), { min: 0.01, icon: 'skfillet', step: 0.5 })));
        if (['line', 'rect', 'crect', 'circle', 'carc', 'arc3', 'tarc', 'slot', 'polygon'].includes(tool)) out.push(app.group(t('properties'), app.check(t('forConstruction'), this.toolOpts.cons, (v) => (this.toolOpts.cons = v))));
        return out;
      },
    });
    const m = document.querySelector('#pm .pm-msg'); if (m) m.remove();
    this.hint();
  }
  showProps(force) {
    const app = this.app;
    if (this.tool) return;
    const es = this.selEnts(), ps = this.selPts(), cs = this.selCons().map((id) => this.sk.cons.find((c) => c.id === id)).filter(Boolean);
    if (!es.length && !ps.length && !cs.length && !force) { if (app.pm) app.closePM(true); app.leftTab('tree'); app.renderCorner(); return; }
    app.openPM({
      title: es.length + ps.length + cs.length ? t('properties') : t('addRel'), icon: 'addRel', sketch: true, sketchProps: true, flyout: false,
      onOk: () => { this.sel.clear(); this.draw(); app.closePM(true); app.leftTab('tree'); app.renderCorner(); return false; },
      onCancel: () => { this.sel.clear(); this.draw(); },
      render: () => this.propsContent(),
    });
  }
  propsContent() {
    const app = this.app; const sk = this.sk;
    const es = this.selEnts(), ps = this.selPts();
    const cs = this.selCons().map((id) => sk.cons.find((c) => c.id === id)).filter(Boolean);
    const out = [];
    const name = (e) => ({ line: e.cons ? t('centerline') : t('line'), circle: t('circle'), arc: t('carc'), point: t('point') }[e.t] || e.t) + ' ' + e.id.slice(1);
    const list = h('div', { cls: 'selbox' });
    for (const e of es) list.append(h('div', { cls: 'sb-i' }, name(e)));
    for (const p of ps) list.append(h('div', { cls: 'sb-i' }, (p === 'O' ? t('origin') : t('point') + ' ' + p.slice(1))));
    for (const c of cs) list.append(h('div', { cls: 'sb-i' }, this.consName(c)));
    if (!es.length && !ps.length && !cs.length) list.append(h('div', { cls: 'sb-empty' }, getLang() === 'he' ? 'בחר ישויות בסקיצה' : 'Select sketch entities'));
    out.push(app.group(t('selected'), list));
    // יחסים קיימים
    const ids = new Set([...es.map((e) => e.id), ...ps]);
    const existing = sk.cons.filter((c) => { const r = sk.consRefs(c); return r.ents.some((x) => ids.has(x)) || r.pts.some((x) => ids.has(x)); });
    if (existing.length || cs.length) {
      const box = h('div', { cls: 'selbox rels' });
      for (const c of [...new Set([...existing, ...cs])]) {
        const bad = sk.status.bad && sk.status.bad.has(c.id);
        box.append(h('div', { cls: 'sb-i' + (bad ? ' bad' : '') }, h('span', { cls: 'relg' }, isDim(c) ? '↔' : REL_GLYPH[c.t] || '•'), h('span', {}, this.consName(c)),
          h('button', { cls: 'sb-x', title: t('delete'), onclick: () => { this.push(); sk.data.cons = sk.cons.filter((x) => x.id !== c.id); this.sel.delete('c:' + c.id); this.commit(); app.renderPM(); } }, '✕')));
      }
      out.push(app.group(t('existingRel'), box, h('div', { cls: 'pstat st-' + sk.status.state }, t(sk.status.state))));
    }
    // הוספת יחסים
    const rels = this.applicableRelations(es, ps);
    if (rels.length) {
      const g = h('div', { cls: 'relbtns' });
      for (const r of rels) g.append(h('button', { cls: 'btn rel-b', onclick: () => this.addRelation(r) }, h('span', { cls: 'relg' }, REL_GLYPH[r.t] || '•'), t(r.label)));
      out.push(app.group(t('addRelations'), g));
    }
    if (es.length) {
      const lines = es.filter((e) => e.t !== 'point');
      if (lines.length) out.push(app.group(t('properties'), app.check(t('forConstruction'), lines.every((e) => e.cons), () => this.toggleConstruction())));
      if (es.length === 1) {
        const e = es[0]; const row = (k, v) => h('div', { cls: 'mrow' }, h('span', {}, k), h('b', { dir: 'ltr' }, v));
        if (e.t === 'line') { const a = sk.pt(e.a), b = sk.pt(e.b); out.push(app.group(t('parameters'), row(t('length'), fmt(Math.hypot(b.x - a.x, b.y - a.y), 3)), row(t('angle'), fmt(Math.atan2(b.y - a.y, b.x - a.x) / DEG, 2) + '°'))); }
        if (e.t === 'circle' || e.t === 'arc') { const c = sk.pt(e.c); out.push(app.group(t('parameters'), row(t('radius'), fmt(sk.radius(e), 3)), row('X, Y', `${fmt(c.x, 3)}, ${fmt(c.y, 3)}`))); }
      }
    }
    if (ps.length === 1 && ps[0] !== 'O') { const p = sk.pt(ps[0]); out.push(app.group(t('parameters'), h('div', { cls: 'mrow' }, h('span', {}, 'X, Y'), h('b', { dir: 'ltr' }, `${fmt(p.x, 3)}, ${fmt(p.y, 3)}`)))); }
    out.push(h('div', { cls: 'prow' }, h('button', { cls: 'btn', onclick: () => this.deleteSel() }, '🗑 ' + t('delete'))));
    return out;
  }
  consName(c) {
    const m = { dist: t('distance'), pldist: t('distance'), lldist: t('distance'), diam: t('diameter'), rad: t('radius'), angle: t('angle'), tangentLC: t('tangent'), tangentCC: t('tangent'), horizontalPts: t('horizontal'), verticalPts: t('vertical'), onLine: t('coincident'), onCircle: t('coincident') };
    return (m[c.t] || t(c.t)) + (isDim(c) ? ' = ' + this.dimText(c) : '');
  }
  applicableRelations(es, ps) {
    const L = es.filter((e) => e.t === 'line'), C = es.filter((e) => e.t === 'circle' || e.t === 'arc');
    const P = [...ps, ...es.filter((e) => e.t === 'point').map((e) => e.p)];
    const out = [];
    const n = es.length + ps.length;
    if (L.length === 1 && n === 1) out.push({ t: 'horizontal', label: 'horizontal', l: L[0].id }, { t: 'vertical', label: 'vertical', l: L[0].id }, { t: 'fixent', label: 'fix' });
    if (L.length >= 2 && C.length === 0 && P.length === 0) {
      out.push({ t: 'horizontal', label: 'horizontal', many: true }, { t: 'vertical', label: 'vertical', many: true });
      out.push({ t: 'parallel', label: 'parallel' }, { t: 'equal', label: 'equal', kind: 'len' });
      if (L.length === 2) out.push({ t: 'perpendicular', label: 'perpendicular' }, { t: 'collinear', label: 'collinear' });
    }
    if (C.length >= 2 && n === C.length) out.push({ t: 'equal', label: 'equal', kind: 'rad' }, { t: 'concentric', label: 'concentric' }, ...(C.length === 2 ? [{ t: 'tangentCC', label: 'tangent' }] : []));
    if (C.length === 1 && n === 1) out.push({ t: 'fixent', label: 'fix' });
    if (L.length === 1 && C.length === 1 && n === 2) out.push({ t: 'tangentLC', label: 'tangent' });
    if (P.length === 1 && L.length === 1 && n === 2) out.push({ t: 'onLine', label: 'coincident' }, { t: 'midpoint', label: 'midpoint' });
    if (P.length === 1 && C.length === 1 && n === 2) out.push({ t: 'onCircle', label: 'coincident' }, { t: 'atCenter', label: 'concentric' });
    if (P.length === 2 && n === 2) out.push({ t: 'horizontalPts', label: 'horizontal' }, { t: 'verticalPts', label: 'vertical' }, { t: 'merge', label: 'coincident' });
    if (P.length === 2 && L.length === 1 && n === 3) out.push({ t: 'symmetric', label: 'symmetric' });
    if (P.length >= 1 && n === P.length && !P.includes('O')) out.push({ t: 'fix', label: 'fix' });
    return out;
  }
  addRelation(r) {
    const sk = this.sk;
    const es = this.selEnts(), ps = this.selPts();
    const L = es.filter((e) => e.t === 'line'), C = es.filter((e) => e.t === 'circle' || e.t === 'arc');
    const P = [...ps, ...es.filter((e) => e.t === 'point').map((e) => e.p)];
    const list = [];
    switch (r.t) {
      case 'horizontal': case 'vertical': (r.l ? [r.l] : L.map((e) => e.id)).forEach((l) => list.push({ t: r.t, l })); break;
      case 'parallel': case 'perpendicular': case 'collinear': for (let i = 1; i < L.length; i++) list.push({ t: r.t, l1: L[0].id, l2: L[i].id }); break;
      case 'equal': { const arr = r.kind === 'len' ? L : C; for (let i = 1; i < arr.length; i++) list.push({ t: 'equal', e1: arr[0].id, e2: arr[i].id, kind: r.kind }); break; }
      case 'concentric': for (let i = 1; i < C.length; i++) list.push({ t: 'concentric', e1: C[0].id, e2: C[i].id }); break;
      case 'tangentCC': { const [a, b] = C; const c1 = sk.pt(a.c), c2 = sk.pt(b.c); const d = Math.hypot(c1.x - c2.x, c1.y - c2.y); const r1 = sk.radius(a), r2 = sk.radius(b); list.push({ t: 'tangentCC', e1: a.id, e2: b.id, internal: Math.abs(d - Math.abs(r1 - r2)) < Math.abs(d - (r1 + r2)) }); break; }
      case 'tangentLC': list.push({ t: 'tangentLC', l: L[0].id, e: C[0].id }); break;
      case 'onLine': list.push({ t: 'onLine', p: P[0], l: L[0].id }); break;
      case 'midpoint': list.push({ t: 'midpoint', p: P[0], l: L[0].id }); break;
      case 'onCircle': list.push({ t: 'onCircle', p: P[0], e: C[0].id }); break;
      case 'atCenter': return this.mergePoints(C[0].c, P[0]);
      case 'horizontalPts': case 'verticalPts': list.push({ t: r.t, a: P[0], b: P[1] }); break;
      case 'merge': return this.mergePoints(P[0], P[1]);
      case 'symmetric': list.push({ t: 'symmetric', a: P[0], b: P[1], l: L[0].id }); break;
      case 'fix': P.forEach((p) => { const q = sk.pt(p); list.push({ t: 'fix', p, x: q.x, y: q.y }); }); break;
      case 'fixent': es.forEach((e) => sk.entPoints(e).forEach((p) => { if (p === 'O') return; const q = sk.pt(p); list.push({ t: 'fix', p, x: q.x, y: q.y }); })); break;
    }
    this.push();
    let rejected = 0;
    for (const c of list) {
      const test = { ...c };
      const backup = JSON.stringify(sk.data);
      sk.addCons(test);
      const ok = sk.solve();
      if (!ok) { this.feat.data = JSON.parse(backup); this.sk = new Sketch(this.feat.data); rejected++; }
    }
    if (rejected) this.app.toast(t('relOver'));
    this.commit();
    this.app.renderPM();
  }
  mergePoints(keep, drop) {
    const sk = this.sk;
    if (drop === 'O') [keep, drop] = [drop, keep];
    if (keep === drop) return;
    this.push();
    for (const e of sk.entities) for (const k of ['a', 'b', 'c', 'p']) if (e[k] === drop) e[k] = keep;
    for (const c of sk.cons) for (const k of ['a', 'b', 'p']) if (c[k] === drop) c[k] = keep;
    sk.data.cons = sk.cons.filter((c) => !(c.a !== undefined && c.a === c.b));
    sk.deleteItems([], [], []);
    sk.reindex();
    this.sel.clear();
    if (!sk.solve()) this.app.toast(t('relOver'));
    this.commit(); this.showProps();
  }
}

// ---------- גאומטריה דו-ממדית ----------
function norm2(v) { const L = Math.hypot(v[0], v[1]) || 1; return [v[0] / L, v[1] / L]; }
function cross2(a, b, c) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
function circ3(a, b, c) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const ux = ((a.x * a.x + a.y * a.y) * (b.y - c.y) + (b.x * b.x + b.y * b.y) * (c.y - a.y) + (c.x * c.x + c.y * c.y) * (a.y - b.y)) / d;
  const uy = ((a.x * a.x + a.y * a.y) * (c.x - b.x) + (b.x * b.x + b.y * b.y) * (a.x - c.x) + (c.x * c.x + c.y * c.y) * (b.x - a.x)) / d;
  return { x: ux, y: uy, r: Math.hypot(a.x - ux, a.y - uy) };
}
function mid(sk, e) {
  if (e.t === 'line') { const a = sk.pt(e.a), b = sk.pt(e.b); return [(a.x + b.x) / 2, (a.y + b.y) / 2]; }
  const pl = sk.polyline(e, 16); return pl[Math.floor(pl.length / 2)];
}
function foot(sk, lid, q) {
  const l = sk.ent(lid); const a = sk.pt(l.a), b = sk.pt(l.b);
  const dx = b.x - a.x, dy = b.y - a.y; const tt = ((q[0] - a.x) * dx + (q[1] - a.y) * dy) / (dx * dx + dy * dy || 1);
  return [a.x + tt * dx, a.y + tt * dy];
}
function dirOf(sk, lid, s = 1) { const l = sk.ent(lid); const a = sk.pt(l.a), b = sk.pt(l.b); return [(b.x - a.x) * s, (b.y - a.y) * s]; }
function lineX(sk, e1, e2) {
  const a = sk.pt(e1.a), b = sk.pt(e1.b), c = sk.pt(e2.a), d = sk.pt(e2.b);
  const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(den) < 1e-12) return null;
  const tt = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / den;
  return [a.x + tt * (b.x - a.x), a.y + tt * (b.y - a.y)];
}
function $sbXY(p) { const el = document.getElementById('sbXY'); if (el) el.textContent = `${fmt(p[0], 2)}mm  ${fmt(p[1], 2)}mm  0mm`; }
