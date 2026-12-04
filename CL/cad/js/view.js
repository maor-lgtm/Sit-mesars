// אזור הגרפיקה: סצנה, מצלמה, ניווט במגע/עט/עכבר, תצוגת גופים, מישורים וסקיצות, ובחירה
import * as THREE from 'three';
import { LineSegments2 } from './lib-lines.js';
import { LineSegmentsGeometry } from './lib-lines.js';
import { LineMaterial } from './lib-lines.js';
import { toCreasedNormals } from '../lib/addons/BufferGeometryUtils.js';
import { RoomEnvironment } from '../lib/addons/RoomEnvironment.js';
import { toWorld, v3 } from './model.js';

export const COLORS = {
  under: 0x1530d8, full: 0x101010, over: 0xe01010, sel: 0x2f86ff, hover: 0xff8a00,
  cons: 0x1530d8, inactive: 0x606878, dim: 0x101010, driven: 0x7a7a7a, plane: 0x6aa0d8,
};

export class View {
  constructor(container, overlay) {
    this.el = container;
    this.overlay = overlay;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.localClippingEnabled = true;
    container.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'gl';
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100000);
    this.target = new THREE.Vector3(0, 0, 0);
    this.viewH = 200;
    this.dist = 5000;
    this.scene.add(this.camera);
    // תאורת סביבה רכה (מראה מודרני) + אורות מצלמה
    try { const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; } catch (e) { /* */ }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.85;
    const hemi = new THREE.HemisphereLight(0xffffff, 0x5b6474, 0.3);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(-0.6, 0.9, 1.2); this.camera.add(key);
    const fill = new THREE.DirectionalLight(0xdbe7ff, 0.3); fill.position.set(1, -0.3, 0.6); this.camera.add(fill);
    this.groups = {};
    for (const g of ['body', 'preview', 'planes', 'sketches', 'active', 'hl', 'origin', 'gizmo']) { this.groups[g] = new THREE.Group(); this.scene.add(this.groups[g]); }
    this.lineMats = new Set();
    this.labels = new Map();
    this.display = 'shadedEdges';
    this.bodyColor = '#c8ccd4';
    this.handlers = {};
    this.pointers = new Map();
    this.needs = true;
    this.anim = null;
    this.buildOrigin();
    this.setView('iso', false);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(container);
    this.bindInput();
    const loop = () => { requestAnimationFrame(loop); this.tick(); };
    loop();
  }

  // ---------- חומרים ----------
  lineMat(color, width = 1.6, opts = {}) {
    const m = new LineMaterial({ color, linewidth: width, worldUnits: false, dashed: !!opts.dashed, dashSize: opts.dash || 6, gapSize: opts.gap || 4, transparent: !!opts.transparent, opacity: opts.opacity ?? 1, depthTest: opts.depthTest ?? true });
    if (opts.dashed) m.defines.USE_DASH = '';
    m.toneMapped = false;
    m.resolution.set(this.w || 1, this.h || 1);
    this.lineMats.add(m);
    return m;
  }
  segs(positions, color, width, opts) {
    const g = new LineSegmentsGeometry();
    g.setPositions(positions);
    if (opts && opts.colors) g.setColors(opts.colors);
    const m = this.lineMat(color, width, opts);
    if (opts && opts.colors) m.vertexColors = true;
    const l = new LineSegments2(g, m);
    if (opts && opts.dashed) l.computeLineDistances();
    if (opts && opts.order) l.renderOrder = opts.order;
    return l;
  }
  clear(name) {
    const g = this.groups[name];
    for (const ch of [...g.children]) {
      g.remove(ch);
      ch.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { this.lineMats.delete(o.material); o.material.dispose(); } });
    }
    this.needs = true;
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.renderer.setSize(this.w, this.h, false);
    this.canvas.style.width = this.w + 'px'; this.canvas.style.height = this.h + 'px';
    for (const m of this.lineMats) m.resolution.set(this.w, this.h);
    this.updateCamera();
  }

  updateCamera() {
    const a = this.w / this.h;
    const hh = this.viewH / 2;
    this.camera.left = -hh * a; this.camera.right = hh * a; this.camera.top = hh; this.camera.bottom = -hh;
    const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion);
    this.camera.position.copy(this.target).addScaledVector(dir, this.dist);
    this.camera.near = 0.1; this.camera.far = this.dist * 2 + 10;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.needs = true;
  }
  get wpp() { return this.viewH / this.h; } // יחידות עולם לפיקסל

  // ---------- כיווני מבט ----------
  static VIEWS = {
    front: [0, 0, 1, 0, 1, 0], back: [0, 0, -1, 0, 1, 0], left: [-1, 0, 0, 0, 1, 0], right: [1, 0, 0, 0, 1, 0],
    top: [0, 1, 0, 0, 0, -1], bottom: [0, -1, 0, 0, 0, 1], iso: [1, 1, 1, 0, 1, 0], dimetric: [0.35, 0.45, 1, 0, 1, 0], trimetric: [0.5, 0.42, 1, 0, 1, 0],
  };
  quatFor(dir, up) {
    const z = new THREE.Vector3(...dir).normalize();
    let u = new THREE.Vector3(...up);
    if (Math.abs(u.dot(z)) > 0.999) u = new THREE.Vector3(0, 0, -1);
    const x = new THREE.Vector3().crossVectors(u, z).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    const m = new THREE.Matrix4().makeBasis(x, y, z);
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }
  setView(name, animate = true) {
    const v = View.VIEWS[name];
    if (v) this.animateTo(this.quatFor(v.slice(0, 3), v.slice(3)), null, null, animate);
  }
  normalTo(frame, animate = true, center) {
    this.animateTo(this.quatFor(frame.n, frame.v), center || null, null, animate);
  }
  animateTo(q, target, viewH, animate = true) {
    const q0 = this.camera.quaternion.clone(), t0 = this.target.clone(), h0 = this.viewH;
    const t1 = target ? new THREE.Vector3(...target) : t0.clone(); const h1 = viewH || h0;
    if (!animate) { this.camera.quaternion.copy(q); this.target.copy(t1); this.viewH = h1; this.updateCamera(); return; }
    const start = performance.now();
    this.anim = (now) => {
      let k = Math.min(1, (now - start) / 380); k = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      this.camera.quaternion.slerpQuaternions(q0, q, k);
      this.target.lerpVectors(t0, t1, k);
      this.viewH = h0 + (h1 - h0) * k;
      this.updateCamera();
      if (k >= 1) this.anim = null;
    };
  }
  // מבט ניצב למסגרת + מירכוז וזום על אוסף נקודות (במבט החדש)
  normalToFit(frame, points, animate = true, margin = 1.35) {
    const q = this.quatFor(frame.n, frame.v);
    if (!points || !points.length) { this.animateTo(q, null, null, animate); return; }
    const inv = q.clone().invert();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, zc = 0;
    const loc = points.map((p) => new THREE.Vector3(...p).applyQuaternion(inv));
    for (const v of loc) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); zc += v.z; }
    zc /= loc.length;
    const c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, zc).applyQuaternion(q);
    const a = this.w / this.h;
    const vh = Math.max((y1 - y0), (x1 - x0) / a, 2) * margin;
    this.animateTo(q, [c.x, c.y, c.z], vh, animate);
  }
  fit(box, animate = true) {
    // box: THREE.Box3
    if (!box || box.isEmpty()) box = new THREE.Box3(new THREE.Vector3(-60, -60, -60), new THREE.Vector3(60, 60, 60));
    const c = box.getCenter(new THREE.Vector3());
    const pts = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z));
    const inv = this.camera.quaternion.clone().invert();
    let w = 0, h = 0;
    for (const p of pts) { const q = p.clone().sub(c).applyQuaternion(inv); w = Math.max(w, Math.abs(q.x)); h = Math.max(h, Math.abs(q.y)); }
    const a = this.w / this.h;
    const vh = Math.max(h * 2, (w * 2) / a, 1) * 1.25;
    this.dist = Math.max(2000, box.getSize(new THREE.Vector3()).length() * 4);
    this.animateTo(this.camera.quaternion.clone(), [c.x, c.y, c.z], vh, animate);
  }

  // ---------- ניווט ----------
  rotate(dx, dy) {
    const k = 0.0085;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const q1 = new THREE.Quaternion().setFromAxisAngle(up, -dx * k);
    const q2 = new THREE.Quaternion().setFromAxisAngle(right, -dy * k);
    const pivot = this.pivot || this.target;
    const off = this.target.clone().sub(pivot);
    const q = q1.multiply(q2);
    off.applyQuaternion(q);
    this.target.copy(pivot).add(off);
    this.camera.quaternion.premultiply(q);
    this.updateCamera();
  }
  pan(dx, dy) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.target.addScaledVector(right, -dx * this.wpp).addScaledVector(up, dy * this.wpp);
    this.updateCamera();
  }
  zoomAt(sx, sy, f) {
    const before = this.screenToWorldOnTargetPlane(sx, sy);
    this.viewH = Math.min(1e6, Math.max(0.01, this.viewH * f));
    this.updateCamera();
    const after = this.screenToWorldOnTargetPlane(sx, sy);
    this.target.add(before.sub(after));
    this.updateCamera();
  }
  screenToWorldOnTargetPlane(sx, sy) {
    const ndc = new THREE.Vector3((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1, 0);
    const p = ndc.unproject(this.camera);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const t = this.target.clone().sub(p).dot(dir);
    return p.addScaledVector(dir, t);
  }
  ray(sx, sy) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1), this.camera);
    rc.params.Line = { threshold: 0 };
    return rc;
  }
  // נקודה במישור סקיצה (קואורדינטות מקומיות)
  toPlane(frame, sx, sy) {
    const r = this.ray(sx, sy).ray;
    const n = new THREE.Vector3(...frame.n), o = new THREE.Vector3(...frame.o);
    const den = r.direction.dot(n);
    if (Math.abs(den) < 1e-9) return null;
    const t = o.clone().sub(r.origin).dot(n) / den;
    const p = r.origin.clone().addScaledVector(r.direction, t);
    const d = p.sub(o);
    return [d.dot(new THREE.Vector3(...frame.u)), d.dot(new THREE.Vector3(...frame.v))];
  }
  project(p) {
    const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera);
    return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h, v.z];
  }

  bindInput() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointercancel', (e) => this.onUp(e, true));
    c.addEventListener('pointerleave', (e) => { if (!this.pointers.size) this.emit('leave', this.evt(e)); });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      if (e.ctrlKey) this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(e.deltaY * 0.01));
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.5 && e.deltaMode === 0 && !e.shiftKey && Math.abs(e.deltaX) > 0) this.rotate(-e.deltaX * 0.6, 0);
      else this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(e.deltaY * 0.0018));
    }, { passive: false });
    // מחוות זום של ספארי (טרקפד)
    c.addEventListener('gesturestart', (e) => e.preventDefault());
  }
  evt(e) {
    const r = this.canvas.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top, cx: e.clientX, cy: e.clientY, type: e.pointerType, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, button: e.button, raw: e };
  }
  emit(name, ev) { const h = this.handlers[name]; return h ? h(ev) : undefined; }

  onDown(e) {
    this.canvas.setPointerCapture(e.pointerId);
    const ev = this.evt(e);
    this.pointers.set(e.pointerId, { x: ev.sx, y: ev.sy, sx: ev.sx, sy: ev.sy, type: e.pointerType, t: performance.now(), button: e.button });
    clearTimeout(this.lpTimer);
    if (this.pointers.size >= 2) {
      // שתי אצבעות: הזזה וזום
      if (this.mode === 'drag') this.emit('dragcancel', ev);
      this.mode = 'pinch';
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) {
      this.mode = e.button === 1 ? (e.ctrlKey ? 'pan' : 'rotate') : 'pending';
      if (e.button === 2) { this.pointers.get(e.pointerId).right = true; }
      return;
    }
    this.mode = 'pending';
    this.downEv = ev;
    this.lpTimer = setTimeout(() => {
      if (this.mode === 'pending' && this.pointers.size === 1) { this.mode = 'done'; this.emit('context', ev); }
    }, 550);
  }
  onMove(e) {
    const ev = this.evt(e);
    const p = this.pointers.get(e.pointerId);
    if (!p) { this.emit('hover', ev); return; }
    const dx = ev.sx - p.x, dy = ev.sy - p.y;
    p.x = ev.sx; p.y = ev.sy;
    if (this.mode === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (this.pinch.d > 0 && d > 0) this.zoomAt(mx, my, this.pinch.d / d);
      this.pan(mx - this.pinch.mx, my - this.pinch.my);
      this.pinch = { d, mx, my };
      return;
    }
    if (this.mode === 'rotate') { this.rotate(dx, dy); return; }
    if (this.mode === 'pan') { this.pan(dx, dy); return; }
    if (this.mode === 'drag') { this.emit('drag', ev); return; }
    if (this.mode === 'pending') {
      const moved = Math.hypot(ev.sx - p.sx, ev.sy - p.sy);
      const thr = p.type === 'touch' ? 10 : p.type === 'pen' ? 9 : 5;
      if (moved > thr) {
        clearTimeout(this.lpTimer);
        if (p.right) { this.mode = 'rotate'; this.rotate(ev.sx - p.sx, ev.sy - p.sy); return; }
        const grabbed = this.emit('grab', this.downEv);
        const handled = grabbed || ((p.type !== 'touch' || this.fingerDraws) ? this.emit('dragstart', this.downEv) : false);
        if (handled) { this.mode = 'drag'; this.emit('drag', ev); }
        else { this.mode = 'rotate'; this.rotate(ev.sx - p.sx, ev.sy - p.sy); }
      }
    }
  }
  onUp(e, cancel) {
    const ev = this.evt(e);
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    clearTimeout(this.lpTimer);
    if (!p) return;
    if (this.mode === 'pinch') { if (this.pointers.size === 0) this.mode = null; return; }
    if (this.mode === 'drag') { this.emit(cancel ? 'dragcancel' : 'dragend', ev); }
    else if (this.mode === 'pending' && !cancel) {
      if (p.right) this.emit('context', ev); else this.emit('tap', ev);
    }
    if (this.pointers.size === 0) this.mode = null;
  }

  updateSilhouette() {
    const info = this.faces; if (!info || !this.bodyMesh || this.display === 'shaded') { if (this.silh) this.silh.visible = false; return; }
    const q = this.camera.quaternion;
    const key = q.x.toFixed(4) + q.y.toFixed(4) + q.z.toFixed(4) + q.w.toFixed(4);
    if (key === this._silKey && this.silh && this.silh.parent) return;
    this._silKey = key;
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const se = info.smoothE, P = info.pos, N = info.triN; const out = [];
    for (let i = 0; i < se.length; i += 4) {
      const n1 = N[se[i + 2]], n2 = N[se[i + 3]];
      const s1 = n1[0] * d.x + n1[1] * d.y + n1[2] * d.z, s2 = n2[0] * d.x + n2[1] * d.y + n2[2] * d.z;
      if ((s1 < 0) !== (s2 < 0)) { const a = se[i], b = se[i + 1]; out.push(P[a * 3], P[a * 3 + 1], P[a * 3 + 2], P[b * 3], P[b * 3 + 1], P[b * 3 + 2]); }
    }
    if (this.silh) { this.groups.body.remove(this.silh); this.silh.geometry.dispose(); this.lineMats.delete(this.silh.material); this.silh.material.dispose(); this.silh = null; }
    if (out.length) { this.silh = this.segs(out, 0x1e293b, 1.15, {}); this.groups.body.add(this.silh); }
  }
  tick() {
    if (this.anim) this.anim(performance.now());
    if (!this.needs) return;
    this.needs = false;
    this.updateSilhouette();
    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
    if (this.onRender) this.onRender();
  }
  render() { this.needs = true; }
  snapshot(w = 240, h = 160) {
    this.renderer.render(this.scene, this.camera);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#c9d6e6'); g.addColorStop(1, '#ffffff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const src = this.canvas; const s = Math.min(w / src.width, h / src.height);
    ctx.drawImage(src, (w - src.width * s) / 2, (h - src.height * s) / 2, src.width * s, src.height * s);
    return c.toDataURL('image/jpeg', 0.7);
  }
  // צילום מבט לייצוא (רקע לבן, בלי מישורים/סקיצות)
  capture(q, w, h, box, margin = 1.5, lineK = 1.6, extra = []) {
    const save = { w: this.w, h: this.h, q: this.camera.quaternion.clone(), t: this.target.clone(), vh: this.viewH, dist: this.dist, pr: this.renderer.getPixelRatio(), vis: {} };
    for (const g of ['preview', 'planes', 'sketches', 'active', 'hl', 'origin']) { save.vis[g] = this.groups[g].visible; this.groups[g].visible = false; }
    this.renderer.setPixelRatio(1);
    this.w = w; this.h = h; this.renderer.setSize(w, h, false);
    for (const m of this.lineMats) { m.resolution.set(w, h); m._lw = m.linewidth; m.linewidth = m.linewidth * lineK; }
    this.camera.quaternion.copy(q);
    this.fit(box, false); this.viewH *= margin; this.updateCamera();
    this._silKey = null; this.updateSilhouette();
    for (const m of this.lineMats) if (m._lw === undefined) { m.resolution.set(w, h); m._lw = m.linewidth; m.linewidth *= lineK; }
    this.renderer.setClearColor(0xffffff, 1);
    this.renderer.render(this.scene, this.camera);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(this.renderer.domElement, 0, 0, w, h);
    const corners = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(this.project([x, y, z]));
    const pts = extra.map((p) => this.project(p));
    // שחזור
    this.renderer.setClearColor(0xffffff, 0);
    for (const m of this.lineMats) { if (m._lw !== undefined) { m.linewidth = m._lw; delete m._lw; } }
    for (const g in save.vis) this.groups[g].visible = save.vis[g];
    this.renderer.setPixelRatio(save.pr);
    this.camera.quaternion.copy(save.q); this.target.copy(save.t); this.viewH = save.vh; this.dist = save.dist;
    this.resize();
    this._silKey = null; this.needs = true;
    return { canvas: c, corners, pts };
  }
  screenshot() {
    this.renderer.render(this.scene, this.camera);
    const src = this.canvas;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, '#c9d6e6'); g.addColorStop(1, '#ffffff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0);
    return c;
  }

  // ---------- תוויות HTML ----------
  label(key, html, world, cls = 'lbl', onEl) {
    let el = this.labels.get(key);
    if (!el) { el = document.createElement('div'); el.className = cls; this.overlay.appendChild(el); this.labels.set(key, el); if (onEl) onEl(el); }
    if (el._html !== html) { el.innerHTML = html; el._html = html; }
    el.className = cls;
    el._world = world;
    el._alive = true;
    return el;
  }
  beginLabels(prefix) { for (const [k, el] of this.labels) if (k.startsWith(prefix)) el._alive = false; }
  endLabels(prefix) {
    for (const [k, el] of [...this.labels]) if (k.startsWith(prefix) && !el._alive) { el.remove(); this.labels.delete(k); }
    this.needs = true;
  }
  updateLabels() {
    for (const [, el] of this.labels) {
      if (!el._world) continue;
      const [x, y, z] = this.project(el._world);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.display = z > 1 || z < -1 ? 'none' : '';
    }
  }

  // ---------- ראשית ----------
  buildOrigin() {
    this.clear('origin');
  }
  setOrigin(visible, frame) {
    this.clear('origin');
    if (!visible) return;
    const f = frame || { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
    const s = this.wpp * 34;
    const o = f.o;
    const mk = (d, col) => {
      const e = v3.add(o, v3.mul(d, s));
      const pos = [...o, ...e];
      // ראש חץ
      const side = v3.mul(frame ? (d === f.u ? f.v : f.u) : [0, 0, 0], s * 0.12);
      const back = v3.add(o, v3.mul(d, s * 0.78));
      pos.push(...e, ...v3.add(back, side), ...e, ...v3.sub(back, side));
      return this.segs(pos, col, 2, { depthTest: false, order: 5 });
    };
    if (frame) { this.groups.origin.add(mk(f.u, 0xd02020)); this.groups.origin.add(mk(f.v, 0xd02020)); }
    else {
      // סמל ראשית של חלק (כחול)
      const pos = [];
      for (const d of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) pos.push(...o, ...v3.add(o, v3.mul(d, s * 0.6)));
      this.groups.origin.add(this.segs(pos, 0x2050c0, 1.5, { depthTest: false, order: 5 }));
    }
    this.originScale = this.wpp;
  }

  // ---------- גוף ----------
  setBody(body, opts = {}) {
    this.clear('body');
    this.silh = null; this._silKey = null;
    this.faces = null; this.bodyMesh = null; this.edgeSegs = null;
    if (!body || body.isEmpty()) { this.render(); return; }
    const mesh = body.getMesh();
    const np = mesh.numProp; const vp = mesh.vertProperties; const tv = mesh.triVerts;
    const nv = vp.length / np;
    const pos = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) { pos[i * 3] = vp[i * np]; pos[i * 3 + 1] = vp[i * np + 1]; pos[i * 3 + 2] = vp[i * np + 2]; }
    const tris = Uint32Array.from(tv);
    const info = analyzeFaces(pos, tris);
    this.faces = info;
    // גאומטריה לא-מאונדקסת עם נורמלים חלקים לפי פאה
    const nt = tris.length / 3;
    const P = new Float32Array(nt * 9), N = new Float32Array(nt * 9);
    // נורמל לכל קודקוד לפי פאה (ממוצע)
    const vn = new Map();
    for (let t = 0; t < nt; t++) {
      const f = info.triFace[t];
      for (let k = 0; k < 3; k++) {
        const vi = tris[t * 3 + k]; const key = vi * 100000 + f;
        let a = vn.get(key); if (!a) { a = [0, 0, 0]; vn.set(key, a); }
        const n = info.triN[t]; const w = info.triA[t];
        a[0] += n[0] * w; a[1] += n[1] * w; a[2] += n[2] * w;
      }
    }
    for (let t = 0; t < nt; t++) {
      const f = info.triFace[t]; const planar = info.faces[f].planar;
      for (let k = 0; k < 3; k++) {
        const vi = tris[t * 3 + k];
        P.set([pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]], t * 9 + k * 3);
        const n = planar ? info.triN[t] : v3.norm(vn.get(vi * 100000 + f));
        N.set(n, t * 9 + k * 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    const disp = this.display;
    const hlr = disp === 'hlr' || disp === 'hlv';
    const mat = hlr
      ? new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide, toneMapped: false })
      : new THREE.MeshStandardMaterial({
        color: new THREE.Color(this.bodyColor), metalness: 0.3, roughness: 0.4, envMapIntensity: 0.5,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide,
        clippingPlanes: opts.clip || [],
      });
    const m = new THREE.Mesh(geo, mat);
    m.visible = disp !== 'wire' && disp !== 'hlv';
    if (disp === 'hlv') { m.visible = true; mat.colorWrite = false; }
    this.bodyMesh = m;
    this.bodyGeo = { pos, tris };
    this.groups.body.add(m);
    this.edgeSegs = info.edges;
    if (disp !== 'shaded') {
      const e = this.segs(info.edges, 0x1e293b, 1.15, {});
      this.groups.body.add(e);
      if (disp === 'hlv' || disp === 'wire') {
        const hid = this.segs(info.edges, disp === 'wire' ? 0x000000 : 0x9aa0a8, 1, { depthTest: false, dashed: disp === 'hlv', dash: 4, gap: 3 });
        hid.renderOrder = -1;
        this.groups.body.add(hid);
      }
    }
    this.render();
  }
  setPreview(manifolds, color = 0xf2c230) {
    this.clear('preview');
    for (const { tool, op } of manifolds || []) {
      if (!tool || tool.isEmpty()) continue;
      const mesh = tool.getMesh();
      const np = mesh.numProp; const vp = mesh.vertProperties;
      const nv = vp.length / np; const pos = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) { pos[i * 3] = vp[i * np]; pos[i * 3 + 1] = vp[i * np + 1]; pos[i * 3 + 2] = vp[i * np + 2]; }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.triVerts), 1));
      const ng = toCreasedNormals(g, 0.5);
      const mat = new THREE.MeshPhongMaterial({ color: op === 'cut' ? 0x9aa6b8 : color, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, shininess: 20 });
      this.groups.preview.add(new THREE.Mesh(ng, mat));
      const info = analyzeFaces(pos, Uint32Array.from(mesh.triVerts));
      this.groups.preview.add(this.segs(info.edges, op === 'cut' ? 0x404a5a : 0x9a7400, 1.2, { transparent: true, opacity: 0.9 }));
    }
    this.render();
  }

  pickFace(sx, sy) {
    if (!this.bodyMesh || !this.bodyMesh.visible && this.display !== 'wire') return null;
    const rc = this.ray(sx, sy);
    const hit = rc.intersectObject(this.bodyMesh, false)[0];
    if (!hit) return null;
    const f = this.faces.triFace[hit.faceIndex];
    return { face: f, point: hit.point.toArray(), info: this.faces.faces[f] };
  }
  pickEdge(sx, sy, tolPx = 10) {
    if (!this.edgeSegs) return null;
    const s = this.edgeSegs; let best = -1, bd = tolPx;
    const depthHit = this.pickFace(sx, sy);
    for (let i = 0; i < s.length / 6; i++) {
      const a = this.project([s[i * 6], s[i * 6 + 1], s[i * 6 + 2]]), b = this.project([s[i * 6 + 3], s[i * 6 + 4], s[i * 6 + 5]]);
      const d = segDist2(sx, sy, a[0], a[1], b[0], b[1]);
      if (d < bd) {
        // מסננים צלעות מוסתרות
        if (depthHit && this.display !== 'wire') {
          const mid = [(s[i * 6] + s[i * 6 + 3]) / 2, (s[i * 6 + 1] + s[i * 6 + 4]) / 2, (s[i * 6 + 2] + s[i * 6 + 5]) / 2];
          const cam = this.camera.position;
          const dirv = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
          const dm = new THREE.Vector3(...mid).sub(cam).dot(dirv); const dh = new THREE.Vector3(...depthHit.point).sub(cam).dot(dirv);
          if (dm > dh + this.wpp * 6) continue;
        }
        bd = d; best = i;
      }
    }
    return best >= 0 ? best : null;
  }
  // הדגשת פאות/צלעות
  highlight(items) {
    this.clear('hl');
    for (const it of items) {
      if (it.kind === 'face' && this.faces && this.bodyGeo) {
        const tris = this.faces.faces[it.face].tris; const { pos, tris: T } = this.bodyGeo;
        const P = new Float32Array(tris.length * 9);
        tris.forEach((t, i) => { for (let k = 0; k < 3; k++) { const vi = T[t * 3 + k]; P[i * 9 + k * 3] = pos[vi * 3]; P[i * 9 + k * 3 + 1] = pos[vi * 3 + 1]; P[i * 9 + k * 3 + 2] = pos[vi * 3 + 2]; } });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3));
        const m = new THREE.MeshBasicMaterial({ color: it.hover ? COLORS.hover : COLORS.sel, transparent: true, opacity: it.hover ? 0.35 : 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4, side: THREE.DoubleSide });
        this.groups.hl.add(new THREE.Mesh(g, m));
      } else if (it.kind === 'segs') {
        this.groups.hl.add(this.segs(it.pos, it.hover ? COLORS.hover : COLORS.sel, 3, { order: 3 }));
      }
    }
    this.render();
  }

  // ---------- מישורים ----------
  drawPlanes(list) {
    // list: [{key, frame, size, state:'sel'|'hover'|'show', name}]
    this.clear('planes');
    this.beginLabels('pl:');
    for (const p of list) {
      const s = p.size;
      const f = p.frame;
      const c = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([x, y]) => toWorld(f, x + (p.cx || 0), y + (p.cy || 0)));
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...c[0], ...c[1], ...c[2], ...c[0], ...c[2], ...c[3]]), 3));
      const col = p.state === 'sel' ? 0x3c8cff : p.state === 'hover' ? 0xff9a20 : 0x8cb4e0;
      const m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: p.state === 'show' ? 0.12 : 0.2, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, m); mesh.userData.key = p.key; mesh.renderOrder = 2;
      this.groups.planes.add(mesh);
      const e = [...c[0], ...c[1], ...c[1], ...c[2], ...c[2], ...c[3], ...c[3], ...c[0]];
      this.groups.planes.add(this.segs(e, p.state === 'show' ? 0x5a7fae : col, p.state === 'show' ? 1.1 : 2, { transparent: true, opacity: 0.95 }));
      if (p.name) this.label('pl:' + p.key, p.name, c[3], 'lbl plane-lbl');
    }
    this.endLabels('pl:');
    this.render();
  }
  pickPlane(sx, sy) {
    const rc = this.ray(sx, sy);
    const meshes = this.groups.planes.children.filter((c) => c.isMesh);
    const hits = rc.intersectObjects(meshes, false);
    // מעדיפים פגיעה בשוליים (כמו סולידוורקס) — פשוט הראשונה
    return hits.length ? hits[0].object.userData.key : null;
  }
}

function segDist2(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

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
  let scale = 0; for (let i = 0; i < pos.length; i++) scale = Math.max(scale, Math.abs(pos[i]));
  const dtol = 1e-5 * (scale + 1);
  const atol = 1e-6 * (scale * scale + 1);
  const deg = new Uint8Array(nt); for (let t = 0; t < nt; t++) deg[t] = triA[t] < atol ? 1 : 0;
  const g1 = new Int32Array(nt).fill(-1); let ng = 0;
  const neighbors = (t) => { const o = []; for (let k = 0; k < 3; k++) { const arr = edgeMap.get(ek(tris[t * 3 + k], tris[t * 3 + (k + 1) % 3])); if (arr) for (const u of arr) if (u !== t) o.push(u); } return o; };
  const seedN = [];
  const order = [...Array(nt).keys()].sort((a, b) => deg[a] - deg[b]);
  for (const t of order) {
    if (g1[t] >= 0) continue;
    const st = [t]; g1[t] = ng; seedN.push(triN[t]);
    while (st.length) {
      const x = st.pop();
      if (deg[t]) break;
      for (const u of neighbors(x)) if (g1[u] < 0 && !deg[u] && v3.dot(triN[u], triN[t]) > 0.99999 && Math.abs(triD[u] - triD[t]) < dtol) { g1[u] = ng; st.push(u); }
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
