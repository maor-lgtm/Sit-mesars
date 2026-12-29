// Forma — אפליקציית מידול ישיר לאייפד ועיפרון
import { toSTEP } from './step.js';
import { initKernel, M, v3, edgeFromSegments, edgeCircles } from './geo.js';
import { GROUND, sketchRegions, curvePts, toWorld, frameFor, packBody, unpackBody, toSTL, parseSTL, meshFromTriangles, arcEnds } from './kernel.js';
import { Scene3D, THREE, boxOf } from './scene.js';
import { I } from './icons.js';
import { store } from './store.js';
import { installDraw } from './draw.js';
import { installOps } from './ops.js';
import { installCons } from './constraints.js';
import { installViz } from './viz.js';
import { installScan, SCAN_EXT } from './scan.js';
import { installSheet } from './sheet.js';
import { pruneRules } from './solver.js';
import { VERSION } from './version.js';

export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'cls') el.className = v; else if (k === 'html') el.innerHTML = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v); else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
export const fmt = (x, d = 2) => { if (!isFinite(x)) return '-'; const s = (+x).toFixed(d); return s.includes('.') ? s.replace(/\.?0+$/, '') : s; };
export function evalExpr(s) {
  s = String(s).replace(/,/g, '.').replace(/[×x]/g, '*').replace(/÷/g, '/').trim();
  if (!/^[\d.+\-*/()\s]+$/.test(s)) return NaN;
  try { const v = Function('"use strict";return (' + s + ')')(); return typeof v === 'number' ? v : NaN; } catch (e) { return NaN; }
}

const TOOLS = [
  { k: 'select', label: 'Select', key: 'v', wide: true },
  { sec: 'Sketch' },
  { k: 'line', label: 'Line', key: 'l' }, { k: 'rect', label: 'Rectangle', key: 'r' }, { k: 'crect', label: 'Center Rect' },
  { k: 'circle', label: 'Circle', key: 'c' }, { k: 'arc', label: 'Arc', key: 'a' }, { k: 'polygon', label: 'Polygon' }, { k: 'slot', label: 'Slot' }, { k: 'spline', label: 'Spline' },
  { k: 'skfillet', label: 'Fillet', op: true }, { k: 'offset', label: 'Offset Edge', key: 'o', op: true },
  { sec: 'Model' },
  { k: 'extrude', label: 'Extrude', key: 'e', op: true }, { k: 'revolve', label: 'Revolve', op: true }, { k: 'fillet', label: 'Fillet', key: 'f', op: true }, { k: 'chamfer', label: 'Chamfer', op: true },
  { k: 'shell', label: 'Shell', op: true }, { k: 'sheet', label: 'Sheet Metal', op: true },
  { sec: 'Transform' },
  { k: 'move', label: 'Move', key: 'm', op: true }, { k: 'mirror', label: 'Mirror', op: true }, { k: 'pattern', label: 'Pattern', op: true },
  { k: 'union', label: 'Union', op: true }, { k: 'subtract', label: 'Subtract', op: true }, { k: 'intersect', label: 'Intersect', op: true },
  { sec: 'Inspect' },
  { k: 'measure', label: 'Measure' },
  { k: 'scan', label: 'Site Scan' },
];
const SKETCH_TOOLS = ['line', 'rect', 'crect', 'circle', 'arc', 'polygon', 'slot', 'spline'];

class App {
  constructor() {
    this.doc = null; this.sel = []; this.undoStack = []; this.redoStack = []; this.tool = null; this.op = null; this.draw = null;
    this.regCache = new Map();
  }
  async start() {
    await initKernel();
    this.buildShell();
    document.getElementById('splash')?.remove();
    try { this.homeFolder = localStorage.getItem('forma-folder') || null; } catch (e) { this.homeFolder = null; }
    this.showHome();
    this.checkUpdate();
  }

  // ======================= מעטפת =======================
  buildShell() {
    const app = $('#app');
    app.innerHTML = '';
    this.homeEl = h('div', { id: 'home' });
    const vp = h('div', { id: 'vp' }, h('div', { id: 'overlay' }));
    this.ws = h('div', { id: 'ws' }, vp,
      h('div', { id: 'topbar' },
        h('div', { cls: 'pill' }, h('button', { cls: 'ib', title: 'Projects', html: I.home, onclick: () => this.showHome() }), h('div', { id: 'docname', onclick: () => this.renameDoc() })),
        h('div', { cls: 'pill' }, h('button', { cls: 'ib', title: 'Views', html: I.views, onclick: (e) => this.viewsMenu(e.currentTarget) }), h('button', { cls: 'ib', id: 'bItems', title: 'Items', html: I.items, onclick: () => this.toggleItems() }), h('button', { cls: 'ib', title: 'Export', html: I.export, onclick: (e) => this.exportMenu(e.currentTarget) }))),
      h('div', { id: 'toolbar' }), this.buildViewCube(), h('div', { id: 'rcol' }, h('div', { id: 'side' }), h('div', { id: 'cons' })),
      h('button', { id: 'normsk', onclick: () => this.normalToSketch() }, h('span', { html: I.normal }), 'Normal to Sketch'),
      h('div', { cls: 'pill', id: 'undo' }, h('button', { cls: 'ib', id: 'bUndo', title: 'Undo', html: I.undo, onclick: () => this.undo() }), h('button', { cls: 'ib', id: 'bRedo', title: 'Redo', html: I.redo, onclick: () => this.redo() })),
      h('div', { id: 'ctx' }), h('div', { id: 'oppanel' }), h('div', { id: 'vizpanel' }), h('div', { id: 'hint' }), h('div', { id: 'info' }), h('div', { id: 'items' }), h('div', { id: 'toast' }));
    app.append(this.homeEl, this.ws);
    this.scene = new Scene3D(vp, $('#overlay'));
    this.bindScene();
    this.renderToolbar();
    window.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('gesturestart', (e) => e.preventDefault());
  }
  // שני מצבים כמו ב-Shapr3D: מודל (Sketch פותח את מצב הסקיצה) וסקיצה (Exit Sketching מסיים)
  renderToolbar() {
    const tb = $('#toolbar'); tb.innerHTML = ''; const sm = !!this.sketchMode;
    const btn = (t, on, extra = '') => h('button', { cls: 'tool' + (on ? ' on' : '') + (t.wide ? ' wide' : '') + extra, title: t.label + (t.key ? ` (${t.key.toUpperCase()})` : ''), onclick: () => this.pickTool(t.k) }, h('span', { cls: 'ti', html: I[t.icon || t.k] }), h('span', { cls: 'tl' }, t.label));
    tb.classList.toggle('sketching', sm); tb.classList.toggle('vizbar', !!this.vizMode);
    if (this.vizMode) { tb.append(btn({ k: 'exitviz', icon: 'close', label: 'Exit Visualization', wide: true }, false, ' exit')); return; }
    if (sm) {
      tb.append(btn({ k: 'exitsketch', icon: 'close', label: 'Exit Sketching', wide: true }, false, ' exit'));
      const cur = this.draw ? this.draw.sk : this.lastSk && this.sk(this.lastSk.id);
      tb.append(h('button', { cls: 'tool wide plane' + (cur ? '' : ' none'), title: 'Look straight at the sketch plane', onclick: () => cur && this.normalToSketch() }, h('span', { cls: 'ti', html: I.sketch }), h('span', { cls: 'tl' }, cur ? cur.name : 'No active plane')));
    }
    let sec = null;
    for (const t of TOOLS) {
      if (t.sec) { sec = t.sec; if (sm ? sec === 'Sketch' : sec !== 'Sketch') tb.append(h('div', { cls: 'tsec' }, t.sec)); if (!sm && sec === 'Model') { /* placeholder */ } continue; }
      if (t.k === 'select') { if (!sm) { tb.append(btn(t, !this.tool && (!this.op || this.op.auto))); tb.append(btn({ k: 'sketchmode', icon: 'sketch', label: 'Sketch', wide: true }, false)); tb.append(btn({ k: 'viz', icon: 'viz', label: 'Visualize', wide: true }, false)); } continue; }
      if (sm ? sec !== 'Sketch' : sec === 'Sketch') continue;
      tb.append(btn(t, this.tool === t.k || (t.k === 'scan' && this.scanOpen) || (this.op && this.op.name === t.k && !this.op.auto)));
    }
  }
  enterSketch() { if (this.op) this.cancelOp(true); this.sel = []; this.softSel = false; this.sketchMode = true; this.tool = 'line'; this.setHint(this.toolHint()); this.refreshAll(); }
  exitSketch() { this.closeNumpad(); this.endDraw(); if (this.op) this.cancelOp(true); this.sketchMode = false; this.tool = null; this.sel = []; this.softSel = false; this.setHint(''); this.refreshAll(); }
  // ביטול כל מה שפתוח: ציור, פעולה, כלי ובחירה
  cancelAll() {
    this.closeNumpad(); this.closeMenu(); this.endDraw(); if (this.op) this.cancelOp(true);
    // במצב סקיצה תמיד יש כלי פעיל (קו); יוצאים רק עם Exit Sketching
    this.tool = this.sketchMode ? 'line' : null; this.measure = null; this.sel = []; this.softSel = false; this.setHint('');
    this.refreshAll();
  }
  // ---------- כפתורי צד: מצב תצוגה וצילום מסך ----------
  renderSide() {
    const el = $('#side'); if (!el) return; el.innerHTML = '';
    const MODES = { shaded: 'Shaded', wire: 'Wireframe', xray: 'X-Ray' };
    const mode = this.scene.displayMode || 'shaded';
    const B = (icon, label, sub, fn) => el.append(h('button', { cls: 'cons', title: label, onclick: fn }, h('span', { cls: 'cl' }, label, sub ? h('small', {}, sub) : null), h('span', { cls: 'cic', html: I[icon] })));
    B('display', 'Display Modes', MODES[mode], (e) => this.menu(e.currentTarget, Object.entries(MODES).map(([k, l]) => ({ label: (k === mode ? '✓ ' : '') + l, fn: () => { this.scene.setDisplayMode(k); this.renderSide(); } }))));
    B('camera', 'Screenshot', '', () => this.takeScreenshot());
    B('section', 'Section View', this.secOn ? 'On' : 'Off', () => this.toggleSection());
    const sb = el.lastChild; if (sb && this.secOn) sb.classList.add('on');
  }
  // ---------- Section View: הקשה על פאה → מישור חתך עם חץ לגרירה ----------
  toggleSection(on = !this.secOn) {
    this.secOn = on;
    if (!on) { if (this.op && this.op.name === 'section') this.cancelOp(true); this.sec = null; this.scene.setSection(null); this.setHint(''); this.toast('Section View off', 900); }
    else { this.setHint('Section View · tap a face to place the section plane'); }
    this.renderSide(); this.refreshAll();
  }
  sectionTap(ev) {
    const hit = this.scene.pickBody(ev.sx, ev.sy);
    if (hit && hit.info && hit.info.planar && hit.info.normal) {
      if (this.draw) this.endDraw();
      this.sec = { p: hit.point, n: [...hit.info.normal], d: 0 };
      this.scene.setSection(this.sec); this.setHint('');
      this.startOp('section'); this.refreshAll(); return true;
    }
    return false;
  }
  // ======================= קוביית מבטים =======================
  buildViewCube() {
    const SZ = 54, hs = SZ / 2;
    const F = [['top', 'Top', [0, 0, 1], [1, 0, 0], [0, -1, 0]], ['bottom', 'Bottom', [0, 0, -1], [1, 0, 0], [0, 1, 0]], ['front', 'Front', [0, -1, 0], [1, 0, 0], [0, 0, -1]],
      ['back', 'Back', [0, 1, 0], [-1, 0, 0], [0, 0, -1]], ['right', 'Right', [1, 0, 0], [0, 1, 0], [0, 0, -1]], ['left', 'Left', [-1, 0, 0], [0, -1, 0], [0, 0, -1]]];
    const cube = h('div', { cls: 'vc-cube' });
    for (const [k, label, n, a, b] of F) {
      const f = h('div', { cls: 'vc-face', 'data-v': k, onclick: (e) => { e.stopPropagation(); this.scene.setView(k); } }, label);
      f.style.transform = `matrix3d(${[...a, 0, ...b, 0, ...n, 0, ...n.map((x) => x * hs), 1].join(',')})`;
      cube.append(f);
    }
    const axes = ['x', 'y', 'z'].map((k) => { const el = h('div', { cls: 'vc-ax vc-' + k }); const lb = h('span', { cls: 'vc-lb vc-' + k }, k.toUpperCase()); return { el, lb }; });
    for (const a of axes) cube.append(a.el);
    this.vc = { cube, axes, hs };
    return h('div', { id: 'viewcube', title: 'Tap a face to look from that side' }, h('div', { cls: 'vc-stage' }, cube), ...axes.map((a) => a.lb));
  }
  updateViewCube() {
    if (!this.vc) return; const m = this.scene.camera.matrixWorld.elements;
    const r = [m[0], m[1], m[2]], u = [m[4], m[5], m[6]], d = [m[8], m[9], m[10]];
    const key = [...r, ...u].map((v) => v.toFixed(3)).join(','); if (key === this._vcKey) return; this._vcKey = key;
    this.vc.cube.style.transform = `matrix3d(${[r[0], -u[0], d[0], 0, r[1], -u[1], d[1], 0, r[2], -u[2], d[2], 0, 0, 0, 0, 1].join(',')})`;
    // צירים מהפינה האחורית-שמאלית-תחתונה
    const hs = this.vc.hs, c0 = [-hs - 6, -hs - 6, -hs - 6], L = hs * 2 + 26; const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    this.vc.axes.forEach((a, i) => {
      const e = E[i], p = E[(i + 1) % 3], q = E[(i + 2) % 3];
      a.el.style.transform = `matrix3d(${[...e, 0, ...p, 0, ...q, 0, ...c0, 1].join(',')})`; a.el.style.width = L + 'px';
      const tip = c0.map((x, k) => x + e[k] * (L + 9)); const sx = tip[0] * r[0] + tip[1] * r[1] + tip[2] * r[2], sy = -(tip[0] * u[0] + tip[1] * u[1] + tip[2] * u[2]);
      const dz = tip[0] * d[0] + tip[1] * d[1] + tip[2] * d[2];
      const vis = Math.abs(e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) < 0.97 && !(dz < 0 && Math.abs(sx) < hs * 1.75 && Math.abs(sy) < hs * 1.75);
      a.lb.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`; a.lb.style.opacity = vis ? 1 : 0;
    });
  }
  // ======================= Normal to Sketch =======================
  sketchFrameNow() {
    if (this.draw) return { frame: this.draw.frame, sk: this.draw.sk };
    const it = this.sel.find((x) => x.skId); if (it) { const sk = this.sk(it.skId); if (sk) return { frame: sk.frame, sk }; }
    const last = this.lastSk && this.sk(this.lastSk.id); if (last) return { frame: last.frame, sk: last };
    if (this.lastSk) return { frame: this.lastSk.frame, sk: null };
    return { frame: GROUND, sk: null };
  }
  inSketchMode() { return !!(this.sketchMode || (this.tool && SKETCH_TOOLS.includes(this.tool)) || this.draw || (!this.op && this.softSel && this.sel.some((x) => x.kind === 'curve'))); }
  updateNormBtn() {
    const el = $('#normsk'); if (!el) return;
    let on = false;
    if (this.inSketchMode() && !this.op) { const f = this.sketchFrameNow().frame; const d = this.scene.viewDir(); on = d.x * f.n[0] + d.y * f.n[1] + d.z * f.n[2] < 0.999; }
    el.classList.toggle('on', on);
  }
  normalToSketch() {
    const { frame, sk } = this.sketchFrameNow(); const pts = [];
    if (sk) for (const c of sk.curves) for (const p of curvePts(c)) pts.push(toWorld(sk.frame, p[0], p[1]));
    if (this.draw) for (const p of this.draw.pts) pts.push(toWorld(frame, p[0], p[1]));
    // יישור לקצוות: לפי הפאה שעליה הסקיצה (אם יש), אחרת לפי הקו הארוך בסקיצה
    let align = sk ? this.sketchAlign(sk) : null;
    const face = sk && sk.bodyId && this.faceUnder(frame, sk.bodyId); if (face) align = this.faceAlign(face) || align;
    this.scene.lookAtFrame(frame, pts.length ? pts : null, this.scene.viewH, align); // הזום לא משתנה (רק מתרחק אם הסקיצה לא נכנסת) — לחיצה חוזרת לא "קופצת" פנימה
  }
  async takeScreenshot() {
    const c = this.scene.screenshot();
    const blob = await new Promise((r) => c.toBlob(r, 'image/png')); if (!blob) return;
    const name = (this.doc ? this.doc.name : 'Forma').replace(/[^\w\- ]+/g, '') + ' screenshot.png';
    const file = new File([blob], name, { type: 'image/png' });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    this.toast('Screenshot saved');
  }
  isSketchTool(k) { return SKETCH_TOOLS.includes(k); }
  pickTool(k) {
    if (k === 'select') { this.cancelAll(); return; }
    if (k === 'sketchmode') { this.enterSketch(); return; }
    if (k === 'exitsketch') { this.exitSketch(); return; }
    if (k === 'viz') { this.enterViz(); return; }
    if (k === 'exitviz') { this.exitViz(); return; }
    if (k === 'scan') { this.toggleScanPanel(); this.refreshUI(); return; }
    if (SKETCH_TOOLS.includes(k) || k === 'skfillet' || k === 'offset') this.sketchMode = true;
    const t = TOOLS.find((x) => x.k === k);
    if (t.op) { this.endDraw(); this.tool = null; this.startOp(k); }
    else {
      if (this.op) this.cancelOp();
      this.endDraw();
      this.tool = this.tool === k ? null : k;
      if (k === 'measure') this.measure = { picks: [] };
      this.setHint(this.toolHint());
    }
    this.refreshUI();
  }
  toolHint() {
    const H = { line: 'Drag with the pencil to draw lines. Tap to select or finish.', rect: 'Tap two corners, or drag.', crect: 'Tap the center, then a corner.', circle: 'Tap the center, then the radius.', arc: 'Tap the start, the end, then a point on the arc.', polygon: 'Tap the center, then a corner.', slot: 'Tap two centers, then the width.', spline: 'Tap points; tap the last point again to finish.', measure: 'Tap items to measure: vertices, edges, faces or bodies.' };
    return H[this.tool] || '';
  }
  setHint(t) { const el = $('#hint'); el.textContent = t || ''; el.classList.toggle('on', !!t); }
  toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(this._tt); this._tt = setTimeout(() => el.classList.remove('on'), ms); }

  // ======================= פרויקטים =======================
  async listProjects() { return (await store.get('list')) || []; }
  async showHome(folderId) {
    if (this.doc) { await this.saveNow(true); }
    this.cancelOp(); this.endDraw(); this.doc = null;
    this.ws.style.display = 'none'; this.homeEl.style.display = '';
    const folders = await this.listFolders();
    if (folderId !== undefined) this.homeFolder = folderId;
    if (this.homeFolder && !folders.some((f) => f.id === this.homeFolder)) this.homeFolder = null;
    const cur = this.homeFolder || null;
    try { localStorage.setItem('forma-folder', cur || ''); } catch (e) { /* */ }
    const all = await this.listProjects();
    const list = all.filter((p) => (p.folder || null) === cur).sort((a, b) => b.updated - a.updated);
    const subs = folders.filter((f) => (f.parent || null) === cur).sort((a, b) => a.name.localeCompare(b.name));
    // כמה עיצובים בתיקייה, כולל תתי-תיקיות
    const inside = (fid) => { let n = all.filter((p) => p.folder === fid).length; for (const f of folders) if (f.parent === fid) n += inside(f.id); return n; };
    const el = this.homeEl; el.innerHTML = '';
    const grid = h('div', { cls: 'pgrid' },
      h('button', { cls: 'pcard new', onclick: () => this.newProject() }, h('div', { cls: 'pthumb', html: I.plus }), h('div', { cls: 'pname' }, 'New design')),
      ...subs.map((f) => { const n = inside(f.id); return h('div', { cls: 'pcard pfolder', onclick: () => this.showHome(f.id) },
        h('div', { cls: 'pthumb', html: I.folder }),
        h('div', { cls: 'pmeta' }, h('div', { cls: 'pname' }, f.name), h('div', { cls: 'pdate' }, n === 1 ? '1 design' : `${n} designs`)),
        h('button', { cls: 'pmore', html: I.more, onclick: (e) => { e.stopPropagation(); this.folderMenu(f, e.currentTarget); } })); }),
      ...list.map((p) => h('div', { cls: 'pcard', onclick: () => this.openProject(p.id) },
        h('div', { cls: 'pthumb' }, p.thumb ? h('img', { src: p.thumb }) : h('span', { html: I.body })),
        h('div', { cls: 'pmeta' }, h('div', { cls: 'pname' }, p.name), h('div', { cls: 'pdate' }, new Date(p.updated).toLocaleString())),
        h('button', { cls: 'pmore', html: I.more, onclick: (e) => { e.stopPropagation(); this.projectMenu(p, e.currentTarget); } }))));
    // שביל: Your designs › תיקייה › תת-תיקייה
    const path = []; for (let f = folders.find((x) => x.id === cur); f; f = folders.find((x) => x.id === f.parent)) path.unshift(f);
    const crumbs = h('h1', { cls: 'crumbs' }, h('button', { cls: path.length ? 'crumb' : 'crumb here', onclick: () => path.length && this.showHome(null) }, 'Your designs'),
      ...path.flatMap((f, k) => [h('span', { cls: 'csep' }, '›'), h('button', { cls: k === path.length - 1 ? 'crumb here' : 'crumb', onclick: () => k < path.length - 1 && this.showHome(f.id) }, f.name)]));
    el.append(
      h('header', {}, h('div', { cls: 'brand' }, h('span', { cls: 'logo', html: I.logo }), h('b', {}, 'Forma')),
        h('div', { cls: 'hact' },
          h('button', { cls: 'btn ghost', onclick: () => this.newFolder() }, h('span', { html: I.folderPlus }), 'New folder'),
          h('button', { cls: 'btn ghost', onclick: () => this.importAny(true) }, h('span', { html: I.import }), 'Open / Import'))),
      crumbs, grid,
      ...(!list.length && !subs.length && cur ? [h('div', { cls: 'pempty' }, 'This folder is empty. Tap “New design”, or move designs here from their ⋯ menu.')] : []),
      h('footer', {}, `Forma v${VERSION}`));
  }
  // ======================= תיקיות =======================
  async listFolders() { return (await store.get('folders')) || []; }
  async newFolder() {
    const n = (prompt('Folder name', 'New folder') || '').trim(); if (!n) return;
    const F = await this.listFolders(); const f = { id: 'f' + Date.now().toString(36), name: n, parent: this.homeFolder || null };
    F.push(f); await store.set('folders', F); this.showHome();
  }
  folderMenu(f, anchor) {
    this.menu(anchor, [
      { icon: 'folder', label: 'Open', fn: () => this.showHome(f.id) },
      { label: 'Rename', fn: async () => { const n = (prompt('Folder name', f.name) || '').trim(); if (!n) return; const F = await this.listFolders(); F.find((x) => x.id === f.id).name = n; await store.set('folders', F); this.showHome(); } },
      { label: 'Move to…', fn: () => this.moveMenu({ folder: f }, anchor) },
      { label: 'Delete folder', danger: true, fn: async () => {
        // העיצובים ותתי-התיקיות עוברים לתיקייה שמעליה — שום עיצוב לא נמחק
        if (!confirm(`Delete folder "${f.name}"?\nThe designs inside are kept and move up one level.`)) return;
        const F = await this.listFolders(); for (const x of F) if (x.parent === f.id) x.parent = f.parent || null;
        await store.set('folders', F.filter((x) => x.id !== f.id));
        const L = await this.listProjects(); for (const p of L) if (p.folder === f.id) p.folder = f.parent || null; await store.set('list', L);
        this.showHome();
      } },
    ]);
  }
  // העברה לתיקייה: עיצוב ({p}) או תיקייה ({folder})
  async moveMenu(what, anchor) {
    const F = await this.listFolders();
    const banned = new Set(); if (what.folder) { banned.add(what.folder.id); let ch = true; while (ch) { ch = false; for (const x of F) if (!banned.has(x.id) && banned.has(x.parent)) { banned.add(x.id); ch = true; } } }
    const curAt = what.p ? (what.p.folder || null) : (what.folder.parent || null);
    const depth = (f) => { let d = 0; for (let x = f; x && x.parent; x = F.find((y) => y.id === x.parent)) d++; return d; };
    const order = []; const walk = (pid) => { for (const f of F.filter((x) => (x.parent || null) === pid).sort((a, b) => a.name.localeCompare(b.name))) { order.push(f); walk(f.id); } }; walk(null);
    const go = async (fid) => {
      if (what.p) { const L = await this.listProjects(); const e = L.find((x) => x.id === what.p.id); if (e) e.folder = fid; await store.set('list', L); }
      else { const F2 = await this.listFolders(); const e = F2.find((x) => x.id === what.folder.id); if (e) e.parent = fid; await store.set('folders', F2); }
      this.showHome(); this.toast(fid ? 'Moved to ' + F.find((x) => x.id === fid).name : 'Moved to Your designs', 1600);
    };
    const items = [{ icon: 'home', label: 'Your designs' + (curAt === null ? '  ✓' : ''), fn: () => go(null) }];
    for (const f of order) if (!banned.has(f.id)) items.push({ icon: 'folder', label: '\u2003'.repeat(depth(f)) + f.name + (curAt === f.id ? '  ✓' : ''), fn: () => go(f.id) });
    items.push({ sep: true }, { icon: 'folderPlus', label: 'New folder…', fn: async () => { const n = (prompt('Folder name', 'New folder') || '').trim(); if (!n) return; const F2 = await this.listFolders(); const nf = { id: 'f' + Date.now().toString(36), name: n, parent: this.homeFolder || null }; F2.push(nf); await store.set('folders', F2); go(nf.id); } });
    this.menu(anchor, items);
  }
  projectMenu(p, anchor) {
    this.menu(anchor, [
      { label: 'Rename', fn: async () => { const n = prompt('Name', p.name); if (!n) return; const doc = await store.get('p:' + p.id); doc.name = n; await store.set('p:' + p.id, doc); const L = await this.listProjects(); L.find((x) => x.id === p.id).name = n; await store.set('list', L); this.showHome(); } },
      { icon: 'folder', label: 'Move to folder…', fn: () => this.moveMenu({ p }, anchor) },
      { label: 'Duplicate', fn: async () => { const doc = await store.get('p:' + p.id); const id = 'd' + Date.now().toString(36); doc.id = id; doc.name = p.name + ' copy'; await store.set('p:' + id, doc); const L = await this.listProjects(); L.push({ ...p, id, name: doc.name, updated: Date.now() }); await store.set('list', L); this.showHome(); } },
      { label: 'Delete', danger: true, fn: async () => { if (!confirm(`Delete "${p.name}"?`)) return; await store.del('p:' + p.id); await store.set('list', (await this.listProjects()).filter((x) => x.id !== p.id)); this.showHome(); } },
    ]);
  }
  async newProject() {
    const list = await this.listProjects();
    let n = 1; while (list.some((p) => p.name === 'Design ' + n)) n++;
    this.openDoc({ id: 'd' + Date.now().toString(36), name: 'Design ' + n, bodies: [], sketches: [], nid: 1 }, true);
  }
  async openProject(id) {
    const raw = await store.get('p:' + id); if (!raw) return;
    try { this.openDoc(this.fromJSON(raw), false); } catch (e) { console.error(e); this.toast('Could not open this design'); }
  }
  openDoc(doc, fresh) {
    if (this.vizMode) this.exitViz();
    this.doc = doc; this.sel = []; this.undoStack = []; this.redoStack = []; this.tool = null; this.op = null; this.draw = null; this.sketchMode = false; this.regCache.clear();
    this.homeEl.style.display = 'none'; this.ws.style.display = '';
    this.scene.resize();
    this.refreshAll();
    const box = this.modelBox();
    if (box.isEmpty()) { this.scene.yaw = -Math.PI / 4 - 0.25; this.scene.pitch = 0.55; this.scene.target.set(0, 0, 0); this.scene.viewH = 260; this.scene.updateCamera(); }
    else { this.scene.fit(box); }
    if (fresh) this.saveNow();
    this.scanOpen = false; this.scanMode = null; this.renderScanPanel();
    this.loadScans().then(() => { if (this.doc === doc && box.isEmpty() && doc.scans && doc.scans.length) this.scene.fit(this.modelBox()); });
    if (!localStorage.getItem('forma.tips')) { this.toast('Draw with the Pencil · one finger orbits · two fingers pan & zoom · two-finger tap = undo', 6000); try { localStorage.setItem('forma.tips', '1'); } catch (e) { /* */ } }
  }
  toJSON() {
    const d = this.doc;
    return { id: d.id, name: d.name, nid: d.nid, sketches: d.sketches, env: d.env, vizExp: d.vizExp, noShadow: d.noShadow, scans: d.scans || [], bodies: d.bodies.map((b) => ({ id: b.id, name: b.name, hidden: !!b.hidden, color: b.color, mat: b.mat, sheet: b.sheet, part: b.part, mesh: packBody(b.mf) })), mfg: d.mfg };
  }
  fromJSON(j) { return { id: j.id, name: j.name, nid: j.nid || 1, env: j.env, vizExp: j.vizExp, noShadow: j.noShadow, scans: j.scans || [], sketches: j.sketches || [], bodies: (j.bodies || []).map((b) => ({ id: b.id, name: b.name, hidden: b.hidden, color: b.color, mat: b.mat, sheet: b.sheet, part: b.part, mf: unpackBody(b.mesh) })), mfg: j.mfg }; }
  scheduleSave() { clearTimeout(this._sv); this._sv = setTimeout(() => this.saveNow(), 900); }
  async saveNow(thumb) {
    clearTimeout(this._sv); if (!this.doc) return;
    const j = this.toJSON(); await store.set('p:' + j.id, j);
    const list = await this.listProjects(); let e = list.find((p) => p.id === j.id);
    if (!e) { e = { id: j.id, folder: this.homeFolder || null }; list.push(e); }
    e.name = j.name; e.updated = Date.now();
    if (thumb || !e.thumb || !this._thumbT || Date.now() - this._thumbT > 15000) { try { e.thumb = this.scene.thumbnail(360, 240, this.modelBox()); this._thumbT = Date.now(); } catch (er) { /* */ } }
    await store.set('list', list);
  }
  renameDoc() { const n = prompt('Design name', this.doc.name); if (n) { this.doc.name = n; this.refreshUI(); this.scheduleSave(); } }
  newId(p) { return p + (this.doc.nid++); }

  // ======================= ביטול/חזרה =======================
  snapshot() { return { bodies: this.doc.bodies.map((b) => ({ ...b })), sketches: JSON.stringify(this.doc.sketches), nid: this.doc.nid }; }
  restore(s) { this.doc.bodies = s.bodies.map((b) => ({ ...b })); this.doc.sketches = JSON.parse(s.sketches); this.doc.nid = Math.max(this.doc.nid, s.nid); }
  pushUndo() { this.undoStack.push(this.snapshot()); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack = []; }
  changed() { try { this.syncBodyRules(); } catch (e) { console.warn(e); } this.refreshAll(); this.scheduleSave(); }
  undo() {
    if (this.draw) { this.endDraw(); return; }
    if (this.op && this.op.sketchEdit) this.cancelOp(true); // גרירת קו/סקיצה כבר נשמרה ב-undo — מבטלים אותה ממש
    else if (this.op) { this.cancelOp(); return; }
    const s = this.undoStack.pop(); if (!s) return; this.redoStack.push(this.snapshot()); this.restore(s); this.sel = []; this.changed(); this.toast('Undo', 900);
  }
  redo() { const s = this.redoStack.pop(); if (!s) return; this.undoStack.push(this.snapshot()); this.restore(s); this.sel = []; this.changed(); this.toast('Redo', 900); }

  // ======================= תצוגה =======================
  regionsOf(sk) {
    const sig = JSON.stringify(sk.curves);
    const c = this.regCache.get(sk.id);
    if (c && c.sig === sig) return c.regs;
    let regs = []; try { regs = sketchRegions(sk); } catch (e) { console.warn(e); }
    this.regCache.set(sk.id, { sig, regs }); return regs;
  }
  selKeys() {
    const s = new Set();
    for (const it of this.sel) { if (it.kind === 'region') s.add('r:' + it.skId + ':' + it.key); if (it.kind === 'curve') s.add('c:' + it.skId + ':' + it.cid); }
    return s;
  }
  refreshAll() {
    if (!this.doc) return;
    this.validateSel();
    this.scene.setBodies(this.previewBodies || this.doc.bodies);
    this.refreshSketches();
    this.refreshUI();
  }
  refreshSketches() { this.scene.setSketches(this.doc.sketches, (sk) => this.regionsOf(sk), this.selKeys()); this.refreshHL(); }
  validateSel() {
    this.sel = this.sel.filter((it) => {
      if (it.bodyId) return this.doc.bodies.some((b) => b.id === it.bodyId && !b.hidden);
      const sk = this.doc.sketches.find((s) => s.id === it.skId); if (!sk || sk.hidden) return false;
      if (it.kind === 'region') return this.regionsOf(sk).some((r) => r.key === it.key);
      if (it.kind === 'curve') return sk.curves.some((c) => c.id === it.cid);
      return true;
    });
  }
  refreshHL() {
    const hl = [];
    for (const it of this.sel) {
      if (it.kind === 'face') hl.push({ kind: 'face', bodyId: it.bodyId, face: it.face });
      if (it.kind === 'edge') hl.push({ kind: 'edge', pts: it.pts });
      if (it.kind === 'body') hl.push({ kind: 'body', bodyId: it.bodyId });
    }
    if (this.hov) hl.push(this.hov);
    this.scene.setHighlight(hl);
    this.refreshCenters();
  }
  // סימני מרכז (+) לעיגולים וקשתות של גופים — מוצגים בזמן סקיצה ומדידה, כדי שאפשר יהיה להצמיד בדיוק למרכז
  refreshCenters() {
    const S = this.scene; const on = !!(this.doc && (this.inSketchMode() || this.tool === 'measure'));
    const sig = on ? [...S.bodyViews.values()].map((bv) => (bv._g || (bv._g = (this._gN = (this._gN || 0) + 1)))).join('|') : '';
    if (sig === this._ctrSig) return; this._ctrSig = sig; S.clear('centers'); if (!on) return;
    const pts = []; const ms = this.modelSize();
    for (const bv of S.bodyViews.values()) {
      if (!bv._circles) { try { bv._circles = edgeCircles(bv.edges); } catch (e) { bv._circles = []; } }
      for (const ci of bv._circles) {
        const u = v3.norm(Math.abs(ci.ax[2]) < 0.9 ? v3.cross(ci.ax, [0, 0, 1]) : v3.cross(ci.ax, [1, 0, 0])), w = v3.cross(ci.ax, u);
        const d = Math.min(ci.r * 0.35, ms * 0.015);
        pts.push(...v3.sub(ci.c, v3.mul(u, d)), ...v3.add(ci.c, v3.mul(u, d)), ...v3.sub(ci.c, v3.mul(w, d)), ...v3.add(ci.c, v3.mul(w, d)));
      }
    }
    if (pts.length) S.groups.centers.add(S.segs(pts, 0x3d6bff, 1.6, { order: 5 }));
  }
  refreshUI() {
    if (!this.doc) return;
    $('#docname').textContent = this.doc.name;
    $('#bUndo').disabled = !this.undoStack.length && !this.op && !this.draw; $('#bRedo').disabled = !this.redoStack.length;
    this.renderToolbar(); this.renderCtx(); this.renderInfo(); this.renderDims(); this.renderCons(); this.renderSide(); this.updateNormBtn();
    if (this.itemsOpen) this.renderItems();
    if (this.op) this.renderOp();
    if (this.vizMode) this.renderViz();
  }
  modelBox() {
    const b = new THREE.Box3();
    for (const bd of this.doc.bodies) if (!bd.hidden) { const bb = bd.mf.boundingBox(); b.expandByPoint(new THREE.Vector3(...bb.min)); b.expandByPoint(new THREE.Vector3(...bb.max)); }
    for (const sk of this.doc.sketches) if (!sk.hidden) for (const c of sk.curves) for (const p of curvePts(c)) b.expandByPoint(new THREE.Vector3(...toWorld(sk.frame, p[0], p[1])));
    if (this._scanViews && this._scanViews.size) b.union(this.scanBox());
    return b;
  }
  modelSize() { const b = this.modelBox(); return b.isEmpty() ? 100 : Math.max(10, b.getSize(new THREE.Vector3()).length()); }

  // ======================= בחירה =======================
  pickAt(sx, sy, kinds = ['curve', 'edge', 'region', 'face']) {
    const S = this.scene; const tol = 12;
    const hit = S.pickBody(sx, sy);
    if (kinds.includes('curve')) { const c = S.pickCurve(sx, sy, tol); if (c && (!hit || S.depth(toWorld(c.sk.frame, ...nearestOnCurve(c.curve))) <= hit.depth + S.wpp * 6)) return { kind: 'curve', skId: c.sk.id, cid: c.curve.id }; }
    if (kinds.includes('edge') && hit) { const e = S.pickEdge(sx, sy, tol, hit); if (e) return this.edgeItem(e); }
    if (kinds.includes('edge') && !hit) { const e = S.pickEdge(sx, sy, tol, null); if (e) return this.edgeItem(e); }
    if (kinds.includes('region')) { const r = S.pickRegion(sx, sy); if (r && (!hit || r.depth <= hit.depth + S.wpp * 3)) return { kind: 'region', skId: r.sk.id, key: r.region.key }; }
    if (kinds.includes('scan')) { const sh = this.pickScan(sx, sy); if (sh && (!hit || sh.depth < hit.depth - S.wpp * 2)) return { kind: 'scan', scanId: sh.scanId, point: sh.point, normal: sh.normal }; }
    if (hit && kinds.includes('face')) return { kind: 'face', bodyId: hit.bodyId, face: hit.face, point: hit.point, normal: hit.info.normal, planar: hit.info.planar };
    if (hit && kinds.includes('body')) return { kind: 'body', bodyId: hit.bodyId };
    return null;
  }
  edgeItem(e) {
    const edge = edgeFromSegments(e.segs, e.seg);
    const pts = edgePts(edge);
    if (edge.kind === 'arc') { const u = edge.u0, w = v3.cross(edge.ax, u), d = edge.r * 0.3; pts.push(...v3.sub(edge.c, v3.mul(u, d)), ...v3.add(edge.c, v3.mul(u, d)), ...v3.sub(edge.c, v3.mul(w, d)), ...v3.add(edge.c, v3.mul(w, d))); }
    return { kind: 'edge', bodyId: e.bodyId, edge, pts, point: e.point };
  }
  itemKey(it) { return it.kind + ':' + (it.bodyId || it.skId) + ':' + (it.key || it.cid || (it.face !== undefined ? it.face : '') || (it.edge ? JSON.stringify(it.edge).slice(0, 80) : '')); }
  tapSelect(ev) {
    const it = this.pickAt(ev.sx, ev.sy);
    if (!it) { this.sel = []; this.softSel = false; }
    else {
      if (this.softSel) { this.sel = []; this.softSel = false; }
      // אזור/פאה שטוחה אחרי בחירה של קווים/צלעות → מתחילים בחירה חדשה (וחץ אקסטרוד)
      const ext = (x) => x.kind === 'region' || (x.kind === 'face' && x.planar);
      if (ext(it) && this.sel.some((x) => !ext(x))) this.sel = [];
      const k = this.itemKey(it); const i = this.sel.findIndex((s) => this.itemKey(s) === k);
      if (i >= 0) {
        // הקשה שנייה על פאה בחורה = בחירת כל הגוף
        if (it.kind === 'face') { this.sel.splice(i, 1, { kind: 'body', bodyId: it.bodyId }); }
        else this.sel.splice(i, 1);
      } else {
        if (it.kind === 'face' && this.sel.some((s) => s.kind === 'body' && s.bodyId === it.bodyId)) this.sel = this.sel.filter((s) => !(s.kind === 'body' && s.bodyId === it.bodyId));
        this.sel.push(it);
      }
    }
    this.refreshSketches(); this.refreshUI();
    // כמו ב-Shapr3D: בחירת אזור סגור או פאה שטוחה פותחת מיד את החץ והמידה
    // החצים (Extrude/Cut, Fillet/Chamfer) נפתחים רק מהקשה בעיפרון — אצבע רק בוחרת
    if (ev.type === 'touch') return;
    if (this.sel.length && this.sel.every((x) => x.kind === 'region' || (x.kind === 'face' && x.planar))) { this._tapPt = [ev.sx, ev.sy]; this.startOp('extrude', { auto: true }); }
    else if (this.sel.length && this.sel.every((x) => x.kind === 'edge')) this.startOp('edge', { auto: true });
  }
  hover(ev) {
    if (this.draw || (this.op && this.op.noHover)) return;
    const kinds = this.op ? this.op.pickKinds || [] : this.tool === 'measure' ? ['curve', 'edge', 'face', 'scan'] : this.tool ? [] : ['curve', 'edge', 'region', 'face'];
    let hv = null;
    if (kinds.length) {
      const it = this.pickAt(ev.sx, ev.sy, kinds);
      if (it) {
        if (it.kind === 'face') hv = { kind: 'hoverFace', bodyId: it.bodyId, face: it.face };
        else if (it.kind === 'edge') hv = { kind: 'hoverEdge', pts: it.pts };
        else if (it.kind === 'curve') { const sk = this.sk(it.skId); const c = sk.curves.find((x) => x.id === it.cid); const P = curvePts(c); const pts = []; for (let i = 0; i + 1 < P.length; i++) pts.push(...toWorld(sk.frame, ...P[i]), ...toWorld(sk.frame, ...P[i + 1])); hv = { kind: 'hoverCurve', pts }; }
        else if (it.kind === 'region') { const sk = this.sk(it.skId); const r = this.regionsOf(sk).find((x) => x.key === it.key); if (r) hv = { kind: 'hoverRegion', loops: r.loops, frame: sk.frame }; }
      }
    }
    const k = hv ? JSON.stringify(hv).length + (hv.face ?? '') + (hv.bodyId || '') : '';
    if (k === this._hk) return; this._hk = k; this.hov = hv; this.refreshHL();
  }
  sk(id) { return this.doc.sketches.find((s) => s.id === id); }
  body(id) { return this.doc.bodies.find((b) => b.id === id); }

  // ======================= תפריט הקשר (הצעות כלים) =======================
  renderCtx() {
    const el = $('#ctx'); el.innerHTML = '';
    const autoIdle = this.op && this.op.auto && this.op.isZero && this.op.isZero();
    if ((this.op && !autoIdle) || this.draw || !this.sel.length) { el.classList.remove('on'); return; }
    const kinds = new Set(this.sel.map((s) => s.kind));
    const items = [];
    const B = (icon, label, fn, cls) => items.push(h('button', { cls: 'cbtn ' + (cls || ''), onclick: fn }, h('span', { html: I[icon] }), label));
    const only = (k) => kinds.size === 1 && kinds.has(k);
    if (only('region') || (kinds.has('region') && !kinds.has('edge') && !kinds.has('body')) || (only('face') && this.sel.every((s) => s.planar))) {
      if (!autoIdle) B('extrude', 'Extrude', () => this.startOp('extrude'), 'primary');
      if (only('region')) B('revolve', 'Revolve', () => this.startOp('revolve'));
    }
    if (only('face') && this.sel.length === 1 && this.sel[0].planar) B('look', 'Look at', () => this.lookAtSel());
    if (only('face')) B('shell', 'Shell', () => this.startOp('shell'));
    if (only('edge')) { B('fillet', 'Fillet', () => this.startOp('fillet'), 'primary'); B('chamfer', 'Chamfer', () => this.startOp('chamfer')); }
    if (only('body') || only('face')) {
      B('move', 'Move', () => this.startOp('move'), only('body') ? 'primary' : '');
      B('mirror', 'Mirror', () => this.startOp('mirror')); B('pattern', 'Pattern', () => this.startOp('pattern'));
    }
    if (only('body') && this.sel.length >= 2) { B('union', 'Union', () => this.startOp('union')); B('subtract', 'Subtract', () => this.startOp('subtract')); B('intersect', 'Intersect', () => this.startOp('intersect')); }
    if (only('body')) { B('copy', 'Duplicate', () => this.duplicateBodies()); B('eyeOff', 'Hide', () => this.hideSel()); }
    if (only('body') && this.sel.length === 1) { const sb = this.doc.bodies.find((x) => x.id === this.sel[0].bodyId); if (sb && this.sheetOf(sb) && !this.sheetOf(sb).modified) B('sheet', 'Edit Sheet', () => this.startOp('sheetEdit', { bodyId: sb.id }), 'primary'); }
    if (only('body') || only('face')) B('export', 'Drawings', () => this.exportMfg());
    if (only('body') || only('face')) B('export', 'STEP', () => this.exportModelSTEP());
    if (only('curve') && this.sel.every((s) => this.sk(s.skId)?.curves.find((c) => c.id === s.cid)?.t === 'line')) B('sheet', 'Sheet Metal', () => this.startOp('sheet'));
    if (only('curve') || only('region') || (only('face') && this.sel.every((s) => s.planar))) B('offset', 'Offset Edge', () => this.startOp('offset'));
    if (only('curve') && this.sel.length === 1) B('look', 'Look at', () => this.lookAtSel());
    if (only('region')) B('look', 'Look at', () => this.lookAtSel());
    B('trash', 'Delete', () => this.deleteSel(), 'danger');
    el.append(...items); el.classList.add('on');
    // כשחלון הפעולה פתוח (חץ אקסטרוד מחכה) — השורה עולה מעליו
    const opp = $('#oppanel'); el.style.bottom = autoIdle && opp && opp.offsetHeight ? `calc(var(--safe-b) + ${opp.offsetHeight + 28}px)` : '';
  }
  renderInfo() {
    const el = $('#info'); const parts = [];
    if (this.sel.length) {
      const n = this.sel.length; const k = this.sel[0].kind;
      const name = { region: 'region', curve: 'curve', face: 'face', edge: 'edge', body: 'body' }[k];
      parts.push(`${n} ${name}${n > 1 ? 's' : ''}`);
      if (n === 1) {
        const it = this.sel[0];
        if (it.kind === 'region') { const r = this.regionsOf(this.sk(it.skId)).find((x) => x.key === it.key); if (r) parts.push(`Area ${fmt(r.area)} mm²`); }
        if (it.kind === 'edge') parts.push(it.edge.kind === 'line' ? `Length ${fmt(v3.len(v3.sub(it.edge.b, it.edge.a)))} mm` : `${it.edge.sweep >= Math.PI * 2 - 1e-6 ? 'Ø' + fmt(it.edge.r * 2) : 'R' + fmt(it.edge.r)} mm`);
        if (it.kind === 'face') { const a = this.faceArea(it); parts.push(`Area ${fmt(a)} mm²`); }
        if (it.kind === 'body') { const b = this.body(it.bodyId); parts.push(`Volume ${fmt(b.mf.volume() / 1000, 3)} cm³`); }
      }
    }
    if (this.measure && this.measure.text) parts.push(this.measure.text);
    el.innerHTML = parts.map((p) => `<span>${p}</span>`).join('');
    el.classList.toggle('on', parts.length > 0);
  }
  faceArea(it) {
    const bv = this.scene.bodyViews.get(it.bodyId); if (!bv) return 0;
    let a = 0; for (const t of bv.info.faces[it.face].tris) a += bv.info.triA[t]; return a;
  }
  // כיוון הצלע החיצונית הארוכה ביותר של פאה (לפי משולשי הפאה) — ליישור המבט לקצוות הגוף
  faceAlign(pts) {
    const K = (p) => p.map((x) => Math.round(x * 1e3)).join(','); const cnt = new Map();
    for (let i = 0; i < pts.length; i += 3) for (let k = 0; k < 3; k++) { const a = pts[i + k], b = pts[i + (k + 1) % 3]; const ka = K(a), kb = K(b); const key = ka < kb ? ka + '|' + kb : kb + '|' + ka; const e = cnt.get(key); if (e) e.n++; else cnt.set(key, { n: 1, a, b }); }
    let best = null, bl = 0;
    for (const e of cnt.values()) { if (e.n !== 1) continue; const d = [e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]]; const l = Math.hypot(...d); if (l > bl) { bl = l; best = d; } }
    return best;
  }
  // משולשי הפאה של הגוף שנמצאת על מישור הסקיצה
  faceUnder(frame, bodyId) {
    const bv = this.scene.bodyViews.get(bodyId); if (!bv) return null; const n = frame.n, o = frame.o;
    for (const f of bv.info.faces) {
      const pts = []; for (const t of f.tris) for (let k = 0; k < 3; k++) { const vi = bv.tris[t * 3 + k]; pts.push([bv.pos[vi * 3], bv.pos[vi * 3 + 1], bv.pos[vi * 3 + 2]]); }
      if (pts.length < 3) continue;
      const a = pts[0], b = pts[1], c = pts[2]; const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...cr); if (!l) continue;
      if ((cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2]) / l < 0.9999) continue;
      if (pts.every((p) => Math.abs((p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1] + (p[2] - o[2]) * n[2]) < 1e-3)) return pts;
    }
    return null;
  }
  sketchAlign(sk) {
    let best = null, bl = 0;
    if (sk) for (const c of sk.curves) if (c.t === 'line') { const a = toWorld(sk.frame, c.a[0], c.a[1]), b = toWorld(sk.frame, c.b[0], c.b[1]); const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...d); if (l > bl) { bl = l; best = d; } }
    return best;
  }
  lookAtSel() { this.lookAtItem(this.sel[0]); }
  lookAtItem(it) {
    if (!it) return;
    if (it.kind === 'face') { const bv = this.scene.bodyViews.get(it.bodyId); const fr = frameFor(it.normal, it.point); const pts = []; for (const t of bv.info.faces[it.face].tris) for (let k = 0; k < 3; k++) { const vi = bv.tris[t * 3 + k]; pts.push([bv.pos[vi * 3], bv.pos[vi * 3 + 1], bv.pos[vi * 3 + 2]]); } this.scene.lookAtFrame(fr, pts, null, this.faceAlign(pts)); }
    else if (it.skId) { const sk = this.sk(it.skId); const pts = []; for (const c of sk.curves) for (const p of curvePts(c)) pts.push(toWorld(sk.frame, p[0], p[1])); this.scene.lookAtFrame(sk.frame, pts, null, this.sketchAlign(sk)); }
  }
  deleteSel() {
    if (!this.sel.length) return;
    this.pushUndo();
    const bodies = new Set(this.sel.filter((s) => s.kind === 'body' || s.kind === 'face').map((s) => s.bodyId));
    this.doc.bodies = this.doc.bodies.filter((b) => !bodies.has(b.id));
    for (const it of this.sel) {
      const sk = it.skId && this.sk(it.skId); if (!sk) continue;
      if (it.kind === 'curve') { sk.curves = sk.curves.filter((c) => c.id !== it.cid); pruneRules(sk); }
      if (it.kind === 'region') {
        // מחיקת אזור = מחיקת העקומות שתוחמות אותו בלבד
        const r = this.regionsOf(sk).find((x) => x.key === it.key);
        if (r) { sk.curves = sk.curves.filter((c) => !curveOnLoops(c, r.loops)); pruneRules(sk); }
      }
    }
    this.doc.sketches = this.doc.sketches.filter((s) => s.curves.length);
    this.sel = []; this.changed();
  }
  hideSel() { this.pushUndo(); for (const it of this.sel) { const b = this.body(it.bodyId); if (b) b.hidden = true; } this.sel = []; this.changed(); this.toast('Hidden — show it again from Items'); }
  duplicateBodies() {
    this.pushUndo();
    for (const it of this.sel) { const b = this.body(it.bodyId); if (!b) continue; this.doc.bodies.push({ id: this.newId('b'), name: b.name + ' copy', mf: b.mf.translate([0, 0, 0]), color: b.color, mat: b.mat }); }
    this.changed(); this.toast('Duplicated in place — use Move to place it');
  }
  toggleConstruction() {
    this.pushUndo();
    for (const it of this.sel) { const c = this.sk(it.skId)?.curves.find((x) => x.id === it.cid); if (c) c.cons = !c.cons; }
    this.changed();
  }
  nextBodyName() { let n = 1; while (this.doc.bodies.some((b) => b.name === 'Body ' + n)) n++; return 'Body ' + n; }

  // ======================= רשימת פריטים =======================
  toggleItems() { this.itemsOpen = !this.itemsOpen; $('#items').classList.toggle('on', this.itemsOpen); $('#bItems').classList.toggle('on', this.itemsOpen); if (this.itemsOpen) this.renderItems(); }
  renderItems() {
    const el = $('#items'); el.innerHTML = '';
    const row = (icon, name, hidden, sel, onTap, onEye, onDel) => h('div', { cls: 'irow' + (sel ? ' sel' : '') + (hidden ? ' hid' : ''), onclick: onTap },
      h('span', { cls: 'iic', html: I[icon] }), h('span', { cls: 'inm' }, name),
      h('button', { cls: 'ib sm', html: hidden ? I.eyeOff : I.eye, onclick: (e) => { e.stopPropagation(); onEye(); } }),
      h('button', { cls: 'ib sm', html: I.trash, onclick: (e) => { e.stopPropagation(); onDel(); } }));
    el.append(h('div', { cls: 'ihead' }, 'Bodies', h('span', {}, String(this.doc.bodies.length))));
    for (const b of this.doc.bodies) el.append(row('body', b.name, b.hidden, this.sel.some((s) => s.kind === 'body' && s.bodyId === b.id),
      () => { if (b.hidden) return; this.sel = [{ kind: 'body', bodyId: b.id }]; this.refreshAll(); },
      () => { this.pushUndo(); b.hidden = !b.hidden; this.changed(); },
      () => { this.pushUndo(); this.doc.bodies = this.doc.bodies.filter((x) => x !== b); this.changed(); }));
    el.append(h('div', { cls: 'ihead' }, 'Sketches', h('span', {}, String(this.doc.sketches.length))));
    for (const s of this.doc.sketches) el.append(row('sketch', s.name, s.hidden, false,
      () => { if (s.hidden) { s.hidden = false; this.changed(); } this.sel = []; this.lookAtSketch(s); },
      () => { this.pushUndo(); s.hidden = !s.hidden; this.changed(); },
      () => { this.pushUndo(); this.doc.sketches = this.doc.sketches.filter((x) => x !== s); this.changed(); }));
    el.append(h('div', { cls: 'ihead' }, 'Display'),
      h('label', { cls: 'irow chk' }, h('input', { type: 'checkbox', checked: this.scene.gridOn ? 'checked' : null, onchange: (e) => { this.scene.gridOn = e.target.checked; this.scene._gridKey = null; this.scene._gridDirty = true; this.scene.render(); } }), 'Grid'));
  }
  lookAtSketch(s) { const pts = []; for (const c of s.curves) for (const p of curvePts(c)) pts.push(toWorld(s.frame, p[0], p[1])); this.scene.lookAtFrame(s.frame, pts); }

  // ======================= תפריטים =======================
  menu(anchor, items) {
    this.closeMenu();
    const r = anchor.getBoundingClientRect();
    const m = h('div', { cls: 'menu' }, ...items.map((it) => it.sep ? h('div', { cls: 'msep' }) : h('button', { cls: it.danger ? 'danger' : '', onclick: () => { this.closeMenu(); it.fn(); } }, it.icon ? h('span', { html: I[it.icon] }) : null, it.label)));
    document.body.append(m);
    const mw = m.offsetWidth; let x = Math.min(window.innerWidth - mw - 8, Math.max(8, r.right - mw)); if (r.left < 120) x = r.left;
    m.style.left = x + 'px'; m.style.top = r.bottom + 6 + 'px';
    this._menu = m;
    setTimeout(() => { this._mclose = (e) => { if (!m.contains(e.target)) this.closeMenu(); }; document.addEventListener('pointerdown', this._mclose, true); }, 0);
  }
  closeMenu() { if (this._menu) { this._menu.remove(); this._menu = null; document.removeEventListener('pointerdown', this._mclose, true); } }
  viewsMenu(anchor) {
    const box = () => { const b = this.modelBox(); return b.isEmpty() ? null : b; };
    this.menu(anchor, [
      { icon: 'fit', label: 'Fit all', fn: () => this.scene.fit(this.modelBox()) },
      { icon: 'views', label: 'Home view', fn: () => this.scene.setView('home', box()) },
      { sep: 1 },
      ...['top', 'front', 'right', 'back', 'left', 'bottom'].map((v) => ({ label: v[0].toUpperCase() + v.slice(1), fn: () => this.scene.setView(v, box()) })),
      { sep: 1 },
      { icon: 'look', label: 'Look at selection', fn: () => this.lookAtSel() },
    ]);
  }
  exportMenu(anchor) {
    this.menu(anchor, [
      { icon: 'export', label: 'Drawings: PDF + DXF (cutting)', fn: () => this.exportMfg() },
      { icon: 'export', label: 'Export STEP (CAD)', fn: () => this.exportSTEP() },
      { icon: 'export', label: 'STEP: one file per part', fn: () => this.exportPartsSTEP() },
      { icon: 'export', label: 'Export STL (3D print)', fn: () => this.exportSTL() },
      { icon: 'export', label: 'Save design file (.forma)', fn: () => this.saveFile(new Blob([JSON.stringify(this.toJSON())], { type: 'application/json' }), this.doc.name + '.forma') },
      { sep: 1 },
      { icon: 'import', label: 'Import STEP / IGES / STL', fn: () => this.importAny() },
      { icon: 'import', label: 'Import site scan (GLB / OBJ / PLY)', fn: () => this.importScan() },
    ]);
  }
  // שמירה: באייפד נפתח חלון השיתוף → "שמור בקבצים" → כל תיקייה, כולל OneDrive/SharePoint/Google Drive/שרת SMB של החברה
  async saveFile(blob, name) {
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    const touch = navigator.maxTouchPoints > 0;
    if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e && e.name === 'AbortError') return false; }
    }
    this.download(blob, name); return true;
  }
  // כמה קבצים בבת אחת: באייפד חלון שיתוף אחד ("שמור בקבצים"), במחשב הורדה של כל קובץ
  async saveFiles(files) {
    const touch = navigator.maxTouchPoints > 0;
    if (touch && navigator.canShare && navigator.canShare({ files })) { try { await navigator.share({ files }); return true; } catch (e) { if (e && e.name === 'AbortError') return false; } }
    for (const f of files) this.download(f, f.name); return true;
  }
  download(blob, name) {
    const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  exportSTL() {
    const ids = new Set(this.sel.filter((s) => s.bodyId).map((s) => s.bodyId));
    const list = this.doc.bodies.filter((b) => !b.hidden && (!ids.size || ids.has(b.id)));
    if (!list.length) { this.toast('Nothing to export'); return; }
    this.saveFile(toSTL(list.map((b) => b.mf)), this.doc.name + '.stl');
  }
  exportBodies() {
    const ids = new Set(this.sel.filter((s) => s.bodyId).map((s) => s.bodyId));
    return this.doc.bodies.filter((b) => !b.hidden && (!ids.size || ids.has(b.id)));
  }
  exportSTEP() {
    const list = this.exportBodies(); if (!list.length) { this.toast('Nothing to export'); return; }
    try { const r = toSTEP(list, this.doc.name || 'Forma'); this.saveFile(r.blob, (this.doc.name || 'Forma') + '.step'); }
    catch (e) { console.error(e); this.toast('STEP export failed'); }
  }
  pickFile(accept) { return new Promise((res) => { const i = h('input', { type: 'file', ...(accept ? { accept } : {}), style: { display: 'none' }, onchange: () => { res(i.files[0] || null); i.remove(); } }); document.body.append(i); i.click(); }); }
  async importSTL(file) {
    const f = file || await this.pickFile('.stl,model/stl'); if (!f) return;
    try { const mf = meshFromTriangles(parseSTL(await f.arrayBuffer())); if (mf.isEmpty()) throw new Error('empty'); this.pushUndo(); this.doc.bodies.push({ id: this.newId('b'), name: f.name.replace(/\.[^.]+$/, ''), mf }); this.changed(); this.scene.fit(this.modelBox()); }
    catch (e) { this.toast('This STL is not a closed solid'); }
  }
  // פתיחה מכל מקום (כולל כונן החברה דרך "קבצים"): .forma / .step / .stp / .iges / .stl
  async importAny(fromHome) {
    const f = await this.pickFile(''); if (!f) return;
    const ext = (f.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
    if (ext === 'forma' || ext === 'json') return this.importProjectFile(f);
    if (!['step', 'stp', 'iges', 'igs', ...SCAN_EXT].includes(ext)) { this.toast('Supported: STEP, IGES, STL, .forma, scans (GLB, OBJ, PLY)'); return; }
    if (fromHome || !this.doc || this.ws.style.display === 'none') { await this.newProject(); this.doc.name = f.name.replace(/\.[^.]+$/, ''); this.refreshUI(); }
    if (ext !== 'stl' && SCAN_EXT.includes(ext)) return this.importScan(f);
    if (ext === 'stl') return this.importSTL(f);
    return this.importCAD(f, ext.startsWith('i') ? 'iges' : 'step');
  }
  occtRead(format, buffer) {
    return new Promise((res, rej) => {
      if (!this._occt) this._occt = new Worker('lib/occt/worker.js');
      const w = this._occt; w.onmessage = (e) => (e.data.ok ? res(e.data.result) : rej(new Error(e.data.error))); w.onerror = (e) => rej(new Error(e.message || 'worker'));
      w.postMessage({ format, buffer }, [buffer.buffer]);
    });
  }
  async importCAD(f, format) {
    this.toast('Reading ' + f.name + '…', 60000);
    let r; try { r = await this.occtRead(format, new Uint8Array(await f.arrayBuffer())); } catch (e) { console.error(e); this.toast('Could not read this file'); return; }
    if (!r || !r.success || !r.meshes || !r.meshes.length) { this.toast('No solids found in this file'); return; }
    const added = []; let bad = 0;
    r.meshes.forEach((m, i) => {
      try {
        const P = m.attributes.position.array; const I0 = m.index ? m.index.array : null; const nt = I0 ? I0.length / 3 : P.length / 9;
        const tri = new Float32Array(nt * 9);
        for (let t = 0; t < nt * 3; t++) { const v = I0 ? I0[t] : t; tri[t * 3] = P[v * 3]; tri[t * 3 + 1] = P[v * 3 + 1]; tri[t * 3 + 2] = P[v * 3 + 2]; }
        const mf = meshFromTriangles(tri); if (mf.isEmpty()) throw new Error('open');
        const col = m.color ? '#' + m.color.map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('') : undefined;
        added.push({ id: this.newId('b'), name: (m.name && !/translator/i.test(m.name) ? m.name : '') || f.name.replace(/\.[^.]+$/, '') + (r.meshes.length > 1 ? ' ' + (i + 1) : ''), mf, color: col });
      } catch (e) { bad++; }
    });
    if (!added.length) { this.toast('The shapes in this file are not closed solids'); return; }
    this.pushUndo(); this.doc.bodies.push(...added); this.changed(); this.scene.fit(this.modelBox());
    this.toast(`Imported ${added.length} bod${added.length > 1 ? 'ies' : 'y'}` + (bad ? ` · ${bad} skipped (not closed)` : ''));
  }
  async importProjectFile(file) {
    const f = file || await this.pickFile('.forma,application/json'); if (!f) return;
    try { const j = JSON.parse(await f.text()); j.id = 'd' + Date.now().toString(36); const doc = this.fromJSON(j); this.openDoc(doc, true); }
    catch (e) { this.toast('Could not read this file'); }
  }

  // ======================= קלט =======================
  bindScene() {
    const S = this.scene; const H = S.handlers;
    H.tap = (ev) => this.onTap(ev);
    H.hover = (ev) => { if (this.vizMode) return; if (this.draw) this.drawHover(ev); else if (this.op && this.op.hover) this.op.hover(ev); else this.hover(ev); };
    H.leave = () => { this.hov = null; this._hk = ''; this.refreshHL(); };
    H.penDown = (ev) => { };
    H.penDragStart = (ev) => (this.vizMode ? null : this.onDragStart(ev));
    // חץ אקסטרוד/חיתוך/פילט נגרר רק בעיפרון — אצבע על החץ פשוט מסובבת את המבט
    H.touchGrab = (ev) => (this.gz && this.gz.kind === 'arrow' ? false : this.gizmoGrab(ev));
    H.penDrag = (ev) => { if (this._opDrag) this.op.drag(ev); else if (this.gzDrag) this.gizmoDrag(ev); else if (this.draw) this.drawMove(ev); };
    H.penUp = (ev) => { if (this._opDrag) { this._opDrag = false; if (this.op && this.op.dragEnd) this.op.dragEnd(ev); return; } if (this.gzDrag) { this.gzDrag = null; this.opChanged(); return; } if (this.draw) this.drawUp(ev); };
    H.drawcancel = () => { this.gzDrag = null; if (this._opDrag) { this._opDrag = false; if (this.op && this.op.dragEnd) this.op.dragEnd(); } if (this.draw && this.draw.dragMode) this.endDraw(); };
    H.undo = () => this.undo(); H.redo = () => this.redo();
    S.onRender = () => {
      if (this.op && this.op.gizmo) this.placeGizmoLabels();
      // מידות נבחרות נבנות לפי זווית/זום המצלמה — לבנות מחדש כשהמבט משתנה
      const k = [S.yaw, S.pitch, S.viewH].map((v) => v.toFixed(4)).join('|');
      if (k !== this._camKey) { this._camKey = k; if (!this.draw && !this.op && this.sel.some((x) => x.kind === 'curve')) this.renderDims(); }
      this.updateViewCube(); this.updateNormBtn();
    };
  }
  onTap(ev) {
    this.closeMenu();
    if (this.vizMode) { this.vizTap(ev); return; }
    if (this.scanMode) { this.scanModeTap(ev); return; }
    // Section View פעיל ועדיין אין מישור (או שהחץ פתוח): הקשה על פאה שטוחה ממקמת את מישור החתך
    if (this.secOn && (!this.sec || (this.op && this.op.name === 'section')) && (!this.op || this.op.name === 'section')) {
      if (this.sectionTap(ev)) return;
      if (this.op && this.op.name === 'section') { this.cancelOp(true); this.sel = []; this.refreshAll(); return; }
    }
    // הקשה כפולה בכל מקום = יישור המבט לציר הקרוב (X / Y / Z)
    const now = ev.t || performance.now(); const lt = this._lastTap;
    let dbl = lt && now - lt.t < 420 && Math.hypot(ev.sx - lt.x, ev.sy - lt.y) < 40;
    this._lastTap = dbl ? null : { t: now, x: ev.sx, y: ev.sy, sel: [...this.sel], soft: this.softSel };
    const freshDraw = this.draw && this.draw.pts.length === 1 && !this.draw.committed;
    const idleOp = this.op && this.op.auto && this.op.isZero();
    // הקשה כפולה על קו של סקיצה = בחירת כל הסקיצה וגרירה שלה (בעיפרון)
    if (dbl && (!this.draw || freshDraw) && (!this.op || idleOp || this.op.sketchEdit)) {
      const c = this.pickAt(ev.sx, ev.sy, ['curve']);
      if (c) { if (this.draw) this.endDraw(); if (this.op) this.cancelOp(true); this.startOp('skmove', { auto: true, skId: c.skId }); this.refreshAll(); return; }
    }
    // במצב סקיצה: הקשה כפולה על פאה = מבט ישר אל הפאה וקירוב אליה
    const sketchMode = this.sketchMode || (this.tool && SKETCH_TOOLS.includes(this.tool)) || this.draw || (this.softSel && this.sel.some((x) => x.kind === 'curve'));
    // רק אצבע (או עכבר) — עם העיפרון שתי הקשות הן פשוט ציור
    if (dbl && sketchMode && ev.type !== 'pen' && (!this.op || idleOp) && (!this.draw || freshDraw || this.draw.committed)) {
      const hit = this.pickAt(ev.sx, ev.sy, ['face']);
      if (this.draw) this.endDraw();
      if (idleOp) this.cancelOp(true);
      this.sel = lt.sel; this.softSel = lt.soft;
      if (hit && hit.planar && hit.normal) this.lookAtItem(hit);
      else { const g = this.scene.toPlane(GROUND, ev.sx, ev.sy); const sk = this.sel.find((x) => x.kind === 'curve'); if (sk) this.lookAtItem(sk); else this.scene.lookAtFrame(GROUND, null); }
      this.refreshSketches(); this.refreshUI();
      return;
    }
    // במצב סקיצה העיפרון רק מצייר — הקשה כפולה בעיפרון לא מזיזה גוף ולא מיישרת מבט
    if (dbl && sketchMode && ev.type === 'pen') dbl = false;
    // בזמן פילט/צ'מפר: הקשה כפולה על גוף = כל הצלעות של הגוף
    if (dbl && this.op && this.op.selectBody) { const hit = this.pickAt(ev.sx, ev.sy, ['face']); if (hit && hit.bodyId) { this.op.selectBody(hit.bodyId); return; } }
    // אצבע: הקשה כפולה על פאה שטוחה = מבט ישר אליה (Normal To), בכל מצב
    if (dbl && ev.type === 'touch' && (!this.op || idleOp) && (!this.draw || freshDraw)) {
      const hit = this.pickAt(ev.sx, ev.sy, ['face']);
      if (hit && hit.planar && hit.normal) {
        if (this.draw) this.endDraw();
        if (idleOp) this.cancelOp(true);
        this.sel = lt.sel; this.softSel = lt.soft;
        this.lookAtItem(hit); this.refreshSketches(); this.refreshUI();
        return;
      }
    }
    // עיפרון/עכבר: הקשה כפולה על גוף = בחירת כל הגוף ופתיחת הזזה/סיבוב
    const moveIdle = this.op && this.op.name === 'move' && this.op.isZero();
    if (dbl && ev.type !== 'touch' && (!this.op || idleOp || moveIdle) && (!this.draw || freshDraw)) {
      const hit = this.pickAt(ev.sx, ev.sy, ['face']);
      if (hit && hit.bodyId) {
        if (this.draw) this.endDraw();
        if (this.op) this.cancelOp(true);
        this.tool = null; this.softSel = false; this.sel = [{ kind: 'body', bodyId: hit.bodyId }];
        this.startOp('move'); this.refreshAll();
        return;
      }
    }
    if (dbl && (!this.op || idleOp) && (!this.draw || freshDraw)) {
      if (this.draw) this.endDraw();
      if (idleOp) this.cancelOp(true);
      this.sel = lt.sel; this.softSel = lt.soft;
      this.scene.snapToAxis(); this.refreshSketches(); this.refreshUI();
      return;
    }
    if (this.op) { this.opTap(ev); return; }
    if (this.tool === 'measure') { this.measureTap(ev); return; }
    if (this.tool && SKETCH_TOOLS.includes(this.tool)) {
      // אצבע לא מציירת: רק העיפרון מוסיף נקודות. אצבע בוחרת קווים (לאילוצים), ועל שטח ריק יוצאת מהכלי
      if (ev.type === 'touch') { this.fingerSketchTap(ev); return; }
      // עיפרון: טאפ על קו קיים (לא על הקצה שלו) או על צלע של גוף = בחירה; בכל מקום אחר = ציור
      // קו: רק גרירה בעט מציירת. טאפ לא מצייר — מסיים שרשרת קווים פתוחה, בוחר קו (חץ הזזה) או מתחיל אקסטרוד
      if (this.tool === 'line') {
        if (this.draw) { this.endDraw(); this.refreshAll(); }
        if (this.penSelectTap(ev)) return;
        if (this.penExtrudeTap(ev)) return;
        if (this.sel.length) { this.sel = []; this.softSel = false; this.refreshAll(); }
        return;
      }
      if (!this.draw && this.penSelectTap(ev)) return;
      if (!this.draw && this.penExtrudeTap(ev)) return;
      this.drawTap(ev); return;
    }
    // מצב סקיצה בלי כלי: עיפרון על קו = בחירה + חץ הזזה; בתוך צורה סגורה (במבט אלכסוני) = אקסטרוד; על ריק כשמשהו בחור = ביטול בחירה
    if (ev.type === 'pen' && this.sketchMode && !this.op && !this.tool) {
      if (this.penSelectTap(ev)) return;
      if (this.penExtrudeTap(ev)) return;
      if (this.sel.length || (this._closedT && performance.now() - this._closedT < 1500)) { this._closedT = 0; this.sel = []; this.softSel = false; this.refreshAll(); return; }
    }
    // טאפ בעיפרון על שטח ריק לא מתחיל קו (רק גרירה בעט מציירת)
    this.tapSelect(ev);
  }
  // במצב סקיצה, כשלא מסתכלים ישר על המישור (למשל באיזומטריה): הקשת עיפרון בתוך אזור סגור = Extrude, בלי לצאת מהסקיצה.
  // במבט ישר על הסקיצה הקשה כזו ממשיכה לצייר. ליד פינה/קצה של קו — תמיד מציירים.
  penExtrudeTap(ev) {
    const S = this.scene; const r = S.pickRegion(ev.sx, ev.sy); if (!r) return false;
    const vd = S.viewDir(); const n = r.sk.frame.n; if (Math.abs(vd.x * n[0] + vd.y * n[1] + vd.z * n[2]) > 0.97) return false;
    for (const c of r.sk.curves) {
      const ends = c.t === 'line' ? [c.a, c.b] : c.t === 'arc' ? arcEnds(c) : c.c ? [c.c] : c.pts ? [c.pts[0], c.pts[c.pts.length - 1]] : [];
      for (const p of ends) { const q = S.project(toWorld(r.sk.frame, p[0], p[1])); if (Math.hypot(q[0] - ev.sx, q[1] - ev.sy) < 18) return false; }
    }
    this.sel = [{ kind: 'region', skId: r.sk.id, key: r.region.key }]; this.softSel = false;
    this._tapPt = [ev.sx, ev.sy]; this.startOp('extrude', { auto: true }); this.refreshAll();
    return true;
  }
  penSelectTap(ev) {
    const S = this.scene;
    const c = this.pickAt(ev.sx, ev.sy, ['curve']);
    if (c) {
      const sk = this.sk(c.skId); const cv = sk && sk.curves.find((x) => x.id === c.cid);
      const ends = cv ? (cv.t === 'line' ? [cv.a, cv.b] : cv.t === 'arc' ? arcEnds(cv) : cv.t === 'circle' ? [cv.c] : []) : [];
      if (ends.some((p) => { const q = S.project(toWorld(sk.frame, p[0], p[1])); return Math.hypot(q[0] - ev.sx, q[1] - ev.sy) < 16; })) return false; // קצה = התחלת קו חדש
    }
    const it = c || this.pickAt(ev.sx, ev.sy, ['edge']); if (!it) return false;
    this.toggleSketchSel(it);
    // קו בודד שנבחר בעיפרון = חץ להזזה/הגדלה
    if (this.sel.length === 1 && this.sel[0].kind === 'curve') { const sk = this.sk(this.sel[0].skId); const cv = sk && sk.curves.find((x) => x.id === this.sel[0].cid); if (cv && cv.t === 'line' && !cv.lock) { this.startOp('skline', { auto: true }); this.refreshUI(); } }
    return true;
  }
  toggleSketchSel(c) {
    if (this.softSel) { this.sel = []; this.softSel = false; }
    const k = this.itemKey(c); const i = this.sel.findIndex((x) => this.itemKey(x) === k);
    if (i >= 0) this.sel.splice(i, 1); else { this.sel = this.sel.filter((x) => x.kind === 'curve' || x.kind === 'edge'); if (c.kind === 'edge') this.sel = this.sel.filter((x) => x.kind !== 'edge'); this.sel.push(c); }
    this.refreshSketches(); this.refreshUI();
  }
  fingerSketchTap(ev) {
    if (this.draw) this.endDraw(); // אצבע בזמן שרשרת קווים פתוחה: מסיימים את הקו ובוחרים
    // אצבע בוחרת קווים בסקיצה וגם צלעות של גוף (למידה בין הסקיצה לגוף)
    const c = this.pickAt(ev.sx, ev.sy, ['curve']) || this.pickAt(ev.sx, ev.sy, ['edge']);
    if (c) {
      if (this.softSel) { this.sel = []; this.softSel = false; }
      const k = this.itemKey(c); const i = this.sel.findIndex((x) => this.itemKey(x) === k);
      if (i >= 0) this.sel.splice(i, 1); else { this.sel = this.sel.filter((x) => x.kind === 'curve' || x.kind === 'edge'); if (c.kind === 'edge') this.sel = this.sel.filter((x) => x.kind !== 'edge'); this.sel.push(c); }
      this.refreshSketches(); this.refreshUI(); return;
    }
    const S = this.scene;
    if (!S.pickBody(ev.sx, ev.sy) && !S.pickRegion(ev.sx, ev.sy)) { this.cancelAll(); return; }
    // על פאה/אזור: לא קורה כלום (הקשה כפולה = מבט ישר אל הפאה)
    if (this.sel.length) { this.sel = []; this.refreshSketches(); this.refreshUI(); }
  }
  onDragStart(ev) {
    if (this.op && this.op.dragStart && ev.type !== 'touch') { this._opDrag = !!this.op.dragStart(ev); return this._opDrag; }
    if (this.op) {
      // פאה נבחרה (חץ אקסטרוד מחכה) והעיפרון מתחיל לצייר מחוץ לחץ → מבטלים את החץ ומשרטטים על הפאה
      if (this.op.auto && this.op.isZero() && ev.type !== 'touch' && !this.gizmoHit(ev)) { this.cancelOp(true); this.sel = []; this.softSel = false; this.refreshAll(); }
      else if (this.gizmoGrab(ev, true)) return true;
      // עיפרון מחוץ לידיות: מאשרים את הפעולה (כמו הקשה) ומתחילים לצייר
      else if (ev.type === 'pen') { this.tapCommit(); if (this.op) return false; }
      else return false;
    }
    if (this.tool === 'measure') return false;
    const tool = this.tool && SKETCH_TOOLS.includes(this.tool) ? this.tool : 'line';
    if (tool === 'spline' || tool === 'polygon' && this.draw) return false;
    if (!this.draw) { if (!this.beginDraw(ev, tool, true)) return false; }
    else this.draw.dragMode = true;
    return true;
  }
  onKey(e) {
    if (!this.doc || e.target.tagName === 'INPUT') return;
    if (this.numpadOpen) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); this.redo(); return; }
    if (this.vizMode) { if (k === 'escape') { if (this.vizPick) { this.vizPick = null; this.renderViz(); } else this.exitViz(); } return; }
    if (k === 'escape') { if (this.draw) this.endDraw(); else if (this.op) this.cancelOp(); else if (this.sketchMode) { this.exitSketch(); return; } else if (this.tool) { this.tool = null; this.setHint(''); } else { this.sel = []; this.refreshSketches(); } this.refreshUI(); return; }
    if (k === 'enter' && this.op) { this.commitOp(); return; }
    if ((k === 'delete' || k === 'backspace') && this.sel.length && !this.op) { this.deleteSel(); return; }
    const t = TOOLS.find((x) => x.key === k); if (t && !e.ctrlKey && !e.metaKey) this.pickTool(t.k);
  }

  // ======================= מקלדת מספרים =======================
  numpad(title, value, unit, onOk) {
    this.closeNumpad();
    let s = value === undefined || value === null ? '' : String(fmt(value, 4));
    let fresh = true;
    const disp = h('div', { cls: 'npv' });
    const upd = () => { disp.innerHTML = `<span>${s || '0'}</span><small>${unit || ''}</small>`; };
    const press = (k) => {
      if (k === '⌫') { s = fresh ? '' : s.slice(0, -1); fresh = false; }
      else if (k === 'C') { s = ''; fresh = false; }
      else { if (fresh && /[\d.]/.test(k)) s = ''; s += k; fresh = false; }
      upd();
    };
    const ok = () => { const v = evalExpr(s || '0'); if (!isFinite(v)) { disp.classList.add('bad'); setTimeout(() => disp.classList.remove('bad'), 400); return; } this.closeNumpad(); onOk(v); };
    const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '-', '0', '.', '⌫', '+'];
    const el = h('div', { cls: 'numpad' }, h('div', { cls: 'nph' }, h('span', {}, title), h('button', { cls: 'ib sm', html: I.close, onclick: () => this.closeNumpad() })), disp,
      h('div', { cls: 'npk' }, ...keys.map((k) => h('button', { cls: /[÷×+-]/.test(k) && k.length === 1 && k !== '.' ? 'op' : '', onclick: () => press(k === '÷' ? '/' : k === '×' ? '*' : k) }, k)),
        h('button', { cls: 'clr', onclick: () => press('C') }, 'C'), h('button', { cls: 'ok', onclick: ok, html: I.check })));
    upd();
    document.body.append(el); this.numpadOpen = el;
    this._npKey = (e) => { if (/^[\d.+\-*/]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫'); else if (e.key === 'Enter') ok(); else if (e.key === 'Escape') this.closeNumpad(); e.preventDefault(); };
    window.addEventListener('keydown', this._npKey);
  }
  closeNumpad() { if (this.numpadOpen) { this.numpadOpen.remove(); this.numpadOpen = null; window.removeEventListener('keydown', this._npKey); } }

  // ======================= עדכון גרסה =======================
  async checkUpdate() {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); const j = await r.json();
      if (j.v && j.v !== VERSION) {
        const regs = await navigator.serviceWorker?.getRegistrations?.(); for (const g of regs || []) await g.update();
        if (!sessionStorage.getItem('forma.reload.' + j.v)) { sessionStorage.setItem('forma.reload.' + j.v, '1'); location.reload(); }
      }
    } catch (e) { /* offline */ }
  }
}

export function edgePts(e) {
  if (e.kind === 'line') return [...e.a, ...e.b];
  const w0 = v3.cross(e.ax, e.u0); const n = Math.max(12, Math.round(48 * e.sweep / Math.PI)); const out = [];
  const P = (a) => v3.add(e.c, v3.add(v3.mul(e.u0, e.r * Math.cos(a)), v3.mul(w0, e.r * Math.sin(a))));
  for (let i = 0; i < n; i++) out.push(...P((e.sweep * i) / n), ...P((e.sweep * (i + 1)) / n));
  return out;
}
function nearestOnCurve(c) { if (c.t === 'line') return [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2]; if (c.t === 'circle') return [c.c[0] + c.r, c.c[1]]; if (c.t === 'arc') return arcEnds(c)[0]; return c.pts ? c.pts[0] : [0, 0]; }
function curveOnLoops(c, loops) {
  // עקומה שכל נקודותיה על גבול האזור
  const P = curvePts(c); const near = (p) => loops.some((L) => L.some((q, i) => { const r = L[(i + 1) % L.length]; const dx = r[0] - q[0], dy = r[1] - q[1], l2 = dx * dx + dy * dy; let t = l2 ? ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - q[0] - t * dx, p[1] - q[1] - t * dy) < 1e-3; }));
  const mids = []; for (let i = 0; i + 1 < P.length; i++) mids.push([(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2]);
  return mids.every(near);
}

installDraw(App.prototype);
installOps(App.prototype);
installCons(App.prototype);
installViz(App.prototype);
installScan(App.prototype);
installSheet(App.prototype);
export const app = new App();
window.__app = app;
app.start().catch((e) => { console.error(e); document.body.append(h('pre', { style: { padding: '20px', color: '#b00' } }, String(e.stack || e))); });
