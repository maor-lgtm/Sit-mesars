// Forma — ציור סקיצות ישיר על כל מישור/פאה, הצמדות, ומידות שאפשר להקליד
import { v3, edgeCircles } from './geo.js';
import { GROUND, toWorld, toLocal, frameFor, sameFrame, curvePts, arc3, arcEnds } from './kernel.js';
import { THREE } from './scene.js';
import { fmt } from './app.js';
import { solveSketch } from './solver.js';

const SK_NAMES = (doc) => { let n = 1; while (doc.sketches.some((s) => s.name === 'Sketch ' + n)) n++; return 'Sketch ' + n; };
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const niceInc = (x) => { const p = Math.pow(10, Math.floor(Math.log10(x))); const m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };

export function installDraw(P) {
  // ---------- מישור הציור לפי המקום שבו התחלת ----------
  P.planeAt = function (ev) {
    const S = this.scene;
    const hit = S.pickBody(ev.sx, ev.sy);
    const reg = S.pickRegion(ev.sx, ev.sy);
    if (reg && (!hit || reg.depth <= hit.depth + S.wpp * 3)) return { frame: reg.sk.frame, bodyId: reg.sk.bodyId || null };
    // התחלה במרכז של חור/עיגול (שם אין פאה מתחת לעט): מציירים על מישור השפה של העיגול
    const cc = this.circleCenterAt(ev);
    if (cc && (!hit || !hit.info.planar || cc.depth <= hit.depth + S.wpp * 3)) return { frame: cc.frame, bodyId: cc.bodyId };
    // סריקת שטח: ציור על קיר/רצפה סרוקים (כשהם לפני הגוף)
    if (this._scanViews && this._scanViews.size) {
      const sp = this.scanSketchPlane(ev);
      if (sp && (!hit || sp.depth < hit.depth - S.wpp * 2)) return { frame: sp.ground ? GROUND : sp.frame, bodyId: null };
    }
    if (hit && hit.info.planar) return { frame: frameFor(hit.info.normal, hit.point), bodyId: hit.bodyId };
    const vd = S.viewDir();
    // פאה מעוגלת: מישור מול המבט דרך הנקודה שנגעו בה
    if (hit) return { frame: frameFor([vd.x, vd.y, vd.z], hit.point), bodyId: null };
    // אחרי Normal To (והמבט עדיין ישר): המישור של הפאה/הסקיצה
    const nf = S.normalFrame; if (nf && Math.abs(vd.x * nf.n[0] + vd.y * nf.n[1] + vd.z * nf.n[2]) > 0.999) return { frame: nf, bodyId: null };
    const g = S.toPlane(GROUND, ev.sx, ev.sy);
    if (g && !g.grazing) return { frame: GROUND, bodyId: null };
    return { frame: frameFor([vd.x, vd.y, vd.z], S.target.toArray()), bodyId: null };
  };
  // מרכז עיגול של גוף ליד נקודת המגע (בפיקסלים), הקרוב ביותר למצלמה
  P.circleCenterAt = function (ev) {
    const S = this.scene; const tol = ev.type === 'touch' ? 22 : 14; const vd = S.viewDir(); const V = [vd.x, vd.y, vd.z];
    let best = null;
    for (const bv of S.bodyViews.values()) {
      if (!bv._circles) { try { bv._circles = edgeCircles(bv.edges); } catch (e) { bv._circles = []; } }
      for (const ci of bv._circles) {
        if (Math.abs(v3.dot(ci.ax, V)) < 0.05) continue; // עיגול שנראה מהצד — אין מישור נוח לצייר עליו
        const q = S.project(ci.c); const d = Math.hypot(q[0] - ev.sx, q[1] - ev.sy); if (d > tol) continue;
        const depth = S.depth(ci.c);
        if (!best || depth < best.depth - S.wpp * 2 || (Math.abs(depth - best.depth) <= S.wpp * 2 && d < best.d)) best = { ci, d, depth, bodyId: bv.id };
      }
    }
    if (!best) return null;
    const n = v3.dot(best.ci.ax, V) < 0 ? v3.mul(best.ci.ax, -1) : best.ci.ax; // viewDir: מהמטרה אל המצלמה — הנורמל פונה אל המצלמה, כמו נורמל של הפאה
    const ex = this.doc.sketches.find((s) => sameFrame(s.frame, frameFor(n, best.ci.c)));
    return { frame: ex ? ex.frame : frameFor(n, best.ci.c), bodyId: best.bodyId, depth: best.depth };
  };
  P.beginDraw = function (ev, tool, dragMode) {
    const pl = this.planeAt(ev);
    if (!pl) { this.toast('Draw on a flat face or on the grid'); return false; }
    let sk = this.doc.sketches.find((s) => sameFrame(s.frame, pl.frame));
    let skNew = false;
    if (!sk) { sk = { id: this.newId('s'), name: SK_NAMES(this.doc), frame: { ...pl.frame }, curves: [], bodyId: pl.bodyId, groups: {} }; skNew = true; }
    this.draw = { tool, sk, skNew, frame: sk.frame, pts: [], cur: null, dragMode, sides: this.lastSides || 6 };
    this.lastSk = { id: sk.id, frame: sk.frame };
    if (!this.sketchMode) { this.sketchMode = true; this.renderToolbar(); }
    const s = this.snap(ev, null); if (!s) { this.draw = null; return false; }
    this.draw.pts = [s.p]; this.draw.cur = s.p; this.draw.chain0 = s.p; this.draw.snapInfo = s;
    this.hov = null; this.refreshHL();
    this.renderDraft(); this.refreshUI();
    return true;
  };
  P.endDraw = function () {
    if (!this.draw) return;
    this.draw = null; this.scene.clear('draft'); this.scene.beginLabels('dr:'); this.scene.endLabels('dr:');
    if (this.sketchMode && !this.tool && !this.op) this.tool = 'line'; // נכנסנו לסקיצה מציור בעיפרון — ממשיכים עם כלי הקו
    this.setHint(this.toolHint()); this.refreshUI();
  };

  // ---------- הצמדה ----------
  P.snapCands = function (frame, sk) {
    const pts = []; const lines = [];
    const eps = 1e-3 * Math.max(1, this.modelSize());
    const add = (p, kind) => pts.push({ p, kind });
    // ראשית
    const o = toLocal(frame, [0, 0, 0]); if (Math.abs(o[2]) < eps) add([o[0], o[1]], 'origin');
    if (sk) for (const c of sk.curves) {
      if (c.t === 'line') { add(c.a, 'end'); add(c.b, 'end'); add([(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2], 'mid'); lines.push([c.a, c.b]); }
      else if (c.t === 'circle') { add(c.c, 'center'); for (let k = 0; k < 4; k++) add([c.c[0] + c.r * Math.cos(k * Math.PI / 2), c.c[1] + c.r * Math.sin(k * Math.PI / 2)], 'quad'); const P2 = curvePts(c); for (let i = 0; i + 1 < P2.length; i++) lines.push([P2[i], P2[i + 1]]); }
      else if (c.t === 'arc') { add(c.c, 'center'); const [a, b] = arcEnds(c); add(a, 'end'); add(b, 'end'); const P2 = curvePts(c); for (let i = 0; i + 1 < P2.length; i++) lines.push([P2[i], P2[i + 1]]); }
      else if (c.t === 'spline') { add(c.pts[0], 'end'); add(c.pts[c.pts.length - 1], 'end'); for (let i = 0; i + 1 < c.pts.length; i++) lines.push([c.pts[i], c.pts[i + 1]]); }
    }
    // קודקודים וצלעות של גופים שנמצאים על המישור
    for (const bv of this.scene.bodyViews.values()) {
      const s = bv.edges; const seen = new Set();
      // עיגולים וקשתות של הגוף: נקודת מרכז (גם מוטלת על המישור) ו-4 רבעים, בלי נקודות הקטעים הישרים שמרכיבים אותם
      if (!bv._circles) { try { bv._circles = edgeCircles(s); } catch (e) { bv._circles = []; } }
      for (const ci of bv._circles) {
        if (Math.abs(v3.dot(ci.ax, frame.n)) < 0.999) continue;
        const C = toLocal(frame, ci.c); add([C[0], C[1]], 'center');
        for (const q of ci.pts) { const Q = toLocal(frame, q); seen.add(Math.round(Q[0] * 1000) + ',' + Math.round(Q[1] * 1000)); }
        if (ci.closed) for (let k = 0; k < 4; k++) add([C[0] + ci.r * Math.cos(k * Math.PI / 2), C[1] + ci.r * Math.sin(k * Math.PI / 2)], 'quad');
        else { const A = toLocal(frame, ci.pts[0]), B = toLocal(frame, ci.pts[ci.pts.length - 1]); add([A[0], A[1]], 'end'); add([B[0], B[1]], 'end'); }
      }
      for (let i = 0; i < s.length / 6; i++) {
        const A = toLocal(frame, [s[i * 6], s[i * 6 + 1], s[i * 6 + 2]]), B = toLocal(frame, [s[i * 6 + 3], s[i * 6 + 4], s[i * 6 + 5]]);
        if (Math.abs(A[2]) < eps && Math.abs(B[2]) < eps) lines.push([[A[0], A[1]], [B[0], B[1]]]);
        for (const Q of [A, B]) { if (Math.abs(Q[2]) > eps) continue; const k = Math.round(Q[0] * 1000) + ',' + Math.round(Q[1] * 1000); if (seen.has(k)) continue; seen.add(k); add([Q[0], Q[1]], 'vertex'); }
      }
      // פינות של הגוף שלא על המישור — מוטלות עליו (כמו מבט ישר), כדי שאפשר להתחיל/לסיים ציור בדיוק מול פינה
      if (s.length / 6 < 1500) for (let i = 0; i < s.length / 3; i++) {
        const Q = toLocal(frame, [s[i * 3], s[i * 3 + 1], s[i * 3 + 2]]); if (Math.abs(Q[2]) <= eps) continue;
        const k = Math.round(Q[0] * 1000) + ',' + Math.round(Q[1] * 1000); if (seen.has(k)) continue; seen.add(k); add([Q[0], Q[1]], 'vertex');
      }
    }
    return { pts, lines };
  };
  P.snap = function (ev, anchor) {
    const D = this.draw; const S = this.scene; const f = D.frame;
    const q = S.toPlane(f, ev.sx, ev.sy); if (!q) return null;
    if (!D.cands) D.cands = this.snapCands(f, D.sk);
    const cands = [...D.cands.pts, ...D.pts.slice(0, -1).map((p) => ({ p, kind: 'end' })), ...(D.chain0 ? [{ p: D.chain0, kind: 'end' }] : [])];
    const tolPx = ev.type === 'touch' ? 22 : 14; const wpp = S.wpp;
    const scr = (p) => S.project(toWorld(f, p[0], p[1]));
    let best = null, bd = tolPx;
    for (const c of cands) { const s = scr(c.p); const d = Math.hypot(s[0] - ev.sx, s[1] - ev.sy); if (d < bd - (c.kind === 'mid' ? 3 : 0)) { bd = d; best = c; } }
    const guides = [];
    if (best) { const bp = [...best.p]; guides.push([bp, [bp[0] + 1, bp[1]]], [bp, [bp[0], bp[1] + 1]]); return { p: bp, kind: best.kind, guides }; }
    let p = [q.x, q.y];
    const inc = niceInc(wpp * 7);
    // הצמדה לעקומה
    let onLine = null, ld = tolPx * wpp * 0.8;
    for (const [a, b] of D.cands.lines) { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; if (!L2) continue; let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2; t = Math.max(0, Math.min(1, t)); const x = a[0] + t * dx, y = a[1] + t * dy; const d = Math.hypot(p[0] - x, p[1] - y); if (d < ld) { ld = d; onLine = [x, y]; } }
    if (anchor) {
      const dx = p[0] - anchor[0], dy = p[1] - anchor[1]; const L = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx); const deg = ((ang * 180) / Math.PI + 360) % 90;
      if (L > wpp * 10 && (deg < 3.5 || deg > 86.5)) {
        const horiz = Math.abs(dx) > Math.abs(dy);
        if (onLine && (horiz ? Math.abs(onLine[1] - anchor[1]) < wpp * 2 : Math.abs(onLine[0] - anchor[0]) < wpp * 2)) return { p: onLine, kind: 'on', guides };
        const gs = S.gridStep || niceInc(wpp * 25); const gt = wpp * (ev.type === 'touch' ? 12 : 8);
        const sn = (v, a0) => { const g = Math.round(v / gs) * gs; return Math.abs(g - v) < gt ? g : a0 + Math.round((v - a0) / inc) * inc; };
        if (horiz) p = [sn(p[0], anchor[0]), anchor[1]]; else p = [anchor[0], sn(p[1], anchor[1])];
        if (onLine) { /* חיתוך עם קו קיים בכיוון הזה */ const hitp = this.rayHitLines(anchor, horiz ? [Math.sign(dx), 0] : [0, Math.sign(dy)], D.cands.lines, p, wpp * tolPx); if (hitp) p = hitp; }
        guides.push([anchor, p]);
        // יישור לפינה קיימת לאורך הכיוון (קו עזר ניצב דרכה)
        { const j = horiz ? 0 : 1; let al = null, ad = wpp * 7;
          for (const c of cands) { const dd = Math.abs(c.p[j] - p[j]); if (dd < ad && d2(c.p, anchor) > 1e-9) { ad = dd; al = c.p; } }
          if (al) { p[j] = al[j]; guides.push([al, horiz ? [al[0], al[1] + 1] : [al[0] + 1, al[1]]]); } }
        return { p, kind: horiz ? 'h' : 'v', guides };
      }
    }
    if (onLine) return { p: onLine, kind: 'on', guides };
    // המשך של קו קיים (מראה לאן הקו ממשיך)
    {
      let ext = null, ed = tolPx * wpp * 0.7;
      for (const [a, b] of D.cands.lines.slice(0, 600)) {
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; if (L2 < (wpp * 6) ** 2) continue;
        const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2; if (t >= 0 && t <= 1) continue;
        const x = a[0] + t * dx, y = a[1] + t * dy; const d = Math.hypot(p[0] - x, p[1] - y);
        if (d < ed) { ed = d; ext = { p: [x, y], seg: [a, b] }; }
      }
      if (ext) { guides.push(ext.seg); return { p: ext.p, kind: 'ext', guides }; }
    }
    // יישור לנקודות קיימות
    let ax = null, ay = null;
    for (const c of cands) { if (Math.abs(c.p[0] - p[0]) < wpp * 6 && (!ax || Math.abs(c.p[1] - p[1]) < Math.abs(ax[1] - p[1]))) ax = c.p; if (Math.abs(c.p[1] - p[1]) < wpp * 6 && (!ay || Math.abs(c.p[0] - p[0]) < Math.abs(ay[0] - p[0]))) ay = c.p; }
    // הצמדה לקווי הרשת כשקרובים אליהם, אחרת עיגול עדין
    const gs = S.gridStep || niceInc(wpp * 25); const gt = wpp * (ev.type === 'touch' ? 12 : 8);
    let gx = 0;
    p = p.map((v) => { const g = Math.round(v / gs) * gs; if (Math.abs(g - v) < gt) { gx++; return g; } return Math.round(v / inc) * inc; });
    if (ax) { p[0] = ax[0]; guides.push([ax, [...p]]); }
    if (ay) { p[1] = ay[1]; guides.push([ay, [...p]]); }
    if (ax) guides[0][1] = [...p]; if (ay) guides[guides.length - 1][1] = [...p];
    return { p, kind: gx === 2 && !ax && !ay ? 'grid' : 'free', guides };
  };
  P.rayHitLines = function (o, d, lines, near, tol) {
    let best = null, bd = tol;
    for (const [a, b] of lines) {
      const ex = b[0] - a[0], ey = b[1] - a[1]; const den = d[0] * ey - d[1] * ex; if (Math.abs(den) < 1e-12) continue;
      const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den; const u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
      if (t <= 0 || u < 0 || u > 1) continue; const p = [o[0] + d[0] * t, o[1] + d[1] * t]; const dd = d2(p, near); if (dd < bd) { bd = dd; best = p; }
    }
    return best;
  };

  // ---------- אירועים ----------
  P.drawTap = function (ev) {
    if (!this.draw) {
      // הקשה על שטח ריק לגמרי (לא גוף, לא סקיצה, לא רשת) = יציאה מהכלי
      const S = this.scene; const g = S.toPlane(GROUND, ev.sx, ev.sy);
      // אצבע על שטח ריק = יציאה (העיפרון מצייר); כל קלט מחוץ לרשת = יציאה
      const offGrid = !g || g.grazing || Math.hypot(g.x - S.target.x, g.y - S.target.y) > S.viewH * 2.2;
      if ((offGrid || ev.type === 'touch') && !S.pickBody(ev.sx, ev.sy) && !S.pickRegion(ev.sx, ev.sy) && !S.pickCurve?.(ev.sx, ev.sy)) { this.cancelAll(); return; }
      this.beginDraw(ev, this.tool, false); return;
    }
    const D = this.draw; const s = this.snap(ev, D.pts[D.pts.length - 1]); if (!s) return;
    this.addPoint(s.p);
  };
  P.drawMove = function (ev) {
    const D = this.draw; const s = this.snap(ev, D.pts[D.pts.length - 1]); if (!s) return;
    D.cur = s.p; D.snapInfo = s; this.renderDraft();
  };
  P.drawHover = function (ev) { if (this.draw && !this.draw.dragMode) this.drawMove(ev); };
  P.drawUp = function (ev) {
    const D = this.draw; if (!D) return;
    D.dragMode = false;
    const p = D.cur; const last = D.pts[D.pts.length - 1];
    if (d2(p, last) < this.scene.wpp * 3) { if (D.pts.length === 1 && (this.tool ? false : true)) this.endDraw(); return; }
    if (D.tool === 'line' && !this.tool) { this.commitCurves([{ t: 'line', a: last, b: p }]); this.endDraw(); return; }
    this.addPoint(p);
    // קו: כל גרירה = קו אחד. כשהעט מורם (גם כשהוא מרחף מעל המסך) לא ממשיכים קו — הקו הבא רק בנגיעה חדשה
    if (this.draw === D && D.tool === 'line') { this.endDraw(); this.refreshAll(); }
  };
  P.shapeClosed = function () {
    this.endDraw(); this.tool = null; this.sel = []; this.softSel = false; this._closedT = performance.now();
    this.setHint('Shape closed · tap a line to move it, or pick a tool to draw'); this.refreshAll();
  };
  P.addPoint = function (p) {
    const D = this.draw; const last = D.pts[D.pts.length - 1]; const tiny = this.scene.wpp * 2;
    switch (D.tool) {
      case 'line':
        if (d2(p, last) < tiny) { this.endDraw(); return; }
        this.commitCurves([{ t: 'line', a: last, b: p }]);
        {
          // צורה נסגרה (חזרנו לנקודת ההתחלה, או לקצה של קו קיים) → העט מפסיק לצייר קווים
          const sk = D.sk; const ends = sk ? sk.curves.filter((c) => c.t === 'line').reduce((n, c) => n + (d2(c.a, p) < tiny ? 1 : 0) + (d2(c.b, p) < tiny ? 1 : 0), 0) : 0;
          if ((D.chain0 && d2(p, D.chain0) < tiny && D.pts.length) || ends >= 2) { this.shapeClosed(); return; }
        }
        D.pts = [p]; D.cands = null; break;
      case 'rect': case 'crect': {
        if (d2(p, last) < tiny) return;
        const [a, b] = D.tool === 'rect' ? [last, p] : [[2 * last[0] - p[0], 2 * last[1] - p[1]], p];
        if (Math.abs(a[0] - b[0]) < tiny || Math.abs(a[1] - b[1]) < tiny) return;
        this.commitRect(a, b, D.tool === 'crect' ? last : null); this.endDraw(); break;
      }
      case 'circle': { const r = d2(p, last); if (r < tiny) return; this.commitCurves([{ t: 'circle', c: last, r }]); this.endDraw(); break; }
      case 'polygon': { const r = d2(p, last); if (r < tiny) return; this.commitPolygon(last, p, D.sides); this.endDraw(); break; }
      case 'arc':
        if (D.pts.length === 1) { if (d2(p, last) < tiny) return; D.pts.push(p); this.setHint('Tap a point on the arc'); break; }
        { const a = arc3(D.pts[0], D.pts[1], p); if (!a) return; this.commitCurves([a]); this.endDraw(); } break;
      case 'slot':
        if (D.pts.length === 1) { if (d2(p, last) < tiny) return; D.pts.push(p); this.setHint('Tap to set the width'); break; }
        this.commitSlot(D.pts[0], D.pts[1], p); this.endDraw(); break;
      case 'spline':
        if (d2(p, last) < tiny) { if (D.pts.length >= 2) this.commitCurves([{ t: 'spline', ctrl: D.pts, pts: catmull(D.pts) }]); this.endDraw(); return; }
        D.pts.push(p); if (d2(p, D.pts[0]) < tiny && D.pts.length > 3) { D.pts[D.pts.length - 1] = [...D.pts[0]]; this.commitCurves([{ t: 'spline', ctrl: D.pts, pts: catmull(D.pts, true) }]); this.endDraw(); return; }
        break;
    }
    this.renderDraft();
  };

  // ---------- שמירת עקומות ----------
  P.commitCurves = function (curves, group) {
    const D = this.draw; const sk = D.sk;
    this.pushUndo();
    D.committed = true;
    if (D.skNew) { this.doc.sketches.push(sk); D.skNew = false; }
    if (sk.hidden) sk.hidden = false;
    const ids = [];
    for (const c of curves) { c.id = this.newId('c'); if (group) c.g = group; sk.curves.push(c); ids.push(c.id); }
    // אילוצים אוטומטיים: קו אופקי/אנכי מדויק
    sk.rules = sk.rules || [];
    for (const c of curves) if (c.t === 'line' && d2(c.a, c.b) > 1e-9) { if (Math.abs(c.a[1] - c.b[1]) < 1e-9) sk.rules.push({ id: this.newId('k'), t: 'h', refs: [c.id] }); else if (Math.abs(c.a[0] - c.b[0]) < 1e-9) sk.rules.push({ id: this.newId('k'), t: 'v', refs: [c.id] }); }
    D.cands = null;
    this.sel = ids.map((cid) => ({ kind: 'curve', skId: sk.id, cid })); this.softSel = true;
    this.refreshSketches(); this.scheduleSave(); this.refreshUI();
  };
  P.commitRect = function (a, b, center) {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    const g = 'g' + this.doc.nid; const D = this.draw;
    D.sk.groups = D.sk.groups || {}; D.sk.groups[g] = { type: 'rect', anchor: center || a, center: !!center };
    const P4 = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    this.commitCurves(P4.map((p, i) => ({ t: 'line', a: p, b: P4[(i + 1) % 4] })), g);
  };
  P.commitPolygon = function (c, p, n) {
    const r = d2(p, c), a0 = Math.atan2(p[1] - c[1], p[0] - c[0]);
    const V = []; for (let i = 0; i < n; i++) V.push([c[0] + r * Math.cos(a0 + (i * 2 * Math.PI) / n), c[1] + r * Math.sin(a0 + (i * 2 * Math.PI) / n)]);
    const g = 'g' + this.doc.nid; this.draw.sk.groups = this.draw.sk.groups || {}; this.draw.sk.groups[g] = { type: 'polygon', c, r, n, a0 };
    this.commitCurves(V.map((q, i) => ({ t: 'line', a: q, b: V[(i + 1) % n] })), g);
  };
  P.commitSlot = function (A, B, p) {
    const L = d2(A, B); const d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L]; const nrm = [-d[1], d[0]];
    const r = Math.max(this.scene.wpp * 2, Math.abs((p[0] - A[0]) * nrm[0] + (p[1] - A[1]) * nrm[1]));
    const off = (q, s) => [q[0] + nrm[0] * r * s, q[1] + nrm[1] * r * s];
    const an = Math.atan2(nrm[1], nrm[0]);
    const g = 'g' + this.doc.nid; this.draw.sk.groups = this.draw.sk.groups || {}; this.draw.sk.groups[g] = { type: 'slot' };
    this.commitCurves([
      { t: 'line', a: off(A, 1), b: off(B, 1) }, { t: 'arc', c: B, r, a0: an - Math.PI, a1: an },
      { t: 'line', a: off(B, -1), b: off(A, -1) }, { t: 'arc', c: A, r, a0: an, a1: an + Math.PI },
    ], g);
    // קצוות מדויקים
    const sk = this.draw.sk; const cs = sk.curves.slice(-4); const e1 = arcEnds(cs[1]), e3 = arcEnds(cs[3]);
    cs[0].b = e1[1]; cs[2].a = e1[0]; cs[2].b = e3[1]; cs[0].a = e3[0];
    this.regCache.delete(sk.id); this.refreshSketches();
  };

  // ---------- טיוטה על המסך ----------
  // מידה בסגנון שרטוט: קווי עזר, קו מידה עם חצים וטקסט לאורך הקו
  P.dimLine = function (frame, a, b, prefix, key, text, onClick, side = 1, live = false) {
    const S = this.scene; const L = d2(a, b); if (L < 1e-9) return;
    const W = (p) => toWorld(frame, p[0], p[1]); const wpp = S.wpp;
    const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; const n = [-u[1] * side, u[0] * side];
    // מרחק קבוע על המסך גם במבט אלכסוני (אחרת המידה יושבת על הקו ומסתירה אותו)
    const m0 = L / 2; const sp0 = S.project(W([a[0] + u[0] * m0, a[1] + u[1] * m0])), sp1 = S.project(W([a[0] + u[0] * m0 + n[0] * wpp, a[1] + u[1] * m0 + n[1] * wpp]));
    const pxn = Math.max(0.08, Math.hypot(sp1[0] - sp0[0], sp1[1] - sp0[1]));
    const off = wpp * Math.min(34 / pxn, 150), gap = wpp * 5, ext = wpp * 7, ah = Math.min(wpp * 10, L * 0.3), aw = ah * 0.42;
    const P2 = (p, k, m = 0) => [p[0] + n[0] * k + u[0] * m, p[1] + n[1] * k + u[1] * m];
    const A = P2(a, off), B = P2(b, off);
    const segs = [];
    const add = (p, q) => segs.push(...W(p), ...W(q));
    add(P2(a, gap), P2(a, off + ext)); add(P2(b, gap), P2(b, off + ext)); add(A, B);
    add(A, P2(a, off + aw, ah)); add(A, P2(a, off - aw, ah)); add(B, P2(b, off + aw, -ah)); add(B, P2(b, off - aw, -ah));
    S.groups[prefix === 'dr:' ? 'draft' : 'dims'].add(S.segs(segs, live ? 0x3d6bff : 0x3a3f4b, 1.3, { depthTest: false, order: 18 }));
    const sa = S.project(W(A)), sb = S.project(W(B)); let deg = (Math.atan2(sb[1] - sa[1], sb[0] - sa[0]) * 180) / Math.PI;
    if (deg > 90) deg -= 180; if (deg <= -90) deg += 180;
    const tooShort = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]) < 70;
    const mid = P2([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], off + (tooShort ? wpp * 16 : 0));
    const el = S.label(prefix + key, `<span class="dt${live ? ' lv' : ''}" style="rotate:${(tooShort ? 0 : deg).toFixed(1)}deg">${text}</span>`, W(mid), 'dimtxt', (e) => { e.addEventListener('pointerdown', (ev) => ev.stopPropagation()); e.addEventListener('click', () => e._fn && e._fn()); });
    el._fn = onClick;
  };
  // בוחר את הצד של קו המידה שפונה "החוצה" (מעלה / ימינה במסך)
  P.dimSide = function (frame, a, b, center) {
    const L = d2(a, b) || 1; const n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    if (center) { const m = [(a[0] + b[0]) / 2 - center[0], (a[1] + b[1]) / 2 - center[1]]; return m[0] * n[0] + m[1] * n[1] >= 0 ? 1 : -1; }
    const S = this.scene; const s0 = S.project(toWorld(frame, a[0], a[1])), s1 = S.project(toWorld(frame, a[0] + n[0], a[1] + n[1]));
    const dx = s1[0] - s0[0], dy = s1[1] - s0[1];
    return Math.abs(dy) > Math.abs(dx) * 0.3 ? (dy < 0 ? 1 : -1) : (dx > 0 ? 1 : -1);
  };
  // נקודות קצה ואמצע של הסקיצה הפעילה (כמו נקודות הצמדה גלויות)
  P.sketchDots = function (sk, frame) {
    const S = this.scene; const W = (p) => toWorld(frame, p[0], p[1]); const pts = [];
    for (const c of sk.curves.slice(-150)) {
      if (c.t === 'line') pts.push(c.a, c.b, [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2]);
      else if (c.t === 'circle') pts.push(c.c);
      else if (c.t === 'arc') { const [e0, e1] = arcEnds(c); pts.push(e0, e1, c.c); }
    }
    if (!pts.length) return;
    const g = new THREE.CircleGeometry(S.wpp * 2.6, 12); const m = new THREE.MeshBasicMaterial({ color: 0x9b6bff, depthTest: false, side: THREE.DoubleSide });
    const im = new THREE.InstancedMesh(g, m, pts.length); const o = new THREE.Object3D();
    pts.forEach((p, i) => { o.position.set(...W(p)); o.quaternion.copy(S.camera.quaternion); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.renderOrder = 21; S.groups.draft.add(im);
  };
  P.renderDraft = function () {
    const S = this.scene; const D = this.draw; S.clear('draft'); S.beginLabels('dr:');
    if (!D) { S.endLabels('dr:'); return; }
    const f = D.frame; const W = (p) => toWorld(f, p[0], p[1]);
    const segs = []; const addPoly = (P2) => { for (let i = 0; i + 1 < P2.length; i++) segs.push(...W(P2[i]), ...W(P2[i + 1])); };
    const last = D.pts[D.pts.length - 1]; const p = D.cur || last;
    let lbl = null;
    switch (D.tool) {
      case 'line': if (d2(p, last) > S.wpp * 2) { addPoly([last, p]); this.dimLine(f, last, p, 'dr:', 'len', fmt(d2(p, last)) + ' mm', () => this.liveDim(), this.dimSide(f, last, p), true); } break;
      case 'rect': case 'crect': {
        const [a, b] = D.tool === 'rect' ? [last, p] : [[2 * last[0] - p[0], 2 * last[1] - p[1]], p];
        addPoly([a, [b[0], a[1]], b, [a[0], b[1]], a]);
        if (Math.abs(b[0] - a[0]) > S.wpp * 2 && Math.abs(b[1] - a[1]) > S.wpp * 2) {
          const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]); const c = [(x0 + x1) / 2, (y0 + y1) / 2];
          const e1 = [[x0, y0], [x1, y0]], e2 = [[x0, y1], [x1, y1]], e3 = [[x1, y0], [x1, y1]], e4 = [[x0, y0], [x0, y1]];
          const pick = (A, B) => { const sa = S.project(toWorld(f, ...A[0].map((v, i) => (A[0][i] + A[1][i]) / 2))), sb = S.project(toWorld(f, ...B[0].map((v, i) => (B[0][i] + B[1][i]) / 2))); return sa[1] < sb[1] ? A : B; };
          const ew = pick(e1, e2), eh = pick(e3, e4);
          this.dimLine(f, ew[0], ew[1], 'dr:', 'w', fmt(x1 - x0) + ' mm', () => this.liveDim(), this.dimSide(f, ew[0], ew[1], c), true);
          this.dimLine(f, eh[0], eh[1], 'dr:', 'h', fmt(y1 - y0) + ' mm', () => this.liveDim(), this.dimSide(f, eh[0], eh[1], c), true);
        }
        break;
      }
      case 'circle': { const r = d2(p, last); if (r > 0) { addPoly(curvePts({ t: 'circle', c: last, r })); addPoly([last, p]); lbl = { at: p, text: 'Ø ' + fmt(2 * r), key: 'dia' }; } break; }
      case 'polygon': { const r = d2(p, last); if (r > 0) { const a0 = Math.atan2(p[1] - last[1], p[0] - last[0]); const V = []; for (let i = 0; i <= D.sides; i++) V.push([last[0] + r * Math.cos(a0 + (i * 2 * Math.PI) / D.sides), last[1] + r * Math.sin(a0 + (i * 2 * Math.PI) / D.sides)]); addPoly(V); lbl = { at: p, text: `${D.sides} sides · R ${fmt(r)}`, key: 'poly' }; } break; }
      case 'arc': if (D.pts.length === 1) addPoly([last, p]); else { const a = arc3(D.pts[0], D.pts[1], p); if (a) { addPoly(curvePts(a)); lbl = { at: p, text: 'R ' + fmt(a.r), key: 'r' }; } else addPoly([D.pts[0], D.pts[1]]); } break;
      case 'slot': if (D.pts.length === 1) addPoly([last, p]); else { const A = D.pts[0], B = D.pts[1]; const L = d2(A, B); const n = [-(B[1] - A[1]) / L, (B[0] - A[0]) / L]; const r = Math.abs((p[0] - A[0]) * n[0] + (p[1] - A[1]) * n[1]); addPoly([[A[0] + n[0] * r, A[1] + n[1] * r], [B[0] + n[0] * r, B[1] + n[1] * r]]); addPoly([[A[0] - n[0] * r, A[1] - n[1] * r], [B[0] - n[0] * r, B[1] - n[1] * r]]); lbl = { at: p, text: 'W ' + fmt(2 * r), key: 'w' }; } break;
      case 'spline': addPoly(catmull([...D.pts, p])); break;
    }
    if (segs.length) S.groups.draft.add(S.segs(segs, 0x3d6bff, 2.6, { depthTest: false, order: 20 }));
    // נקודות שהונחו + נקודת הצמדה
    this.sketchDots(D.sk, f);
    const hot = D.snapInfo && D.snapInfo.kind !== 'free';
    const dots = [...D.pts.map((q, i) => ({ q, c: 0x3d6bff, ring: i === 0 })), { q: p, c: hot ? 0x9b6bff : 0x3d6bff, big: hot }];
    if (D.tool === 'line' && d2(p, last) > S.wpp * 2) dots.push({ q: [(last[0] + p[0]) / 2, (last[1] + p[1]) / 2], c: 0x9b6bff, small: true });
    const disc = (q, r, c, ord) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ color: c, depthTest: false, side: THREE.DoubleSide })); m.position.set(...W(q)); m.quaternion.copy(S.camera.quaternion); m.renderOrder = ord; S.groups.draft.add(m); };
    for (const { q, c, ring, big, small } of dots) {
      const r = S.wpp * (small ? 2.8 : big ? 5.5 : 4.5);
      disc(q, r, c, 22); if (ring) disc(q, r * 0.55, 0xffffff, 23);
    }
    for (const [a, b] of (D.snapInfo && D.snapInfo.guides) || []) {
      const L = d2(a, b); if (L < 1e-12) continue; const E = S.viewH * 3; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      S.groups.draft.add(S.segs([...W([a[0] - u[0] * E, a[1] - u[1] * E]), ...W([a[0] + u[0] * E, a[1] + u[1] * E])], 0x9b6bff, 1.3, { depthTest: false, order: 19, opacity: 0.85 }));
    }
    if (hot) { const rr = new THREE.Mesh(new THREE.RingGeometry(S.wpp * 7, S.wpp * 9.5, 28), new THREE.MeshBasicMaterial({ color: 0x9b6bff, depthTest: false, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })); rr.position.set(...W(p)); rr.quaternion.copy(S.camera.quaternion); rr.renderOrder = 23; S.groups.draft.add(rr); }
    const SN = { end: 'Endpoint', mid: 'Midpoint', center: 'Center', origin: 'Origin', on: 'On curve', vertex: 'Vertex', quad: 'Quadrant', ext: 'Extension' };
    if (D.snapInfo && SN[D.snapInfo.kind]) S.label('dr:snap', SN[D.snapInfo.kind], W(p), 'snaptag');
    if (lbl) {
      S.label('dr:dim', lbl.text, W(lbl.at), 'dimpill live', (el) => { el.addEventListener('pointerdown', (e) => e.stopPropagation()); el.addEventListener('click', () => this.liveDim()); });
    }
    S.endLabels('dr:'); S.render();
  };
  // הקלדת מידה בזמן ציור
  P.liveDim = function () {
    const D = this.draw; if (!D) return; const last = D.pts[D.pts.length - 1]; const p = D.cur || last;
    const dir = d2(p, last) > 1e-9 ? [(p[0] - last[0]) / d2(p, last), (p[1] - last[1]) / d2(p, last)] : [1, 0];
    if (D.tool === 'line') this.numpad('Length', d2(p, last), 'mm', (v) => { if (v > 0) this.addPoint([last[0] + dir[0] * v, last[1] + dir[1] * v]); });
    else if (D.tool === 'rect' || D.tool === 'crect') {
      const sx = Math.sign(p[0] - last[0]) || 1, sy = Math.sign(p[1] - last[1]) || 1; const k = D.tool === 'crect' ? 0.5 : 1;
      this.numpad('Width', Math.abs(p[0] - last[0]) / k, 'mm', (w) => this.numpad('Height', Math.abs(p[1] - last[1]) / k, 'mm', (hh) => { if (w > 0 && hh > 0) this.addPoint([last[0] + sx * w * k, last[1] + sy * hh * k]); }));
    } else if (D.tool === 'circle') this.numpad('Diameter', 2 * d2(p, last), 'mm', (v) => { if (v > 0) this.addPoint([last[0] + dir[0] * v / 2, last[1] + dir[1] * v / 2]); });
    else if (D.tool === 'polygon') this.numpad('Number of sides', D.sides, '', (n) => { D.sides = this.lastSides = Math.max(3, Math.min(64, Math.round(n))); this.renderDraft(); });
    else if (D.tool === 'slot' && D.pts.length === 2) { const A = D.pts[0], B = D.pts[1]; const L = d2(A, B); const n = [-(B[1] - A[1]) / L, (B[0] - A[0]) / L]; this.numpad('Width', 10, 'mm', (w) => this.addPoint([A[0] + n[0] * w / 2, A[1] + n[1] * w / 2])); }
  };

  // ---------- מידות של עקומות נבחרות (עריכה) ----------
  P.renderDims = function () {
    const S = this.scene; S.beginLabels('dm:'); S.clear('dims');
    if (!this.draw && (!this.op || this.op.sketchEdit)) {
      const curves = this.sel.filter((s) => s.kind === 'curve');
      const doneG = new Set();
      for (const it of curves.slice(0, 12)) {
        const sk = this.sk(it.skId); const c = sk && sk.curves.find((x) => x.id === it.cid); if (!c) continue;
        const W = (p) => toWorld(sk.frame, p[0], p[1]);
        const pill = (key, text, at, fn) => S.label('dm:' + key, text, W(at), 'dimpill', (el) => { el.addEventListener('pointerdown', (e) => e.stopPropagation()); el.addEventListener('click', () => el._fn && el._fn()); })._fn = fn;
        const grp = c.g && sk.groups && sk.groups[c.g];
        if (grp && grp.type === 'rect' && !doneG.has(c.g)) {
          doneG.add(c.g); const ls = sk.curves.filter((x) => x.g === c.g); const xs = ls.flatMap((l) => [l.a[0], l.b[0]]), ys = ls.flatMap((l) => [l.a[1], l.b[1]]);
          const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
          const f = sk.frame; const cc = [(x0 + x1) / 2, (y0 + y1) / 2];
          const e1 = [[x0, y0], [x1, y0]], e2 = [[x0, y1], [x1, y1]], e3 = [[x1, y0], [x1, y1]], e4 = [[x0, y0], [x0, y1]];
          const mp = (e) => S.project(toWorld(f, (e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2));
          const ew = mp(e1)[1] < mp(e2)[1] ? e1 : e2, eh = mp(e3)[1] < mp(e4)[1] ? e3 : e4;
          this.dimLine(f, ew[0], ew[1], 'dm:', c.g + 'w', fmt(x1 - x0) + ' mm', () => this.numpad('Width', x1 - x0, 'mm', (v) => this.editRect(sk, c.g, 'w', v)), this.dimSide(f, ew[0], ew[1], cc));
          this.dimLine(f, eh[0], eh[1], 'dm:', c.g + 'h', fmt(y1 - y0) + ' mm', () => this.numpad('Height', y1 - y0, 'mm', (v) => this.editRect(sk, c.g, 'h', v)), this.dimSide(f, eh[0], eh[1], cc));
          continue;
        }
        if (grp && grp.type === 'rect') continue;
        if (c.t === 'line') this.dimLine(sk.frame, c.a, c.b, 'dm:', c.id, fmt(d2(c.a, c.b)) + ' mm', () => this.numpad('Length', d2(c.a, c.b), 'mm', (v) => this.editLine(sk, c, v)), this.dimSide(sk.frame, c.a, c.b));
        if (c.t === 'circle') pill(c.id, 'Ø' + fmt(2 * c.r), [c.c[0] + c.r * 0.7071, c.c[1] + c.r * 0.7071], () => this.numpad('Diameter', 2 * c.r, 'mm', (v) => { if (v <= 0) return; if (c.lock) { this.toast('This curve is locked'); return; } if (this.firstDimScale(sk, c, v / 2 / c.r, c.c, () => this.setValRule(sk, 'rad', c.id, v / 2))) return; this.withSolve(sk, () => { this.setValRule(sk, 'rad', c.id, v / 2); c.r = v / 2; }, [c.id + ':c']); }));
        if (c.t === 'arc') { const m = (c.a0 + c.a1 + (c.a1 < c.a0 ? 2 * Math.PI : 0)) / 2; pill(c.id, 'R' + fmt(c.r), [c.c[0] + c.r * Math.cos(m), c.c[1] + c.r * Math.sin(m)], () => this.numpad('Radius', c.r, 'mm', (v) => this.editArc(sk, c, v))); }
      }
    }
    if (!this.draw && (!this.op || this.op.sketchEdit)) this.renderRelDim();
    S.endLabels('dm:'); if (this.renderRules) this.renderRules(); S.render();
  };
  // מידה בין עקומה בסקיצה לצלע של גוף: עריכה מזיזה את כל הצורה המחוברת (מיקום הסקיצה ביחס לגוף)
  // מרחק בין שתי עקומות בסקיצה: P על הראשונה, F על השנייה, v עם סימן (כמו בפותר)
  P.pairGeom = function (A, B) {
    let a = A, b = B, sw = 1;
    if (!b.a && a.a) { a = B; b = A; sw = -1; }
    const P = a.a ? [(a.a[0] + a.b[0]) / 2, (a.a[1] + a.b[1]) / 2] : a.c; if (!P || !(b.a || b.c)) return null;
    let F, v;
    if (b.a) { const dx = b.b[0] - b.a[0], dy = b.b[1] - b.a[1], n = Math.hypot(dx, dy) || 1; const sd = ((P[0] - b.a[0]) * -dy + (P[1] - b.a[1]) * dx) / n; F = [P[0] + dy / n * sd, P[1] - dx / n * sd]; v = sw * sd; }
    else { F = b.c; v = d2(P, F); }
    // u: כיוון יחידה מהצד של B אל הצד של A (הזזת A ב-u מגדילה את המרחק)
    const L = d2(P, F); const u = L > 1e-9 ? [(P[0] - F[0]) / L, (P[1] - F[1]) / L] : null;
    return sw > 0 ? { P, F, v, d: L, uA: u } : { P: F, F: P, v, d: L, uA: u && [-u[0], -u[1]] };
  };
  P.editPair = function (sk, cA, cB, val) {
    if (!(val >= 0)) return; const g = this.pairGeom(cA, cB); if (!g || !g.uA) return;
    // זזה הצורה הקטנה מבין השתיים
    const area = (c) => { const xs = [], ys = []; for (const x of this.shapeOf(sk, c)) for (const p of [x.a, x.b, x.c].filter(Boolean)) { xs.push(p[0]); ys.push(p[1]); } return (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1); };
    const moveA = area(cA) <= area(cB); const k = val - g.d;
    const M = moveA ? cA : cB; const dv = moveA ? [g.uA[0] * k, g.uA[1] * k] : [-g.uA[0] * k, -g.uA[1] * k];
    if (this.shapeOf(sk, M).some((x) => x.lock)) { this.toast('Part of this shape is locked'); return; }
    this.withSolve(sk, () => {
      this.moveComp(sk, M, dv);
      const g2 = this.pairGeom(cA, cB);
      sk.rules = (sk.rules || []).filter((r) => !(r.t === 'dd' && ((r.refs[0] === cA.id && r.refs[1] === cB.id) || (r.refs[0] === cB.id && r.refs[1] === cA.id))));
      sk.rules.push({ id: this.newId('k'), t: 'dd', refs: [cA.id, cB.id], v: g2.v });
    }, [moveA ? cB.id : cA.id, M.id]);
  };
  // ---------- זווית בין שני קווים ----------
  P.angGeom = function (A, B) {
    const dA = [A.b[0] - A.a[0], A.b[1] - A.a[1]], dB = [B.b[0] - B.a[0], B.b[1] - B.a[1]];
    const cr = dA[0] * dB[1] - dA[1] * dB[0]; const lA = Math.hypot(...dA), lB = Math.hypot(...dB);
    if (lA < 1e-9 || lB < 1e-9 || Math.abs(cr) < 1e-6 * lA * lB) return null;
    const t = ((B.a[0] - A.a[0]) * dB[1] - (B.a[1] - A.a[1]) * dB[0]) / cr; const P = [A.a[0] + dA[0] * t, A.a[1] + dA[1] * t];
    const e1 = d2(A.a, P) <= d2(A.b, P) ? 'a' : 'b', e2 = d2(B.a, P) <= d2(B.b, P) ? 'a' : 'b';
    const far = (c, e) => (e === 'a' ? c.b : c.a);
    let u1 = [far(A, e1)[0] - P[0], far(A, e1)[1] - P[1]], u2 = [far(B, e2)[0] - P[0], far(B, e2)[1] - P[1]];
    if (Math.hypot(...u1) < 1e-9) u1 = e1 === 'a' ? dA : [-dA[0], -dA[1]]; if (Math.hypot(...u2) < 1e-9) u2 = e2 === 'a' ? dB : [-dB[0], -dB[1]];
    const c2 = u1[0] * u2[1] - u1[1] * u2[0]; const s = c2 >= 0 ? 1 : -1;
    const ang = Math.atan2(s * c2, u1[0] * u2[0] + u1[1] * u2[1]);
    return { P, e1, e2, s, ang, u1: [u1[0] / Math.hypot(...u1), u1[1] / Math.hypot(...u1)], u2: [u2[0] / Math.hypot(...u2), u2[1] / Math.hypot(...u2)] };
  };
  P.renderAngDim = function (sk, A, B, g) {
    const S = this.scene; const f = sk.frame; const R = S.wpp * 46; const a0 = Math.atan2(g.u1[1], g.u1[0]);
    const pts = []; const n = 24; const W = (q) => toWorld(f, q[0], q[1]);
    for (let i = 0; i < n; i++) { const t0 = a0 + g.s * g.ang * i / n, t1 = a0 + g.s * g.ang * (i + 1) / n; pts.push(...W([g.P[0] + R * Math.cos(t0), g.P[1] + R * Math.sin(t0)]), ...W([g.P[0] + R * Math.cos(t1), g.P[1] + R * Math.sin(t1)])); }
    S.groups.dims.add(S.segs(pts, 0x3a3f4b, 1.3, { depthTest: false, order: 18 }));
    const am = a0 + g.s * g.ang / 2; const at = [g.P[0] + R * 1.45 * Math.cos(am), g.P[1] + R * 1.45 * Math.sin(am)];
    const deg = g.ang * 180 / Math.PI;
    const el = S.label('dm:ang', fmt(deg, 1) + '°', W(at), 'dimpill', (e) => { e.addEventListener('pointerdown', (ev) => ev.stopPropagation()); e.addEventListener('click', () => e._fn && e._fn()); });
    el._fn = () => this.numpad('Angle', +deg.toFixed(2), '°', (v) => this.editAngle(sk, A, B, v));
  };
  P.editAngle = function (sk, A, B, deg) {
    if (!(deg > 0 && deg < 180)) { this.toast('Angle must be between 0° and 180°'); return; }
    const g = this.angGeom(A, B); if (!g) return;
    const hasHV = (c) => (sk.rules || []).some((r) => (r.t === 'h' || r.t === 'v') && r.refs[0] === c.id);
    // מסובבים את הקו השני (או את הראשון, אם רק השני קבוע אופקי/אנכי)
    const rotB = !(hasHV(B) && !hasHV(A)); const Rl = rotB ? B : A; const F = rotB ? A : B;
    if (Rl.lock) { this.toast('This line is locked'); return; }
    const delta = g.s * (deg * Math.PI / 180 - g.ang) * (rotB ? 1 : -1); const cs = Math.cos(delta), sn = Math.sin(delta);
    const rot = (p) => { const x = p[0] - g.P[0], y = p[1] - g.P[1]; return [g.P[0] + x * cs - y * sn, g.P[1] + x * sn + y * cs]; };
    const same = (r, x, y) => (r.refs[0] === x.id && r.refs[1] === y.id) || (r.refs[0] === y.id && r.refs[1] === x.id);
    this.withSolve(sk, () => {
      // אילוצים שסותרים זווית חדשה: מאונך/מקביל ביניהם, אופקי/אנכי על הקו שמסתובב, זווית קודמת
      sk.rules = (sk.rules || []).filter((r) => !(['perp', 'par', 'ang'].includes(r.t) && same(r, A, B)) && !((r.t === 'h' || r.t === 'v') && r.refs[0] === Rl.id));
      const na = rot(Rl.a), nb = rot(Rl.b); this.setEnd(sk, Rl, 'a', na); this.setEnd(sk, Rl, 'b', nb);
      for (const gid of [A.g, B.g].filter(Boolean)) for (const c of sk.curves) if (c.g === gid) delete c.g; // כבר לא מלבן
      const g2 = this.angGeom(A, B);
      sk.rules.push({ id: this.newId('k'), t: 'ang', refs: [A.id, B.id], e1: g2.e1, e2: g2.e2, s: g2.s, v: deg * Math.PI / 180 });
    }, [F.id], "Can't set this angle — it conflicts with other constraints");
  };
  P.renderRelDim = function () {
    const cs = this.sel.filter((s) => s.kind === 'curve'), es = this.sel.filter((s) => s.kind === 'edge' && s.edge && s.edge.kind === 'line');
    if (cs.length === 2 && !es.length && cs[0].skId === cs[1].skId) {
      const sk = this.sk(cs[0].skId); const A = sk && sk.curves.find((x) => x.id === cs[0].cid), B = sk && sk.curves.find((x) => x.id === cs[1].cid);
      if (!A || !B || ![A, B].every((c) => c.t === 'line' || c.t === 'circle' || c.t === 'arc')) return;
      // שני קווים לא מקבילים = מידת זווית (לחיצה → שינוי הזווית)
      if (A.t === 'line' && B.t === 'line') { const ag = this.angGeom(A, B); if (ag) { this.renderAngDim(sk, A, B, ag); return; } }
      if (this.shapeOf(sk, A).includes(B)) return; // אותה צורה — יש כבר מידות משלה
      const g = this.pairGeom(A, B); if (!g || g.d < 1e-6) return;
      this.dimLine(sk.frame, g.F, g.P, 'dm:', 'pair', fmt(g.d) + ' mm', () => this.numpad('Distance', g.d, 'mm', (v) => this.editPair(sk, A, B, v)), 1, true);
      return;
    }
    if (cs.length !== 1 || es.length !== 1) return;
    const sk = this.sk(cs[0].skId); const c = sk && sk.curves.find((x) => x.id === cs[0].cid); if (!c) return;
    const f = sk.frame; const e = es[0].edge; const ea = toLocal(f, e.a), eb = toLocal(f, e.b);
    const P = c.t === 'line' ? [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2] : c.c ? c.c : null; if (!P) return;
    const el = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]); let F;
    if (el < 1e-6) F = [ea[0], ea[1]]; // צלע ניצבת למישור = נקודה
    else { const u = [(eb[0] - ea[0]) / el, (eb[1] - ea[1]) / el]; const t = (P[0] - ea[0]) * u[0] + (P[1] - ea[1]) * u[1]; F = [ea[0] + u[0] * t, ea[1] + u[1] * t]; }
    const d = d2(F, P); if (d < 1e-6) return;
    this.dimLine(f, F, P, 'dm:', 'rel', fmt(d) + ' mm', () => this.numpad('Distance from edge', d, 'mm', (v) => {
      if (!(v >= 0)) return; const k = (v - d) / d; this.moveShape(sk, c, [(P[0] - F[0]) * k, (P[1] - F[1]) * k]);
      if (c.t === 'line' || c.t === 'circle' || c.t === 'arc') this.addBodyRule(sk, { t: 'bd', refs: [c.id], bid: es[0].bodyId, w: el < 1e-6 ? [e.a] : [e.a, e.b] });
    }), 1, true);
  };
  // Coincident בין עקומה בסקיצה לצלע של גוף: הצורה כולה זזה כך שהנקודה הקרובה יושבת על פינת הגוף
  // (עיגול/קשת מול צלע עגולה = מרכז על מרכז)
  P.coinBody = function (sk, c, edge, bodyId) {
    const f = sk.frame; const L = (p) => { const q = toLocal(f, p); return [q[0], q[1]]; };
    const round = c.t === 'circle' || c.t === 'arc';
    let A, B;
    let BW;
    if (edge.kind !== 'line' && round) { A = [c.c]; BW = [edge.c]; }
    else {
      A = c.t === 'line' ? [c.a, c.b] : c.t === 'arc' ? [c.c, ...arcEnds(c)] : c.t === 'circle' ? [c.c] : c.pts ? [c.pts[0], c.pts[c.pts.length - 1]] : [];
      BW = edge.kind === 'line' ? [edge.a, edge.b] : [edge.c];
    }
    B = BW.map(L);
    let best = null; for (const p of A) for (let j = 0; j < B.length; j++) { const q = B[j]; const d = d2(p, q); if (!best || d < best.d) best = { d, p: [...p], q, w: BW[j] }; }
    if (!best) return;
    const ref = this.ptRef(c, best.p);
    if (best.d >= 1e-6) this.moveShape(sk, c, [best.q[0] - best.p[0], best.q[1] - best.p[1]]);
    // אילוץ קבוע: הנקודה נשארת על פינת/מרכז הגוף גם כשהגוף זז או משתנה
    if (ref && bodyId) this.addBodyRule(sk, { t: 'at', refs: [ref], bid: bodyId, w: [best.w], ak: edge.kind !== 'line' && round ? 'c' : 'v' });
    this.toast('Coincident to body');
  };
  P.ptRef = function (c, p) {
    const same = (q) => q && d2(q, p) < 1e-9;
    if (c.t === 'line') return same(c.a) ? c.id + ':a' : same(c.b) ? c.id + ':b' : null;
    if (c.t === 'circle') return c.id + ':c';
    if (c.t === 'arc') { if (same(c.c)) return c.id + ':c'; const [a, b] = arcEnds(c); return same(a) ? c.id + ':s' : same(b) ? c.id + ':e' : null; }
    return null;
  };
  // ---------- אילוצים מול גופים ----------
  const bbOf = (mf) => { const b = mf.boundingBox(); return [...b.min, ...b.max]; };
  P.addBodyRule = function (sk, r) {
    const b = this.body(r.bid); if (!b) return;
    sk.rules = (sk.rules || []).filter((x) => !(x.t === r.t && x.refs[0] === r.refs[0]));
    r.id = this.newId('k'); r.bb = bbOf(b.mf); this.bodyRuleLocals(sk, r);
    if (r.t === 'bd') { const g = this.bdPoint(sk, r); r.v = r.lb ? this.bdSigned(r, g) : Math.hypot(g[0] - r.la[0], g[1] - r.la[1]); }
    sk.rules.push(r); solveSketch(sk, [r.refs[0].split(':')[0]]); this.changed();
  };
  P.bodyRuleLocals = function (sk, r) {
    const L = (w) => { const q = toLocal(sk.frame, w); return [q[0], q[1]]; };
    if (r.t === 'at') r.p = L(r.w[0]); else { r.la = L(r.w[0]); r.lb = r.w[1] ? L(r.w[1]) : null; if (r.lb && Math.hypot(r.lb[0] - r.la[0], r.lb[1] - r.la[1]) < 1e-6) r.lb = null; }
  };
  P.bdPoint = function (sk, r) { const c = sk.curves.find((x) => x.id === r.refs[0]); return !c ? [0, 0] : c.t === 'line' ? [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2] : c.c; };
  P.bdSigned = function (r, P) { const dx = r.lb[0] - r.la[0], dy = r.lb[1] - r.la[1], n = Math.hypot(dx, dy) || 1; return ((P[0] - r.la[0]) * -dy + (P[1] - r.la[1]) * dx) / n; };
  // אחרי כל שינוי בגופים: הנקודות שהסקיצה קשורה אליהן זזות עם הגוף, והצורה זזה איתן
  P.syncBodyRules = function () {
    for (const sk of this.doc.sketches) {
      let touched = false;
      for (const r of sk.rules || []) {
        if (!r.bid || !r.w) continue; const b = this.body(r.bid); if (!b) continue;
        const bb = bbOf(b.mf); if (r.bb && bb.every((v, i) => Math.abs(v - r.bb[i]) < 1e-7)) continue;
        const sz = (q) => [q[3] - q[0], q[4] - q[1], q[5] - q[2]];
        let W;
        if (r.bb && sz(bb).every((v, i) => Math.abs(v - sz(r.bb)[i]) < 1e-6)) { const dv = [bb[0] - r.bb[0], bb[1] - r.bb[1], bb[2] - r.bb[2]]; W = r.w.map((w) => w.map((x, i) => x + dv[i])); }
        else if (r.ak === 'c') W = r.w;
        else { const m = b.mf.getMesh(); const np = m.numProp, vp = m.vertProperties; W = r.w.map((w) => { let bp = w, bd = Infinity; for (let i = 0; i < vp.length; i += np) { const d = (vp[i] - w[0]) ** 2 + (vp[i + 1] - w[1]) ** 2 + (vp[i + 2] - w[2]) ** 2; if (d < bd) { bd = d; bp = [vp[i], vp[i + 1], vp[i + 2]]; } } return bp; }); }
        r.w = W; r.bb = bb; const c = sk.curves.find((x) => x.id === r.refs[0].split(':')[0]); if (!c) continue;
        const oldP = r.p, oldLa = r.la, oldLb = r.lb; this.bodyRuleLocals(sk, r);
        let dv = null;
        if (r.t === 'at' && oldP) dv = [r.p[0] - oldP[0], r.p[1] - oldP[1]];
        if (r.t === 'bd') { const P2 = this.bdPoint(sk, r); if (r.lb) { const cur = this.bdSigned(r, P2); const dx = r.lb[0] - r.la[0], dy = r.lb[1] - r.la[1], n = Math.hypot(dx, dy) || 1; const k = r.v - cur; dv = [-dy / n * k, dx / n * k]; } else if (oldLa) dv = [r.la[0] - oldLa[0], r.la[1] - oldLa[1]]; }
        if (dv && Math.hypot(dv[0], dv[1]) > 1e-9) this.moveComp(sk, c, dv);
        touched = true;
      }
      if (touched) solveSketch(sk, []);
    }
  };
  P.moveShape = function (sk, c, dv) {
    if (this.shapeOf(sk, c).some((x) => x.lock)) { this.toast('Part of this shape is locked'); return; }
    this.pushUndo(); this.moveComp(sk, c, dv); this.changed();
  };
  // כל העקומות המחוברות (שחולקות קצוות) לעקומה c
  P.shapeOf = function (sk, c) {
    const ends = (x) => (x.t === 'line' ? [x.a, x.b] : x.t === 'arc' ? arcEnds(x) : x.pts ? [x.pts[0], x.pts[x.pts.length - 1]] : []);
    const K = (p) => Math.round(p[0] * 1e4) + ',' + Math.round(p[1] * 1e4);
    const comp = new Set([c]); let grew = true;
    while (grew) { grew = false; const keys = new Set([...comp].flatMap((x) => ends(x).map(K))); for (const x of sk.curves) if (!comp.has(x) && ends(x).some((p) => keys.has(K(p)))) { comp.add(x); grew = true; } }
    return [...comp];
  };
  // הזזה קשיחה של הצורה (בלי undo)
  P.moveComp = function (sk, c, dv) {
    const comp = this.shapeOf(sk, c);
    const done = new Set(); const mv = (p) => { if (done.has(p)) return; done.add(p); p[0] += dv[0]; p[1] += dv[1]; }; // מערכים משותפים זזים פעם אחת
    for (const x of comp) { if (x.a) mv(x.a); if (x.b) mv(x.b); if (x.c) mv(x.c); if (x.pts) x.pts.forEach(mv); }
    if (sk.groups) for (const g of Object.values(sk.groups)) if (g.c && [...comp].some((x) => x.g && sk.groups[x.g] === g)) mv(g.c);
  };
  P.movePt = function (sk, from, to, skip) {
    const tol = 1e-6 * (1 + Math.abs(from[0]) + Math.abs(from[1]));
    const src = skip; const loose = src && src.loose;
    for (const c of sk.curves) {
      if (c === skip || c.lock || (loose || c.loose) && src) continue;
      if (c.t === 'line') { if (d2(c.a, from) < tol) c.a = [...to]; if (d2(c.b, from) < tol) c.b = [...to]; }
    }
  };
  P.setValRule = function (sk, t, cid, v) { sk.rules = (sk.rules || []).filter((r) => !(r.t === t && r.refs[0] === cid)); sk.rules.push({ id: this.newId('k'), t, refs: [cid], v }); };
  // המידה הראשונה בצורה (כמו ב-Shapr3D): אם אין עדיין מידות על הצורה — כל הצורה גדלה/קטנה באותו יחס סביב נקודת עוגן
  P.firstDimScale = function (sk, c, k, anchor, addRule) {
    if (!(k > 0) || !isFinite(k) || Math.abs(k - 1) < 1e-12) return false;
    const comp = this.shapeOf(sk, c); const ids = new Set(comp.map((x) => x.id));
    if (comp.some((x) => x.lock)) return false;
    if ((sk.rules || []).some((r) => ['len', 'rad'].includes(r.t) && r.refs.some((x) => ids.has(String(x).split(':')[0])))) return false;
    const ats = (sk.rules || []).filter((r) => r.t === 'at' && r.refs.some((x) => ids.has(String(x).split(':')[0])));
    if (ats.length > 1) return false;
    const A = ats.length ? ats[0].p : anchor;
    const S = (q) => [A[0] + (q[0] - A[0]) * k, A[1] + (q[1] - A[1]) * k];
    return this.withSolve(sk, () => {
      for (const x of comp) { if (x.a) x.a = S(x.a); if (x.b) x.b = S(x.b); if (x.c) x.c = S(x.c); if (x.pts) x.pts = x.pts.map(S); if (x.r) x.r *= k; if (x.rx) x.rx *= k; if (x.ry) x.ry *= k; }
      if (sk.groups) for (const x of comp) { const g = x.g && sk.groups[x.g]; if (g && !g._sc) { g._sc = 1; if (g.c) g.c = S(g.c); if (g.anchor) g.anchor = S(g.anchor); if (g.r) g.r *= k; } }
      if (sk.groups) for (const g of Object.values(sk.groups)) delete g._sc;
      addRule();
    }, []) || true;
  };
  P.editLine = function (sk, c, L) {
    if (!(L > 0)) return; if (c.lock) { this.toast('This curve is locked'); return; }
    if (this.firstDimScale(sk, c, L / d2(c.a, c.b), c.a, () => this.setValRule(sk, 'len', c.id, L))) return;
    this.withSolve(sk, () => { this.setValRule(sk, 'len', c.id, L); this._editLineGeo(sk, c, L); }, [c.id + ':a']);
  };
  P._editLineGeo = function (sk, c, L) {
    const d = d2(c.a, c.b); const nb = [c.a[0] + ((c.b[0] - c.a[0]) * L) / d, c.a[1] + ((c.b[1] - c.a[1]) * L) / d];
    // אם הקו הוא צלע של מלבן/מקבילית — גם הצלע שממול זזה ונשארת באותו אורך
    const tol = 1e-6 * (1 + d); const lines = sk.curves.filter((x) => x.t === 'line' && x !== c);
    const other = (l, p) => (d2(l.a, p) < tol ? l.b : d2(l.b, p) < tol ? l.a : null);
    let opp = null;
    for (const la of lines) { const pa = other(la, c.a); if (!pa) continue;
      for (const lb of lines) { if (lb === la) continue; const pb = other(lb, c.b); if (!pb) continue;
        const va = [pa[0] - c.a[0], pa[1] - c.a[1]], vb = [pb[0] - c.b[0], pb[1] - c.b[1]];
        if (Math.abs(va[0] * vb[1] - va[1] * vb[0]) > 1e-6 * (1 + Math.hypot(...va) * Math.hypot(...vb))) continue; // לא מקבילים
        if (lines.some((l) => (d2(l.a, pa) < tol && d2(l.b, pb) < tol) || (d2(l.a, pb) < tol && d2(l.b, pa) < tol))) { opp = pb; break; }
      }
      if (opp) break;
    }
    const delta = [nb[0] - c.b[0], nb[1] - c.b[1]];
    if (opp) { const no = [opp[0] + delta[0], opp[1] + delta[1]]; this.movePt(sk, opp, no); }
    this.movePt(sk, c.b, nb, c); c.b = nb;
  };
  P.editArc = function (sk, c, r) {
    if (!(r > 0)) return; if (c.lock) { this.toast('This curve is locked'); return; }
    if (this.firstDimScale(sk, c, r / c.r, c.c, () => this.setValRule(sk, 'rad', c.id, r))) return;
    this.withSolve(sk, () => { this.setValRule(sk, 'rad', c.id, r); const [a0, b0] = arcEnds(c); c.r = r; const [a1, b1] = arcEnds(c); this.movePt(sk, a0, a1, c); this.movePt(sk, b0, b1, c); }, [c.id + ':c']);
  };
  P.editRect = function (sk, g, which, v) {
    if (!(v > 0)) return;
    { const grp = sk.groups[g]; const ls = sk.curves.filter((x) => x.g === g); const xs = ls.flatMap((l) => [l.a[0], l.b[0]]), ys = ls.flatMap((l) => [l.a[1], l.b[1]]);
      const cur = which === 'w' ? Math.max(...xs) - Math.min(...xs) : Math.max(...ys) - Math.min(...ys);
      const anc = grp.center ? [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] : grp.anchor || [Math.min(...xs), Math.min(...ys)];
      const L = ls.find((l) => which === 'w' ? Math.abs(l.a[1] - l.b[1]) < 1e-9 : Math.abs(l.a[0] - l.b[0]) < 1e-9);
      if (ls.length && L && this.firstDimScale(sk, ls[0], v / cur, anc, () => this.setValRule(sk, 'len', L.id, v))) return; }
    this.withSolve(sk, () => this._editRectGeo(sk, g, which, v), []);
  };
  P._editRectGeo = function (sk, g, which, v) {
    const grp = sk.groups[g]; const ls = sk.curves.filter((x) => x.g === g);
    const xs = ls.flatMap((l) => [l.a[0], l.b[0]]), ys = ls.flatMap((l) => [l.a[1], l.b[1]]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const map = (p) => {
      let [x, y] = p;
      if (which === 'w') { if (grp.center) { const cx = (x0 + x1) / 2; x = cx + (x < cx ? -v / 2 : v / 2); } else if (Math.abs(grp.anchor[0] - x1) < 1e-9) { if (Math.abs(x - x0) < 1e-9) x = x1 - v; } else if (Math.abs(x - x1) < 1e-9) x = x0 + v; }
      else { if (grp.center) { const cy = (y0 + y1) / 2; y = cy + (y < cy ? -v / 2 : v / 2); } else if (Math.abs(grp.anchor[1] - y1) < 1e-9) { if (Math.abs(y - y0) < 1e-9) y = y1 - v; } else if (Math.abs(y - y1) < 1e-9) y = y0 + v; }
      return [x, y];
    };
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const moves = corners.map((p) => [p, map(p)]).filter(([a, b]) => d2(a, b) > 0);
    // שני שלבים כדי לא לדרוס פינות
    const tmp = moves.map(([a], i) => [a, [-7.7e5 - i * 1000, 7.7e5 + i * 1000]]); // נקודות זמניות רחוקות זו מזו (הסבולת של movePt יחסית לגודל)
    for (const [a, t] of tmp) this.movePt(sk, a, t);
    moves.forEach(([, b], i) => this.movePt(sk, tmp[i][1], b));
    const L = ls.find((l) => which === 'w' ? Math.abs(l.a[1] - l.b[1]) < 1e-9 : Math.abs(l.a[0] - l.b[0]) < 1e-9); if (L) this.setValRule(sk, 'len', L.id, v);
  };
}

export function catmull(P2, closed) {
  if (P2.length < 3) return P2.map((p) => [...p]);
  const out = []; const n = P2.length;
  const get = (i) => closed ? P2[((i % (n - 1)) + (n - 1)) % (n - 1)] : P2[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    for (let k = 0; k < 12; k++) {
      const t = k / 12, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push([...P2[n - 1]]);
  return out;
}
