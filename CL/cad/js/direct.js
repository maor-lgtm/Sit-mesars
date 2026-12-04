// מצב עבודה ישיר בעט + פיצ'רים חדשים: Push/Pull, Move/Copy, Combine, Shell, Loft, Sweep
import * as THREE from 'three';
import { featureById, v3, toWorld, toLocal, STD } from './model.js';
import { t, getLang } from './i18n.js';
import { ICONS } from './icons.js';
import { h, $ } from './util.js';

const he = () => getLang() === 'he';
const fmt = (x, d = 2) => { const v = Math.abs(x) < 1e-9 ? 0 : x; return (+v.toFixed(d)).toString(); };
const L = (a, b) => (he() ? a : b);

export function installDirect(P) {
  // ======================= עזרים =======================
  P.insertIdx = function () { return this.doc.rollback ?? this.doc.features.length; };
  P.commitFeature = function (f, isNew, idx) {
    this.pushUndo();
    if (isNew) this.insertFeature(f); else this.doc.features[idx] = f;
    setTimeout(() => { this.rebuildAll(); this.saveCur(); }, 0);
  };
  P.bodyPickBox = function (key, label, items, multi) {
    return { key, label, icon: 'part', accepts: ['face'], multi: !!multi, items: items || [], hint: L('הקש על גוף במודל', 'Tap a body on the model'),
      convert: (it) => (it.kind === 'face' ? { kind: 'face', face: it.face, point: it.point, info: it.info, label: L('גוף', 'Body') + ' @ ' + it.point.map((x) => fmt(x, 0)).join(',') } : null) };
  };
  P.sketchBox = function (key, label, id, next) {
    return { key, label, icon: 'sketch', accepts: ['sketch'], items: id ? [{ kind: 'feat', id }] : [], next, hint: L('בחר סקיצה בעץ או במודל', 'Select a sketch in the tree or on the model'),
      convert: (it) => { if (it.kind !== 'feat') return null; const f = featureById(this.doc, it.id); return f && f.type === 'sketch' ? { kind: 'feat', id: f.id } : null; } };
  };
  // לולאות הגבול של פאה מישורית (בקואורדינטות המסגרת שלה)
  P.faceLoops = function (faceIdx, frame) {
    const info = this.view.faces; const { pos, tris } = this.view.bodyGeo;
    const set = new Set(info.faces[faceIdx].tris);
    const cnt = new Map(); const dir = new Map();
    for (const tr of set) for (let k = 0; k < 3; k++) {
      const a = tris[tr * 3 + k], b = tris[tr * 3 + (k + 1) % 3];
      const key = a < b ? a + '_' + b : b + '_' + a;
      cnt.set(key, (cnt.get(key) || 0) + 1); dir.set(key, [a, b]);
    }
    const next = new Map();
    for (const [key, c] of cnt) if (c === 1) { const [a, b] = dir.get(key); next.set(a, b); }
    const loops = []; const seen = new Set();
    for (const [s0] of next) {
      if (seen.has(s0)) continue;
      const loop = []; let cur = s0, g = 0;
      while (!seen.has(cur) && g++ < 100000) { seen.add(cur); const p = [pos[cur * 3], pos[cur * 3 + 1], pos[cur * 3 + 2]]; const l = toLocal(frame, p); loop.push([l[0], l[1]]); cur = next.get(cur); if (cur === undefined) break; }
      if (loop.length >= 3) loops.push(loop);
    }
    return loops;
  };

  // ======================= Push/Pull =======================
  P.cmdPushPull = function () {
    if (this.skm) this.exitSketch(true);
    const face = this.sel.find((s) => s.kind === 'face' && s.frame);
    const sk = this.sel.find((s) => s.kind === 'feat' && featureById(this.doc, s.id)?.type === 'sketch');
    const skId = sk ? sk.id : (this.lastSketch && featureById(this.doc, this.lastSketch) && !this.res.consumed.has(this.lastSketch) ? this.lastSketch : null);
    if (face) return this.pushPullFace(face);
    if (skId) return this.pushPullSketch(skId);
    this.toast(L('הקש על פאה של החלק או על סקיצה סגורה, ואז Push/Pull', 'Tap a face or a closed sketch, then Push/Pull'), 3500);
    this.directPick = 'pushpull';
  };
  P.pushPullFace = function (face) {
    const fr = face.frame;
    const loops = this.faceLoops(face.face, fr);
    if (!loops.length) { this.toast('Face?'); return; }
    // מרכז הפאה לחץ
    let cx = 0, cy = 0, n = 0; for (const l of loops[0]) { cx += l[0]; cy += l[1]; n++; }
    const center = toWorld(fr, cx / n, cy / n);
    const f = { id: this.newId(), type: 'pushpull', name: this.newName('pushpull'), dist: 0, face: { o: fr.o, u: fr.u, v: fr.v, n: fr.n, loops } };
    this.dragValuePM(f, { origin: center, dir: fr.n, field: 'dist', title: 'Push/Pull', icon: 'extrude', apply: (v) => { f.dist = v; } });
  };
  P.pushPullSketch = function (skId) {
    const fr = this.res.frames.get(skId), sk = this.res.sketches.get(skId);
    const bb = sk && sk.bbox(); const center = bb ? toWorld(fr, (bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2) : fr.o;
    const f = { id: this.newId(), type: 'extrude', op: 'add', name: this.newName('extrude'), sketch: skId, end: 'blind', depth: 10, rev: false, dir2: false, end2: 'blind', depth2: 10 };
    this.dragValuePM(f, { origin: center, dir: fr.n, field: 'depth', title: 'Push/Pull', icon: 'extrude', init: 10,
      apply: (v) => { f.op = v < 0 ? 'cut' : 'add'; f.depth = Math.max(0.01, Math.abs(v)); f.rev = false; f.name = f.name.replace(/^[^\d]+/, t(v < 0 ? 'n_cut' : 'n_extrude')); } });
  };
  // PM כללי עם ערך אחד שנגרר בחץ (Push/Pull, היסט)
  P.dragValuePM = function (f, o) {
    const insertIdx = this.insertIdx();
    let val = o.init || 0;
    o.apply(val);
    this.sel = [];
    this.openPM({
      title: o.title, icon: o.icon, feat: f, flyout: false,
      msg: L('גרור את החץ, או הקלד מרחק. מספר שלילי = חיתוך פנימה', 'Drag the arrow or type a distance. Negative = cut inward'),
      render: () => [this.group(L('מרחק', 'Distance'), this.num(L('מרחק', 'Distance'), val, (v) => { val = v; o.apply(v); this.updateGizmo(); }, { icon: 'smartDim', step: 1 }))],
      preview: () => { if (Math.abs(val) > 1e-6) this.previewFeature(f, insertIdx); else { this.view.clear('preview'); this.showBody(); } this.drawGizmo(); },
      onOk: () => { if (Math.abs(val) < 1e-6) { this.toast(L('המרחק אפס', 'Distance is zero')); return false; } this.gizmo = null; this.view.clear('gizmo'); this.commitFeature(f, true, insertIdx); },
      onClose: () => { this.gizmo = null; this.view.clear('gizmo'); this.view.beginLabels('gz:'); this.view.endLabels('gz:'); },
    });
    const size = this.modelSize();
    this.gizmo = { kind: 'arrow', origin: o.origin, dir: v3.norm(o.dir), len: Math.max(10, size * 0.35), get: () => val,
      set: (v) => { val = Math.round(v * 10) / 10; o.apply(val); const inp = $('#pm .spin input'); if (inp) inp.value = fmt(val, 3); this.schedulePreview(); } };
    this.schedulePreview();
  };

  // ======================= Gizmo: חצים וטבעות שאפשר לגרור =======================
  P.updateGizmo = function () { this.drawGizmo(); };
  P.drawGizmo = function () {
    const v = this.view; v.clear('gizmo'); v.beginLabels('gz:');
    const g = this.gizmo; if (!g) { v.endLabels('gz:'); return; }
    const arrow = (o, d, len, col, key) => {
      const tip = v3.add(o, v3.mul(d, len));
      v.groups.gizmo.add(v.segs([...o, ...tip], col, 4, { depthTest: false, order: 20 }));
      const hl = len * 0.2;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(hl * 0.4, hl, 24), new THREE.MeshBasicMaterial({ color: col, depthTest: false }));
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...d)); cone.position.set(...v3.add(tip, v3.mul(d, hl / 2))); cone.renderOrder = 21;
      v.groups.gizmo.add(cone);
      return { key, a: o, b: v3.add(tip, v3.mul(d, hl)), d, len };
    };
    g.handles = [];
    if (g.kind === 'arrow') {
      const off = g.get();
      const base = v3.add(g.origin, v3.mul(g.dir, off));
      g.handles.push(arrow(base, g.dir, g.len, 0xf97316, 'arrow'));
      const ball = new THREE.Mesh(new THREE.SphereGeometry(g.len * 0.06, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false })); ball.position.set(...base); ball.renderOrder = 22; v.groups.gizmo.add(ball);
      v.label('gz:val', fmt(off, 2) + ' mm', base, 'lbl mlbl');
    } else if (g.kind === 'move') {
      const c = v3.add(g.center, g.t);
      const cols = [0xef4444, 0x22c55e, 0x3b82f6], axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      axes.forEach((a, i) => g.handles.push(arrow(c, a, g.len, cols[i], 'ax' + i)));
      // טבעות סיבוב
      axes.forEach((a, i) => {
        const u = Math.abs(a[0]) < 0.9 ? v3.norm(v3.cross(a, [1, 0, 0])) : v3.norm(v3.cross(a, [0, 1, 0])); const w = v3.cross(a, u);
        const r = g.len * 0.75; const pts = []; const ring = [];
        for (let k = 0; k <= 64; k++) { const an = (k / 64) * Math.PI * 2; const p = v3.add(c, v3.add(v3.mul(u, r * Math.cos(an)), v3.mul(w, r * Math.sin(an)))); ring.push(p); if (k) pts.push(...ring[k - 1], ...p); }
        v.groups.gizmo.add(v.segs(pts, cols[i], 2.5, { depthTest: false, order: 20, transparent: true, opacity: 0.85 }));
        g.handles.push({ key: 'rot' + i, ring, axis: a, center: c });
      });
      v.label('gz:val', `Δ ${g.t.map((x) => fmt(x, 1)).join(', ')}${g.ang ? ` · ${fmt(g.ang, 1)}°` : ''}`, c, 'lbl mlbl');
    }
    v.endLabels('gz:'); v.render();
  };
  P.gizmoGrab = function (ev) {
    const g = this.gizmo; if (!g || !g.handles) return false;
    const tol = ev.type === 'touch' ? 30 : 20; const V = this.view;
    let best = null, bd = tol;
    for (const hd of g.handles) {
      if (hd.ring) {
        for (let k = 0; k < hd.ring.length - 1; k++) { const a = V.project(hd.ring[k]), b = V.project(hd.ring[k + 1]); const d = segD(ev.sx, ev.sy, a, b); if (d < bd) { bd = d; best = hd; } }
      } else { const a = V.project(hd.a), b = V.project(hd.b); const d = segD(ev.sx, ev.sy, a, b) - 8; if (d < bd) { bd = d; best = hd; } }
    }
    if (!best) return false;
    if (best.ring) {
      const c = V.project(best.center);
      this.gizDrag = { hd: best, a0: Math.atan2(ev.sy - c[1], ev.sx - c[0]), ang0: g.ang || 0, c,
        sign: new THREE.Vector3(...best.axis).dot(new THREE.Vector3(0, 0, -1).applyQuaternion(V.camera.quaternion)) > 0 ? 1 : -1 };
    } else {
      const a = V.project(best.a), b = V.project(best.b);
      this.gizDrag = { hd: best, sx: ev.sx, sy: ev.sy, dx: b[0] - a[0], dy: b[1] - a[1], L: v3.len(v3.sub(best.b, best.a)), v0: g.kind === 'arrow' ? g.get() : [...g.t] };
    }
    return true;
  };
  P.gizmoDrag = function (ev) {
    const d = this.gizDrag, g = this.gizmo; if (!d || !g) return;
    if (d.hd.ring) {
      let a = Math.atan2(ev.sy - d.c[1], ev.sx - d.c[0]) - d.a0; while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI;
      const deg = Math.round((d.ang0 + d.sign * -a * 180 / Math.PI) / 5) * 5; // קפיצות של 5°
      g.setRot(d.hd.axis, deg);
    } else {
      const L2 = d.dx * d.dx + d.dy * d.dy || 1;
      const tt = ((ev.sx - d.sx) * d.dx + (ev.sy - d.sy) * d.dy) / L2 * d.L;
      if (g.kind === 'arrow') g.set(d.v0 + tt);
      else { const i = +d.hd.key.slice(2); const nt = [...d.v0]; nt[i] = Math.round((d.v0[i] + tt) * 10) / 10; g.setT(nt); }
    }
    if (!this._gzRaf) this._gzRaf = requestAnimationFrame(() => { this._gzRaf = null; this.drawGizmo(); });
  };

  // ======================= Move / Copy Body =======================
  P.cmdMove = function () {
    if (this.skm) this.exitSketch(true);
    const face = this.sel.find((s) => s.kind === 'face');
    const f = { id: this.newId(), type: 'move', name: this.newName('move'), pick: face ? face.point : null, t: [0, 0, 0], rot: { axis: [0, 1, 0], center: [0, 0, 0], angle: 0 }, copy: false };
    this.movePM(f, true);
  };
  P.movePM = function (f, isNew) {
    const insertIdx = isNew ? this.insertIdx() : this.doc.features.findIndex((x) => x.id === f.id);
    const box = this.bodyPickBox('body', L('גוף להזזה', 'Body to move'), f.pick ? [{ kind: 'face', point: f.pick, label: L('גוף', 'Body') }] : []);
    box.onChange = (items) => { f.pick = items[0] ? items[0].point : null; this.placeMoveGizmo(f); };
    const axes = [['x', 'X'], ['y', 'Y'], ['z', 'Z']];
    this.openPM({
      title: t('move'), icon: 'move', feat: f, boxes: [box], flyout: false,
      msg: L('בחר גוף, ואז גרור את החצים להזזה או את הטבעות לסיבוב', 'Pick a body, then drag arrows to move or rings to rotate'),
      render: () => [
        this.group(L('גוף', 'Body'), this.selBox(box), this.check(L('העתקה (להשאיר את המקור)', 'Copy (keep original)'), f.copy, (v) => (f.copy = v))),
        this.group(L('הזזה', 'Translate'), ...axes.map(([k, n], i) => this.num('Δ' + n, f.t[i], (v) => { f.t[i] = v; this.placeMoveGizmo(f, true); }, { step: 1 }))),
        this.group(L('סיבוב', 'Rotate'), this.sel_(L('ציר', 'Axis'), axes.map(([k, n]) => [k, n]), ['x', 'y', 'z'][f.rot.axis.indexOf(1)] || 'y', (v) => { f.rot.axis = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[v]; }),
          this.num(t('angle'), f.rot.angle, (v) => { f.rot.angle = v; this.placeMoveGizmo(f, true); }, { unit: '°', step: 15 })),
      ],
      preview: () => { if (f.pick) this.previewFeature(f, insertIdx); this.drawGizmo(); },
      onOk: () => { if (!f.pick) { this.toast(L('בחר גוף', 'Pick a body')); return false; } this.gizmo = null; this.view.clear('gizmo'); this.commitFeature(f, isNew, insertIdx); },
      onClose: () => { this.gizmo = null; this.view.clear('gizmo'); this.view.beginLabels('gz:'); this.view.endLabels('gz:'); },
    });
    if (!isNew || f.pick) this.placeMoveGizmo(f);
  };
  P.placeMoveGizmo = function (f, keep) {
    if (!f.pick) { this.gizmo = null; this.view.clear('gizmo'); return; }
    // מרכז הגוף שנבחר
    let center = f.pick;
    const res = this.res; if (res && res.bodies) { for (const b of res.bodies) { const bb = b.boundingBox(); if (f.pick.every((v, k) => v >= bb.min[k] - 1e-3 && v <= bb.max[k] + 1e-3)) { center = [0, 1, 2].map((k) => (bb.min[k] + bb.max[k]) / 2); break; } } }
    f.rot.center = center;
    const size = this.modelSize();
    this.gizmo = { kind: 'move', center, t: f.t, ang: f.rot.angle, len: Math.max(10, size * 0.3),
      setT: (nt) => { f.t = nt; this.gizmo.t = nt; this.renderPM(); this.schedulePreview(); },
      setRot: (axis, deg) => { f.rot.axis = axis; f.rot.angle = deg; this.gizmo.ang = deg; this.renderPM(); this.schedulePreview(); } };
    if (!keep) this.schedulePreview(); else { this.gizmo.t = f.t; this.schedulePreview(); }
  };

  // ======================= Combine =======================
  P.cmdCombine = function () {
    if (this.skm) this.exitSketch(true);
    const f = { id: this.newId(), type: 'combine', name: this.newName('combine'), mode: 'subtract', main: null, tools: [] };
    this.combinePM(f, true);
  };
  P.combinePM = function (f, isNew) {
    const insertIdx = isNew ? this.insertIdx() : this.doc.features.findIndex((x) => x.id === f.id);
    const mainBox = this.bodyPickBox('main', L('גוף ראשי', 'Main body'), f.main ? [{ kind: 'face', point: f.main, label: L('גוף', 'Body') }] : []);
    mainBox.next = 'tools'; mainBox.onChange = (it) => { f.main = it[0] ? it[0].point : null; };
    const toolBox = this.bodyPickBox('tools', L('גופים לשילוב', 'Bodies to combine'), (f.tools || []).map((p) => ({ kind: 'face', point: p, label: L('גוף', 'Body') })), true);
    toolBox.onChange = (it) => { f.tools = it.map((x) => x.point); };
    this.openPM({
      title: t('combine'), icon: 'combine', feat: f, boxes: [mainBox, toolBox], flyout: false,
      render: () => [this.group(L('פעולה', 'Operation'), this.sel_(null, [['add', L('חיבור', 'Add')], ['subtract', L('חיסור', 'Subtract')], ['common', L('חיתוך משותף', 'Common')]], f.mode, (v) => (f.mode = v))),
        this.group(L('גופים', 'Bodies'), this.selBox(mainBox), this.selBox(toolBox))],
      preview: () => { if (f.main && f.tools.length) this.previewFeature(f, insertIdx); },
      onOk: () => { if (!f.main || !f.tools.length) { this.toast(L('בחר גוף ראשי וגוף נוסף', 'Pick a main body and another body')); return false; } this.commitFeature(f, isNew, insertIdx); },
    });
  };

  // ======================= Shell =======================
  P.cmdShell = function () {
    if (this.skm) this.exitSketch(true);
    const faces = this.sel.filter((s) => s.kind === 'face' && s.info && s.info.planar);
    const f = { id: this.newId(), type: 'shell', name: this.newName('shell'), t: 2, pick: faces[0] ? faces[0].point : null, open: faces.map((s) => ({ n: s.info.normal, pt: s.point })) };
    this.shellPM(f, true, faces);
  };
  P.shellPM = function (f, isNew, faces) {
    const insertIdx = isNew ? this.insertIdx() : this.doc.features.findIndex((x) => x.id === f.id);
    const box = { key: 'open', label: L('פאות לפתיחה', 'Faces to remove'), icon: 'shell', accepts: ['face'], multi: true, hint: L('הקש על הפאה שתהיה פתוחה (אופציונלי)', 'Tap the face to leave open (optional)'),
      items: (faces && faces.length ? faces : (f.open || []).map((o, i) => ({ kind: 'face', face: i, point: o.pt, info: { normal: o.n, planar: true } }))).map((s) => ({ ...s })),
      convert: (it) => (it.kind === 'face' && it.info && it.info.planar ? it : null),
      onChange: (items) => { f.open = items.map((s) => ({ n: s.info.normal, pt: s.point })); f.pick = items[0] ? items[0].point : f.pick; } };
    this.openPM({
      title: t('shell'), icon: 'shell', feat: f, boxes: [box], flyout: false,
      msg: L('Shell עובד על חלקים עם חתך קבוע (קופסה, פרופיל, צינור)', 'Shell works on prismatic parts (box, profile, tube)'),
      render: () => [this.group(t('parameters'), this.num(L('עובי דופן', 'Thickness'), f.t, (v) => (f.t = v), { min: 0.01, icon: 'shell', step: 0.5 }), this.selBox(box))],
      preview: () => this.previewFeature(f, insertIdx),
      onOk: () => this.commitFeature(f, isNew, insertIdx),
    });
  };

  // ======================= Loft / Sweep =======================
  P.cmdLoft = function () {
    if (this.skm) this.exitSketch(true);
    const sks = this.sel.filter((s) => s.kind === 'feat' && featureById(this.doc, s.id)?.type === 'sketch').map((s) => s.id);
    const f = { id: this.newId(), type: 'loft', name: this.newName('loft'), a: sks[0] || null, b: sks[1] || null, op: 'add' };
    this.loftPM(f, true);
  };
  P.loftPM = function (f, isNew) {
    const insertIdx = isNew ? this.insertIdx() : this.doc.features.findIndex((x) => x.id === f.id);
    const a = this.sketchBox('a', L('פרופיל 1', 'Profile 1'), f.a, 'b'); a.onChange = (it) => (f.a = it[0] ? it[0].id : null);
    const b = this.sketchBox('b', L('פרופיל 2', 'Profile 2'), f.b); b.onChange = (it) => (f.b = it[0] ? it[0].id : null);
    this.openPM({
      title: t('loft'), icon: 'loft', feat: f, boxes: [a, b], showAllSketches: true, active: f.a ? 'b' : 'a',
      msg: L('שתי סקיצות סגורות על מישורים שונים', 'Two closed sketches on different planes'),
      render: () => [this.group(L('פרופילים', 'Profiles'), this.selBox(a), this.selBox(b)), this.group(L('פעולה', 'Operation'), this.sel_(null, [['add', t('extrude')], ['cut', t('cut')]], f.op, (v) => (f.op = v)))],
      preview: () => { if (f.a && f.b) this.previewFeature(f, insertIdx); },
      onOk: () => { if (!f.a || !f.b) { this.toast(L('בחר שתי סקיצות', 'Select two sketches')); return false; } this.commitFeature(f, isNew, insertIdx); },
    });
  };
  P.cmdSweep = function () {
    if (this.skm) this.exitSketch(true);
    const sks = this.sel.filter((s) => s.kind === 'feat' && featureById(this.doc, s.id)?.type === 'sketch').map((s) => s.id);
    const f = { id: this.newId(), type: 'sweep', name: this.newName('sweep'), profile: sks[0] || null, path: sks[1] || null, op: 'add' };
    this.sweepPM(f, true);
  };
  P.sweepPM = function (f, isNew) {
    const insertIdx = isNew ? this.insertIdx() : this.doc.features.findIndex((x) => x.id === f.id);
    const a = this.sketchBox('p', L('פרופיל (סקיצה סגורה)', 'Profile (closed sketch)'), f.profile, 'r'); a.onChange = (it) => (f.profile = it[0] ? it[0].id : null);
    const b = this.sketchBox('r', L('מסלול (קווים/קשתות)', 'Path (lines/arcs)'), f.path); b.onChange = (it) => (f.path = it[0] ? it[0].id : null);
    this.openPM({
      title: t('sweep'), icon: 'sweep', feat: f, boxes: [a, b], showAllSketches: true, active: f.profile ? 'r' : 'p',
      msg: L('הפרופיל צריך להיות ניצב למסלול בנקודת ההתחלה שלו', 'The profile should be perpendicular to the start of the path'),
      render: () => [this.group(L('סקיצות', 'Sketches'), this.selBox(a), this.selBox(b)), this.group(L('פעולה', 'Operation'), this.sel_(null, [['add', t('extrude')], ['cut', t('cut')]], f.op, (v) => (f.op = v)))],
      preview: () => { if (f.profile && f.path) this.previewFeature(f, insertIdx); },
      onOk: () => { if (!f.profile || !f.path) { this.toast(L('בחר פרופיל ומסלול', 'Select a profile and a path')); return false; } this.commitFeature(f, isNew, insertIdx); },
    });
  };

  // ======================= מצב עבודה ישיר (עט) =======================
  P.setDirect = function (on) {
    this.direct = on;
    try { localStorage.setItem('padcad.direct', on ? '1' : '0'); } catch (e) { /* */ }
    document.body.classList.toggle('direct', on);
    this.renderDock();
    setTimeout(() => this.view.resize(), 50);
  };
  P.renderDock = function () {
    let dock = $('#dock');
    if (!dock) { dock = h('div', { id: 'dock' }); $('#gfx').append(dock); }
    dock.innerHTML = '';
    if (!this.direct) { dock.style.display = 'none'; return; }
    dock.style.display = '';
    const sk = !!this.skm; const tool = this.skm && this.skm.tool;
    const B = (ic, label, fn, on) => h('button', { cls: 'dk' + (on ? ' on' : ''), title: label, onclick: () => { this.closePopups(); fn(); this.renderDock(); } }, h('span', { cls: 'dki', html: ICONS[ic] }), h('span', { cls: 'dkl' }, label));
    const sep = () => h('span', { cls: 'dksep' });
    const items = [
      B('select', L('בחירה', 'Select'), () => { if (this.skm) this.skm.setTool(null); }, sk && !tool),
      sep(),
      B('line', t('line'), () => this.skTool('line'), tool === 'line'),
      B('rect', L('מלבן', 'Rectangle'), () => this.skTool('rect'), tool === 'rect'),
      B('circle', t('circle'), () => this.skTool('circle'), tool === 'circle'),
      B('arc3', L('קשת', 'Arc'), () => this.skTool('arc3'), tool === 'arc3'),
      B('smartDim', L('מידה', 'Dimension'), () => this.skTool('smartDim'), tool === 'smartDim'),
      B('trim', L('גזירה', 'Trim'), () => this.skTool('trim'), tool === 'trim'),
      sep(),
      B('extrude', 'Push/Pull', () => this.cmdPushPull()),
      B('fillet', t('fillet'), () => this.cmdEdgeFeat('fillet')),
      B('move', L('הזזה', 'Move'), () => this.cmdMove()),
      B('shell', 'Shell', () => this.cmdShell()),
      B('combine', L('שילוב', 'Combine'), () => this.cmdCombine()),
      sep(),
      B('measure', t('measure'), () => this.cmdMeasure()),
      B('section', t('section'), () => this.cmdSection()),
      sk ? B('exitSketch', L('סיום', 'Done'), () => this.exitSketch(true)) : null,
    ].filter(Boolean);
    dock.append(...items);
  };
}

function segD(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  let tt = L2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / L2 : 0; tt = Math.max(0, Math.min(1, tt));
  return Math.hypot(px - a[0] - tt * dx, py - a[1] - tt * dy);
}
void STD;
