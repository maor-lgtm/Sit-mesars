// Site Scan: ייבוא סריקה תלת-ממדית של השטח (מאפליקציית סריקה — LiDAR או צילומים) כמודל ייחוס,
// יישור (רצפה מפולסת, קיר לאורך ציר), מדידה עליה, וציור סקיצה ישירות על משטחי הסריקה
import * as THREE from 'three';
import { GLTFLoader } from '../lib/addons/loaders/GLTFLoader.js';
import { OBJLoader } from '../lib/addons/loaders/OBJLoader.js';
import { PLYLoader } from '../lib/addons/loaders/PLYLoader.js';
import { $, h, fmt } from './app.js';
import { store } from './store.js';
import { parseSTL, frameFor } from './kernel.js';

export const SCAN_EXT = ['glb', 'gltf', 'obj', 'ply', 'stl'];
const v3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};

// ---------- קריאת קובץ לאובייקט three ----------
async function parseScan(buf, ext) {
  if (ext === 'glb' || ext === 'gltf') {
    const data = ext === 'gltf' ? new TextDecoder().decode(buf) : buf;
    const g = await new Promise((res, rej) => new GLTFLoader().parse(data, '', res, rej));
    return { obj: g.scene, yUp: true };
  }
  if (ext === 'obj') return { obj: new OBJLoader().parse(new TextDecoder().decode(buf)), yUp: true };
  if (ext === 'ply') {
    const geo = new PLYLoader().parse(buf);
    const vc = !!geo.attributes.color;
    if (!geo.index) {
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: vc, color: vc ? 0xffffff : 0x8a8f99 }));
      return { obj: new THREE.Group().add(pts), yUp: true };
    }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    return { obj: new THREE.Group().add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: vc, color: vc ? 0xffffff : 0xb9bcc4 }))), yUp: true };
  }
  if (ext === 'stl') {
    const tri = parseSTL(buf); const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(tri, 3)); geo.computeVertexNormals();
    return { obj: new THREE.Group().add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xb9bcc4 }))), yUp: false };
  }
  throw new Error('format');
}

// חומרים: הסריקה כבר "צבועה" באור של השטח — מציגים בלי תאורה (כמו באפליקציות הסריקה), דו-צדדי, עם שקיפות לבחירה
function prepMaterials(obj) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const src = Array.isArray(o.material) ? o.material : [o.material];
    const out = src.map((m) => {
      const hasTex = !!(m && m.map); const vc = !!(o.geometry.attributes.color);
      if (!hasTex && !vc) {
        // סריקה בלי צבע: אפור ניטרלי עם הצללה (לבן על רקע לבן לא נראה)
        if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
        const c = m && m.color && m.color.getHex() !== 0xffffff ? m.color : new THREE.Color(0xa9adb6);
        return new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, flatShading: true });
      }
      return new THREE.MeshBasicMaterial({ map: hasTex ? m.map : null, vertexColors: vc, color: hasTex || vc ? 0xffffff : m.color, side: THREE.DoubleSide });
    });
    // הסריקה נדחפת מעט לאחור בעומק — קווי סקיצה שמצוירים עליה נשארים גלויים
    for (const m of out) { m.polygonOffset = true; m.polygonOffsetFactor = 3; m.polygonOffsetUnits = 6; }
    o.material = Array.isArray(o.material) ? out : out[0];
  });
}

// מטריצת התחלה: ציר Y למעלה → Z למעלה, מטרים → מ"מ, הרצפה על z=0 והמרכז בראשית
function initialMatrix(obj, yUp) {
  const R = new THREE.Matrix4(); if (yUp) R.makeRotationX(Math.PI / 2);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj).applyMatrix4(R);
  const size = box.getSize(new THREE.Vector3()); const big = Math.max(size.x, size.y, size.z);
  const s = big > 0 && big < 300 ? 1000 : 1; // סריקות נשמרות במטרים
  const S = new THREE.Matrix4().makeScale(s, s, s);
  const c = box.getCenter(new THREE.Vector3());
  const T = new THREE.Matrix4().makeTranslation(-c.x * s, -c.y * s, -box.min.z * s);
  return T.multiply(S).multiply(R);
}

// וקטור עצמי של הערך העצמי הקטן ביותר (נורמל המישור) — Jacobi למטריצה סימטרית 3x3
function smallestEigen(C) {
  const a = [[C[0], C[1], C[2]], [C[1], C[3], C[4]], [C[2], C[4], C[5]]]; const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 30; it++) {
    let p = 0, q = 1; for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) if (Math.abs(a[i][j]) > Math.abs(a[p][q])) { p = i; q = j; }
    if (Math.abs(a[p][q]) < 1e-12) break;
    const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]); const c = Math.cos(th), s = Math.sin(th);
    for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
    for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
  }
  let m = 0; for (let i = 1; i < 3; i++) if (a[i][i] < a[m][m]) m = i;
  return { n: [V[0][m], V[1][m], V[2][m]], ev: [a[0][0], a[1][1], a[2][2]], m };
}

export function installScan(P) {
  // ---------- סצנה ----------
  P.scanViews = function () { if (!this._scanViews) this._scanViews = new Map(); return this._scanViews; };
  P.scanGroup = function () {
    const S = this.scene; if (!S.groups.scans) { S.groups.scans = new THREE.Group(); S.scene.add(S.groups.scans); } return S.groups.scans;
  };
  P.applyScanView = function (sc) {
    const v = this.scanViews().get(sc.id); if (!v) return;
    v.wrap.matrix.fromArray(sc.xf); v.wrap.matrixWorldNeedsUpdate = true; v.wrap.visible = !sc.hidden;
    const op = sc.opacity ?? 1;
    v.obj.traverse((o) => { if (!o.material) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m.transparent = op < 1; m.opacity = op; m.depthWrite = op >= 1; m.needsUpdate = true; } });
    v.world = null; this.scene.needs = true;
  };
  P.buildScanView = async function (sc, buf) {
    const { obj } = await parseScan(buf, sc.ext); prepMaterials(obj);
    const wrap = new THREE.Group(); wrap.matrixAutoUpdate = false; wrap.add(obj); wrap.userData.scanId = sc.id;
    if (!sc.xf) { sc.xf = initialMatrix(obj, sc.ext !== 'stl').toArray(); }
    const old = this.scanViews().get(sc.id); if (old) { this.scanGroup().remove(old.wrap); }
    this.scanViews().set(sc.id, { wrap, obj, world: null });
    this.scanGroup().add(wrap); this.applyScanView(sc);
  };
  P.loadScans = async function () {
    for (const [id, v] of this.scanViews()) { this.scanGroup().remove(v.wrap); } this.scanViews().clear();
    const doc = this.doc; if (!doc || !doc.scans || !doc.scans.length) return;
    for (const sc of doc.scans) {
      try { const buf = await store.get('scan:' + sc.id); if (!buf || this.doc !== doc) continue; await this.buildScanView(sc, buf); }
      catch (e) { console.warn('scan', e); }
    }
    this.renderScanPanel(); this.scene.needs = true;
  };
  // נקודות הסריקה בקואורדינטות העולם (לחישוב מישורים) — נבנה פעם אחת לכל מיקום
  P.scanWorld = function (id) {
    const v = this.scanViews().get(id); if (!v) return null; if (v.world) return v.world;
    v.wrap.updateMatrixWorld(true); const arrs = []; let n = 0;
    v.obj.traverse((o) => { if ((o.isMesh || o.isPoints) && o.geometry.attributes.position) { arrs.push(o); n += o.geometry.attributes.position.count; } });
    const step = Math.max(1, Math.floor(n / 1500000)); // מגבלה לסריקות ענקיות
    const out = new Float32Array(Math.ceil(n / step) * 3 + 3); let k = 0; const p = new THREE.Vector3();
    for (const o of arrs) { const a = o.geometry.attributes.position; for (let i = 0; i < a.count; i += step) { p.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); out[k++] = p.x; out[k++] = p.y; out[k++] = p.z; } }
    v.world = out.subarray(0, k); return v.world;
  };
  // פגיעה בסריקה מתחת לאצבע/עט
  P.pickScan = function (sx, sy) {
    const S = this.scene; const list = []; for (const v of this.scanViews().values()) if (v.wrap.visible) list.push(v.wrap);
    if (!list.length) return null;
    const rc = S.ray(sx, sy); rc.params.Points = { threshold: S.wpp * 5 };
    const hit = rc.intersectObjects(list, true).find((x) => !S.clipped || !S.clipped(x.point.toArray()));
    if (!hit) return null;
    let o = hit.object; while (o && o.userData.scanId === undefined) o = o.parent;
    let n = null; if (hit.face) n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).toArray();
    return { scanId: o && o.userData.scanId, point: hit.point.toArray(), normal: n, depth: S.depth(hit.point.toArray()) };
  };
  // מישור מקומי סביב נקודה על הסריקה (PCA של הנקודות הסמוכות) — להתאמה לקיר/רצפה רועשים
  P.scanPlane = function (hit, opts = {}) {
    const W = this.scanWorld(hit.scanId); const p0 = hit.point;
    const sc = this.doc.scans.find((s) => s.id === hit.scanId);
    // התאמת מישור (PCA) לנקודות שנבחרו לפי מסנן
    const fit = (keep) => {
      let m = 0, cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < W.length; i += 3) if (keep(W[i], W[i + 1], W[i + 2])) { m++; cx += W[i]; cy += W[i + 1]; cz += W[i + 2]; }
      if (m < 8) return null; cx /= m; cy /= m; cz /= m;
      const C = [0, 0, 0, 0, 0, 0];
      for (let i = 0; i < W.length; i += 3) if (keep(W[i], W[i + 1], W[i + 2])) { const x = W[i] - cx, y = W[i + 1] - cy, z = W[i + 2] - cz; C[0] += x * x; C[1] += x * y; C[2] += x * z; C[3] += y * y; C[4] += y * z; C[5] += z * z; }
      const e = smallestEigen(C); const ev = [...e.ev].map((x) => Math.max(0, x)).sort((a, b) => a - b);
      return { n: v3.norm(e.n), c: [cx, cy, cz], m, flat: ev[1] > 0 ? 1 - ev[0] / ev[1] : 0, spread: ev[2] > 0 ? ev[1] / ev[2] : 0 };
    };
    // שלב 1: שכונה קטנה שגדלה עד שיש מספיק נקודות שאינן על קו אחד
    let R = opts.radius || 120, f = null;
    for (let k = 0; k < 6; k++, R *= 1.6) {
      const r2 = R * R; f = fit((x, y, z) => (x - p0[0]) ** 2 + (y - p0[1]) ** 2 + (z - p0[2]) ** 2 < r2);
      if (f && f.m >= 30 && f.spread > 0.08 && f.flat > 0.8) break;
    }
    // שלב 2: הרחבה — כל הנקודות הקרובות למישור בטווח גדול יותר, פעמיים (מבטל רעש של הסריקה)
    if (f && f.flat > 0.8) {
      for (let it = 0; it < 2; it++) {
        const RR = Math.max(R, opts.wide || 700), tol = Math.max(12, RR * 0.025), n = f.n, c = f.c;
        const g = fit((x, y, z) => (x - p0[0]) ** 2 + (y - p0[1]) ** 2 + (z - p0[2]) ** 2 < RR * RR && Math.abs((x - c[0]) * n[0] + (y - c[1]) * n[1] + (z - c[2]) * n[2]) < tol);
        if (!g || g.flat < 0.8 || Math.abs(v3.dot(g.n, n)) < 0.9) break; f = g;
      }
    }
    let n = hit.normal ? v3.norm(hit.normal) : [0, 0, 1]; const flat = f ? f.flat : 0;
    if (f && (f.flat > 0.8 || !hit.normal)) n = f.n;
    // הנורמל פונה אל המצלמה
    const vd = this.scene.viewDir(); if (n[0] * vd.x + n[1] * vd.y + n[2] * vd.z > 0) n = n.map((x) => -x);
    if (opts.snap !== false) {
      // קרוב לציר (עד 7°) → בדיוק על הציר; קיר כמעט אנכי → אנכי בדיוק
      for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) { const d = v3.dot(n, ax); if (Math.abs(d) > Math.cos((7 * Math.PI) / 180)) { n = ax.map((x) => x * Math.sign(d)); break; } }
      if (Math.abs(n[2]) < Math.sin((7 * Math.PI) / 180) && Math.abs(n[2]) > 0) n = v3.norm([n[0], n[1], 0]);
    }
    return { n, point: p0, flat, count: f ? f.m : 0, sc };
  };

  // ---------- ייבוא ----------
  P.importScan = async function (file) {
    const f = file || await this.pickFile('.glb,.gltf,.obj,.ply,.stl'); if (!f) return;
    const ext = (f.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
    if (!SCAN_EXT.includes(ext)) { this.toast('Scans: GLB, OBJ, PLY or STL'); return; }
    this.toast('Loading scan ' + f.name + '…', 60000);
    const buf = await f.arrayBuffer();
    const sc = { id: this.newId('scan'), name: f.name.replace(/\.[^.]+$/, ''), ext, xf: null, opacity: 1, hidden: false };
    try { await this.buildScanView(sc, buf); }
    catch (e) { console.error(e); this.toast(/draco|meshopt|extension/i.test(String(e && e.message)) ? 'This GLB is compressed — export it again without compression' : 'Could not read this scan'); return; }
    try { await store.set('scan:' + sc.id, buf); } catch (e) { this.toast('Not enough storage for this scan'); }
    this.doc.scans = this.doc.scans || []; this.doc.scans.push(sc);
    this.scheduleSave(); this.scene.fit(this.modelBox());
    const v = this.scanViews().get(sc.id); const b = new THREE.Box3().setFromObject(v.wrap); const s = b.getSize(new THREE.Vector3());
    this.toast(`Scan imported · ${fmt(s.x / 1000, 2)} × ${fmt(s.y / 1000, 2)} × ${fmt(s.z / 1000, 2)} m`, 3000);
    this.scanOpen = true; this.renderScanPanel();
  };
  P.scanBox = function () {
    const box = new THREE.Box3(); for (const v of this.scanViews().values()) if (v.wrap.visible) box.expandByObject(v.wrap); return box;
  };
  P.deleteScan = async function (id) {
    const v = this.scanViews().get(id); if (v) { this.scanGroup().remove(v.wrap); v.obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); this.scanViews().delete(id); }
    this.doc.scans = (this.doc.scans || []).filter((s) => s.id !== id); try { await store.del('scan:' + id); } catch (e) { /* */ }
    this.scanMode = null; this.scheduleSave(); this.renderScanPanel(); this.scene.needs = true;
  };

  // ---------- יישור ----------
  P.setScanXf = function (sc, M) { sc.xf = M.toArray(); this.applyScanView(sc); this.scheduleSave(); };
  // רצפה: המישור שנבחר הופך לאופקי ועובר ל-z=0
  P.levelScan = function (hit) {
    const pl = this.scanPlane(hit, { snap: false, wide: 1500 }); let n = pl.n; if (n[2] < 0) n = n.map((x) => -x);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...n), new THREE.Vector3(0, 0, 1));
    const R = new THREE.Matrix4().makeRotationFromQuaternion(q);
    const p = new THREE.Vector3(...hit.point).applyMatrix4(R);
    const T = new THREE.Matrix4().makeTranslation(0, 0, -p.z);
    const sc = this.doc.scans.find((s) => s.id === hit.scanId);
    this.setScanXf(sc, T.multiply(R).multiply(new THREE.Matrix4().fromArray(sc.xf)));
    this.toast(`Floor leveled (tilt was ${fmt((Math.acos(Math.min(1, n[2])) * 180) / Math.PI, 1)}°)`, 2200);
  };
  // קיר: מסובבים סביב ציר Z כך שהקיר מקביל לציר X או Y (הקרוב ביותר), והקיר עובר דרך הראשית בכיוון שלו
  P.alignScanWall = function (hit) {
    const pl = this.scanPlane(hit, { snap: false, wide: 1500 }); const n = pl.n;
    const h0 = Math.hypot(n[0], n[1]); if (h0 < 0.5) { this.toast('Tap a wall (a vertical surface)'); return; }
    const a = Math.atan2(n[1], n[0]); const target = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); const da = target - a;
    const Rz = new THREE.Matrix4().makeRotationZ(da);
    const p = new THREE.Vector3(...hit.point).applyMatrix4(Rz);
    const sc = this.doc.scans.find((s) => s.id === hit.scanId);
    // הקיר עובר על ציר (x=0 או y=0) — נוח לשרטוט ממנו
    const along = Math.abs(Math.cos(target)) > 0.5 ? [p.x, 0] : [0, p.y];
    const T = new THREE.Matrix4().makeTranslation(-along[0], -along[1], 0);
    this.setScanXf(sc, T.multiply(Rz).multiply(new THREE.Matrix4().fromArray(sc.xf)));
    this.toast(`Wall aligned (rotated ${fmt((da * 180) / Math.PI, 1)}°)`, 2200);
  };
  // הקשה כשמחכים לבחירת רצפה/קיר
  P.scanModeTap = function (ev) {
    const hit = this.pickScan(ev.sx, ev.sy);
    if (!hit) { this.scanMode = null; this.setHint(''); this.renderScanPanel(); return true; }
    if (this.scanMode === 'level') this.levelScan(hit); else if (this.scanMode === 'wall') this.alignScanWall(hit);
    this.scanMode = null; this.setHint(''); this.renderScanPanel(); this.scene.fit(this.modelBox());
    return true;
  };
  // מישור לסקיצה על הסריקה (לציור ישיר על קיר/רצפה סרוקים)
  P.scanSketchPlane = function (ev) {
    const hit = this.pickScan(ev.sx, ev.sy); if (!hit) return null;
    const pl = this.scanPlane(hit);
    let n = pl.n; let pt = pl.point;
    // רצפה בגובה הקרקע → מישור הקרקע עצמו
    if (Math.abs(n[2]) > 0.999 && Math.abs(pt[2]) < 25) return { frame: null, ground: true, depth: hit.depth };
    // מישור אופקי/אנכי: עיגול המרחק למ"מ שלם
    const d = Math.round(v3.dot(n, pt)); pt = [n[0] * d, n[1] * d, n[2] * d];
    return { frame: frameFor(n, pt), depth: hit.depth, hit };
  };

  // ---------- פאנל ----------
  P.toggleScanPanel = function (on = !this.scanOpen) { this.scanOpen = on; if (!on) { this.scanMode = null; this.setHint(''); } this.renderScanPanel(); this.renderToolbar(); };
  P.renderScanPanel = function () {
    let el = $('#scanpanel'); if (!el) { el = h('div', { id: 'scanpanel' }); this.ws.append(el); }
    el.innerHTML = ''; el.classList.toggle('on', !!this.scanOpen && !this.vizMode);
    if (!this.scanOpen || !this.doc) return;
    const scans = this.doc.scans || [];
    el.append(h('div', { cls: 'sph' }, h('b', {}, 'Site Scan'), h('button', { cls: 'ib sm', title: 'Close', html: '×', onclick: () => this.toggleScanPanel(false) })));
    if (!scans.length) {
      el.append(h('div', { cls: 'sptxt' }, 'Scan the site with a 3D scanning app (LiDAR or photos), export the scan as GLB, OBJ or PLY, then import it here. Then level the floor, align a wall and model on top of the scan.'));
    }
    for (const sc of scans) {
      const row = h('div', { cls: 'sprow' });
      row.append(h('div', { cls: 'spname' }, h('span', {}, sc.name),
        h('button', { cls: 'spbtn sm', onclick: () => { sc.hidden = !sc.hidden; this.applyScanView(sc); this.scheduleSave(); this.renderScanPanel(); } }, sc.hidden ? 'Show' : 'Hide')));
      const r = h('input', { type: 'range', min: '0.15', max: '1', step: '0.05', value: String(sc.opacity ?? 1), cls: 'vrange' });
      r.addEventListener('input', () => { sc.opacity = +r.value; this.applyScanView(sc); });
      r.addEventListener('change', () => this.scheduleSave());
      row.append(h('label', { cls: 'splbl' }, 'Opacity', r));
      const mode = (k, label) => h('button', { cls: 'spbtn' + (this.scanMode === k ? ' on' : ''), onclick: () => { this.scanMode = this.scanMode === k ? null : k; this.setHint(this.scanMode === 'level' ? 'Tap the floor of the scan' : this.scanMode === 'wall' ? 'Tap a wall of the scan' : ''); this.renderScanPanel(); } }, label);
      row.append(h('div', { cls: 'spbtns' }, mode('level', 'Level Floor'), mode('wall', 'Align Wall')));
      row.append(h('div', { cls: 'spbtns' },
        h('button', { cls: 'spbtn', onclick: () => { sc.xf = null; this.loadScans(); } }, 'Reset'),
        h('button', { cls: 'spbtn danger', onclick: () => { if (confirm('Delete this scan?')) this.deleteScan(sc.id); } }, 'Delete')));
      el.append(row);
    }
    el.append(h('button', { cls: 'spbtn wide', onclick: () => this.importScan() }, 'Import Scan (GLB · OBJ · PLY)'));
    if (scans.length) el.append(h('div', { cls: 'sptxt small' }, 'Draw with the Pencil on a scanned wall or floor to sketch on it. Use Measure to measure on the scan.'));
  };
}
