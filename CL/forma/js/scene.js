// Forma — תצוגה תלת-ממדית: מצלמה (Z למעלה), רשת, גופים, סקיצות, בחירה ומחוות מגע/עיפרון
import * as THREE from 'three';
import { LineSegments2 } from '../lib/addons/LineSegments2.js';
import { LineSegmentsGeometry } from '../lib/addons/LineSegmentsGeometry.js';
import { LineMaterial } from '../lib/addons/LineMaterial.js';
import { RoomEnvironment } from '../lib/addons/RoomEnvironment.js';
import { MAT, ENV } from './materials.js';
import { v3, analyzeFaces } from './geo.js';
import { toWorld, curvePts, triangulateLoops, pointInLoops } from './kernel.js';

export const C = {
  accent: 0x3d6bff, accentHi: 0x6f92ff, body: '#e2e4e9', edge: 0x2a2d35, curve: 0x2a2c31, curveCons: 0x8c8c90,
  region: 0x8fb0ff, regionSel: 0x3d6bff, hover: 0xffa53d,
};

export class Scene3D {
  constructor(el, overlay) {
    this.el = el; this.overlay = overlay;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    el.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement; this.canvas.className = 'gl';
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1e6);
    this.camera.up.set(0, 0, 1);
    this.target = new THREE.Vector3(0, 0, 0);
    this.viewH = 260; this.dist = 20000;
    this.yaw = -Math.PI / 4 - 0.25; this.pitch = 0.55;
    this.scene.add(this.camera);
    try { const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; } catch (e) { /* */ }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.95;
    this.hemi = new THREE.HemisphereLight(0xf4f6ff, 0x5d6475, 1.8); this.scene.add(this.hemi);
    const key = new THREE.DirectionalLight(0xfffaf2, 4.0); key.position.set(-1.6, 1.3, 0.55); this.camera.add(key);
    this.keyLight = key; this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.VSMShadowMap;
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.9); fill.position.set(1.2, -0.5, 0.5); this.camera.add(fill);
    // האורות צמודים למצלמה — גם המטרה שלהם, אחרת הם תמיד מאירים מכיוון המבט וכל הפאות נראות באותו גוון
    this.fillLight = fill;
    for (const L of [key, fill]) { L.target.position.set(0, 0, -1); this.camera.add(L.target); }
    this.groups = {};
    for (const g of ['grid', 'bodies', 'sketches', 'preview', 'hl', 'dims', 'draft', 'gizmo', 'section', 'centers']) { this.groups[g] = new THREE.Group(); this.scene.add(this.groups[g]); }
    this.lineMats = new Set(); this.labels = new Map(); this.handlers = {}; this.pointers = new Map();
    this.bodyViews = new Map(); this.sketchViews = new Map();
    this.needs = true; this.gridOn = true;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(el);
    this.bindInput();
    const loop = () => { requestAnimationFrame(loop); this.tick(); };
    loop();
  }

  // ---------- קווים ----------
  lineMat(color, width = 1.6, opts = {}) {
    // קווים דקים: כל העוביים מוקטנים ל-60% (מינימום 0.7 פיקסל); זוהר רחב של ידיות נשאר
    const lw = width >= 8 ? width : Math.max(0.7, width * 0.6);
    const m = new LineMaterial({ color, linewidth: lw, worldUnits: false, dashed: !!opts.dashed, dashSize: opts.dash || 5, gapSize: opts.gap || 4, transparent: !!opts.transparent || opts.opacity !== undefined, opacity: opts.opacity ?? 1, depthTest: opts.depthTest ?? true });
    if (opts.dashed) m.defines.USE_DASH = '';
    m.toneMapped = false; m.resolution.set(this.w || 1, this.h || 1);
    this.lineMats.add(m); return m;
  }
  segs(positions, color, width, opts = {}) {
    const g = new LineSegmentsGeometry(); g.setPositions(positions);
    const l = new LineSegments2(g, this.lineMat(color, width, opts));
    if (opts.dashed) l.computeLineDistances();
    if (opts.order) l.renderOrder = opts.order;
    return l;
  }
  disposeObj(o) { o.traverse((x) => { if (x.geometry && !x.userData.shared) x.geometry.dispose(); if (x.material) { this.lineMats.delete(x.material); x.material.dispose(); } }); }
  clear(name) { const g = this.groups[name]; for (const ch of [...g.children]) { g.remove(ch); this.disposeObj(ch); } this.needs = true; }

  resize() {
    const r = this.el.getBoundingClientRect();
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.renderer.setSize(this.w, this.h, false);
    this.canvas.style.width = this.w + 'px'; this.canvas.style.height = this.h + 'px';
    for (const m of this.lineMats) m.resolution.set(this.w, this.h);
    this.updateCamera();
  }
  get wpp() { return this.viewH / this.h; }
  viewDir() { const cp = Math.cos(this.pitch); return new THREE.Vector3(cp * Math.cos(this.yaw), cp * Math.sin(this.yaw), Math.sin(this.pitch)); } // מהמטרה אל המצלמה
  updateCamera() {
    const a = this.w / this.h, hh = this.viewH / 2;
    Object.assign(this.camera, { left: -hh * a, right: hh * a, top: hh, bottom: -hh });
    const d = this.viewDir();
    this.camera.position.copy(this.target).addScaledVector(d, this.dist);
    const up = Math.abs(Math.cos(this.pitch)) < 1e-4 ? new THREE.Vector3(-Math.cos(this.yaw) * Math.sign(this.pitch), -Math.sin(this.yaw) * Math.sign(this.pitch), 0) : new THREE.Vector3(0, 0, Math.cos(this.pitch) >= 0 ? 1 : -1);
    this.camera.up.copy(up);
    this.camera.lookAt(this.target);
    this.camera.near = 1; this.camera.far = this.dist * 2 + 1e5;
    this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
    this.needs = true; this._gridDirty = true;
  }
  // ---------- מבטים ----------
  animateTo(yaw, pitch, target, viewH, ms = 420) {
    const y0 = this.yaw, p0 = this.pitch, t0 = this.target.clone(), h0 = this.viewH;
    let dy = yaw - y0; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    const t1 = target ? new THREE.Vector3(...target) : t0.clone(); const h1 = viewH || h0;
    const st = performance.now();
    this.anim = (now) => {
      let k = Math.min(1, (now - st) / ms); k = 1 - Math.pow(1 - k, 3);
      this.yaw = y0 + dy * k; this.pitch = p0 + (pitch - p0) * k; this.target.lerpVectors(t0, t1, k); this.viewH = h0 + (h1 - h0) * k;
      this.updateCamera(); if (k >= 1) this.anim = null;
    };
  }
  setView(name, box) {
    const V = { home: [-Math.PI / 4 - 0.25, 0.55], top: [-Math.PI / 2, Math.PI / 2 - 1e-5], bottom: [-Math.PI / 2, -Math.PI / 2 + 1e-5], front: [-Math.PI / 2, 0], back: [Math.PI / 2, 0], right: [0, 0], left: [Math.PI, 0] }[name];
    const fit = box ? this.fitParams(box, V[0], V[1]) : null;
    this.animateTo(V[0], V[1], fit ? fit.c : null, fit ? fit.h : null);
  }
  // יישור למבט הצירי הקרוב ביותר (למעלה/למטה/קדימה/אחורה/ימין/שמאל), בלי לשנות זום ומרכז
  snapToAxis() {
    const d = this.viewDir(); const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z); const Q = Math.PI / 2;
    if (az >= ax && az >= ay) this.animateTo(Math.round(this.yaw / Q) * Q, Math.sign(d.z) * (Q - 1e-5), null, null, 360);
    else if (ax >= ay) this.animateTo(d.x > 0 ? 0 : Math.PI, 0, null, null, 360);
    else this.animateTo(d.y > 0 ? Q : -Q, 0, null, null, 360);
  }
  lookAtFrame(frame, pts, minH, align) {
    this.normalFrame = { ...frame }; // אחרי Normal To: גרירת עט גם מחוץ לפאה מציירת על המישור הזה
    // מבט ישר בדיוק: בפאה אופקית (למעלה/למטה) הסיבוב סביב Z ננעל לכפולה של 90°, כך שקצוות הגוף ישרים על המסך
    const n = frame.n; const Q = Math.PI / 2; let pitch, yaw;
    if (Math.abs(n[2]) > 0.9995) {
      pitch = Math.sign(n[2]) * (Q - 1e-5);
      // align = כיוון צלע של הפאה: נבחר סיבוב שבו הצלע אופקית/אנכית, הקרוב ביותר למבט הנוכחי
      const a0 = align && Math.hypot(align[0], align[1]) > 1e-6 ? Math.atan2(-align[0], align[1]) : 0;
      yaw = a0 + Math.round((this.yaw - a0) / Q) * Q;
    }
    else { pitch = Math.max(-Q + 1e-5, Math.min(Q - 1e-5, Math.asin(Math.max(-1, Math.min(1, n[2]))))); yaw = Math.atan2(n[1], n[0]); }
    let c = null, h = null;
    if (pts && pts.length) { const f = this.fitParams(boxOf(pts), yaw, pitch); c = f.c; h = f.h * 1.75; } // מרווח נדיב: הפאה תופסת כ-40% מהמסך ולא ממלאת אותו
    if (minH && h) h = Math.max(h, minH);
    this.animateTo(yaw, pitch, c, h);
  }
  fitParams(box, yaw, pitch) {
    const save = [this.yaw, this.pitch]; this.yaw = yaw; this.pitch = pitch; this.updateCamera();
    const c = box.getCenter(new THREE.Vector3());
    const inv = this.camera.quaternion.clone().invert(); let w = 0, h = 0;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { const q = new THREE.Vector3(x, y, z).sub(c).applyQuaternion(inv); w = Math.max(w, Math.abs(q.x)); h = Math.max(h, Math.abs(q.y)); }
    [this.yaw, this.pitch] = save; this.updateCamera();
    return { c: c.toArray(), h: Math.max(h * 2, (w * 2) / (this.w / this.h), 10) * 1.35 };
  }
  fit(box) { if (!box || box.isEmpty()) box = new THREE.Box3(new THREE.Vector3(-80, -80, 0), new THREE.Vector3(80, 80, 40)); const f = this.fitParams(box, this.yaw, this.pitch); this.animateTo(this.yaw, this.pitch, f.c, f.h); }
  // ---------- ניווט ----------
  orbit(dx, dy) {
    const pivot = this.pivot;
    const before = pivot ? this.project(pivot.toArray()) : null;
    this.yaw -= dx * 0.008; this.pitch = Math.max(-Math.PI / 2 + 1e-4, Math.min(Math.PI / 2 - 1e-4, this.pitch + dy * 0.008));
    this.updateCamera();
    if (pivot) { const after = this.project(pivot.toArray()); this.pan(before[0] - after[0], before[1] - after[1]); }
  }
  pan(dx, dy) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.target.addScaledVector(right, -dx * this.wpp).addScaledVector(up, dy * this.wpp); // מזיז את התוכן בפיקסלים
    this.updateCamera();
  }
  zoomAt(sx, sy, f) {
    const b = this.onTargetPlane(sx, sy);
    this.viewH = Math.min(5e5, Math.max(0.5, this.viewH * f)); this.updateCamera();
    const a = this.onTargetPlane(sx, sy); this.target.add(b.sub(a)); this.updateCamera();
  }
  onTargetPlane(sx, sy) {
    const p = new THREE.Vector3((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1, 0).unproject(this.camera);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    return p.addScaledVector(dir, this.target.clone().sub(p).dot(dir));
  }
  ray(sx, sy) { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1), this.camera); return rc; }
  // נקודה על מישור (מקומי) + עומק
  toPlane(frame, sx, sy) {
    const r = this.ray(sx, sy).ray; const n = new THREE.Vector3(...frame.n), o = new THREE.Vector3(...frame.o);
    const den = r.direction.dot(n); if (Math.abs(den) < 1e-7) return null;
    const t = o.clone().sub(r.origin).dot(n) / den;
    const p = r.origin.clone().addScaledVector(r.direction, t).sub(o);
    return { x: p.dot(new THREE.Vector3(...frame.u)), y: p.dot(new THREE.Vector3(...frame.v)), t, grazing: Math.abs(den) < 0.08 };
  }
  project(p) { const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera); return [((v.x + 1) / 2) * this.w, ((1 - v.y) / 2) * this.h, v.z]; }
  depth(p) { return new THREE.Vector3(...p).sub(this.camera.position).dot(new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion)); }

  // ---------- רשת קרקע ----------
  buildGrid() {
    this._gridDirty = false; this.clear('grid');
    if (!this.gridOn) return;
    const span = this.viewH * 2.2 + Math.abs(this.target.z) * 2;
    let step = Math.pow(10, Math.floor(Math.log10(this.viewH / 12)));
    if (this.viewH / step > 60) step *= 5; else if (this.viewH / step > 30) step *= 2;
    const major = step * (String(step)[0] === '2' ? 5 : 10) / (String(step)[0] === '5' ? 2 : 1);
    this.gridStep = step;
    const cx = Math.round(this.target.x / major) * major, cy = Math.round(this.target.y / major) * major;
    const n = Math.ceil(span / step);
    const minor = [], maj = [];
    for (let i = -n; i <= n; i++) {
      const x = cx + i * step, y = cy + i * step; const isM = Math.abs(Math.round(x / major) * major - x) < step * 0.01; const isMy = Math.abs(Math.round(y / major) * major - y) < step * 0.01;
      if (Math.abs(x) > step * 0.01) (isM ? maj : minor).push(x, cy - n * step, 0, x, cy + n * step, 0);
      if (Math.abs(y) > step * 0.01) (isMy ? maj : minor).push(cx - n * step, y, 0, cx + n * step, y, 0);
    }
    const mk = (arr, col, op) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false })); };
    this.groups.grid.add(mk(minor, 0x8e8e8e, 0.2), mk(maj, 0x6e6e6e, 0.34));
    const L = n * step;
    this.groups.grid.add(mk([cx - L, 0, 0, cx + L, 0, 0], 0xe5484d, 0.7), mk([0, cy - L, 0, 0, cy + L, 0], 0x30a46c, 0.7));
    // ציר Z כחול שעולה מהראשית (כמו ב-Shapr3D)
    const zL = Math.max(L, Math.abs(this.target.z) * 2 + this.viewH * 2); this.groups.grid.add(mk([0, 0, 0, 0, 0, zL], 0x3d6bff, 0.75));
  }

  // ---------- גופים ----------
  setBodies(bodies) {
    for (const [id, bv] of this.bodyViews) { this.groups.bodies.remove(bv.group); this.disposeObj(bv.group); }
    this.bodyViews.clear();
    for (const b of bodies) {
      if (b.hidden) continue;
      const bv = this.buildBody(b); this.bodyViews.set(b.id, bv); this.groups.bodies.add(bv.group);
    }
    this._silKey = null; this.needs = true; if (this.vizOn) this.updateShadow();
  }
  buildBody(b) {
    const mesh = b.mf.getMesh(); const np = mesh.numProp, vp = mesh.vertProperties, nv = vp.length / np;
    const pos = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) { pos[i * 3] = vp[i * np]; pos[i * 3 + 1] = vp[i * np + 1]; pos[i * 3 + 2] = vp[i * np + 2]; }
    const tris = Uint32Array.from(mesh.triVerts);
    const info = analyzeFaces(pos, tris);
    const nt = tris.length / 3; const P = new Float32Array(nt * 9), N = new Float32Array(nt * 9); const vn = new Map();
    for (let t = 0; t < nt; t++) { const f = info.triFace[t]; for (let k = 0; k < 3; k++) { const vi = tris[t * 3 + k]; const key = vi * 100000 + f; let a = vn.get(key); if (!a) { a = [0, 0, 0]; vn.set(key, a); } const n = info.triN[t], w = info.triA[t]; a[0] += n[0] * w; a[1] += n[1] * w; a[2] += n[2] * w; } }
    for (let t = 0; t < nt; t++) { const f = info.triFace[t]; const planar = info.faces[f].planar; for (let k = 0; k < 3; k++) { const vi = tris[t * 3 + k]; P.set([pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]], t * 9 + k * 3); N.set(planar ? info.faces[f].normal : v3.norm(vn.get(vi * 100000 + f)), t * 9 + k * 3); } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3)); geo.computeBoundingBox(); geo.computeBoundingSphere();
    const mat = this.bodyMaterial(b);
    if (!b.ghost) this.applyMode(mat);
    const m = new THREE.Mesh(geo, mat); m.userData.bodyId = b.id; m.castShadow = true;
    const group = new THREE.Group(); group.add(m);
    const ed = this.segs(info.edges, C.edge, 1.7, {}); ed.userData.edges = true; ed.visible = !this.vizOn; group.add(ed);
    const bv = { group, mesh: m, info, pos, tris, edges: info.edges, id: b.id, b };
    if (this.secPlane && !b.ghost) this.clipBody(bv, true);
    return bv;
  }
  // ---------- חתך (Section View) ----------
  // מישור חתך: מסתירים את מה שמעליו; הפנים של הגוף (צד אחורי) נצבעים בצבע אחיד = "משטח החתך"
  clipBody(bv, on) {
    const pl = on ? [this.secPlane] : null;
    const m = bv.mesh.material; m.clippingPlanes = pl; m.side = on ? THREE.FrontSide : THREE.DoubleSide; m.needsUpdate = true;
    for (const ch of bv.group.children) if (ch.material && ch !== bv.mesh && !ch.userData.cap) { ch.material.clippingPlanes = pl; ch.material.needsUpdate = true; }
    if (bv.silh) bv.silh.visible = !on && !this.vizOn;
    if (bv.cap) { bv.group.remove(bv.cap); bv.cap.material.dispose(); bv.cap = null; }
    if (on) {
      const col = new THREE.Color(m.color).lerp(new THREE.Color(0x3d6bff), 0.35).multiplyScalar(0.82);
      const cap = new THREE.Mesh(bv.mesh.geometry, new THREE.MeshBasicMaterial({ color: col, side: THREE.BackSide, clippingPlanes: pl }));
      cap.userData.cap = true; cap.userData.shared = true; cap.userData.bodyId = bv.id; bv.cap = cap; bv.group.add(cap);
    }
  }
  // sec = null (כבוי) או { p, n, d }: מישור דרך p - n*d, ומסתירים את הצד שאליו n מצביע
  setSection(sec) {
    this.renderer.localClippingEnabled = true;
    this.clear('section');
    if (!sec) { this.secPlane = null; this.secInfo = null; for (const bv of this.bodyViews.values()) this.clipBody(bv, false); this.needs = true; return; }
    const n = v3.norm(sec.n); const o = v3.sub(sec.p, v3.mul(n, sec.d || 0));
    const had = !!this.secPlane;
    this.secPlane = this.secPlane || new THREE.Plane();
    this.secPlane.set(new THREE.Vector3(-n[0], -n[1], -n[2]), v3.dot(n, o));
    this.secInfo = { o, n };
    if (!had) for (const bv of this.bodyViews.values()) this.clipBody(bv, true);
    // מסגרת שקופה של מישור החתך בגודל המודל
    const box = new THREE.Box3(); for (const bv of this.bodyViews.values()) box.expandByObject(bv.mesh);
    if (!box.isEmpty()) {
      const R = box.getSize(new THREE.Vector3()).length() * 0.42 + this.wpp * 16;
      const u = v3.norm(Math.abs(n[2]) < 0.9 ? v3.cross(n, [0, 0, 1]) : v3.cross(n, [1, 0, 0])), w = v3.cross(n, u);
      const c = box.getCenter(new THREE.Vector3()).toArray(); const k = v3.dot(v3.sub(c, o), n); const cc = v3.sub(c, v3.mul(n, k));
      const C = (a, b) => v3.add(cc, v3.add(v3.mul(u, a * R), v3.mul(w, b * R)));
      const q = [C(-1, -1), C(1, -1), C(1, 1), C(-1, 1)];
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]], 3));
      const quad = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x3d6bff, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
      quad.renderOrder = 15; this.groups.section.add(quad);
      this.groups.section.add(this.segs([...q[0], ...q[1], ...q[1], ...q[2], ...q[2], ...q[3], ...q[3], ...q[0]], 0x3d6bff, 1.6, { opacity: 0.7 }));
    }
    this.needs = true;
  }
  // נקודה שנחתכה (מוסתרת) — לא בוחרים אותה
  clipped(pt) { return !!this.secPlane && this.secPlane.distanceToPoint(new THREE.Vector3(pt[0], pt[1], pt[2])) < -1e-6; }
  // חומר הגוף: ברירת מחדל, או חומר מהספרייה (b.mat) בצבע הגוף
  bodyMaterial(b) {
    const base = { color: new THREE.Color(b.color || (this.vizOn ? '#cbcbcd' : C.body)), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide, transparent: !!b.ghost, opacity: b.ghost ? 0.35 : 1 };
    const md = !b.ghost && b.mat && MAT[b.mat];
    // מצב מודל: חומר מט — כל פאה בגוון אחר לפי כיוון האור (כמו בתוכנות CAD); בהדמיה: חומר עם השתקפויות
    if (!md && !this.vizOn) return new THREE.MeshLambertMaterial({ ...base });
    if (!md) return new THREE.MeshStandardMaterial({ ...base, metalness: 0.15, roughness: 0.5, envMapIntensity: 0.55 });
    const p = { ...md.p }; const ei = p.envMapIntensity ?? 1; delete p.envMapIntensity;
    const mat = new THREE.MeshPhysicalMaterial({ ...base, ...p, envMapIntensity: ei * (this.vizEnv ? this.vizEnv.env : 0.8) });
    mat.userData.envI = ei;
    // זכוכית: שקיפות אמיתית (transmission) לא רואה את רקע ה-CSS, לכן שקיפות רגילה + השתקפויות חזקות
    if (p.transmission) { mat.transmission = 0; mat.userData.op = 1 - 0.8 * p.transmission + p.roughness * 0.9; mat.specularIntensity = 1; mat.userData.glass = true; }
    return mat;
  }
  // מצב Visualization: בלי רשת/סקיצות/צלעות, רקע וסביבה לבחירה, צל רך על הרצפה
  // סביבת סטודיו פרוצדורלית: כיפה עם מעבר צבע + סופטבוקסים בהירים שנותנים השתקפויות חדות במתכות ובפלסטיק מבריק
  studioEnv(e) {
    this._envCache = this._envCache || new Map(); if (this._envCache.has(e.id)) return this._envCache.get(e.id);
    const sc = new THREE.Scene(); const [top, mid, bot] = e.dome || ['#ffffff', '#d9dade', '#55575d'];
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
      uniforms: { a: { value: new THREE.Color(top) }, b: { value: new THREE.Color(mid) }, c: { value: new THREE.Color(bot) } },
      vertexShader: 'varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 a; uniform vec3 b; uniform vec3 c; varying vec3 vp; void main(){ float t = normalize(vp).z; vec3 col = t > 0.0 ? mix(b, a, smoothstep(0.0, 0.8, t)) : mix(b, c, smoothstep(0.0, 0.35, -t)); gl_FragColor = vec4(col, 1.0); }' }));
    sc.add(dome);
    const box = (w, hh, x, y, z, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshBasicMaterial({ color: new THREE.Color(e.light || 0xffffff).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); sc.add(m); };
    box(30, 14, 0, 0, 40, 3.2);      // תקרה
    box(10, 40, -36, -18, 4, 4.5);   // שמאל-קדימה (יורד מתחת לאופק כדי שגם דפנות אנכיות יקבלו השתקפות)
    box(8, 36, 34, -10, 0, 2.6);     // ימין
    box(40, 4, 0, -40, -10, 1.6);    // פס נמוך מלפנים
    box(36, 3, 0, 38, 16, 2.2);      // פס אחורי
    box(4, 18, 20, 32, 8, 2);        // פס צד
    const pm = new THREE.PMREMGenerator(this.renderer); const tex = pm.fromScene(sc, 0.02, 0.1, 100).texture; pm.dispose();
    this._envCache.set(e.id, tex); return tex;
  }
  setViz(on, envId = 'studio') {
    this.vizOn = !!on; const e = this.vizEnv = on ? ENV[envId] || ENV.studio : null;
    if (!this._roomEnv) this._roomEnv = this.scene.environment;
    try { this.scene.environment = e ? this.studioEnv(e) : this._roomEnv; } catch (er) { console.warn(er); }
    // צבעים נאמנים יותר במצב Visualization (ACES מדהה אדום)
    this.renderer.toneMapping = e && THREE.NeutralToneMapping !== undefined ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    this.groups.grid.visible = !on; this.groups.sketches.visible = !on; this.groups.dims.visible = !on;
    this.el.style.background = e ? e.bg : '';
    this.renderer.toneMappingExposure = e ? 0.95 * e.exp : 0.95;
    this.keyLight.color.set(e && e.tint ? e.tint : 0xffffff);
    // מצב מודל: אור חזק לחומר המט; הדמיה: האור המקורי לחומרים עם השתקפויות
    this.hemi.intensity = on ? 0.35 : 1.8; this.keyLight.intensity = on ? 2.2 : 4.0; this.fillLight.intensity = on ? 0.35 : 0.9;
    for (const bv of this.bodyViews.values()) {
      for (const ch of bv.group.children) if (ch.userData.edges) ch.visible = !on;
      if (bv.silh) bv.silh.visible = !on;
      if (bv.b && !bv.b.mat && !bv.b.ghost) { const old = bv.mesh.material; const nm = this.bodyMaterial(bv.b); nm.clippingPlanes = old.clippingPlanes; nm.side = old.side; this.applyMode(nm); bv.mesh.material = nm; old.dispose(); }
      const m = bv.mesh.material; if (m.userData.envI !== undefined) m.envMapIntensity = m.userData.envI * (e ? e.env : 0.8);
    }
    this.updateShadow(); this.needs = true;
  }
  // אור עליון קבוע שמטיל צל על משטח שקוף מתחת לגופים
  updateShadow() {
    if (!this.shadowRig) {
      const L = new THREE.DirectionalLight(0xffffff, 0.9); L.castShadow = true; L.shadow.mapSize.set(1024, 1024); L.shadow.radius = 14; L.shadow.blurSamples = 20; L.shadow.bias = -0.0008;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.22 })); plane.receiveShadow = true; plane.renderOrder = -1;
      this.shadowRig = { L, plane }; this.scene.add(L, L.target, plane);
    }
    const { L, plane } = this.shadowRig; const box = new THREE.Box3();
    for (const bv of this.bodyViews.values()) box.expandByObject(bv.mesh);
    const on = this.vizOn && !box.isEmpty(); L.visible = plane.visible = on; if (!on) return;
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()); const R = Math.max(sz.x, sz.y, sz.z, 1);
    plane.position.set(c.x, c.y, box.min.z - R * 0.002); plane.scale.set(R * 8, R * 8, 1);
    L.target.position.copy(c); L.position.set(c.x + R * 0.15, c.y + R * 0.3, c.z + R * 3);
    const sc = L.shadow.camera; sc.left = sc.bottom = -R * 1.6; sc.right = sc.top = R * 1.6; sc.near = 0.1; sc.far = R * 8; sc.updateProjectionMatrix();
  }
  // מצבי תצוגה: shaded / wire / xray
  applyMode(mat) {
    const m = this.displayMode || 'shaded';
    const op = mat.userData.op ?? 1;
    mat.colorWrite = m !== 'wire'; mat.depthWrite = m === 'shaded' && op >= 1; mat.transparent = m === 'xray' || op < 1; mat.opacity = m === 'xray' ? 0.28 : op; mat.needsUpdate = true;
  }
  setDisplayMode(m) { this.displayMode = m; for (const bv of this.bodyViews.values()) this.applyMode(bv.mesh.material); this.needs = true; }
  // צילום מסך של התצוגה (עם רקע)
  screenshot() {
    this.renderer.render(this.scene, this.camera);
    const src = this.canvas; const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const ctx = c.getContext('2d');
    const e = this.vizEnv; const st = e ? e.shot : ['#f6f6f6', '#e9e9ea', '#dcdcde'];
    const g = e && e.lin ? ctx.createLinearGradient(0, 0, 0, c.height) : ctx.createRadialGradient(c.width / 2, c.height * 0.1, 0, c.width / 2, c.height * 0.1, Math.max(c.width, c.height));
    g.addColorStop(0, st[0]); g.addColorStop(0.55, st[1]); g.addColorStop(1, st[2]); ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0); return c;
  }
  updateSilhouette() {
    const q = this.camera.quaternion; const key = q.toArray().map((x) => x.toFixed(4)).join();
    if (key === this._silKey) return; this._silKey = key;
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    for (const bv of this.bodyViews.values()) {
      if (bv.silh) { bv.group.remove(bv.silh); this.disposeObj(bv.silh); bv.silh = null; }
      const se = bv.info.smoothE, Pp = bv.info.pos, N = bv.info.triN; const out = [];
      for (let i = 0; i < se.length; i += 4) { const n1 = N[se[i + 2]], n2 = N[se[i + 3]]; const s1 = n1[0] * d.x + n1[1] * d.y + n1[2] * d.z, s2 = n2[0] * d.x + n2[1] * d.y + n2[2] * d.z; if ((s1 < 0) !== (s2 < 0)) { const a = se[i], b = se[i + 1]; out.push(Pp[a * 3], Pp[a * 3 + 1], Pp[a * 3 + 2], Pp[b * 3], Pp[b * 3 + 1], Pp[b * 3 + 2]); } }
      if (out.length) { bv.silh = this.segs(out, C.edge, 1.3, {}); bv.silh.visible = !this.vizOn && !this.secPlane; bv.group.add(bv.silh); }
    }
  }
  // ---------- סקיצות ----------
  setSketches(sketches, regionsOf, selKeys) {
    this.clear('sketches'); this.sketchViews.clear();
    for (const sk of sketches) {
      if (sk.hidden) continue;
      const f = sk.frame; const g = new THREE.Group();
      const regs = regionsOf(sk);
      const lift = v3.mul(f.n, 0);
      for (const r of regs) {
        const tri = triangulateLoops(r.loops); if (!tri.length) continue;
        const flat = r.loops.flat(); const pos = new Float32Array(flat.length * 3);
        flat.forEach((p, i) => pos.set(v3.add(toWorld(f, p[0], p[1]), lift), i * 3));
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(tri.flat());
        const sel = selKeys.has('r:' + sk.id + ':' + r.key);
        const mat = new THREE.MeshBasicMaterial({ color: sel ? C.regionSel : C.region, transparent: true, opacity: sel ? 0.55 : 0.22, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false });
        const m = new THREE.Mesh(geo, mat); m.renderOrder = 2; g.add(m);
      }
      const pts = [], cons = [], selp = [];
      for (const c of sk.curves) {
        const P = curvePts(c); const arr = selKeys.has('c:' + sk.id + ':' + c.id) ? selp : c.cons ? cons : pts;
        for (let i = 0; i + 1 < P.length; i++) arr.push(...toWorld(f, ...P[i]), ...toWorld(f, ...P[i + 1]));
      }
      if (pts.length) g.add(this.segs(pts, C.curve, 2, { order: 3 }));
      if (cons.length) g.add(this.segs(cons, C.curveCons, 1.4, { dashed: true, order: 3 }));
      if (selp.length) g.add(this.segs(selp, C.accent, 3.6, { order: 4, depthTest: false }));
      this.groups.sketches.add(g);
      this.sketchViews.set(sk.id, { sk, regs, group: g });
    }
    this.needs = true;
  }

  // ---------- בחירה ----------
  pickBody(sx, sy) {
    const meshes = [...this.bodyViews.values()].map((b) => b.mesh);
    const hit = this.ray(sx, sy).intersectObjects(meshes, false).find((x) => !this.clipped(x.point.toArray()));
    if (!hit) return null;
    const bv = this.bodyViews.get(hit.object.userData.bodyId); const fi = bv.info.triFace[hit.faceIndex];
    return { bodyId: bv.id, face: fi, info: bv.info.faces[fi], point: hit.point.toArray(), depth: this.depth(hit.point.toArray()) };
  }
  pickEdge(sx, sy, tol = 12, hit) {
    let best = null, bd = tol;
    const dh = hit ? hit.depth : Infinity;
    for (const bv of this.bodyViews.values()) {
      const s = bv.edges;
      for (let i = 0; i < s.length / 6; i++) {
        const A = [s[i * 6], s[i * 6 + 1], s[i * 6 + 2]], B = [s[i * 6 + 3], s[i * 6 + 4], s[i * 6 + 5]];
        const a = this.project(A), b = this.project(B);
        const { d, t } = segDT(sx, sy, a, b);
        if (d >= bd) continue;
        const P = v3.add(A, v3.mul(v3.sub(B, A), t));
        if (this.depth(P) > dh + this.wpp * 4) continue;
        if (this.clipped(P)) continue;
        bd = d; best = { bodyId: bv.id, seg: i, point: P, segs: s, dist: d };
      }
    }
    return best;
  }
  pickCurve(sx, sy, tol = 12) {
    let best = null, bd = tol;
    for (const { sk } of this.sketchViews.values()) {
      for (const c of sk.curves) {
        const P = curvePts(c).map((p) => this.project(toWorld(sk.frame, p[0], p[1])));
        for (let i = 0; i + 1 < P.length; i++) { const { d } = segDT(sx, sy, P[i], P[i + 1]); if (d < bd) { bd = d; best = { sk, curve: c, dist: d }; } }
      }
    }
    return best;
  }
  pickRegion(sx, sy) {
    let best = null;
    for (const { sk, regs } of this.sketchViews.values()) {
      const q = this.toPlane(sk.frame, sx, sy); if (!q) continue;
      for (const r of regs) if (pointInLoops([q.x, q.y], r.loops)) { const P = toWorld(sk.frame, q.x, q.y); const d = this.depth(P); if (!best || d < best.depth - 1e-6) best = { sk, region: r, depth: d, point: P }; }
    }
    return best;
  }

  // ---------- הדגשות ----------
  setHighlight(items) {
    this.clear('hl');
    for (const it of items) {
      if (it.kind === 'face' || it.kind === 'hoverFace') {
        const bv = this.bodyViews.get(it.bodyId); if (!bv) continue;
        const tri = bv.info.faces[it.face].tris; const pos = new Float32Array(tri.length * 9);
        tri.forEach((t, j) => { for (let k = 0; k < 3; k++) { const vi = bv.tris[t * 3 + k]; pos.set([bv.pos[vi * 3], bv.pos[vi * 3 + 1], bv.pos[vi * 3 + 2]], j * 9 + k * 3); } });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const hov = it.kind === 'hoverFace';
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: hov ? C.hover : C.accent, transparent: true, opacity: hov ? 0.25 : 0.42, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, toneMapped: false }));
        m.renderOrder = 5; this.groups.hl.add(m);
      } else if (it.kind === 'edge' || it.kind === 'hoverEdge') {
        this.groups.hl.add(this.segs(it.pts, it.kind === 'edge' ? C.accent : C.hover, 4, { order: 6 }));
      } else if (it.kind === 'body' || it.kind === 'hoverBody') {
        const bv = this.bodyViews.get(it.bodyId); if (!bv) continue;
        if (it.kind === 'body') {
          // גוף נבחר: צביעה כחולה שקופה + קווי מתאר כחולים
          const m = new THREE.Mesh(bv.mesh.geometry, new THREE.MeshBasicMaterial({ color: 0x2f9bff, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, toneMapped: false }));
          m.renderOrder = 5; m.userData.shared = true; this.groups.hl.add(m);
        }
        this.groups.hl.add(this.segs(bv.edges, it.kind === 'body' ? 0x1f7fe0 : C.hover, it.kind === 'body' ? 2.4 : 3, { order: 6 }));
      } else if (it.kind === 'scan') {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(it.point, 3));
        const m = new THREE.Points(g, new THREE.PointsMaterial({ color: C.accent, size: 11, sizeAttenuation: false, depthTest: false, toneMapped: false }));
        m.renderOrder = 7; this.groups.hl.add(m);
      } else if (it.kind === 'hoverCurve') {
        this.groups.hl.add(this.segs(it.pts, C.hover, 3.4, { order: 6, depthTest: false }));
      } else if (it.kind === 'hoverRegion') {
        const tri = triangulateLoops(it.loops); if (!tri.length) continue;
        const flat = it.loops.flat(); const pos = new Float32Array(flat.length * 3); flat.forEach((p, i) => pos.set(toWorld(it.frame, p[0], p[1]), i * 3));
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(tri.flat());
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: C.hover, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, toneMapped: false }));
        m.renderOrder = 5; this.groups.hl.add(m);
      }
    }
    this.needs = true;
  }
  setPreview(list) {
    this.clear('preview');
    for (const { mf, kind } of list) {
      if (!mf || mf.isEmpty()) continue;
      const bv = this.buildBody({ id: '_p', mf, color: kind === 'cut' ? '#ff7a7a' : kind === 'ghost' ? '#c7cfdd' : '#9db7ff', ghost: true });
      bv.mesh.material.opacity = kind === 'result' ? 1 : 0.45; bv.mesh.material.transparent = kind !== 'result'; bv.mesh.material.depthWrite = kind === 'result';
      if (kind === 'result') bv.mesh.material.color.set(C.body);
      this.groups.preview.add(bv.group);
    }
    this.needs = true;
  }
  mesh(mf, color, opacity = 1) {
    const bv = this.buildBody({ id: '_m', mf, color }); bv.mesh.material.transparent = opacity < 1; bv.mesh.material.opacity = opacity; return bv.group;
  }

  // ---------- תוויות ----------
  label(key, html, world, cls = 'lbl', onEl) {
    let el = this.labels.get(key);
    if (!el) { el = document.createElement('div'); this.overlay.appendChild(el); this.labels.set(key, el); if (onEl) onEl(el); }
    if (el._html !== html) { el.innerHTML = html; el._html = html; }
    if (el.className !== cls) el.className = cls;
    el._world = world; el._alive = true; return el;
  }
  beginLabels(p) { for (const [k, el] of this.labels) if (k.startsWith(p)) el._alive = false; }
  endLabels(p) { for (const [k, el] of [...this.labels]) if (k.startsWith(p) && !el._alive) { el.remove(); this.labels.delete(k); } this.needs = true; }
  updateLabels() { for (const [, el] of this.labels) { if (!el._world) continue; const [x, y, z] = this.project(el._world); el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` + (el._rot ? ` rotate(${el._rot.toFixed(1)}deg)` : ''); el.style.visibility = z > 1 || z < -1 ? 'hidden' : ''; } }

  tick() {
    if (this.anim) this.anim(performance.now());
    if (!this.needs) return; this.needs = false;
    if (this._gridDirty) { const s = this._gridKey; const k = Math.round(Math.log2(this.viewH) * 2) + '|' + Math.round(this.target.x / (this.viewH / 4)) + '|' + Math.round(this.target.y / (this.viewH / 4)); if (k !== s || !this.groups.grid.children.length) { this._gridKey = k; this.buildGrid(); } this._gridDirty = false; }
    this.updateSilhouette();
    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
    if (this.onRender) this.onRender();
  }
  render() { this.needs = true; }
  thumbnail(w = 360, h = 240, box) {
    const cam = { t: this.target.clone(), h: this.viewH };
    if (box && !box.isEmpty()) { const f = this.fitParams(box, this.yaw, this.pitch); this.target.fromArray(f.c); this.viewH = f.h * 0.95; this.updateCamera(); }
    const grid = this.groups.grid.visible; this.groups.grid.visible = false;
    for (const g of ['sketches', 'hl', 'draft', 'gizmo', 'preview']) this.groups[g].visible = false;
    this.renderer.render(this.scene, this.camera);
    const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
    const src = this.canvas; const s = Math.max(w / src.width, h / src.height);
    ctx.drawImage(src, (w - src.width * s) / 2, (h - src.height * s) / 2, src.width * s, src.height * s);
    this.groups.grid.visible = grid; for (const g of ['hl', 'draft', 'gizmo', 'preview']) this.groups[g].visible = true; this.groups.sketches.visible = !this.vizOn; this.needs = true;
    if (box && !box.isEmpty()) { this.target.copy(cam.t); this.viewH = cam.h; this.updateCamera(); }
    return c.toDataURL('image/png');
  }

  // ---------- קלט ----------
  bindInput() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointercancel', (e) => this.onUp(e, true));
    c.addEventListener('pointerleave', (e) => { if (!this.pointers.size) this.emit('leave', this.evt(e)); });
    c.addEventListener('wheel', (e) => {
      e.preventDefault(); const r = c.getBoundingClientRect();
      if (e.ctrlKey) this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(e.deltaY * 0.01));
      else if (e.shiftKey) this.pan(-e.deltaX || -e.deltaY, 0);
      else this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(e.deltaY * 0.0018));
    }, { passive: false });
    c.addEventListener('gesturestart', (e) => e.preventDefault());
  }
  evt(e) { const r = this.canvas.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top, type: e.pointerType, shift: e.shiftKey, button: e.button, t: e.timeStamp }; }
  emit(n, ev) { const h = this.handlers[n]; return h ? h(ev) : undefined; }
  setPivot(sx, sy) {
    const hit = this.pickBody(sx, sy);
    if (hit) { this.pivot = new THREE.Vector3(...hit.point); return; }
    const g = this.toPlane({ o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, sx, sy);
    this.pivot = g && !g.grazing && Math.abs(g.x - this.target.x) < this.viewH * 3 && Math.abs(g.y - this.target.y) < this.viewH * 3 ? new THREE.Vector3(g.x, g.y, 0) : null;
  }
  onDown(e) {
    this.canvas.setPointerCapture(e.pointerId);
    const ev = this.evt(e);
    this.pointers.set(e.pointerId, { x: ev.sx, y: ev.sy, sx: ev.sx, sy: ev.sy, type: e.pointerType, t: performance.now(), button: e.button });
    if (this.pointers.size >= 2) {
      if (this.mode === 'draw') this.emit('drawcancel', ev);
      this.mode = 'multi'; this.multiMax = Math.max(this.multiMax || 0, this.pointers.size); this.multiT = this.multiT || performance.now(); this.multiMoved = this.multiMoved || 0;
      const ps = [...this.pointers.values()]; const a = ps[0], b = ps[1];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    this.multiMax = 0; this.multiT = 0; this.multiMoved = 0;
    if (e.pointerType === 'mouse' && e.button !== 0) { this.mode = e.button === 1 || e.shiftKey ? 'pan' : 'orbit'; if (this.mode === 'orbit') this.setPivot(ev.sx, ev.sy); return; }
    if (e.pointerType === 'touch') { this.mode = 'touchPending'; this.downEv = ev; return; }
    // עיפרון / עכבר שמאלי: ציור/בחירה
    this.mode = 'penPending'; this.downEv = ev;
    this.emit('penDown', ev);
  }
  onMove(e) {
    const ev = this.evt(e); const p = this.pointers.get(e.pointerId);
    if (!p) { if (e.pointerType !== 'touch') this.emit('hover', ev); return; }
    const dx = ev.sx - p.x, dy = ev.sy - p.y; p.x = ev.sx; p.y = ev.sy;
    if (this.mode === 'multi') {
      if (this.pointers.size < 2) return;
      const ps = [...this.pointers.values()]; const a = ps[0], b = ps[1];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      this.multiMoved += Math.abs(mx - this.pinch.mx) + Math.abs(my - this.pinch.my) + Math.abs(d - this.pinch.d);
      if (this.multiMoved > 12) { if (this.pinch.d > 0 && d > 0) this.zoomAt(mx, my, this.pinch.d / d); this.pan(mx - this.pinch.mx, my - this.pinch.my); }
      this.pinch = { d, mx, my }; return;
    }
    if (this.mode === 'orbit') { this.orbit(dx, dy); return; }
    if (this.mode === 'pan') { this.pan(dx, dy); return; }
    if (this.mode === 'draw') { this.emit('penDrag', ev); return; }
    const moved = Math.hypot(ev.sx - p.sx, ev.sy - p.sy);
    if (this.mode === 'touchPending' && moved > 10) {
      // אצבע אחת: סיבוב — אלא אם יש ידית לגרור
      if (this.emit('touchGrab', this.downEv)) { this.mode = 'draw'; this.emit('penDrag', ev); return; }
      this.mode = 'orbit'; this.setPivot(this.downEv.sx, this.downEv.sy); this.orbit(ev.sx - p.sx, ev.sy - p.sy);
    } else if (this.mode === 'penPending' && (p.type === 'pen' ? moved > 6 && (moved > 16 || performance.now() - p.t > 140) : moved > 4)) {
      // עיפרון: טאפ זז קצת — נחשב גרירה רק אם זז הרבה או נמשך זמן (אחרת זה טאפ)
      const ok = this.emit('penDragStart', this.downEv);
      // העיפרון אף פעם לא מסובב את המבט — סיבוב/הזזה רק באצבעות
      if (ok === false) { if (p.type === 'pen') this.mode = 'penIgnore'; else { this.mode = 'orbit'; this.setPivot(this.downEv.sx, this.downEv.sy); } } else { this.mode = 'draw'; this.emit('penDrag', ev); }
    }
  }
  onUp(e, cancel) {
    const ev = this.evt(e); const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (!p) return;
    if (this.mode === 'multi') {
      if (this.pointers.size === 0) {
        if (!cancel && this.multiMoved <= 12 && performance.now() - this.multiT < 400) this.emit(this.multiMax >= 3 ? 'redo' : 'undo', ev);
        this.mode = null; this.multiMax = 0; this.multiT = 0; this.multiMoved = 0;
      }
      return;
    }
    if (this.mode === 'draw') this.emit(cancel ? 'drawcancel' : 'penUp', ev);
    else if ((this.mode === 'touchPending' || this.mode === 'penPending') && !cancel) this.emit('tap', ev);
    if (this.pointers.size === 0) { this.mode = null; this.pivot = null; }
  }
}

export function segDT(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy), t };
}
export function boxOf(pts) { const b = new THREE.Box3(); for (const p of pts) b.expandByPoint(new THREE.Vector3(...p)); return b; }
export { THREE };
