// האפליקציה: ממשק בסגנון SolidWorks — מנהל פקודות, עץ פיצ'רים, מנהל מאפיינים, אזור גרפיקה
import * as THREE from 'three';
import { weldMesh, initKernel, rebuild, freeResult, newDoc, STD, refFrame, featureById, massProps, toSTL, edgeFromSegments, MATERIALS, v3, toWorld, M } from './model.js';
import { Sketch, emptySketchData, isDim } from './sketch.js';
import { View } from './view.js';
import { Sketcher } from './sketcher.js';
import { t, tt, getLang, setLang } from './i18n.js';
import { icon, ICONS, installIconDefs } from './icons.js';
import { toSWMacro, edgePoint } from './swmacro.js';
import { parseSTL, readCAD, parseDXF } from './importers.js';
import { installDirect } from './direct.js';
import { sketchToDXF, drawSketch, canvasesToPDF, newPage, titleBlock, overallDim, PAGE, holeCallout, table, ordinateDims } from './export.js';
import { dimText } from './dimgeom.js';

import { $, h, evalNum } from './util.js';
import { VERSION } from './version.js';
const L2 = (a, b) => (getLang() === 'he' ? a : b);
const fmt = (x, d = 2) => { const v = Math.abs(x) < 1e-9 ? 0 : x; return (+v.toFixed(d)).toString(); };

const FEAT_ICON = { pushpull: 'extrude', move: 'move', combine: 'combine', shell: 'shell', loft: 'loft', sweep: 'sweep', import: 'part', sketch: 'sketch', extrude: 'extrude', cut: 'cut', revolve: 'revolve', revcut: 'revcut', fillet: 'fillet', chamfer: 'chamfer', lpattern: 'lpattern', cpattern: 'cpattern', mirror: 'mirror', plane: 'plane' };
const featKey = (f) => (f.type === 'extrude' ? (f.op === 'cut' ? 'cut' : 'extrude') : f.type === 'revolve' ? (f.op === 'cut' ? 'revcut' : 'revolve') : f.type);

class App {
  async init() {
    this.doc = null;
    this.undoStack = []; this.redoStack = [];
    this.sel = []; this.hover = null;
    this.pm = null; this.skm = null;
    this.show = { planes: false, origins: true, sketches: true, relations: true, dims: true };
    this.section = null;
    this.tab = 'features';
    this.fingerDraws = false;
    try { this.fingerDraws = localStorage.getItem('padcad.finger') === '1'; } catch (e) { /* */ }
    installIconDefs();
    this.buildShell();
    this.view = new View($('#gfx'), $('#overlay'));
    this.view.fingerDraws = this.fingerDraws;
    this.view.onRender = () => this.updateTriad();
    this.bindView();
    this.bindKeys();
    let dm = false; try { dm = localStorage.getItem('padcad.direct') === '1'; } catch (e) { /* */ }
    this.setDirect(dm);
    await initKernel();
    this.loadInitial();
    $('#splash').classList.add('gone');
    this.checkUpdate();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.checkUpdate(); });
  }

  // ================= עדכון גרסה אוטומטי =================
  async checkUpdate() {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const { v } = await r.json();
      if (String(v) === String(VERSION)) { sessionStorage.removeItem('padcad.upd'); return; }
      if (sessionStorage.getItem('padcad.upd') === String(v)) return; // מונע לולאת רענון
      sessionStorage.setItem('padcad.upd', String(v));
      if (this.skm) this.exitSketch(true, true);
      this.saveCur();
      this.toast('Updating to v' + v + '…', 1500);
      if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.filter((k) => k.startsWith('padcad')).map((k) => caches.delete(k))); }
      if (navigator.serviceWorker) { const regs = await navigator.serviceWorker.getRegistrations(); for (const g of regs) await g.update().catch(() => {}); }
      setTimeout(() => location.reload(), 600);
    } catch (e) { /* בלי רשת — ממשיכים בגרסה הקיימת */ }
  }

  // ================= מעטפת הממשק =================
  buildShell() {
    const root = $('#app');
    root.innerHTML = '';
    // שורת תפריט עליונה
    const qa = (ic, title, fn, id) => h('button', { cls: 'qa', title, onclick: fn, id }, h('span', { html: ICONS[ic] }));
    this.titleEl = h('div', { cls: 'doc-title', dir: 'auto' });
    root.append(h('header', { id: 'menubar' },
      h('div', { cls: 'brand', html: `<svg viewBox="0 0 40 24"><path d="M2 20L12 4h8L10 20z" fill="#d52b1e"/><path d="M14 20L24 4h8L22 20z" fill="#e8e8e8"/></svg><b>Pad</b>CAD` }),
      h('button', { cls: 'menu-btn', onclick: (e) => this.fileMenu(e.currentTarget) }, t('file'), h('span', { cls: 'caret' })),
      h('div', { cls: 'qa-bar' },
        qa('new', t('new'), () => this.cmdNew()), qa('open', t('open'), () => this.openDialog()), qa('save', t('save'), () => this.cmdSave()),
        h('span', { cls: 'sep' }), qa('undo', t('undo') + ' (Ctrl+Z)', () => this.undo(), 'btnUndo'), qa('redo', t('redo'), () => this.redo(), 'btnRedo'),
        h('span', { cls: 'sep' }), qa('rebuild', t('rebuild') + ' (Ctrl+B)', () => { this.rebuildAll(); this.toast(t('rebuild')); }), qa('options', t('options'), (e) => this.optionsMenu(e.currentTarget))),
      this.titleEl,
      h('button', { cls: 'modesw', id: 'modeSw', onclick: () => this.setDirect(!this.direct) }, h('span', { cls: 'ms-a' }, 'SW'), h('span', { cls: 'ms-b' }, L2('ישיר', 'Direct'))),
      h('div', { cls: 'right' }, qa('help', t('help'), () => this.helpDialog())),
    ));
    // מנהל הפקודות
    root.append(h('section', { id: 'cmdmgr' }, h('div', { id: 'cmdbtns' }), h('div', { id: 'cmdtabs' })));
    // אזור עבודה
    const left = h('aside', { id: 'left' },
      h('div', { id: 'lefttabs' },
        h('button', { cls: 'ltab on', 'data-k': 'tree', title: 'FeatureManager', onclick: () => this.leftTab('tree'), html: ICONS.tree }),
        h('button', { cls: 'ltab', 'data-k': 'pm', title: 'PropertyManager', onclick: () => this.leftTab('pm'), html: ICONS.pmTab })),
      h('div', { id: 'tree', cls: 'lpane on' }),
      h('div', { id: 'pm', cls: 'lpane' }));
    const gfx = h('main', { id: 'gfx' },
      h('div', { id: 'overlay' }),
      h('div', { id: 'headsup' }),
      h('div', { id: 'corner' }),
      h('div', { id: 'flyout' }),
      h('div', { id: 'triad' }),
      h('div', { id: 'hint' }));
    const task = h('aside', { id: 'taskpane' },
      h('button', { title: t('appearances'), onclick: (e) => this.appearanceMenu(e.currentTarget), html: ICONS.appearance }),
      h('button', { title: t('docs'), onclick: () => this.openDialog(), html: ICONS.files }),
      h('button', { title: t('exportDesigner'), onclick: () => this.exportDialog(), html: ICONS.export }),
      h('button', { title: t('mass'), onclick: () => this.cmdMass(), html: ICONS.mass }),
      h('button', { title: t('help'), onclick: () => this.helpDialog(), html: ICONS.help }));
    root.append(h('div', { id: 'work' }, left, h('div', { id: 'splitter' }), gfx, task));
    root.append(h('footer', { id: 'statusbar' }, h('span', { id: 'sbL' }), h('span', { id: 'sbMsg', dir: 'auto' }), h('span', { cls: 'grow' }), h('span', { id: 'sbSel' }), h('span', { id: 'sbXY' }), h('span', { id: 'sbState' }), h('span', { id: 'sbEdit' }), h('span', { id: 'sbUnits' })));
    this.initSplitter();
    this.renderCmd();
    this.renderHeadsUp();
  }
  rebuildShellText() {
    const keepDoc = this.doc;
    this.buildShell();
    const old = this.view;
    $('#gfx').prepend(old.canvas);
    old.el = $('#gfx'); old.overlay = $('#overlay');
    for (const [, el] of old.labels) old.overlay.appendChild(el);
    new ResizeObserver(() => old.resize()).observe(old.el);
    this.doc = keepDoc;
    if (this.pm) this.renderPM();
    this.refresh();
  }
  initSplitter() {
    const sp = $('#splitter'), left = $('#left');
    let w0 = 0, x0 = 0;
    try { const w = +localStorage.getItem('padcad.leftw'); if (w) left.style.width = w + 'px'; } catch (e) { /* */ }
    sp.addEventListener('pointerdown', (e) => { sp.setPointerCapture(e.pointerId); x0 = e.clientX; w0 = left.getBoundingClientRect().width; sp.classList.add('drag'); });
    sp.addEventListener('pointermove', (e) => { if (!sp.classList.contains('drag')) return; const w = Math.max(0, Math.min(520, w0 + e.clientX - x0)); left.style.width = w + 'px'; left.classList.toggle('collapsed', w < 40); });
    sp.addEventListener('pointerup', () => { sp.classList.remove('drag'); try { localStorage.setItem('padcad.leftw', parseInt(left.style.width)); } catch (e) { /* */ } });
    sp.addEventListener('dblclick', () => { left.style.width = left.getBoundingClientRect().width < 40 ? '270px' : '0px'; });
  }
  leftTab(k) {
    for (const b of document.querySelectorAll('.ltab')) b.classList.toggle('on', b.dataset.k === k);
    $('#tree').classList.toggle('on', k === 'tree');
    $('#pm').classList.toggle('on', k === 'pm');
  }

  // ================= מנהל פקודות =================
  cmdDefs() {
    const sk = !!this.skm;
    return {
      features: [
        { k: 'extrude', fn: () => this.cmdExtrude('add') }, { k: 'revolve', fn: () => this.cmdRevolve('add') },
        { sep: 1 }, { k: 'cut', fn: () => this.cmdExtrude('cut') }, { k: 'revcut', fn: () => this.cmdRevolve('cut') },
        { sep: 1 }, { k: 'fillet', fn: () => this.cmdEdgeFeat('fillet') }, { k: 'chamfer', fn: () => this.cmdEdgeFeat('chamfer') },
        { sep: 1 }, { k: 'lpattern', fn: () => this.cmdPattern('lpattern') }, { k: 'cpattern', fn: () => this.cmdPattern('cpattern') }, { k: 'mirror', fn: () => this.cmdMirror() },
        { sep: 1 }, { k: 'pushpull', icon: 'extrude', fn: () => this.cmdPushPull() }, { k: 'shell', fn: () => this.cmdShell() }, { k: 'loft', fn: () => this.cmdLoft() }, { k: 'sweep', fn: () => this.cmdSweep() },
        { sep: 1 }, { k: 'move', fn: () => this.cmdMove() }, { k: 'combine', fn: () => this.cmdCombine() },
        { sep: 1 }, { k: 'plane', fn: () => this.cmdPlane() },
      ],
      sketch: [
        sk ? { k: 'exitSketch', fn: () => this.exitSketch(true), big: 1 } : { k: 'sketchCmd', icon: 'sketch', fn: () => this.cmdSketch(), big: 1 },
        { k: 'smartDim', fn: () => this.skTool('smartDim'), big: 1 },
        { k: 'normalTo', fn: () => this.normalToSel(), big: 1 },
        { sep: 1 },
        { k: 'line', fn: () => this.skTool('line') }, { k: 'centerline', fn: () => this.skTool('centerline') },
        { k: 'rect', fn: () => this.skTool('rect') }, { k: 'crect', fn: () => this.skTool('crect') },
        { k: 'circle', fn: () => this.skTool('circle') }, { k: 'carc', fn: () => this.skTool('carc') },
        { k: 'arc3', fn: () => this.skTool('arc3') }, { k: 'tarc', fn: () => this.skTool('tarc') },
        { k: 'slot', fn: () => this.skTool('slot') }, { k: 'polygon', fn: () => this.skTool('polygon') }, { k: 'point', fn: () => this.skTool('point') },
        { sep: 1 },
        { k: 'skfillet', fn: () => this.skTool('skfillet') }, { k: 'trim', fn: () => this.skTool('trim') },
        { k: 'lskpattern', fn: () => this.skTool('lskpattern') }, { k: 'cskpattern', fn: () => this.skTool('cskpattern') },
        { k: 'construction', fn: () => this.skm && this.skm.toggleConstruction() }, { k: 'addRel', fn: () => this.skm && this.skm.showProps(true) },
      ],
      evaluate: [{ k: 'measure', fn: () => this.cmdMeasure(), big: 1 }, { k: 'mass', fn: () => this.cmdMass(), big: 1 }, { k: 'section', fn: () => this.cmdSection(), big: 1 }],
    };
  }
  renderCmd() {
    const defs = this.cmdDefs();
    const box = $('#cmdbtns'); box.innerHTML = '';
    const tool = this.skm && this.skm.tool;
    for (const d of defs[this.tab]) {
      if (d.sep) { box.append(h('span', { cls: 'csep' })); continue; }
      const needSketch = this.tab === 'sketch' && !['sketchCmd', 'exitSketch', 'normalTo'].includes(d.k) && !this.skm;
      const b = h('button', { cls: 'cbtn' + (d.big ? ' big' : '') + (tool === d.k ? ' on' : '') + (needSketch ? ' dis' : ''), title: tt(d.k), onclick: () => { if (needSketch) { this.cmdSketch(); return; } this.closePopups(); d.fn(); } },
        h('span', { cls: 'ci cat-' + this.tab, html: ICONS[d.icon || d.k] }), h('span', { cls: 'cl' }, t(d.k)));
      box.append(b);
    }
    const tabs = $('#cmdtabs'); tabs.innerHTML = '';
    for (const [k, lbl] of [['features', 'tabFeatures'], ['sketch', 'tabSketch'], ['evaluate', 'tabEvaluate']]) {
      tabs.append(h('button', { cls: 'ctab' + (this.tab === k ? ' on' : ''), onclick: () => { this.tab = k; this.renderCmd(); } }, t(lbl)));
    }
  }

  // ================= סרגל תצוגה (Heads-up) =================
  renderHeadsUp() {
    const hu = $('#headsup'); hu.innerHTML = '';
    const b = (ic, title, fn, drop) => h('button', { cls: 'hu' + (drop ? ' drop' : ''), title, onclick: (e) => fn(e.currentTarget) }, h('span', { html: ICONS[ic] }), drop ? h('i', { cls: 'caret' }) : null);
    hu.append(
      b('zoomFit', t('zoomFit') + ' (F)', () => this.zoomFit()),
      b('normalTo', t('normalTo') + ' (Ctrl+8)', () => this.normalToSel()),
      b('prevView', t('prevView'), () => this.prevView()),
      b('section', t('section'), () => this.cmdSection()),
      h('span', { cls: 'husep' }),
      b('viewOrient', t('viewOrient') + ' (Space)', (el) => this.viewMenu(el), 1),
      b('d_' + (this.view?.display || 'shadedEdges'), t('displayStyle'), (el) => this.displayMenu(el), 1),
      b('hideShow', t('hideShow'), (el) => this.hideShowMenu(el), 1),
      b('appearance', t('appearance'), (el) => this.appearanceMenu(el), 1),
    );
  }
  popup(anchor, items, cls = '') {
    this.closePopups();
    const r = anchor.getBoundingClientRect();
    const m = h('div', { cls: 'popup ' + cls });
    for (const it of items) {
      if (it.sep) { m.append(h('div', { cls: 'psep' })); continue; }
      if (it.el) { m.append(it.el); continue; }
      m.append(h('button', { cls: 'pitem' + (it.on ? ' on' : '') + (it.dis ? ' dis' : ''), onclick: () => { if (it.dis) return; if (!it.keep) this.closePopups(); it.fn(); } },
        it.icon ? h('span', { cls: 'pi', html: ICONS[it.icon] || '' }) : h('span', { cls: 'pi' }), h('span', { cls: 'pt', dir: 'auto' }, it.label), it.check !== undefined ? h('span', { cls: 'pc' }, it.check ? '✓' : '') : null));
    }
    document.body.append(m);
    const mr = m.getBoundingClientRect();
    let x = r.left, y = r.bottom + 2;
    if (x + mr.width > innerWidth - 6) x = innerWidth - mr.width - 6;
    if (y + mr.height > innerHeight - 6) y = Math.max(6, r.top - mr.height - 2);
    m.style.left = Math.max(6, x) + 'px'; m.style.top = y + 'px';
    setTimeout(() => { this._closer = (e) => { if (!m.contains(e.target)) this.closePopups(); }; document.addEventListener('pointerdown', this._closer, true); }, 0);
    return m;
  }
  popupAt(x, y, items, cls) { const a = { getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y }) }; return this.popup(a, items, cls); }
  closePopups() {
    document.querySelectorAll('.popup').forEach((p) => p.remove());
    if (this._closer) { document.removeEventListener('pointerdown', this._closer, true); this._closer = null; }
  }
  viewMenu(el) {
    const vs = ['front', 'back', 'left', 'right', 'top', 'bottom', 'iso', 'dimetric', 'trimetric'];
    const items = vs.map((v, i) => ({ label: t('v_' + v) + (i < 7 ? `  Ctrl+${i + 1}` : ''), icon: 'v_' + v, fn: () => this.setView(v) }));
    items.push({ sep: 1 }, { label: t('normalTo') + '  Ctrl+8', icon: 'normalTo', fn: () => this.normalToSel() });
    this.popup(el, items);
  }
  displayMenu(el) {
    const ds = ['shadedEdges', 'shaded', 'hlr', 'hlv', 'wire'];
    this.popup(el, ds.map((d) => ({ label: t('d_' + d), icon: 'd_' + d, on: this.view.display === d, fn: () => { this.view.display = d; this.showBody(); this.renderHeadsUp(); } })));
  }
  hideShowMenu(el) {
    const ks = [['planes', 'showPlanes'], ['origins', 'showOrigins'], ['sketches', 'showSketches'], ['relations', 'showRelations'], ['dims', 'showDims']];
    this.popup(el, ks.map(([k, l]) => ({ label: t(l), check: this.show[k], keep: true, fn: () => { this.show[k] = !this.show[k]; this.hideShowMenu(el); this.refreshScene(); } })));
  }
  appearanceMenu(el) {
    const cols = ['#c8ccd4', '#9aa3ad', '#e6e6e6', '#d9b26a', '#c0703a', '#4f7fc0', '#3a9a6a', '#c04040', '#e8c040', '#303438', '#f0f0f0', '#a070c0'];
    const wrap = h('div', { cls: 'swatches' });
    for (const c of cols) wrap.append(h('button', { cls: 'sw' + (this.doc.color === c ? ' on' : ''), style: `background:${c}`, onclick: () => { this.doc.color = c; this.view.bodyColor = c; this.showBody(); this.saveCur(); this.closePopups(); } }));
    const inp = h('input', { type: 'color', value: this.doc.color, oninput: (e) => { this.doc.color = e.target.value; this.view.bodyColor = e.target.value; this.showBody(); this.saveCur(); } });
    this.popup(el, [{ el: h('div', { cls: 'ptitle' }, t('appearances')) }, { el: wrap }, { el: h('label', { cls: 'colorrow' }, t('color') + ': ', inp) }]);
  }
  optionsMenu(el) {
    this.popup(el, [
      { label: t('fingerDraws'), check: this.fingerDraws, keep: true, fn: () => { this.fingerDraws = !this.fingerDraws; this.view.fingerDraws = this.fingerDraws; try { localStorage.setItem('padcad.finger', this.fingerDraws ? '1' : '0'); } catch (e) { /* */ } this.optionsMenu(el); } },
      { label: t('language') + ': ' + (getLang() === 'he' ? 'עברית' : 'English'), icon: 'lang', fn: () => { setLang(getLang() === 'he' ? 'en' : 'he'); this.rebuildShellText(); } },
    ]);
  }
  fileMenu(el) {
    this.popup(el, [
      { label: t('new'), icon: 'new', fn: () => this.cmdNew() },
      { label: t('open'), icon: 'open', fn: () => this.openDialog() },
      { label: t('save') + '  Ctrl+S', icon: 'save', fn: () => this.cmdSave() },
      { label: t('saveAs'), fn: () => this.cmdSave(true) },
      { sep: 1 },
      { label: t('exportDesigner'), icon: 'export', fn: () => this.exportDialog() },
      { label: t('exportStl'), fn: () => this.exportSTL() },
      { label: t('exportFile'), fn: () => this.exportFile() },
      { label: t('importFile'), fn: () => this.importFile() },
      { label: t('screenshot'), fn: () => this.exportPNG() },
    ]);
  }

  // ================= תצוגה =================
  setView(v) { this.pushView(); this.view.setView(v); setTimeout(() => this.zoomFit(false), 0); }
  pushView() { this.viewHist = this.viewHist || []; this.viewHist.push({ q: this.view.camera.quaternion.clone(), t: this.view.target.toArray(), h: this.view.viewH }); if (this.viewHist.length > 20) this.viewHist.shift(); }
  prevView() { const v = (this.viewHist || []).pop(); if (v) this.view.animateTo(v.q, v.t, v.h); }
  sceneBox() {
    const box = new THREE.Box3();
    if (this.view.bodyMesh) box.expandByObject(this.view.bodyMesh);
    for (const g of ['sketches', 'active', 'preview']) for (const c of this.view.groups[g].children) box.expandByObject(c);
    if (this.view.groups.planes.children.length && box.isEmpty()) box.expandByObject(this.view.groups.planes);
    return box;
  }
  zoomFit(anim = true) { this.view.fit(this.sceneBox(), anim); }
  normalToSel() {
    // מבט ניצב + מירכוז וזום על האובייקט: הסקיצה הפעילה / הפאה או המישור הנבחרים / הסקיצה האחרונה
    this.pushView();
    const sketchPts = (sk, fr) => { const out = []; for (const e of sk.entities) for (const [x, y] of sk.polyline(e, 24)) out.push(toWorld(fr, x, y)); return out; };
    const bodyPts = () => { if (!this.view.bodyMesh) return []; const b = new THREE.Box3().setFromObject(this.view.bodyMesh); const o = []; for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) o.push([x, y, z]); return o; };
    if (this.skm) {
      let pts = []; for (const e of this.skm.sk.entities) if (!e.ref) for (const [x, y] of this.skm.sk.polyline(e, 24)) pts.push(toWorld(this.skm.frame, x, y));
      // רק ישויות אמיתיות (לא קווי ייחוס); אם אין — הגוף, ואם גם הוא ריק — סביב הראשית
      if (!pts.length) pts = bodyPts();
      if (!pts.length) { const f = this.skm.frame; pts = [toWorld(f, -60, -60), toWorld(f, 60, 60)]; }
      this.view.normalToFit(this.skm.frame, pts); return;
    }
    const face = this.sel.find((s) => s.kind === 'face' && s.frame);
    if (face && this.view.faces && this.view.bodyGeo) {
      const { pos, tris } = this.view.bodyGeo; const pts = [];
      for (const t2 of this.view.faces.faces[face.face].tris) for (let k = 0; k < 3; k++) { const vi = tris[t2 * 3 + k]; pts.push([pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]]); }
      this.view.normalToFit(face.frame, pts); return;
    }
    const skSel = this.sel.find((s) => s.kind === 'feat' && featureById(this.doc, s.id)?.type === 'sketch');
    const pickSketch = (id) => { const fr = this.res.frames.get(id), sk = this.res.sketches.get(id); if (fr && sk) { const pts = sketchPts(sk, fr); this.view.normalToFit(fr, pts.length ? pts : bodyPts()); return true; } return false; };
    if (skSel && pickSketch(skSel.id)) return;
    const fr = this.selFrame();
    if (fr) { this.view.normalToFit(fr, bodyPts()); return; }
    const last = [...this.doc.features.slice(0, this.doc.rollback ?? this.doc.features.length)].reverse().find((f) => f.type === 'sketch' && this.res.frames.get(f.id));
    if (last && pickSketch(last.id)) return;
    this.view.setView('front'); setTimeout(() => this.zoomFit(), 0);
  }
  selFrame() {
    for (const s of this.sel) {
      if (s.kind === 'std') return STD[s.which];
      if (s.kind === 'feat') { const f = featureById(this.doc, s.id); if (f && (f.type === 'plane' || f.type === 'sketch')) return this.res.frames.get(f.id); }
      if (s.kind === 'face' && s.frame) return s.frame;
    }
    return null;
  }
  updateTriad() {
    const el = $('#triad'); if (!el) return;
    const q = this.view.camera.quaternion.clone().invert();
    const ax = [['X', [1, 0, 0], '#d62020'], ['Y', [0, 1, 0], '#20a020'], ['Z', [0, 0, 1], '#2040e0']];
    const L = 30, c = 40;
    const items = ax.map(([n, d, col]) => { const v = new THREE.Vector3(...d).applyQuaternion(q); return { n, col, x: c + v.x * L, y: c - v.y * L, z: v.z }; }).sort((a, b) => a.z - b.z);
    const key = items.map((i) => i.x.toFixed(1) + i.y.toFixed(1)).join();
    if (key === this._triadKey) return; this._triadKey = key;
    el.innerHTML = `<svg viewBox="0 0 80 80" width="80" height="80">${items.map((i) => `<g class="tax" data-a="${i.n}"><line x1="${c}" y1="${c}" x2="${i.x}" y2="${i.y}" stroke="${i.col}" stroke-width="2.6" stroke-linecap="round"/><text x="${c + (i.x - c) * 1.32}" y="${c + (i.y - c) * 1.32 + 4}" fill="${i.col}" font-size="12" font-weight="bold" text-anchor="middle" font-family="Arial">${i.n}</text></g>`).join('')}</svg>`;
    el.querySelectorAll('.tax').forEach((g) => g.addEventListener('click', () => this.setView({ X: 'right', Y: 'top', Z: 'front' }[g.dataset.a])));
  }

  // ================= מסמך =================
  loadInitial() {
    let doc = null;
    try {
      const cur = localStorage.getItem('padcad.cur');
      if (cur) doc = JSON.parse(localStorage.getItem('padcad.doc.' + cur));
      if (doc) doc._id = cur;
    } catch (e) { doc = null; }
    this.setDoc(doc || this.blankDoc(), true);
  }
  blankDoc() {
    const d = newDoc(t('part') + '1');
    d._id = 'd' + Date.now().toString(36);
    return d;
  }
  // שמות ברירת מחדל בעברית ממסמכים ישנים ← אנגלית
  localizeNames(doc) {
    const map = { 'סקיצה': 'n_sketch', 'בליטה-שיחול': 'n_extrude', 'חיתוך-שיחול': 'n_cut', 'סיבוב': 'n_revolve', 'חיתוך-סיבוב': 'n_revcut', 'רדיוס': 'n_fillet', 'שיפוע': 'n_chamfer', 'מערך-קווי': 'n_lpattern', 'מערך-מעגלי': 'n_cpattern', 'מראה': 'n_mirror', 'מישור': 'n_plane', 'חלק': 'part' };
    const fix = (name) => { const m = /^(.*?)(\d+)$/.exec(name || ''); return m && map[m[1]] ? t(map[m[1]]) + m[2] : name; };
    doc.name = fix(doc.name);
    for (const f of doc.features) f.name = fix(f.name);
  }
  setDoc(doc, fit) {
    if (this.skm) this.exitSketch(false, true);
    this.localizeNames(doc);
    this.closePM();
    this.doc = doc;
    this.view.bodyColor = doc.color || '#c8ccd4';
    this.undoStack = []; this.redoStack = [];
    this.sel = [];
    this.section = null;
    this.rebuildAll();
    if (fit) { this.view.setView('iso', false); this.zoomFit(false); }
    this.saveCur();
  }
  snapshot() { return JSON.stringify(this.doc); }
  pushUndo() {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
    this.updateUndoBtns();
  }
  undo() {
    if (this.skm) { this.skm.undo(); return; }
    if (this.pm) this.closePM();
    const s = this.undoStack.pop(); if (!s) return;
    this.redoStack.push(this.snapshot());
    const id = this.doc._id; this.doc = JSON.parse(s); this.doc._id = id;
    this.sel = []; this.rebuildAll(); this.saveCur(); this.updateUndoBtns();
  }
  redo() {
    if (this.skm) { this.skm.redo(); return; }
    const s = this.redoStack.pop(); if (!s) return;
    this.undoStack.push(this.snapshot());
    const id = this.doc._id; this.doc = JSON.parse(s); this.doc._id = id;
    this.sel = []; this.rebuildAll(); this.saveCur(); this.updateUndoBtns();
  }
  updateUndoBtns() {
    const u = $('#btnUndo'), r = $('#btnRedo');
    const su = this.skm ? this.skm.undoStack.length : this.undoStack.length;
    const sr = this.skm ? this.skm.redoStack.length : this.redoStack.length;
    if (u) u.classList.toggle('dis', !su); if (r) r.classList.toggle('dis', !sr);
  }
  saveCur() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => {
      try {
        const { _id, ...d } = this.doc;
        localStorage.setItem('padcad.doc.' + _id, JSON.stringify(d));
        localStorage.setItem('padcad.cur', _id);
        const list = this.docList();
        let e = list.find((x) => x.id === _id);
        if (!e) { e = { id: _id }; list.unshift(e); }
        e.name = this.doc.name; e.t = Date.now();
        if (!e.thumb || this._wantThumb) { e.thumb = this.view.snapshot(); this._wantThumb = false; }
        localStorage.setItem('padcad.docs', JSON.stringify(list));
      } catch (err) { console.warn(err); if (!this._quotaWarned) { this._quotaWarned = true; this.toast(getLang() === 'he' ? 'הקובץ גדול מדי לשמירה אוטומטית באייפד — שמור אותו דרך File ← Export part file' : 'File too large for auto-save — use File → Export part file', 6000); } }
    }, 400);
    this.updateTitle();
  }
  docList() { try { return JSON.parse(localStorage.getItem('padcad.docs') || '[]'); } catch (e) { return []; } }
  updateTitle() { if (this.titleEl && this.doc) this.titleEl.textContent = this.doc.name + (this.skm ? '  —  ' + t('editing') + ' ' + this.skm.feat.name : ''); }

  cmdNew() {
    if (this.doc && this.doc.features.length && !confirm(t('newDocQ'))) return;
    this.setDoc(this.blankDoc(), true);
  }
  cmdSave(as) {
    if (as || !this.doc._named) {
      const n = prompt(t('fileName'), this.doc.name);
      if (!n) return;
      if (as) { this.doc = JSON.parse(JSON.stringify(this.doc)); this.doc._id = 'd' + Date.now().toString(36); }
      this.doc.name = n;
    }
    this.doc._named = true;
    this._wantThumb = true;
    this.saveCur();
    this.toast(t('savedMsg') + ' ✓');
  }
  openDialog() {
    const list = this.docList();
    const grid = h('div', { cls: 'docgrid' });
    if (!list.length) grid.append(h('p', {}, t('empty')));
    for (const d of list) {
      grid.append(h('div', { cls: 'doccard' + (d.id === this.doc._id ? ' cur' : '') },
        h('button', { cls: 'thumb', onclick: () => { this.closeDialog(); this.openDoc(d.id); } }, d.thumb ? h('img', { src: d.thumb, alt: '' }) : h('span', { html: ICONS.part })),
        h('div', { cls: 'dn', dir: 'auto' }, d.name),
        h('div', { cls: 'dt' }, new Date(d.t).toLocaleString()),
        h('button', { cls: 'del', title: t('delete'), onclick: () => { if (!confirm(t('confirmDelete') + ' ' + d.name + '?')) return; try { localStorage.removeItem('padcad.doc.' + d.id); localStorage.setItem('padcad.docs', JSON.stringify(this.docList().filter((x) => x.id !== d.id))); } catch (e) { /* */ } this.closeDialog(); this.openDialog(); } }, '🗑')));
    }
    this.dialog(t('docs'), grid, [{ label: t('new'), fn: () => { this.closeDialog(); this.cmdNew(); } }, { label: t('importFile'), fn: () => { this.closeDialog(); this.importFile(); } }]);
  }
  openDoc(id) {
    try { const d = JSON.parse(localStorage.getItem('padcad.doc.' + id)); d._id = id; this.setDoc(d, true); } catch (e) { this.toast('Error'); }
  }
  dialog(title, body, buttons = []) {
    this.closeDialog();
    const d = h('div', { cls: 'dlg-back', onclick: (e) => { if (e.target === d) this.closeDialog(); } },
      h('div', { cls: 'dlg' }, h('div', { cls: 'dlg-h' }, h('span', { dir: 'auto' }, title), h('button', { cls: 'x', onclick: () => this.closeDialog() }, '✕')), h('div', { cls: 'dlg-b' }, body),
        h('div', { cls: 'dlg-f' }, ...buttons.map((b) => h('button', { cls: 'btn', onclick: b.fn }, b.label)), h('button', { cls: 'btn', onclick: () => this.closeDialog() }, t('close')))));
    document.body.append(d);
  }
  closeDialog() { document.querySelectorAll('.dlg-back').forEach((d) => d.remove()); }
  async saveBlob(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  async saveFiles(files) {
    if (files.length === 1) return this.saveBlob(files[0].blob, files[0].name);
    const fs = files.map((f) => new File([f.blob], f.name, { type: f.blob.type || 'application/octet-stream' }));
    if (navigator.canShare && navigator.canShare({ files: fs })) {
      try { await navigator.share({ files: fs, title: this.doc.name }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    for (const f of files) { await this.saveBlob(f.blob, f.name); await new Promise((r) => setTimeout(r, 300)); }
  }
  exportSketches() {
    const upto = this.doc.rollback ?? this.doc.features.length;
    return this.doc.features.slice(0, upto).filter((f) => f.type === 'sketch' && !f.suppressed && f.data.entities.length);
  }
  refName(ref) {
    if (!ref) return '';
    if (ref.kind === 'std') return t(ref.which);
    if (ref.kind === 'feat') return featureById(this.doc, ref.id)?.name || '';
    return getLang() === 'he' ? 'פאה' : 'Face';
  }
  exportDialog() {
    if (this.skm) this.exitSketch(true);
    if (this.pm) this.closePM();
    const sks = this.exportSketches();
    const opt = { pdf: true, dxf: sks.length > 0, sw: true, stl: false, sk: new Set(sks.map((f) => f.id)) };
    const chk = (label, val, fn, sub) => h('label', { cls: 'pchk' + (sub ? ' sub' : ''), dir: 'auto' }, h('input', { type: 'checkbox', checked: val, onchange: (e) => fn(e.target.checked) }), h('span', {}, label));
    const notes = h('textarea', { cls: 'notes', rows: 4, dir: 'auto', placeholder: t('notesPh') });
    notes.value = this.doc.notes || '';
    const body = h('div', { cls: 'expdlg', dir: getLang() === 'he' ? 'rtl' : 'ltr' },
      h('p', { cls: 'exp-intro' }, t('exportIntro')),
      chk(t('expPdf'), opt.pdf, (v) => (opt.pdf = v)),
      chk(t('expDxf'), opt.dxf, (v) => (opt.dxf = v)),
      ...sks.map((f) => chk(f.name + ' — ' + this.refName(f.ref), true, (v) => (v ? opt.sk.add(f.id) : opt.sk.delete(f.id)), true)),
      sks.length ? null : h('p', { cls: 'exp-note' }, t('noSketches')),
      chk(t('expSw'), opt.sw, (v) => (opt.sw = v)),
      chk(t('expStl'), opt.stl, (v) => (opt.stl = v)),
      h('label', { cls: 'exp-lbl' }, t('notes')), notes,
      h('p', { cls: 'exp-note' }, t('exportNote')),
      h('p', { cls: 'exp-note' }, t('swNote')));
    this.dialog(t('exportDesigner'), body, [{ label: '⇪ ' + t('exportGo'), fn: async () => {
      this.doc.notes = notes.value; this.saveCur();
      this.closeDialog();
      this.toast(t('exporting'), 1500);
      await new Promise((r) => setTimeout(r, 50));
      try {
        const files = [];
        const base = this.doc.name.replace(/[\\/:*?"<>|]/g, '_');
        if (opt.pdf) files.push({ name: base + '.pdf', blob: await this.buildPDF(notes.value) });
        if (opt.dxf) for (const f of sks) if (opt.sk.has(f.id)) {
          const sk = new Sketch(JSON.parse(JSON.stringify(f.data)));
          files.push({ name: `${base} - ${f.name}.dxf`, blob: new Blob([sketchToDXF(sk)], { type: 'application/dxf' }) });
        }
        if (opt.sw && this.doc.features.length) {
          const mac = toSWMacro(this.doc, this.res);
          files.push({ name: base + ' - SolidWorks macro.swb', blob: new Blob([mac.text], { type: 'text/plain' }) });
          if (mac.warnings.length) this.toast(mac.warnings.join('\n'), 5000);
        }
        if (opt.stl && this.res && !this.res.body.isEmpty()) files.push({ name: base + '.stl', blob: toSTL(this.res.body) });
        if (!files.length) return;
        await this.saveFiles(files);
      } catch (err) { console.error(err); this.toast('Error: ' + err.message, 4000); }
    } }]);
  }
  // חורים/מעגלים מתוך סקיצות של פיצ'רי שיחול (להערות קוטר ומיקום בשרטוט)
  collectHoles() {
    const out = [];
    const upto = this.doc.rollback ?? this.doc.features.length;
    for (const f of this.doc.features.slice(0, upto)) {
      if (f.suppressed || f.type !== 'extrude') continue;
      const sf = featureById(this.doc, f.sketch); const fr = this.res.frames.get(f.sketch); if (!sf || !fr) continue;
      const sk = new Sketch(JSON.parse(JSON.stringify(sf.data)));
      for (const e of sk.entities) {
        if (e.t !== 'circle' || e.cons) continue;
        const c = sk.pt(e.c); const w = toWorld(fr, c.x, c.y);
        if (!out.some((h0) => v3.len(v3.sub(h0.c, w)) < 1e-6 && Math.abs(h0.d - 2 * e.r) < 1e-6)) out.push({ c: w, n: fr.n, d: 2 * e.r, cut: f.op === 'cut' });
      }
    }
    return out;
  }
  featureRows() {
    const he = getLang() === 'he';
    const rows = []; let i = 0;
    const upto = this.doc.rollback ?? this.doc.features.length;
    const endTxt = (e, d) => (e === 'through' ? t('through') : e === 'throughBoth' ? t('throughBoth') : e === 'mid' ? `${t('mid')} ${fmt(d)} mm` : `${t('blind')} ${fmt(d)} mm`);
    for (const f of this.doc.features.slice(0, upto)) {
      if (f.suppressed) continue;
      let type = '', det = '';
      const skName = (id) => featureById(this.doc, id)?.name || '-';
      switch (f.type) {
        case 'sketch': {
          type = t('sketchCmd');
          const sk = new Sketch(JSON.parse(JSON.stringify(f.data)));
          const dims = sk.cons.filter((c) => isDim(c) && !c.driven).map((c) => dimText(c));
          const counts = {}; sk.entities.filter((e) => !e.ref).forEach((e) => (counts[e.t] = (counts[e.t] || 0) + 1));
          det = `${t('sketchPlane')}: ${this.refName(f.ref)} · ${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')} · ${f.status ? t(f.status) : ''}` + (dims.length ? ` · ${he ? 'מידות' : 'Dims'}: ${dims.join(', ')}` : '');
          break;
        }
        case 'extrude': type = t(f.op === 'cut' ? 'cut' : 'extrude'); det = `${t('profile')}: ${skName(f.sketch)} · ${t('dir1')}: ${endTxt(f.end, f.depth)}${f.rev ? ' (' + t('reverse') + ')' : ''}${f.dir2 && f.end !== 'mid' && f.end !== 'throughBoth' ? ` · ${t('dir2')}: ${endTxt(f.end2, f.depth2)}` : ''}`; break;
        case 'revolve': type = t(f.op === 'cut' ? 'revcut' : 'revolve'); det = `${t('profile')}: ${skName(f.sketch)} · ${t('angle')}: ${fmt(f.angle)}°${f.mid ? ' (' + t('mid') + ')' : ''}`; break;
        case 'fillet': type = t('fillet'); det = `R ${fmt(f.r)} mm · ${(f.edges || []).length} ${t('edges')}`; break;
        case 'chamfer': type = t('chamfer'); det = `${fmt(f.d)} mm × 45° · ${(f.edges || []).length} ${t('edges')}`; break;
        case 'lpattern': type = t('lpattern'); det = `${(f.feats || []).map(skName).join(', ')} · ${t('dir1')}: ${f.count} × ${fmt(f.spacing)} mm${f.dir2on ? ` · ${t('dir2')}: ${f.count2} × ${fmt(f.spacing2)} mm` : ''}`; break;
        case 'cpattern': type = t('cpattern'); det = `${(f.feats || []).map(skName).join(', ')} · ${f.count} × ${fmt(f.angle)}°${f.equal !== false ? ' (' + t('equalSpacing') + ')' : ''}`; break;
        case 'mirror': type = t('mirror'); det = `${(f.feats || []).map(skName).join(', ')} · ${t('mirrorPlane')}: ${this.refName(f.plane)}`; break;
        case 'pushpull': type = 'Push/Pull'; det = `${fmt(f.dist)} mm`; break;
        case 'move': type = t('move'); det = `Δ ${f.t.map((x) => fmt(x)).join(', ')} mm${f.rot && f.rot.angle ? ` · ${fmt(f.rot.angle)}°` : ''}${f.copy ? ' · copy' : ''}`; break;
        case 'combine': type = t('combine'); det = f.mode; break;
        case 'shell': type = t('shell'); det = `${fmt(f.t)} mm`; break;
        case 'loft': type = t('loft'); det = `${featureById(this.doc, f.a)?.name || '-'} → ${featureById(this.doc, f.b)?.name || '-'}`; break;
        case 'sweep': type = t('sweep'); det = `${featureById(this.doc, f.profile)?.name || '-'} / ${featureById(this.doc, f.path)?.name || '-'}`; break;
        case 'import': type = he ? 'גוף מיובא' : 'Imported body'; det = `${(f.nTri || 0).toLocaleString()} ${he ? 'משולשים' : 'triangles'}`; break;
        case 'plane': type = t('plane'); det = `${t('refs')}: ${this.refName(f.ref)} · ${t('offset')}: ${fmt(f.offset)} mm`; break;
      }
      rows.push([String(++i), f.name, type, det]);
    }
    return rows;
  }
  async buildPDF(notes) {
    const he = getLang() === 'he';
    const pages = [];
    const S = PAGE.S;
    const date = new Date().toLocaleDateString(he ? 'he-IL' : 'en-GB');
    const body = this.res && !this.res.body.isEmpty() ? this.res.body : null;
    const mat = MATERIALS.find((m) => m.key === (this.doc.material || 'none')) || MATERIALS[0];
    const V = (d, u) => this.view.quatFor(d, u);
    const disp = this.view.display;
    // צילום מבט ברזולוציה כפולה + הקרנת נקודות נוספות
    const capView = (vw, iw, ih, box, margin, extra = []) => {
      this.view.display = vw.iso ? 'shadedEdges' : 'hlr';
      this.showBody();
      const cap = this.view.capture(vw.q, Math.round(iw * S), Math.round(ih * S), box, margin, 1.6 * S, extra);
      return { canvas: cap.canvas, corners: cap.corners.map((p) => [p[0] / S, p[1] / S]), pts: cap.pts.map((p) => [p[0] / S, p[1] / S]) };
    };
    const VIEWS = {
      front: { k: 'v_front', q: V([0, 0, 1], [0, 1, 0]), dir: [0, 0, 1], dims: [['x', 'h'], ['y', 'v']] },
      right: { k: 'v_right', q: V([1, 0, 0], [0, 1, 0]), dir: [1, 0, 0], dims: [['z', 'h'], ['y', 'v']] },
      top: { k: 'v_top', q: V([0, 1, 0], [0, 0, -1]), dir: [0, 1, 0], dims: [['x', 'h'], ['z', 'v']] },
      iso: { k: 'v_iso', q: V([1, 1, 1], [0, 1, 0]), iso: true },
    };
    const caption = (ctx, text, x, y) => { ctx.font = 'bold 24px Arial, sans-serif'; ctx.fillStyle = '#222'; ctx.textAlign = 'center'; ctx.direction = he ? 'rtl' : 'ltr'; ctx.fillText(text, x, y); };
    const overall = (ctx, vw, cap, ox, oy, size, gap = 46) => {
      const xs = cap.corners.map((p) => p[0]), ys = cap.corners.map((p) => p[1]);
      const b = { x0: Math.min(...xs) + ox, x1: Math.max(...xs) + ox, y0: Math.min(...ys) + oy, y1: Math.max(...ys) + oy };
      for (const [ax, dir] of vw.dims) {
        const val = fmt(size[ax], 2);
        if (dir === 'h') overallDim(ctx, [b.x0, b.y1], [b.x1, b.y1], [0, gap], val);
        else overallDim(ctx, [b.x1, b.y0], [b.x1, b.y1], [gap, 0], val);
      }
      return b;
    };
    if (body && this.view.bodyMesh) {
      const box = new THREE.Box3().setFromObject(this.view.bodyMesh);
      const size = box.getSize(new THREE.Vector3());
      const mp = massProps(body, mat.density);
      const holes = this.collectHoles();
      const tbRows = [
        [t('material'), mat.key === 'none' ? t('notSpecified') : t('m_' + mat.key)],
        [t('massLbl'), mp.mass >= 1 ? fmt(mp.mass, 3) + ' kg' : fmt(mp.mass * 1000, 1) + ' g'],
        [t('bbox'), `${fmt(size.x, 1)} × ${fmt(size.y, 1)} × ${fmt(size.z, 1)}`],
        [t('unitsLbl'), 'mm'], [t('dateLbl'), date],
      ];
      // ----- דף 1: סקירה — 3 מבטים + איזומטרי -----
      {
        const { c, ctx } = newPage();
        const tb = titleBlock(ctx, this.doc.name, tbRows, he);
        const area = { x: PAGE.m + 14, y: PAGE.m + 14, w: PAGE.w - 2 * PAGE.m - 28, h: tb.y - PAGE.m - 28 };
        const cw = area.w / 2, ch = area.h / 2;
        const cells = [['front', 0, 0], ['right', 1, 0], ['top', 0, 1], ['iso', 1, 1]];
        for (const [key, cx, cy] of cells) {
          const vw = VIEWS[key]; const iw = Math.round(cw - 30), ih = Math.round(ch - 50);
          const cap = capView(vw, iw, ih, box, vw.iso ? 1.25 : 1.7);
          const ox = area.x + cx * cw + 15, oy = area.y + cy * ch + 8;
          ctx.drawImage(cap.canvas, ox, oy, iw, ih);
          caption(ctx, t('view') + ' ' + t(vw.k), ox + iw / 2, oy + ih + 30);
          if (vw.dims) overall(ctx, vw, cap, ox, oy, size);
        }
        if (notes && notes.trim()) {
          const nx = PAGE.m + 14, nw = tb.x - nx - 20, ny = tb.y;
          ctx.save(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.strokeRect(nx, ny, nw, tb.h);
          ctx.font = 'bold 22px Arial, sans-serif'; ctx.fillStyle = '#000'; ctx.direction = he ? 'rtl' : 'ltr'; ctx.textAlign = he ? 'right' : 'left';
          const tx = he ? nx + nw - 12 : nx + 12;
          ctx.fillText(t('notes') + ':', tx, ny + 30);
          ctx.font = '21px Arial, sans-serif';
          let yy = ny + 62;
          for (const para of notes.split('\n')) {
            let line = '';
            for (const w of para.split(' ')) { const test = line ? line + ' ' + w : w; if (ctx.measureText(test).width > nw - 24 && line) { ctx.fillText(line, tx, yy); yy += 28; line = w; } else line = test; }
            ctx.fillText(line, tx, yy); yy += 28;
            if (yy > ny + tb.h - 8) break;
          }
          ctx.restore();
        }
        pages.push(c);
      }
      // ----- דף לכל מבט: גדול, עם מידות כוללות, קטרי חורים ומיקומם -----
      for (const key of ['front', 'top', 'right']) {
        const vw = VIEWS[key];
        const { c, ctx } = newPage();
        const tb = titleBlock(ctx, `${this.doc.name} — ${t(vw.k)}`, tbRows, he);
        const iw = PAGE.w - 2 * PAGE.m - 260, ih = tb.y - PAGE.m - 120;
        const vis = holes.filter((h0) => Math.abs(v3.dot(h0.n, vw.dir)) > 0.999).slice(0, 10);
        // נקודה על ההיקף לחישוב רדיוס במסך
        const radPts = vis.map((h0) => { const u = Math.abs(h0.n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; const w = v3.norm(v3.cross(h0.n, u)); return v3.add(h0.c, v3.mul(w, h0.d / 2)); });
        // מפלסים של פאות מישוריות (מדרגות, כיסים) לאורך שני צירי המבט
        const AX = { x: 0, y: 1, z: 2 }; const mn = box.min.toArray(), mx = box.max.toArray();
        const levelPts = []; const levelInfo = [];
        for (const [axn, dir] of vw.dims) {
          const k = AX[axn]; const seen = [];
          for (const fc of (this.view.faces ? this.view.faces.faces : [])) {
            if (!fc.planar || Math.abs(fc.normal[k]) < 0.999) continue;
            const L = fc.point[k];
            if (Math.abs(L - mn[k]) < 0.05 || Math.abs(L - mx[k]) < 0.05 || seen.some((x) => Math.abs(x - L) < 0.05)) continue;
            seen.push(L);
          }
          for (const L of seen.slice(0, 14)) { const q = [...mn]; q[k] = L; levelPts.push(q); levelInfo.push(dir); }
        }
        const cap = capView(vw, iw, ih, box, 1.45, [...vis.map((h0) => h0.c), ...radPts, ...levelPts]);
        const ox = PAGE.m + 60, oy = PAGE.m + 40;
        ctx.drawImage(cap.canvas, ox, oy, iw, ih);
        caption(ctx, t('view') + ' ' + t(vw.k), ox + iw / 2, PAGE.m + 34);
        const b = overall(ctx, vw, cap, ox, oy, size, 50);
        const hSize = size[vw.dims[0][0]], vSize = size[vw.dims[1][0]];
        {
          const base = 2 * vis.length; const hm = [{ p: b.x0, text: '0' }], vm = [{ p: b.y1, text: '0' }];
          levelInfo.forEach((dir, j) => {
            const q = cap.pts[base + j]; const px = q[0] + ox, py = q[1] + oy;
            if (dir === 'h') hm.push({ p: px, text: fmt((px - b.x0) * hSize / Math.max(1e-6, b.x1 - b.x0), 2) });
            else vm.push({ p: py, text: fmt((b.y1 - py) * vSize / Math.max(1e-6, b.y1 - b.y0), 2) });
          });
          if (hm.length > 1) { hm.push({ p: b.x1, text: fmt(hSize, 2) }); ordinateDims(ctx, b.y0, hm, 'h'); }
          if (vm.length > 1) { vm.push({ p: b.y0, text: fmt(vSize, 2) }); ordinateDims(ctx, b.x1, vm, 'v', 130); }
        }
        vis.forEach((h0, i) => {
          const p = [cap.pts[i][0] + ox, cap.pts[i][1] + oy];
          const pr = [cap.pts[vis.length + i][0] + ox, cap.pts[vis.length + i][1] + oy];
          const rPx = Math.hypot(pr[0] - p[0], pr[1] - p[1]);
          holeCallout(ctx, p, rPx, 'Ø' + fmt(h0.d, 2));
          const dx = (p[0] - b.x0) * hSize / Math.max(1e-6, b.x1 - b.x0), dy = (b.y1 - p[1]) * vSize / Math.max(1e-6, b.y1 - b.y0);
          if (dx > 0.01) overallDim(ctx, [b.x0, b.y1], [p[0], b.y1], [0, 50 + 38 * (i + 1)], fmt(dx, 2));
          if (dy > 0.01) overallDim(ctx, [b.x0, b.y1], [b.x0, p[1]], [-(50 + 38 * (i + 1)), 0], fmt(dy, 2));
        });
        pages.push(c);
      }
      this.view.display = disp; this.showBody(); this.refreshScene();
    }
    // ----- דף לכל סקיצה -----
    for (const f of this.exportSketches()) {
      const sk = new Sketch(JSON.parse(JSON.stringify(f.data)));
      const { c, ctx } = newPage();
      const tb = titleBlock(ctx, f.name, [[t('sketchPlane'), this.refName(f.ref)], [t('state'), f.status ? t(f.status) : '-'], [t('part'), this.doc.name], [t('unitsLbl'), 'mm'], [t('dateLbl'), date]], he);
      const area = { x: PAGE.m + 30, y: PAGE.m + 30, w: PAGE.w - 2 * PAGE.m - 60, h: tb.y - PAGE.m - 50 };
      drawSketch(ctx, sk, area, { k: 1 });
      pages.push(c);
    }
    // ----- טבלת פיצ'רים -----
    const rows = this.featureRows();
    if (rows.length) {
      const { c, ctx } = newPage();
      ctx.font = 'bold 30px Arial, sans-serif'; ctx.fillStyle = '#111'; ctx.textAlign = 'left'; ctx.direction = he ? 'rtl' : 'ltr';
      ctx.fillText(`${this.doc.name} — ${he ? 'עץ הפיצ\'רים' : 'Feature tree'}`, PAGE.m + 30, PAGE.m + 50);
      table(ctx, PAGE.m + 30, PAGE.m + 80, PAGE.w - 2 * PAGE.m - 60, [{ t: '#', w: 0.04 }, { t: he ? 'שם' : 'Name', w: 0.16 }, { t: he ? 'סוג' : 'Type', w: 0.16 }, { t: he ? 'פרטים' : 'Details', w: 0.64 }], rows, he);
      pages.push(c);
    }
    if (!pages.length) { const { c, ctx } = newPage(); titleBlock(ctx, this.doc.name, [[t('dateLbl'), date]], he); pages.push(c); }
    return canvasesToPDF(pages);
  }
  exportSTL() {
    if (!this.res || this.res.body.isEmpty()) { this.toast(t('noBody')); return; }
    this.saveBlob(toSTL(this.res.body), this.doc.name + '.stl');
  }
  exportFile() {
    const { _id, ...d } = this.doc;
    this.saveBlob(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' }), this.doc.name + '.padcad.json');
  }
  importFile() {
    // בלי accept — כדי שבאייפד יהיה אפשר לבחור גם STEP/STL/DXF
    const inp = h('input', { type: 'file' });
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      const base = f.name.replace(/\.[^.]+$/, '');
      const he = getLang() === 'he';
      try {
        if (ext === 'json' || ext === 'padcad') {
          const d = JSON.parse(await f.text()); if (!d.features) throw new Error('bad'); d._id = 'd' + Date.now().toString(36); this.setDoc(d, true); return;
        }
        if (ext === 'dxf') { this.importDXF(await f.text(), base); return; }
        if (['stl', 'step', 'stp', 'iges', 'igs'].includes(ext)) {
          this.toast(he ? 'טוען ' + f.name + '…' : 'Loading ' + f.name + '…', 2500);
          await new Promise((r) => setTimeout(r, 30));
          const buf = await f.arrayBuffer();
          const meshes = ext === 'stl' ? parseSTL(buf) : await readCAD(buf, ext);
          this.importBody(meshes, base);
          return;
        }
        this.toast(he ? 'סוג קובץ לא נתמך: ' + ext : 'Unsupported file type: ' + ext, 3500);
      } catch (e) { console.error(e); this.toast((he ? 'שגיאה בפתיחת הקובץ: ' : 'Could not open file: ') + e.message, 5000); }
    };
    inp.click();
  }
  importBody(meshes, base) {
    const he = getLang() === 'he';
    if (this.skm) this.exitSketch(true);
    const parts = meshes.map((m) => weldMesh(m.pos, m.idx));
    const nTri = parts.reduce((a, p) => a + p.nTri, 0);
    this.pushUndo();
    if (!this.doc.features.length && /^(Part|חלק)\d+$/.test(this.doc.name)) this.doc.name = base;
    const f = { id: this.newId(), type: 'import', name: base || this.newName('import'), parts: parts.map(({ v, t: tt }) => ({ v, t: tt })), nTri };
    this.insertFeature(f);
    this.rebuildAll(); this.saveCur();
    const err = this.res.errors.get(f.id);
    if (err) this.toast(he ? 'הקובץ נפתח, אבל הגוף לא סגור (לא אטום) — אפשר לצפות בו אך לא תמיד לחתוך בו' : 'Opened, but the body is not watertight — viewing works, cutting may not', 6000);
    else this.toast((he ? 'יובא: ' : 'Imported: ') + f.name + ` (${nTri.toLocaleString()} ${he ? 'משולשים' : 'triangles'})`, 3000);
    this.view.setView('iso', false); this.zoomFit();
  }
  importDXF(text, base) {
    const he = getLang() === 'he';
    const d = parseDXF(text);
    const n = d.lines.length + d.circles.length + d.arcs.length + d.points.length;
    if (!n) { this.toast(he ? 'לא נמצאו קווים בקובץ ה-DXF' : 'No geometry found in the DXF', 4000); return; }
    if (this.skm) this.exitSketch(true);
    const ref = this.selPlaneRef() || { kind: 'std', which: 'front' };
    const sk = new Sketch(emptySketchData());
    const pts = new Map();
    const P = (x, y) => { const k = Math.round(x * 1e5) + ',' + Math.round(y * 1e5); let id = pts.get(k); if (!id) { id = Math.hypot(x, y) < 1e-7 ? 'O' : sk.addPoint(x, y); pts.set(k, id); } return id; };
    for (const l of d.lines) { const [x1, y1, x2, y2] = l; if (Math.hypot(x2 - x1, y2 - y1) > 1e-7) sk.addLine(P(x1, y1), P(x2, y2), !!l.cons); }
    for (const c of d.circles) sk.addCircle(P(c[0], c[1]), c[2], !!c.cons);
    for (const a of d.arcs) { const [cx, cy, r, a1, a2] = a; sk.addArc(P(cx, cy), P(cx + r * Math.cos(a1), cy + r * Math.sin(a1)), P(cx + r * Math.cos(a2), cy + r * Math.sin(a2)), !!a.cons); }
    for (const [x, y] of d.points) sk.addPointEnt(P(x, y));
    sk.analyze();
    this.pushUndo();
    const f = { id: this.newId(), type: 'sketch', name: base || this.newName('sketch'), ref, data: sk.data, status: sk.status.state };
    this.insertFeature(f);
    this.sel = [{ kind: 'feat', id: f.id }]; this.lastSketch = f.id;
    this.rebuildAll(); this.saveCur();
    this.toast((he ? 'יובאה סקיצה: ' : 'Sketch imported: ') + f.name + ` (${n} ${he ? 'ישויות' : 'entities'}) — ${he ? 'אפשר לעשות לה Extrude' : 'ready to Extrude'}`, 4000);
    this.normalToSel();
  }
  exportPNG() { this.view.screenshot().toBlob((b) => this.saveBlob(b, this.doc.name + '.png'), 'image/png'); }

  // ================= בנייה ורענון =================
  rebuildAll(opts) {
    const old = this.res;
    let upto;
    if (this.skm) upto = this.skm.insertIndex;
    this.res = rebuild(this.doc, { upto });
    freeResult(old);
    this.showBody();
    this.refresh();
  }
  showBody(previewBody) {
    let body = previewBody || (this.res && this.res.body);
    let tmp = null;
    if (body && this.section && !body.isEmpty()) {
      const s = this.section; const n = s.flip ? v3.mul(s.frame.n, -1) : s.frame.n;
      const off = v3.dot(n, s.frame.o) + (s.flip ? -1 : 1) * (s.offset || 0);
      tmp = body.trimByPlane(v3.mul(n, -1), -off);
      body = tmp;
    }
    this.view.setBody(body);
    if (tmp) tmp.delete();
    if (this.section && this.pm && this.pm.isSection) this.drawSectionPreview();
  }
  // ---------- תצוגה מקדימה של מישור החתך + חץ גרירה (כמו בסולידוורקס) ----------
  sectionGeom() {
    const s = this.section; if (!s || !this.res || this.res.body.isEmpty()) return null;
    const f = s.frame; const n = f.n;
    const bb = this.res.body.boundingBox();
    const c = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2);
    const size = Math.max(...[0, 1, 2].map((i) => bb.max[i] - bb.min[i]));
    const O = v3.add(f.o, v3.mul(n, s.offset || 0));
    const cp = v3.sub(c, v3.mul(n, v3.dot(v3.sub(c, O), n)));
    const nd = s.flip ? v3.mul(n, -1) : n;
    const L = size * 0.45;
    return { f, n, nd, cp, half: size * 0.65, L, tip: v3.add(cp, v3.mul(nd, L)) };
  }
  drawSectionPreview() {
    const v = this.view; const g = this.sectionGeom();
    v.clear('preview');
    v.beginLabels('sec:');
    if (!g) { v.endLabels('sec:'); return; }
    const { f, cp, half, nd, tip } = g;
    const C = (a, b) => v3.add(cp, v3.add(v3.mul(f.u, a), v3.mul(f.v, b)));
    const q = [C(-half, -half), C(half, -half), C(half, half), C(-half, half)];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]]), 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
    mesh.renderOrder = 3; v.groups.preview.add(mesh);
    v.groups.preview.add(v.segs([...q[0], ...q[1], ...q[1], ...q[2], ...q[2], ...q[3], ...q[3], ...q[0]], 0x2563eb, 2, { transparent: true, opacity: 0.9 }));
    // חץ
    v.groups.preview.add(v.segs([...cp, ...tip], 0xf97316, 3.5, { depthTest: false, order: 8 }));
    const headLen = g.L * 0.22;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(headLen * 0.38, headLen, 24), new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4, depthTest: false }));
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...nd));
    cone.position.set(...v3.add(tip, v3.mul(nd, headLen / 2)));
    cone.renderOrder = 9; v.groups.preview.add(cone);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(headLen * 0.28, 20, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, depthTest: false }));
    ball.position.set(...cp); ball.renderOrder = 9; v.groups.preview.add(ball);
    v.label('sec:lbl', fmt(this.section.offset || 0, 2) + ' mm', cp, 'lbl mlbl');
    v.endLabels('sec:');
    v.render();
  }
  sectionGrab(ev) {
    if (!this.section || !this.pm || !this.pm.isSection) return false;
    const g = this.sectionGeom(); if (!g) return false;
    const a = this.view.project(g.cp), b = this.view.project(v3.add(g.tip, v3.mul(g.nd, g.L * 0.22)));
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
    let t = ((ev.sx - a[0]) * dx + (ev.sy - a[1]) * dy) / L2; t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(ev.sx - a[0] - t * dx, ev.sy - a[1] - t * dy);
    if (d > (ev.type === 'touch' ? 34 : 24)) return false;
    this.secDrag = { sx: ev.sx, sy: ev.sy, off0: this.section.offset || 0, dx, dy, L2, L: g.L, sign: this.section.flip ? -1 : 1 };
    return true;
  }
  sectionDrag(ev) {
    const d = this.secDrag; if (!d) return;
    const t = ((ev.sx - d.sx) * d.dx + (ev.sy - d.sy) * d.dy) / d.L2;
    this.section.offset = Math.round((d.off0 + d.sign * t * d.L) * 10) / 10;
    const n = $('#pm .secnum input'); if (n) n.value = fmt(this.section.offset);
    const r = $('#pm input[type=range]'); if (r) r.value = this.section.offset;
    if (!this._secRaf) this._secRaf = requestAnimationFrame(() => { this._secRaf = null; this.showBody(); });
  }
  refresh() {
    this.renderTree();
    this.refreshScene();
    this.updateStatus();
    this.updateTitle();
    this.updateUndoBtns();
    this.renderCorner();
    this.renderCmd();
    if (this.renderDock) this.renderDock();
  }
  modelSize() {
    let s = 50;
    if (this.res && !this.res.body.isEmpty()) { const b = this.res.body.boundingBox(); for (let i = 0; i < 3; i++) s = Math.max(s, Math.abs(b.min[i]), Math.abs(b.max[i])); }
    return s;
  }
  refreshScene() {
    if (!this.doc || !this.res) return;
    const v = this.view;
    // מישורים
    const planes = [];
    const size = this.modelSize() * 0.75;
    const selKeys = new Set(this.sel.map((s) => (s.kind === 'std' ? 'std:' + s.which : s.kind === 'feat' ? 'f:' + s.id : '')));
    const hovKey = this.hover && (this.hover.kind === 'std' ? 'std:' + this.hover.which : this.hover.kind === 'feat' ? 'f:' + this.hover.id : '');
    const pickingPlanes = this.wantPlanes;
    for (const w of ['front', 'top', 'right']) {
      const key = 'std:' + w;
      const st = selKeys.has(key) ? 'sel' : hovKey === key ? 'hover' : (this.show.planes || pickingPlanes) ? 'show' : null;
      if (st && !(this.skm && this.skm.feat.ref.kind === 'std' && this.skm.feat.ref.which === w && st === 'show')) planes.push({ key, frame: STD[w], size, state: st, name: st !== 'show' || pickingPlanes ? t(w) : null });
    }
    for (const f of this.doc.features.slice(0, this.doc.rollback ?? this.doc.features.length)) {
      if (f.type !== 'plane' || f.hidden || f.suppressed) continue;
      const fr = this.res.frames.get(f.id); if (!fr) continue;
      const key = 'f:' + f.id;
      planes.push({ key, frame: fr, size: size * 0.8, state: selKeys.has(key) ? 'sel' : hovKey === key ? 'hover' : 'show', name: f.name });
    }
    v.drawPlanes(planes);
    // סקיצות לא פעילות
    v.clear('sketches');
    v.beginLabels('ks:');
    for (const f of this.doc.features.slice(0, this.skm ? this.skm.insertIndex : (this.doc.rollback ?? this.doc.features.length))) {
      if (f.type !== 'sketch' || f.suppressed) continue;
      if (this.skm && this.skm.feat.id === f.id) continue;
      const consumed = this.res.consumed.has(f.id);
      const selected = selKeys.has('f:' + f.id) || hovKey === 'f:' + f.id;
      const pmShow = this.pm && this.pm.showSketch === f.id;
      if (!selected && !pmShow && !(this.pm && this.pm.showAllSketches) && (consumed || f.hidden || !this.show.sketches)) continue;
      const fr = this.res.frames.get(f.id); const sk = this.res.sketches.get(f.id); if (!fr || !sk) continue;
      const pos = [];
      for (const e of sk.entities) {
        if (e.t === 'point') continue;
        const pl = sk.polyline(e, 64);
        for (let i = 0; i < pl.length - 1; i++) pos.push(...toWorld(fr, ...pl[i]), ...toWorld(fr, ...pl[i + 1]));
      }
      if (pos.length) v.groups.sketches.add(v.segs(pos, selected || pmShow ? 0x2f86ff : 0x4a5160, selected || pmShow ? 2.4 : 1.4, { order: 2 }));
    }
    v.endLabels('ks:');
    v.setOrigin(this.show.origins && !this.skm, null);
    if (this.skm) this.skm.draw();
    // הדגשות
    const hl = [];
    for (const s of this.sel) {
      if (s.kind === 'face') hl.push({ kind: 'face', face: s.face });
      if (s.kind === 'edge') hl.push({ kind: 'segs', pos: s.pos });
    }
    if (this.pm && this.pm.boxes) for (const b of this.pm.boxes) for (const it of b.items) {
      if ((it.kind === 'edge' || it.kind === 'dir') && it.pos) hl.push({ kind: 'segs', pos: it.pos });
    }
    if (this.hover && this.hover.kind === 'face') hl.push({ kind: 'face', face: this.hover.face, hover: true });
    if (this.hover && (this.hover.kind === 'edge' || this.hover.kind === 'skline')) hl.push({ kind: 'segs', pos: this.hover.pos, hover: true });
    if (this.measure) for (const m of this.measure.items) if (m.pos) hl.push({ kind: 'segs', pos: m.pos });
    if (!this.skm) this.setSelInfo(this.partSelInfo());
    v.highlight(hl);
    this.drawMeasure();
    v.render();
  }
  updateStatus() {
    $('#sbL').textContent = 'PadCAD v' + VERSION;
    $('#sbEdit').textContent = this.skm ? t('editing') + ' ' + this.skm.feat.name : t('editingPart');
    $('#sbUnits').textContent = t('mmgs');
    const st = $('#sbState');
    if (this.skm) { const s = this.skm.sk.status.state; st.textContent = t(s); st.className = 'st-' + s; }
    else { st.textContent = ''; st.className = ''; }
  }
  // מידת הבחירה בפינה הימנית-תחתונה (אורך קו, קוטר, שטח…)
  setSelInfo(txt) { const el = $('#sbSel'); if (el) { el.textContent = txt || ''; el.classList.toggle('on', !!txt); } }
  partSelInfo() {
    const he = getLang() === 'he';
    const edges = this.sel.filter((s) => s.kind === 'edge'), faces = this.sel.filter((s) => s.kind === 'face');
    const len = (e) => (e.kind === 'line' ? v3.len(v3.sub(e.b, e.a)) : e.r * (e.sweep || 2 * Math.PI));
    if (edges.length === 1 && !faces.length) {
      const e = edges[0].edge;
      if (e.kind === 'line') return (he ? 'אורך: ' : 'Length: ') + fmt(len(e), 2) + ' mm';
      return `Ø ${fmt(e.r * 2, 2)} mm · R ${fmt(e.r, 2)} mm` + (e.sweep < 2 * Math.PI - 1e-6 ? ` · ${he ? 'אורך קשת' : 'Arc'} ${fmt(len(e), 2)} mm` : '');
    }
    if (edges.length > 1 && !faces.length) return `${edges.length} ${he ? 'צלעות · אורך כולל' : 'edges · Total length'}: ${fmt(edges.reduce((a, s) => a + len(s.edge), 0), 2)} mm`;
    if (faces.length === 1 && !edges.length) return (he ? 'שטח: ' : 'Area: ') + fmt(faces[0].info.area, 2) + ' mm²';
    return '';
  }
  setMsg(s) { $('#sbMsg').textContent = s || ''; const hEl = $('#hint'); if (hEl) { hEl.textContent = s || ''; hEl.classList.toggle('on', !!s); } }
  toast(msg, ms = 2200) {
    const el = h('div', { cls: 'toast', dir: 'auto' }, msg);
    document.body.append(el);
    setTimeout(() => el.classList.add('out'), ms); setTimeout(() => el.remove(), ms + 400);
  }

  // ================= פינת אישור =================
  renderCorner() {
    const c = $('#corner'); if (!c) return; c.innerHTML = '';
    if (this.pm && !this.pm.sketch) {
      c.append(h('button', { cls: 'cc ok', title: t('ok'), onclick: () => this.pmOk(), html: ICONS.ok }), h('button', { cls: 'cc no', title: t('cancel'), onclick: () => this.pmCancel(), html: ICONS.cancel }));
    } else if (this.skm) {
      c.append(h('button', { cls: 'cc ok', title: t('exitSketch'), onclick: () => this.exitSketch(true), html: ICONS.exitSketch }), h('button', { cls: 'cc no', title: t('closeSketch'), onclick: () => { if (!this.skm.dirty || confirm(t('discardQ'))) this.exitSketch(false); }, html: ICONS.cancel }));
    }
  }

  // ================= עץ הפיצ'רים =================
  renderTree() {
    const tree = $('#tree'); if (!tree) return;
    const scroll = tree.scrollTop;
    tree.innerHTML = '';
    const doc = this.doc;
    const item = (o) => {
      const sel = this.sel.some((s) => (o.std && s.kind === 'std' && s.which === o.std) || (o.id && s.kind === 'feat' && s.id === o.id));
      const row = h('div', { cls: 'ti' + (sel ? ' sel' : '') + (o.dim ? ' dim' : '') + (o.sup ? ' sup' : ''), style: `padding-inline-start:${6 + (o.depth || 0) * 16}px` },
        o.kids ? h('button', { cls: 'tw' + (o.open ? ' open' : ''), onclick: (e) => { e.stopPropagation(); o.toggle(); } }) : h('span', { cls: 'tw none' }),
        h('span', { cls: 'tic', html: ICONS[o.icon] || '' }),
        o.err ? h('span', { cls: 'terr', title: o.err, html: ICONS.error }) : null,
        h('span', { cls: 'tn', dir: 'auto' }, o.label));
      if (o.id) row._fid = o.id;
      if (o.onTap) {
        row.addEventListener('click', (e) => o.onTap(e, row));
        row.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch' && o.hover) { this.hover = o.hover; this.refreshScene(); } });
        row.addEventListener('pointerleave', () => { if (this.hover && o.hover) { this.hover = null; this.refreshScene(); } });
        row.addEventListener('dblclick', () => o.onDbl && o.onDbl());
      }
      return row;
    };
    this.treeOpen = this.treeOpen || {};
    tree.append(item({ icon: 'part', label: `${doc.name} (Default)` }));
    const deco = [['history', 'history'], ['sensors', 'sensors'], ['annotations', 'annotations']];
    for (const [ic, l] of deco) tree.append(item({ icon: ic, label: t(l), depth: 1, dim: true }));
    let nb = 0;
    if (this.res && !this.res.body.isEmpty()) { try { const parts = this.res.body.decompose(); nb = parts.length; parts.forEach((p) => p.delete()); } catch (e) { nb = 1; } }
    tree.append(item({ icon: 'bodiesI', label: `${t('bodies')}(${nb})`, depth: 1 }));
    const mat = MATERIALS.find((m) => m.key === doc.material);
    tree.append(item({ icon: 'materialI', label: doc.material && doc.material !== 'none' ? t('m_' + doc.material) : `${t('material')} ${t('notSpecified')}`, depth: 1, onTap: (e, row) => this.materialMenu(row) }));
    void mat;
    for (const w of ['front', 'top', 'right']) {
      tree.append(item({ icon: 'stdPlane', label: t(w), depth: 1, std: w, hover: { kind: 'std', which: w }, onTap: (e, row) => this.treeTap({ kind: 'std', which: w }, row, e) }));
    }
    tree.append(item({ icon: 'origin', label: t('origin'), depth: 1 }));
    // פיצ'רים
    const childOf = new Map();
    for (const f of doc.features) if ((f.type === 'extrude' || f.type === 'revolve') && f.sketch) childOf.set(f.sketch, f.id);
    const rb = doc.rollback ?? doc.features.length;
    const editIdx = this.skm ? this.skm.insertIndex : null;
    doc.features.forEach((f, i) => {
      if (childOf.has(f.id) && doc.features.find((x) => x.id === childOf.get(f.id))) return;
      if (i === rb && doc.rollback !== null) tree.append(this.rollbackBar());
      const after = i >= rb;
      const err = this.res && this.res.errors.get(f.id);
      const label = f.type === 'sketch' ? `${f.status === 'under' ? '(-) ' : f.status === 'over' ? '(+) ' : ''}${f.name}` : f.name;
      const kidsSk = f.sketch && featureById(doc, f.sketch) && childOf.get(f.sketch) === f.id ? featureById(doc, f.sketch) : null;
      const open = !!this.treeOpen[f.id];
      tree.append(item({ icon: FEAT_ICON[featKey(f)], label, depth: 1, id: f.id, dim: after || (editIdx !== null && i >= editIdx && !(this.skm && this.skm.feat.id === f.id)), sup: f.suppressed, err: err ? this.errText(err) : null,
        kids: !!kidsSk, open, toggle: () => { this.treeOpen[f.id] = !open; this.renderTree(); },
        hover: { kind: 'feat', id: f.id }, onTap: (e, row) => this.treeTap({ kind: 'feat', id: f.id }, row, e), onDbl: () => this.editFeature(f.id) }));
      if (kidsSk && open) {
        const sl = `${kidsSk.status === 'under' ? '(-) ' : kidsSk.status === 'over' ? '(+) ' : ''}${kidsSk.name}`;
        tree.append(item({ icon: 'sketch', label: sl, depth: 2, id: kidsSk.id, hover: { kind: 'feat', id: kidsSk.id }, onTap: (e, row) => this.treeTap({ kind: 'feat', id: kidsSk.id }, row, e), onDbl: () => this.editSketch(kidsSk.id) }));
      }
    });
    if (doc.rollback === null || rb >= doc.features.length) tree.append(this.rollbackBar());
    if (this.skm && this.skm.isNew) tree.append(item({ icon: 'sketch', label: this.skm.feat.name, depth: 1, id: this.skm.feat.id }));
    tree.scrollTop = scroll;
    this.renderFlyout();
  }
  rollbackBar() {
    const bar = h('div', { cls: 'rollbar', title: t('rollback') });
    bar.addEventListener('pointerdown', (e) => {
      if (this.skm || this.pm) return;
      e.preventDefault(); bar.setPointerCapture(e.pointerId); bar.classList.add('drag');
      const move = (ev) => {
        const rows = [...$('#tree').querySelectorAll('.ti')];
        let target = null;
        for (const r of rows) { const rr = r.getBoundingClientRect(); if (ev.clientY < rr.top + rr.height / 2) { target = r; break; } }
        bar.style.transform = `translateY(${ev.clientY - e.clientY}px)`;
        this._rbTarget = target;
      };
      const up = () => {
        bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.classList.remove('drag'); bar.style.transform = '';
        // מיקום לפי הפיצ'ר הראשון מתחת לסרגל
        const rows = [...$('#tree').querySelectorAll('.ti')];
        const idx = this._rbTarget ? rows.indexOf(this._rbTarget) : rows.length;
        let featIdx = this.doc.features.length;
        const ids = rows.slice(idx).map((r) => r._fid).filter(Boolean);
        if (ids.length) featIdx = this.doc.features.findIndex((f) => f.id === ids[0]);
        this.setRollback(featIdx >= this.doc.features.length ? null : Math.max(0, featIdx));
      };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up);
    });
    return bar;
  }
  setRollback(idx) {
    this.pushUndo();
    this.doc.rollback = idx;
    this.rebuildAll(); this.saveCur();
  }
  renderFlyout() {
    const fl = $('#flyout'); if (!fl) return;
    fl.innerHTML = '';
    fl.classList.toggle('on', !!this.pm && this.pm.flyout !== false);
    if (!this.pm) return;
    const head = h('button', { cls: 'fl-h', onclick: () => fl.classList.toggle('open') }, h('span', { html: ICONS.part }), this.doc.name);
    const body = h('div', { cls: 'fl-b' });
    for (const w of ['front', 'top', 'right']) body.append(h('div', { cls: 'fl-i', onclick: () => this.treeTap({ kind: 'std', which: w }) }, h('span', { html: ICONS.stdPlane }), t(w)));
    for (const f of this.doc.features.slice(0, this.doc.rollback ?? this.doc.features.length)) {
      if (this.pm.feat && f.id === this.pm.feat.id) continue;
      body.append(h('div', { cls: 'fl-i' + (this.sel.some((s) => s.id === f.id) ? ' sel' : ''), onclick: () => this.treeTap({ kind: 'feat', id: f.id }) }, h('span', { html: ICONS[FEAT_ICON[featKey(f)]] }), f.name));
    }
    fl.append(head, body);
  }
  errText(code) {
    const map = { noProfile: 'errNoProfile', openProfile: 'errOpenProfile', noAxis: 'errNoAxis', edgeMissing: 'errEdgeMissing', flatEdge: 'errFlatEdge', noSeed: 'errNoSeed', noDir: 'errNoDir', noPlane: 'errNoPlane', missingRef: 'errMissingRef', missingSketch: 'errMissingSketch', noBody: 'errNoBody', noEdges: 'errNoEdges', notSolid: 'errNotSolid', shellShape: 'errShellShape', shellThin: 'errShellThin', loftFail: 'errLoftFail', noPath: 'errNoPath', zeroDist: 'errZeroDist' };
    return map[code] ? t(map[code]) : t('errGeneric') + ': ' + code;
  }
  materialMenu(row) {
    this.popup(row, MATERIALS.map((m) => ({ label: `${t('m_' + m.key)}${m.key !== 'none' ? ` (${m.density})` : ''}`, on: this.doc.material === m.key, fn: () => { this.pushUndo(); this.doc.material = m.key; this.renderTree(); this.saveCur(); } })));
  }
  treeTap(item, row, e) {
    if (this.pm && this.pmSelect(item)) return;
    if (this.skm) return;
    const multi = e && (e.ctrlKey || e.metaKey || e.shiftKey);
    const exists = this.sel.findIndex((s) => s.kind === item.kind && (s.id === item.id && s.which === item.which));
    if (multi) { if (exists >= 0) this.sel.splice(exists, 1); else this.sel.push(item); }
    else this.sel = [item];
    const rect = row ? row.getBoundingClientRect() : null;
    this.refresh();
    if (rect) this.contextBar(rect, item);
  }
  // סרגל הקשר (כמו בסולידוורקס): אייקונים קטנים ליד הבחירה
  contextBar(rect, item) {
    const items = [];
    if (item.kind === 'std' || (item.kind === 'face' && item.info && item.info.planar) || (item.kind === 'feat' && featureById(this.doc, item.id)?.type === 'plane')) {
      items.push({ icon: 'sketch', label: t('sketchCmd'), fn: () => this.cmdSketch() });
      items.push({ icon: 'normalTo', label: t('normalTo'), fn: () => this.normalToSel() });
    }
    if (item.kind === 'feat') {
      const f = featureById(this.doc, item.id);
      if (!f) return;
      if (f.type !== 'sketch') items.push({ icon: FEAT_ICON[featKey(f)], label: t('editFeature'), fn: () => this.editFeature(f.id) });
      if (f.type === 'sketch' || f.sketch) items.push({ icon: 'sketch', label: t('editSketch'), fn: () => this.editSketch(f.type === 'sketch' ? f.id : f.sketch) });
      if (f.type === 'sketch') items.push({ icon: 'extrude', label: t('extrude'), fn: () => this.cmdExtrude('add') }, { icon: 'cut', label: t('cut'), fn: () => this.cmdExtrude('cut') });
      if (f.type === 'sketch' || f.type === 'plane') items.push({ icon: 'hideShow', label: f.hidden ? t('show') : t('hide'), fn: () => { this.pushUndo(); f.hidden = !f.hidden; this.refresh(); this.saveCur(); } });
      items.push({ icon: 'rebuild', label: f.suppressed ? t('unsuppress') : t('suppress'), fn: () => { this.pushUndo(); f.suppressed = !f.suppressed; this.rebuildAll(); this.saveCur(); } });
      items.push({ icon: 'pin', label: t('rollback'), fn: () => this.setRollback(this.doc.features.indexOf(f)) });
      if (this.doc.rollback !== null) items.push({ icon: 'pin', label: t('rollEnd'), fn: () => this.setRollback(null) });
      items.push({ icon: 'new', label: t('rename'), fn: () => { const n = prompt(t('rename'), f.name); if (n) { this.pushUndo(); f.name = n; this.refresh(); this.saveCur(); } } });
      items.push({ icon: 'cancel', label: t('delete'), fn: () => this.deleteFeature(f.id) });
    }
    if (item.kind === 'edge') {
      items.push({ icon: 'fillet', label: t('fillet'), fn: () => this.cmdEdgeFeat('fillet') }, { icon: 'chamfer', label: t('chamfer'), fn: () => this.cmdEdgeFeat('chamfer') });
    }
    if (item.kind === 'face' && !this.pm) {
      if (item.frame) items.unshift({ icon: 'extrude', label: 'Push/Pull', fn: () => this.cmdPushPull() });
      items.push({ icon: 'move', label: t('move'), fn: () => this.cmdMove() }, { icon: 'shell', label: t('shell'), fn: () => this.cmdShell() });
    }
    if (item.kind === 'feat' && featureById(this.doc, item.id)?.type === 'sketch' && !this.pm) items.unshift({ icon: 'extrude', label: 'Push/Pull', fn: () => this.cmdPushPull() });
    if (item.kind === 'face' && !this.pm) items.push({ icon: 'zoomFit', label: t('zoomFit'), fn: () => this.zoomFit() });
    if (!items.length) return;
    this.closePopups();
    const bar = h('div', { cls: 'popup ctxbar' });
    for (const it of items) bar.append(h('button', { title: it.label, onclick: () => { this.closePopups(); it.fn(); }, html: ICONS[it.icon] }));
    document.body.append(bar);
    const br = bar.getBoundingClientRect();
    let x = rect.right + 8, y = rect.top - br.height - 4;
    if (x + br.width > innerWidth - 6) x = innerWidth - br.width - 6;
    if (y < 6) y = rect.bottom + 6;
    bar.style.left = x + 'px'; bar.style.top = y + 'px';
    setTimeout(() => { this._closer = (e) => { if (!bar.contains(e.target)) this.closePopups(); }; document.addEventListener('pointerdown', this._closer, true); }, 0);
  }
  dependents(id) {
    const out = new Set([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of this.doc.features) {
        if (out.has(f.id)) continue;
        const refs = [f.sketch, f.ref && f.ref.kind === 'feat' ? f.ref.id : null, f.plane && f.plane.kind === 'feat' ? f.plane.id : null, ...(f.feats || [])];
        if (refs.some((r) => r && out.has(r))) { out.add(f.id); changed = true; }
      }
    }
    return out;
  }
  deleteFeature(id) {
    const f = featureById(this.doc, id);
    const del = this.dependents(id);
    // סקיצה שנבלעה בפיצ'ר נמחקת איתו
    if (f.sketch) { const users = this.doc.features.filter((x) => x.sketch === f.sketch); if (users.length === 1) del.add(f.sketch); }
    if (!confirm(`${t('confirmDelete')} ${f.name}?${del.size > 1 ? '\n' + t('alsoChildren') : ''}`)) return;
    this.pushUndo();
    const before = this.doc.features.length;
    const rbIdx = this.doc.rollback;
    if (rbIdx !== null) { const removedBefore = this.doc.features.slice(0, rbIdx).filter((x) => del.has(x.id)).length; this.doc.rollback = rbIdx - removedBefore; }
    this.doc.features = this.doc.features.filter((x) => !del.has(x.id));
    if (this.doc.rollback !== null && this.doc.rollback >= this.doc.features.length) this.doc.rollback = null;
    void before;
    this.sel = [];
    this.rebuildAll(); this.saveCur();
  }
  insertFeature(f) {
    const rb = this.doc.rollback;
    if (rb === null || rb === undefined) this.doc.features.push(f);
    else { this.doc.features.splice(rb, 0, f); this.doc.rollback = rb + 1; }
  }
  newId() { return 'f' + (this.doc.nid++); }
  newName(key) {
    const base = t('n_' + key);
    let n = 1;
    const re = new RegExp('^' + base.replace(/[-]/g, '\\-') + '(\\d+)$');
    for (const f of this.doc.features) { const m = re.exec(f.name); if (m) n = Math.max(n, +m[1] + 1); }
    return base + n;
  }

  // ================= אינטראקציה בגרפיקה =================
  bindView() {
    const v = this.view;
    v.handlers.tap = (ev) => { this.closePopups(); if (this.skm) return this.skm.onTap(ev); if (this.measure) return this.measureTap(ev); this.partTap(ev); };
    v.handlers.hover = (ev) => { if (this.skm) return this.skm.onHover(ev); this.partHover(ev); };
    v.handlers.leave = () => { if (this.skm) this.skm.onHover(null); else if (this.hover) { this.hover = null; this.refreshScene(); } };
    v.handlers.grab = (ev) => this.gizmoGrab(ev) || this.sectionGrab(ev);
    v.handlers.dragstart = (ev) => (this.skm ? this.skm.onDragStart(ev) : false);
    v.handlers.drag = (ev) => { if (this.gizDrag) return this.gizmoDrag(ev); if (this.secDrag) return this.sectionDrag(ev); return this.skm && this.skm.onDrag(ev); };
    v.handlers.dragend = (ev) => { if (this.gizDrag) { this.gizDrag = null; this.schedulePreview(); return; } if (this.secDrag) { this.secDrag = null; this.showBody(); return; } return this.skm && this.skm.onDragEnd(ev); };
    v.handlers.dragcancel = (ev) => { if (this.gizDrag) { this.gizDrag = null; return; } if (this.secDrag) { this.secDrag = null; return; } return this.skm && this.skm.onDragEnd(ev, true); };
    v.handlers.context = (ev) => { if (this.skm) return this.skm.onContext(ev); this.partContext(ev); };
  }
  pickAt(ev, accepts) {
    const v = this.view;
    const tol = ev.type === 'touch' ? 22 : 14;
    const want = (k) => !accepts || accepts.includes(k);
    if (accepts && accepts.includes('skline')) { const sl = this.pickSketchLine(ev.sx, ev.sy, tol); if (sl) return sl; }
    if (want('sketch')) { const s = this.pickSketch(ev.sx, ev.sy, tol); if (s) return { kind: 'feat', id: s }; }
    if (want('edge')) {
      const e = v.pickEdge(ev.sx, ev.sy, tol);
      if (e !== null) {
        const edge = edgeFromSegments(v.edgeSegs, e);
        return { kind: 'edge', seg: e, edge, pos: this.edgePositions(edge) };
      }
    }
    if (want('face')) {
      const f = v.pickFace(ev.sx, ev.sy);
      if (f) return { kind: 'face', face: f.face, info: f.info, point: f.point, frame: f.info.planar ? this.faceFrame(f.info) : null };
    }
    if (want('plane')) {
      const k = v.pickPlane(ev.sx, ev.sy);
      if (k) return k.startsWith('std:') ? { kind: 'std', which: k.slice(4) } : { kind: 'feat', id: k.slice(2) };
    }
    return null;
  }
  edgePositions(edge) {
    const pos = [];
    if (edge.kind === 'line') pos.push(...edge.a, ...edge.b);
    else {
      const n = Math.max(8, Math.round(64 * edge.sweep / (2 * Math.PI)));
      const w0 = v3.cross(edge.ax, edge.u0);
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const a = (edge.sweep * i) / n;
        const p = v3.add(edge.c, v3.add(v3.mul(edge.u0, edge.r * Math.cos(a)), v3.mul(w0, edge.r * Math.sin(a))));
        if (prev) pos.push(...prev, ...p); prev = p;
      }
    }
    return pos;
  }
  faceFrame(info) {
    const n = info.normal;
    let best = 'front', bd = -1;
    for (const k of ['front', 'top', 'right']) { const d = Math.abs(v3.dot(STD[k].n, n)); if (d > bd) { bd = d; best = k; } }
    const sf = STD[best]; const sgn = v3.dot(sf.n, n) >= 0 ? 1 : -1;
    let u = v3.mul(sf.u, sgn);
    u = v3.norm(v3.sub(u, v3.mul(n, v3.dot(u, n))));
    const vv = v3.cross(n, u);
    const o = v3.mul(n, v3.dot(n, info.point));
    return { o, u, v: vv, n: [...n] };
  }
  // קו בסקיצה (גם קו מרכז) — לבחירת כיוון/ציר למערך
  pickSketchLine(sx, sy, tol) {
    let best = null, bd = tol;
    for (const f of this.doc.features.slice(0, this.doc.rollback ?? this.doc.features.length)) {
      if (f.type !== 'sketch' || f.suppressed) continue;
      const fr = this.res.frames.get(f.id), sk = this.res.sketches.get(f.id); if (!fr || !sk) continue;
      const consumed = this.res.consumed.has(f.id);
      const shown = (!consumed && !f.hidden && this.show.sketches) || (this.pm && this.pm.showAllSketches);
      if (!shown) continue;
      for (const e of sk.entities) {
        if (e.t !== 'line') continue;
        const A = sk.pt(e.a), B = sk.pt(e.b);
        const wa = toWorld(fr, A.x, A.y), wb = toWorld(fr, B.x, B.y);
        const a = this.view.project(wa), b = this.view.project(wb);
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
        let tt2 = ((sx - a[0]) * dx + (sy - a[1]) * dy) / L2; tt2 = Math.max(0, Math.min(1, tt2));
        const d = Math.hypot(sx - a[0] - tt2 * dx, sy - a[1] - tt2 * dy);
        if (d < bd) { bd = d; best = { kind: 'skline', id: f.id, ent: e.id, a: wa, b: wb, pos: [...wa, ...wb], label: `${f.name} / ${e.cons ? t('centerline') : t('line')}` }; }
      }
    }
    return best;
  }
  pickSketch(sx, sy, tol) {
    let best = null, bd = tol;
    for (const c of this.view.groups.sketches.children) void c;
    for (const f of this.doc.features.slice(0, this.doc.rollback ?? this.doc.features.length)) {
      if (f.type !== 'sketch' || f.suppressed) continue;
      const consumed = this.res.consumed.has(f.id);
      const visible = (!consumed && !f.hidden && this.show.sketches) || this.sel.some((s) => s.id === f.id) || (this.pm && this.pm.showSketch === f.id);
      if (!visible) continue;
      const fr = this.res.frames.get(f.id), sk = this.res.sketches.get(f.id); if (!fr || !sk) continue;
      for (const e of sk.entities) {
        const pl = sk.polyline(e, 32);
        for (let i = 0; i < pl.length - 1; i++) {
          const a = this.view.project(toWorld(fr, ...pl[i])), b = this.view.project(toWorld(fr, ...pl[i + 1]));
          const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
          let tt2 = L2 ? ((sx - a[0]) * dx + (sy - a[1]) * dy) / L2 : 0; tt2 = Math.max(0, Math.min(1, tt2));
          const d = Math.hypot(sx - a[0] - tt2 * dx, sy - a[1] - tt2 * dy);
          if (d < bd) { bd = d; best = f.id; }
        }
      }
    }
    return best;
  }
  partTap(ev) {
    let accepts = null;
    if (this.pm) {
      const box = this.pm.boxes && this.pm.boxes.find((b) => b.key === this.pm.active);
      accepts = box ? box.accepts : (this.pm.accepts || []);
      // בוחרים לפי כל התיבות יחד: קווים וצלעות קודמים לפאות, והבחירה מנותבת לתיבה המתאימה
      const all = this.pm.boxes && this.pm.boxes.length > 1 ? [...new Set([...accepts, ...this.pm.boxes.flatMap((b) => b.accepts || [])])] : accepts;
      let it = this.pickAt(ev, all);
      if (it) this.pmSelect(it);
      return;
    }
    const it = this.pickAt(ev, ['sketch', 'edge', 'face', 'plane']);
    if (this.directPick === 'pushpull' && it && (it.kind === 'face' || it.kind === 'feat')) { this.directPick = null; this.sel = [it]; this.cmdPushPull(); return; }
    const multi = ev.ctrl || ev.shift;
    if (!it) { if (this.sel.length) { this.sel = []; this.refresh(); } return; }
    const same = (s) => s.kind === it.kind && s.id === it.id && s.which === it.which && s.face === it.face && s.seg === it.seg;
    const i = this.sel.findIndex(same);
    if (multi || (ev.type !== 'mouse' && this.sel.length && this.sel.every((s) => s.kind === 'edge') && it.kind === 'edge')) {
      if (i >= 0) this.sel.splice(i, 1); else this.sel.push(it);
    } else this.sel = i >= 0 && this.sel.length === 1 ? [] : [it];
    this.refresh();
    if (this.sel.length) {
      const r = this.view.canvas.getBoundingClientRect();
      this.contextBar({ left: r.left + ev.sx, right: r.left + ev.sx, top: r.top + ev.sy, bottom: r.top + ev.sy }, it);
    }
  }
  partHover(ev) {
    if (ev.type === 'touch') return;
    let accepts = ['edge', 'face', 'plane'];
    if (this.pm) { const box = this.pm.boxes && this.pm.boxes.find((b) => b.key === this.pm.active); accepts = box ? box.accepts : (this.pm.accepts || []); }
    if (this.measure) accepts = ['edge', 'face'];
    const it = accepts.length ? this.pickAt(ev, accepts.filter((a) => a !== 'sketch')) : null;
    const key = (x) => x ? x.kind + (x.face ?? '') + (x.seg ?? '') + (x.id ?? '') + (x.which ?? '') + (x.ent ?? '') : '';
    if (key(it) !== key(this.hover)) { this.hover = it; this.refreshScene(); }
  }
  partContext(ev) {
    const it = this.pickAt(ev, ['face', 'plane']);
    const r = this.view.canvas.getBoundingClientRect();
    const items = [];
    if (it) { this.sel = [it]; this.refresh(); items.push({ label: t('sketchCmd'), icon: 'sketch', fn: () => this.cmdSketch() }, { label: t('normalTo'), icon: 'normalTo', fn: () => this.normalToSel() }); }
    items.push({ label: t('zoomFit'), icon: 'zoomFit', fn: () => this.zoomFit() }, { sep: 1 });
    for (const v of ['front', 'top', 'right', 'iso']) items.push({ label: t('v_' + v), icon: 'v_' + v, fn: () => this.setView(v) });
    this.popupAt(r.left + ev.sx, r.top + ev.sy, items);
  }

  bindKeys() {
    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input, select, textarea')) { if (e.key === 'Enter' && this.pm && !e.target.closest('.modify')) { e.target.blur(); } return; }
      const k = e.key.toLowerCase();
      const c = e.ctrlKey || e.metaKey;
      if (c && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (c && k === 'y') { e.preventDefault(); this.redo(); return; }
      if (c && k === 's') { e.preventDefault(); this.cmdSave(); return; }
      if (c && k === 'b') { e.preventDefault(); this.rebuildAll(); return; }
      if (c && /^[1-8]$/.test(k)) { e.preventDefault(); const vs = ['front', 'back', 'left', 'right', 'top', 'bottom', 'iso']; if (k === '8') this.normalToSel(); else this.setView(vs[+k - 1]); return; }
      if (this.skm && this.skm.onKey(e)) return;
      if (k === 'escape') { if (this.pm) this.pmCancel(); else { this.sel = []; this.refresh(); } this.closePopups(); }
      else if (k === 'enter' && this.pm) this.pmOk();
      else if (k === 'f') this.zoomFit();
      else if (k === ' ') { e.preventDefault(); this.viewMenu($('#headsup .hu.drop')); }
      else if ((k === 'delete' || k === 'backspace') && !this.pm) { const s = this.sel.find((x) => x.kind === 'feat'); if (s) this.deleteFeature(s.id); }
    });
  }

  // ================= סקיצה =================
  selPlaneRef() {
    for (const s of this.sel) {
      if (s.kind === 'std') return { kind: 'std', which: s.which };
      if (s.kind === 'feat') { const f = featureById(this.doc, s.id); if (f && f.type === 'plane') return { kind: 'feat', id: f.id }; }
      if (s.kind === 'face' && s.frame) return { kind: 'frame', frame: s.frame };
    }
    return null;
  }
  cmdSketch(pending) {
    if (this.skm) return;
    const ref = this.selPlaneRef();
    if (ref) { this.closePM(); this.startSketch(ref, pending); return; }
    // בקשה לבחור מישור (כמו בסולידוורקס: מוצגים שלושת המישורים)
    this.openPM({
      title: t('sketchCmd'), icon: 'sketch', accepts: ['plane', 'face'], msg: t('pickPlane'), noOk: true,
      onSelect: (it) => {
        let r = null;
        if (it.kind === 'std') r = { kind: 'std', which: it.which };
        else if (it.kind === 'feat' && featureById(this.doc, it.id)?.type === 'plane') r = { kind: 'feat', id: it.id };
        else if (it.kind === 'face' && it.frame) { r = { kind: 'frame', frame: it.frame }; this.sel = [it]; }
        if (r) { this.closePM(); this.startSketch(r, pending); }
        return true;
      },
      render: () => [],
    });
    this.wantPlanes = true;
    this.refreshScene();
    this.setView('trimetric');
  }
  // נקודות הפאה הנבחרת (למירכוז המבט כשנכנסים לסקיצה על גוף)
  selFacePts() {
    const face = this.sel.find((s) => s.kind === 'face');
    if (!face || !this.view.faces || !this.view.bodyGeo) return null;
    const { pos, tris } = this.view.bodyGeo; const pts = [];
    for (const t2 of this.view.faces.faces[face.face].tris) for (let k = 0; k < 3; k++) { const vi = tris[t2 * 3 + k]; pts.push([pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]]); }
    return pts;
  }
  startSketch(ref, pending) {
    this._focusPts = this.selFacePts();
    this.wantPlanes = false;
    const feat = { id: this.newId(), type: 'sketch', name: this.newName('sketch'), ref, data: emptySketchData() };
    const idx = this.doc.rollback ?? this.doc.features.length;
    this.enterSketch(feat, true, idx, pending);
  }
  editSketch(id) {
    const f = featureById(this.doc, id); if (!f) return;
    this.closePM();
    this.enterSketch(JSON.parse(JSON.stringify(f)), false, this.doc.features.indexOf(f), null);
  }
  enterSketch(feat, isNew, insertIndex, pending) {
    this.sel = []; this.hover = null;
    // בונים עד המיקום כדי לקבל מסגרת
    const pre = rebuild(this.doc, { upto: insertIndex });
    const frame = refFrame(this.doc, feat.ref, pre.frames);
    freeResult(pre);
    if (!frame) { this.toast(t('errMissingRef')); return; }
    this.skm = new Sketcher(this, feat, frame, isNew, insertIndex);
    this.skm.pending = pending || null;
    this.tab = 'sketch';
    this.leftTab('tree');
    this.rebuildAll();
    this.pushView();
    // מירכוז: סקיצה קיימת ← הישויות שלה; סקיצה חדשה על פאה ← הפאה; אחרת ← הגוף או סביב הראשית
    let pts = [];
    const skd = new Sketch(JSON.parse(JSON.stringify(feat.data)));
    for (const e of skd.entities) if (!e.ref) for (const [x, y] of skd.polyline(e, 24)) pts.push(toWorld(frame, x, y));
    if (!pts.length && this._focusPts) pts = this._focusPts;
    if (!pts.length && this.view.bodyMesh) { const b = new THREE.Box3().setFromObject(this.view.bodyMesh); for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) pts.push([x, y, z]); }
    if (!pts.length) pts = [toWorld(frame, -60, -60), toWorld(frame, 60, 60)];
    this._focusPts = null;
    this.view.normalToFit(frame, pts);
    setTimeout(() => { const bb = this.skm && this.skm.sk.bbox(); if (bb && this.skm) { /* שומרים את הזום הקיים */ } }, 0);
    this.skm.showProps();
    if (this._pendingTool) { const tl = this._pendingTool; this._pendingTool = null; setTimeout(() => { if (this.skm) { this.skm.setTool(tl); this.renderCmd(); this.renderDock && this.renderDock(); } }, 0); }
  }
  exitSketch(save, silent) {
    const s = this.skm; if (!s) return;
    s.cancelTool();
    this.skm = null;
    this.closePM(true);
    let createdId = null;
    if (save) {
      s.sk.solve(); s.sk.analyze();
      s.feat.status = s.sk.status.state;
      const has = s.sk.entities.length > 0;
      if (s.isNew) {
        if (has) { this.pushUndo(); this.insertFeature(s.feat); createdId = s.feat.id; }
      } else {
        this.pushUndo();
        const i = this.doc.features.findIndex((f) => f.id === s.feat.id);
        this.doc.features[i] = s.feat;
      }
    }
    this.view.clear('active'); this.view.beginLabels('sk'); this.view.endLabels('sk');
    this.tab = s.pending ? 'features' : this.tab;
    this.rebuildAll();
    this.saveCur();
    if (silent) return;
    if (createdId) {
      this.sel = [{ kind: 'feat', id: createdId }];
      this.lastSketch = createdId;
      this.refresh();
      if (s.pending) { const p = s.pending; setTimeout(() => (p.cmd === 'extrude' ? this.cmdExtrude(p.op) : this.cmdRevolve(p.op)), 0); }
    }
  }
  skTool(name) {
    if (!this.skm) { this._pendingTool = name; this.cmdSketch(); return; }
    this.skm.setTool(this.skm.tool === name ? null : name);
    this.renderCmd();
  }

  // ================= מנהל מאפיינים (PropertyManager) =================
  openPM(pm) {
    this.closePM(true);
    this.pm = pm;
    pm.boxes = pm.boxes || [];
    if (!pm.active && pm.boxes.length) pm.active = pm.boxes.find((b) => !b.items.length)?.key || pm.boxes[0].key;
    this.renderPM();
    this.leftTab('pm');
    this.renderCorner();
    this.renderFlyout();
    this.schedulePreview();
  }
  closePM(silent) {
    if (!this.pm) return;
    const pm = this.pm;
    this.pm = null;
    this.wantPlanes = false;
    clearTimeout(this._pvT);
    this.view.clear('preview');
    if (pm.onClose) pm.onClose();
    if (pm.prefix) { freeResult(pm.prefix); }
    $('#pm').innerHTML = '';
    this.leftTab('tree');
    this.setMsg('');
    if (!silent) { this.showBody(); this.refresh(); } else { this.renderCorner(); this.renderFlyout(); }
  }
  pmOk() { const pm = this.pm; if (!pm) return; if (pm.noOk) { this.closePM(); return; } if (pm.onOk && pm.onOk() === false) return; this.closePM(); }
  pmCancel() { const pm = this.pm; if (!pm) return; if (pm.onCancel) pm.onCancel(); this.closePM(); }
  pmSelect(item) {
    const pm = this.pm; if (!pm) return false;
    if (pm.onSelect && pm.onSelect(item)) { this.renderPM(); this.refreshScene(); this.schedulePreview(); return true; }
    let box = pm.boxes.find((b) => b.key === pm.active);
    if (!box) return false;
    let conv = box.convert ? box.convert(item) : item;
    // אם התיבה הפעילה כבר מלאה ויש תיבה ריקה שמתאימה לפריט — הוא הולך לשם (למשל פאה ← פיצ'רים אחרי שנבחר קו כיוון)
    if (conv && box.items.length) {
      for (const b of pm.boxes) { if (b === box || b.items.length || !b.convert) continue; const c2 = b.convert(item); if (c2) { box = b; conv = c2; pm.active = b.key; break; } }
    }
    if (!conv) {
      // ניתוב חכם: הפריט שייך לתיבה אחרת (למשל קו כיוון כשהתיבה הפעילה היא פיצ'רים)
      for (const b of pm.boxes) { if (b === box || !b.convert) continue; const c2 = b.convert(item); if (c2) { box = b; conv = c2; pm.active = b.key; break; } }
      if (!conv) return true;
    }
    const sig = (a) => JSON.stringify([a.kind, a.id, a.which, a.seg, a.face, a.axis, a.ent, a.label]);
    const i = box.multi ? box.items.findIndex((a) => sig(a) === sig(conv)) : -1;
    // בתיבת בחירה יחידה (כיוון/ציר/מישור) הקשה תמיד מחליפה — לא מוחקת
    if (i >= 0) box.items.splice(i, 1);
    else if (box.multi) box.items.push(conv); else box.items = [conv];
    if (box.onChange) box.onChange(box.items);
    if (!box.multi && box.items.length && box.next) pm.active = box.next;
    // אחרי בחירת פיצ'ר ראשון — עוברים אוטומטית לתיבה הריקה הבאה
    if (box.multi && box.autoNext && box.items.length === 1 && i < 0) { const nb = pm.boxes.find((b) => b.key === box.autoNext); if (nb) pm.active = nb.key; }
    this.renderPM(); this.refreshScene(); this.schedulePreview();
    return true;
  }
  renderPM() {
    const pm = this.pm; const el = $('#pm'); if (!pm || !el) return;
    el.innerHTML = '';
    el.append(h('div', { cls: 'pm-h' }, h('span', { cls: 'pm-ic', html: ICONS[pm.icon] || '' }), h('span', { cls: 'pm-t', dir: 'auto' }, pm.title)));
    const btns = h('div', { cls: 'pm-btns' });
    if (!pm.noOk) btns.append(h('button', { cls: 'pmb ok', title: t('ok'), onclick: () => this.pmOk(), html: ICONS.ok }));
    btns.append(h('button', { cls: 'pmb no', title: t('cancel'), onclick: () => this.pmCancel(), html: ICONS.cancel }));
    el.append(btns);
    if (pm.msg) el.append(h('div', { cls: 'pm-msg', dir: 'auto' }, pm.msg));
    const content = pm.render ? pm.render() : [];
    for (const c of content) if (c) el.append(c);
  }
  // רכיבי PM
  group(title, ...kids) {
    const g = h('div', { cls: 'pg' });
    const head = h('button', { cls: 'pg-h', onclick: () => g.classList.toggle('closed') }, h('span', { cls: 'pg-t', dir: 'auto' }, title), h('span', { cls: 'pg-c' }));
    g.append(head, h('div', { cls: 'pg-b' }, ...kids.flat().filter(Boolean)));
    return g;
  }
  num(label, value, onChange, opts = {}) {
    const inp = h('input', { type: 'text', inputmode: 'none', value: fmt(value, 3), dir: 'ltr' });
    const clamp = (v) => { if (opts.min !== undefined) v = Math.max(opts.min, v); if (opts.max !== undefined) v = Math.min(opts.max, v); if (opts.int) v = Math.round(v); return v; };
    const set = (v) => { if (!Number.isFinite(v)) return; v = clamp(v); inp.value = fmt(v, 3); onChange(v); this.schedulePreview(); };
    const live = (v) => { if (!Number.isFinite(v)) return; onChange(clamp(v)); this.schedulePreview(); };
    inp.addEventListener('change', () => set(evalNum(inp.value)));
    inp.addEventListener('click', () => this.openNumpad(inp, live, set, opts));
    inp.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp') { e.preventDefault(); set(evalNum(inp.value) + (opts.step || 1)); } if (e.key === 'ArrowDown') { e.preventDefault(); set(evalNum(inp.value) - (opts.step || 1)); } });
    inp.addEventListener('focus', () => setTimeout(() => inp.select(), 0));
    return h('div', { cls: 'prow' }, opts.icon ? h('span', { cls: 'pri', html: ICONS[opts.icon] }) : null, h('label', { dir: 'auto' }, label),
      h('div', { cls: 'spin' }, inp, h('span', { cls: 'unit' }, opts.unit ?? 'mm'),
        h('div', { cls: 'sb' }, h('button', { onclick: () => set(evalNum(inp.value) + (opts.step || 1)) }, '▲'), h('button', { onclick: () => set(evalNum(inp.value) - (opts.step || 1)) }, '▼'))));
  }
  // מקלדת מספרים צפה לשדות מספר (בלי מקלדת המערכת)
  openNumpad(inp, live, set, opts = {}) {
    // הערך מוחל רק בלחיצה על ✓. סגירה בלי ✓ מחזירה את הערך הקודם
    this.closePopups();
    let fresh = true, done = false;
    const orig = inp.value;
    const press = (k) => {
      if (k === 'ok') { done = true; set(evalNum(inp.value)); this.closePopups(); return; }
      if (k === 'back') { inp.value = fresh ? '' : inp.value.slice(0, -1); fresh = false; return; }
      if (k === 'clr') { inp.value = ''; fresh = false; return; }
      if (k === 'neg') { inp.value = inp.value.startsWith('-') ? inp.value.slice(1) : '-' + inp.value; fresh = false; return; }
      if (fresh) { inp.value = ''; fresh = false; }
      if (k === '.' && (inp.value.includes('.') || opts.int)) return;
      inp.value += k;
    };
    const pad = h('div', { cls: 'numpad' });
    for (const k of ['7', '8', '9', 'back', '4', '5', '6', 'clr', '1', '2', '3', 'neg', '0', '.', 'ok']) {
      const b = h('button', { cls: 'np' + (k === 'ok' ? ' np-ok' : '') + (['back', 'clr', 'neg'].includes(k) ? ' np-fn' : ''), html: k === 'ok' ? ICONS.ok : null }, k === 'ok' ? null : ({ back: '⌫', clr: 'C', neg: '±' }[k] ?? k));
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(k); });
      pad.append(b);
    }
    const r = inp.getBoundingClientRect();
    const anchor = { getBoundingClientRect: () => ({ left: r.right + 50, right: r.right + 50, top: r.top - 10, bottom: r.top - 10 }) };
    const m = this.popup(anchor, [{ el: pad }], 'numpop');
    inp.classList.add('np-active');
    const obs = new MutationObserver(() => { if (!m.isConnected) { inp.classList.remove('np-active'); if (!done) inp.value = orig; obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
    void live;
  }
  sel_(label, options, value, onChange, ic) {
    const s = h('select', { onchange: (e) => { onChange(e.target.value); this.schedulePreview(); } }, ...options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
    return h('div', { cls: 'prow' }, ic ? h('button', { cls: 'pri btn-ic', title: t('reverse'), onclick: ic.fn, html: ICONS[ic.icon] }) : null, label ? h('label', {}, label) : null, s);
  }
  check(label, value, onChange) {
    const c = h('input', { type: 'checkbox', checked: value, onchange: (e) => { onChange(e.target.checked); this.schedulePreview(); } });
    return h('label', { cls: 'pchk', dir: 'auto' }, c, h('span', {}, label));
  }
  selBox(box) {
    const pm = this.pm;
    const el = h('div', { cls: 'selbox' + (pm.active === box.key ? ' active' : ''), onclick: () => { pm.active = box.key; this.renderPM(); this.refreshScene(); } });
    if (!box.items.length) el.append(h('div', { cls: 'sb-empty', dir: 'auto' }, box.hint || ''));
    for (const it of box.items) {
      el.append(h('div', { cls: 'sb-i', dir: 'auto' }, h('span', {}, this.itemLabel(it)), h('button', { cls: 'sb-x', onclick: (e) => { e.stopPropagation(); box.items.splice(box.items.indexOf(it), 1); if (box.onChange) box.onChange(box.items); this.renderPM(); this.refreshScene(); this.schedulePreview(); } }, '✕')));
    }
    return h('div', { cls: 'prow col' }, box.label ? h('label', { cls: 'sbl', dir: 'auto' }, h('span', { html: ICONS[box.icon] || '' }), box.label) : null, el);
  }
  itemLabel(it) {
    if (it.kind === 'std') return t(it.which);
    if (it.kind === 'feat') return featureById(this.doc, it.id)?.name || '?';
    if (it.kind === 'face') return (getLang() === 'he' ? 'פאה' : 'Face') + '<' + (it.face + 1) + '>';
    if (it.kind === 'edge') return (getLang() === 'he' ? 'צלע' : 'Edge') + '<' + (it.seg + 1) + '>';
    if (it.kind === 'axis') return t('axis' + it.axis.toUpperCase());
    if (it.kind === 'dir') return it.label || (getLang() === 'he' ? 'כיוון' : 'Direction');
    return '?';
  }
  schedulePreview() {
    if (!this.pm || !this.pm.preview) return;
    clearTimeout(this._pvT);
    this._pvT = setTimeout(() => { if (this.pm && this.pm.preview) this.pm.preview(); }, 90);
  }
  // תצוגה מקדימה גנרית: בונה עד המיקום ומוסיף את הפיצ'ר
  previewFeature(feat, insertIdx) {
    const pm = this.pm;
    if (!pm.prefix) pm.prefix = rebuild(this.doc, { upto: insertIdx });
    const res = rebuild(this.doc, { upto: insertIdx, extra: feat });
    const err = res.errors.get(feat.id);
    pm.lastErr = err || null;
    const errEl = $('#pm .pm-err'); if (errEl) errEl.remove();
    if (err) { $('#pm')?.insertBefore(h('div', { cls: 'pm-err', dir: 'auto' }, this.errText(err)), $('#pm .pm-msg')?.nextSibling || $('#pm .pm-btns').nextSibling); }
    const isCut = res.previewTools && res.previewTools.some((x) => x.op === 'cut');
    const showRes = isCut || ['fillet', 'chamfer', 'move', 'combine', 'shell'].includes(feat.type);
    this.showBody(showRes ? res.body : pm.prefix.body);
    this.view.setPreview(['fillet', 'chamfer', 'move', 'combine', 'shell'].includes(feat.type) ? [] : res.previewTools);
    freeResult(res);
  }
  sketchItemOK(it) {
    if (it.kind !== 'feat') return null;
    const f = featureById(this.doc, it.id);
    if (!f) return null;
    if (f.type === 'sketch') return { kind: 'feat', id: f.id };
    if (f.sketch) return { kind: 'feat', id: f.sketch };
    return null;
  }

  // ---------- שיחול ----------
  cmdExtrude(op) {
    if (this.skm) { this.exitSketch(true); }
    const s = this.sel.find((x) => x.kind === 'feat' && featureById(this.doc, x.id)?.type === 'sketch');
    let skId = s ? s.id : null;
    if (!skId && this.lastSketch && featureById(this.doc, this.lastSketch) && !this.res.consumed.has(this.lastSketch) && this.doc.features[this.doc.features.length - 1]?.id === this.lastSketch) skId = this.lastSketch;
    if (!skId) {
      const ref = this.selPlaneRef();
      if (ref) { this.startSketch(ref, { cmd: 'extrude', op }); return; }
    }
    const onFace = skId && featureById(this.doc, skId)?.ref?.kind === 'frame';
    const f = { id: this.newId(), type: 'extrude', op, name: this.newName(op === 'cut' ? 'cut' : 'extrude'), sketch: skId, end: op === 'cut' ? (onFace ? 'through' : 'throughBoth') : 'blind', depth: 10, rev: false, dir2: false, end2: 'blind', depth2: 10 };
    this.extrudePM(f, true);
  }
  maybeTilt(sketchId) {
    // אם מסתכלים ישר על הסקיצה — מסובבים למבט טרימטרי כדי לראות את התצוגה המקדימה
    const fr = sketchId && this.res.frames.get(sketchId);
    const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.view.camera.quaternion);
    const n = fr ? fr.n : null;
    if (!n || Math.abs(dir.x * n[0] + dir.y * n[1] + dir.z * n[2]) > 0.97) { this.pushView(); this.view.setView('trimetric'); }
  }
  extrudePM(f, isNew) {
    if (f.sketch) this.maybeTilt(f.sketch);
    const insertIdx = isNew ? (this.doc.rollback ?? this.doc.features.length) : this.doc.features.findIndex((x) => x.id === f.id);
    const skBox = { key: 'sk', label: t('profile'), icon: 'sketch', accepts: ['sketch'], items: f.sketch ? [{ kind: 'feat', id: f.sketch }] : [], hint: t('pickSketch'), convert: (it) => this.sketchItemOK(it), onChange: (items) => { f.sketch = items[0]?.id || null; this.pm.showSketch = f.sketch; } };
    const ends = [['blind', t('blind')], ['through', t('through')], ['throughBoth', t('throughBoth')], ['mid', t('mid')]];
    this.openPM({
      title: t(f.op === 'cut' ? 'cut' : 'extrude'), icon: f.op === 'cut' ? 'cut' : 'extrude', feat: f, boxes: [skBox], showSketch: f.sketch,
      msg: f.sketch ? null : t('pickSketch') + ' ' + t('sketchFrom'),
      onSelect: (it) => {
        // בחירת מישור/פאה בלי סקיצה = פתיחת סקיצה חדשה
        if (!f.sketch && (it.kind === 'std' || it.kind === 'face' || (it.kind === 'feat' && featureById(this.doc, it.id)?.type === 'plane'))) {
          this.sel = [it]; const ref = this.selPlaneRef(); if (ref && isNew) { this.closePM(true); this.startSketch(ref, { cmd: 'extrude', op: f.op }); return true; }
        }
        return false;
      },
      render: () => [
        this.group(t('from'), h('div', { cls: 'prow' }, h('select', { disabled: true }, h('option', {}, t('sketchPlane'))))),
        this.group(t('dir1'),
          this.sel_(null, ends, f.end, (v) => { f.end = v; this.renderPM(); }, { icon: 'reverse', fn: () => { f.rev = !f.rev; this.schedulePreview(); } }),
          f.end !== 'through' && f.end !== 'throughBoth' ? this.num('D1', f.depth, (v) => (f.depth = v), { min: 0.001, icon: 'smartDim' }) : null),
        f.end !== 'mid' && f.end !== 'throughBoth' ? this.group(t('dir2'), this.check(t('dir2'), !!f.dir2, (v) => { f.dir2 = v; this.renderPM(); }),
          f.dir2 ? this.sel_(null, ends.slice(0, 2), f.end2, (v) => { f.end2 = v; this.renderPM(); }) : null,
          f.dir2 && f.end2 !== 'through' ? this.num('D2', f.depth2, (v) => (f.depth2 = v), { min: 0.001, icon: 'smartDim' }) : null) : null,
        this.group(t('profile'), this.selBox(skBox)),
        f.op !== 'cut' ? this.group(t('merge'), this.check(t('merge'), !f.newBody, (v) => (f.newBody = !v))) : null,
      ],
      preview: () => { if (f.sketch) this.previewFeature(f, insertIdx); else { this.view.clear('preview'); this.showBody(); } },
      onOk: () => {
        if (!f.sketch) { this.toast(t('pickSketch')); return false; }
        this.pushUndo();
        if (isNew) this.insertFeature(f); else this.doc.features[insertIdx] = f;
        this.sel = []; this.lastSketch = null;
        setTimeout(() => { this.rebuildAll(); this.saveCur(); }, 0);
      },
    });
  }
  // ---------- סיבוב ----------
  cmdRevolve(op) {
    if (this.skm) this.exitSketch(true);
    const s = this.sel.find((x) => x.kind === 'feat' && featureById(this.doc, x.id)?.type === 'sketch');
    let skId = s ? s.id : null;
    if (!skId && this.lastSketch && featureById(this.doc, this.lastSketch) && !this.res.consumed.has(this.lastSketch)) skId = this.lastSketch;
    if (!skId) { const ref = this.selPlaneRef(); if (ref) { this.startSketch(ref, { cmd: 'revolve', op }); return; } }
    const f = { id: this.newId(), type: 'revolve', op, name: this.newName(op === 'cut' ? 'revcut' : 'revolve'), sketch: skId, axis: null, angle: 360, rev: false, mid: false };
    this.revolvePM(f, true);
  }
  revolvePM(f, isNew) {
    if (f.sketch) this.maybeTilt(f.sketch);
    const insertIdx = isNew ? (this.doc.rollback ?? this.doc.features.length) : this.doc.features.findIndex((x) => x.id === f.id);
    const skBox = { key: 'sk', label: t('profile'), icon: 'sketch', accepts: ['sketch'], items: f.sketch ? [{ kind: 'feat', id: f.sketch }] : [], hint: t('pickSketch'), convert: (it) => this.sketchItemOK(it), onChange: (items) => { f.sketch = items[0]?.id || null; this.pm.showSketch = f.sketch; } };
    const axisOptions = () => {
      const sf = featureById(this.doc, f.sketch); if (!sf) return [['', '—']];
      const sk = new Sketch(sf.data);
      const lines = sk.entities.filter((e) => e.t === 'line');
      lines.sort((a, b) => (b.cons ? 1 : 0) - (a.cons ? 1 : 0));
      return [['', getLang() === 'he' ? 'קו מרכז ראשון (אוטומטי)' : 'First centerline (auto)'], ...lines.map((e, i) => [e.id, `${e.cons ? t('centerline') : t('line')} ${i + 1}`])];
    };
    this.openPM({
      title: t(f.op === 'cut' ? 'revcut' : 'revolve'), icon: f.op === 'cut' ? 'revcut' : 'revolve', feat: f, boxes: [skBox], showSketch: f.sketch,
      render: () => [
        this.group(t('axis'), this.sel_(null, axisOptions(), f.axis || '', (v) => { f.axis = v || null; })),
        this.group(t('dir1'),
          this.sel_(null, [['one', t('oneDir')], ['mid', t('mid')]], f.mid ? 'mid' : 'one', (v) => { f.mid = v === 'mid'; }, { icon: 'reverse', fn: () => { f.rev = !f.rev; this.schedulePreview(); } }),
          this.num(t('angle'), f.angle, (v) => (f.angle = v), { min: 0.1, max: 360, unit: '°', step: 15 })),
        this.group(t('profile'), this.selBox(skBox)),
      ],
      preview: () => { if (f.sketch) this.previewFeature(f, insertIdx); },
      onOk: () => {
        if (!f.sketch) { this.toast(t('pickSketch')); return false; }
        this.pushUndo();
        if (isNew) this.insertFeature(f); else this.doc.features[insertIdx] = f;
        this.sel = []; this.lastSketch = null;
        setTimeout(() => { this.rebuildAll(); this.saveCur(); }, 0);
      },
    });
  }
  // ---------- רדיוס / שיפוע ----------
  cmdEdgeFeat(type) {
    if (this.skm) this.exitSketch(true);
    const edges = this.sel.filter((s) => s.kind === 'edge');
    const f = { id: this.newId(), type, name: this.newName(type), edges: edges.map((e) => e.edge) };
    if (type === 'fillet') f.r = 2; else f.d = 1;
    this.edgePM(f, true, edges);
  }
  edgePM(f, isNew, picked) {
    const insertIdx = isNew ? (this.doc.rollback ?? this.doc.features.length) : this.doc.features.findIndex((x) => x.id === f.id);
    const box = { key: 'edges', label: t('edges'), icon: f.type, accepts: ['edge'], multi: true, hint: t('pickEdges'),
      items: (picked && picked.length ? picked.map((e) => ({ ...e })) : (f.edges || []).map((e, i) => ({ kind: 'edge', seg: i, edge: e, pos: this.edgePositions(e) }))),
      onChange: (items) => { f.edges = items.map((i) => i.edge); } };
    if (!isNew) {
      // מציגים את הגוף לפני הפיצ'ר כדי לבחור צלעות
    }
    this.sel = [];
    this.openPM({
      title: t(f.type), icon: f.type, feat: f, boxes: [box], msg: t('pickEdges'),
      render: () => [
        this.group(t(f.type === 'fillet' ? 'itemsToFillet' : 'itemsToChamfer'),
          f.type === 'fillet' ? this.num(t('radius'), f.r, (v) => (f.r = v), { min: 0.01, icon: 'fillet', step: 0.5 }) : this.num(t('distance'), f.d, (v) => (f.d = v), { min: 0.01, icon: 'chamfer', step: 0.5 }),
          this.selBox(box)),
      ],
      preview: () => { if (f.edges && f.edges.length) this.previewFeature(f, insertIdx); else { this.view.clear('preview'); if (this.pm.prefix) this.showBody(this.pm.prefix.body); } },
      onOk: () => {
        if (!f.edges || !f.edges.length) { this.toast(t('pickEdges')); return false; }
        this.pushUndo();
        if (isNew) this.insertFeature(f); else this.doc.features[insertIdx] = f;
        setTimeout(() => { this.rebuildAll(); this.saveCur(); }, 0);
      },
    });
    if (!isNew) { this.pm.prefix = rebuild(this.doc, { upto: insertIdx }); this.showBody(this.pm.prefix.body); }
  }
  // ---------- מערכים ומראה ----------
  dirConvert(it, circular) {
    if (it.kind === 'skline') return { kind: 'dir', ent: it.ent, pos: it.pos, label: it.label, v: { kind: 'line', o: it.a, d: v3.sub(it.b, it.a), pt: v3.mul(v3.add(it.a, it.b), 0.5), skline: true } };
    if (it.kind === 'edge') {
      const e = it.edge;
      if (e.kind === 'line') return { kind: 'dir', seg: it.seg, pos: it.pos, label: this.itemLabel(it), axis: null, v: { kind: 'line', o: e.a, d: v3.sub(e.b, e.a), pt: edgePoint(e) } };
      if (circular) return { kind: 'dir', seg: it.seg, pos: it.pos, label: this.itemLabel(it), v: { kind: 'line', o: e.c, d: e.ax, pt: edgePoint(e) } };
      return null;
    }
    if (it.kind === 'face' && it.info.planar) return { kind: 'dir', face: it.face, label: this.itemLabel(it), v: { kind: 'line', o: it.point, d: it.info.normal, pt: it.point, face: true } };
    return null;
  }
  featsBox(f, label) {
    const box = { key: 'feats', label, icon: f.type, accepts: ['sketch', 'face'], multi: true, items: (f.feats || []).map((id) => ({ kind: 'feat', id })), hint: getLang() === 'he' ? 'בחר פיצ\'ר בעץ או הקש על פאה שלו במודל' : 'Select a feature in the tree or tap one of its faces',
      convert: (it) => { if (it.kind === 'face') { const fid = this.featureAtFace(it); return fid ? { kind: 'feat', id: fid } : null; } if (it.kind !== 'feat') return null; const x = featureById(this.doc, it.id); if (!x || ['sketch', 'plane'].includes(x.type)) { const p = this.doc.features.find((y) => y.sketch === it.id); return p ? { kind: 'feat', id: p.id } : null; } return { kind: 'feat', id: x.id }; },
      onChange: (items) => { f.feats = items.map((i) => i.id); } };
    return box;
  }
  // איזה פיצ'ר יצר את הפאה שהוקשה (לפי הכלי שמכיל את נקודת הפגיעה)
  featureAtFace(it) {
    if (!this.res || !it.point) return null;
    const p = it.point; const upto = this.doc.rollback ?? this.doc.features.length;
    const list = this.doc.features.slice(0, upto).filter((f) => !f.suppressed && ['extrude', 'revolve', 'fillet', 'chamfer'].includes(f.type)).reverse();
    for (const f of list) {
      for (const tl of this.res.tools.get(f.id) || []) {
        const b = tl.tool.boundingBox(); const eps = 1e-3 * Math.max(1, ...b.max.map((v, i) => v - b.min[i]));
        if (p.every((v, i) => v >= b.min[i] - eps && v <= b.max[i] + eps)) return f.id;
      }
    }
    return null;
  }
  cmdPattern(type) {
    if (this.skm) this.exitSketch(true);
    const seeds = this.sel.filter((s) => s.kind === 'feat' && !['sketch', 'plane'].includes(featureById(this.doc, s.id)?.type)).map((s) => s.id);
    // קו שצויר זה עתה (סקיצה נבחרת או האחרונה עם קו בודד/קו מרכז) משמש אוטומטית ככיוון/ציר
    let lineDir = null;
    const cand = [...this.sel.filter((s) => s.kind === 'feat').map((s) => s.id), this.lastSketch].filter(Boolean);
    for (const id of cand) {
      const sf = featureById(this.doc, id); if (!sf || sf.type !== 'sketch') continue;
      const sk = this.res.sketches.get(id), fr = this.res.frames.get(id); if (!sk || !fr) continue;
      const lines = sk.entities.filter((e) => e.t === 'line' && !e.ref);
      if (!lines.length || this.res.consumed.has(id)) continue;
      const e = lines.find((x) => x.cons) || lines[0];
      const A = sk.pt(e.a), B = sk.pt(e.b); const a = toWorld(fr, A.x, A.y), b2 = toWorld(fr, B.x, B.y);
      lineDir = { kind: 'line', o: a, d: v3.sub(b2, a), pt: v3.mul(v3.add(a, b2), 0.5), skline: true, label: `${sf.name} / ${e.cons ? t('centerline') : t('line')}` };
      break;
    }
    const f = type === 'lpattern'
      ? { id: this.newId(), type, name: this.newName(type), feats: seeds, dir: lineDir || { kind: 'axis', name: 'x' }, spacing: 20, count: 3, rev: false, dir2on: false, dir2: { kind: 'axis', name: 'z' }, spacing2: 20, count2: 2, rev2: false }
      : { id: this.newId(), type, name: this.newName(type), feats: seeds, axis: lineDir || { kind: 'axis', name: 'y' }, angle: 360, count: 4, equal: true, rev: false };
    if (lineDir) this.toast((getLang() === 'he' ? 'הכיוון נקבע לפי הקו: ' : 'Direction set from line: ') + lineDir.label, 2500);
    this.patternPM(f, true);
  }
  patternPM(f, isNew) {
    const insertIdx = isNew ? (this.doc.rollback ?? this.doc.features.length) : this.doc.features.findIndex((x) => x.id === f.id);
    const featsBox = this.featsBox(f, t('featsToPattern')); featsBox.autoNext = 'd1';
    const lin = f.type === 'lpattern';
    const dirItem = (d) => (d.kind === 'axis' ? { kind: 'axis', axis: d.name } : { kind: 'dir', label: d.label || (getLang() === 'he' ? 'צלע' : 'Edge'), v: d, pos: d.o && d.d ? [...d.o, ...v3.add(d.o, d.d)] : undefined });
    const mkDirBox = (key, field) => ({ key, label: lin ? t('direction') : t('axis'), icon: 'refGeom', accepts: ['skline', 'edge', 'face'], items: f[field] ? [dirItem(f[field])] : [], hint: lin ? t('selectDir') : t('selectAxis'),
      convert: (it) => this.dirConvert(it, !lin), onChange: (items) => { const it = items[0]; f[field] = it ? (it.kind === 'axis' ? { kind: 'axis', name: it.axis } : { ...it.v, label: it.label }) : null; } });
    const d1 = mkDirBox('d1', lin ? 'dir' : 'axis');
    const d2 = lin ? mkDirBox('d2', 'dir2') : null;
    const axisBtns = (box, field) => h('div', { cls: 'prow axbtns' }, ...['x', 'y', 'z'].map((a) => h('button', { cls: 'btn sm' + (f[field]?.kind === 'axis' && f[field].name === a ? ' on' : ''), onclick: () => { f[field] = { kind: 'axis', name: a }; box.items = [{ kind: 'axis', axis: a }]; this.renderPM(); this.schedulePreview(); } }, t('axis' + a.toUpperCase()))));
    this.openPM({
      title: t(f.type), icon: f.type, feat: f, boxes: [featsBox, d1, ...(d2 ? [d2] : [])], active: f.feats.length ? 'd1' : 'feats', showAllSketches: true,
      render: () => [
        this.group(lin ? t('dir1') : t('parameters'), this.selBox(d1), axisBtns(d1, lin ? 'dir' : 'axis'),
          h('div', { cls: 'prow' }, h('button', { cls: 'btn sm', onclick: () => { f.rev = !f.rev; this.schedulePreview(); }, html: ICONS.reverse + ' ' + t('reverse') })),
          lin ? this.num(t('spacing'), f.spacing, (v) => (f.spacing = v), { icon: 'smartDim' }) : this.num(t('angle'), f.angle, (v) => (f.angle = v), { unit: '°', min: 0.1, max: 360, step: 15 }),
          this.num(t('instances'), f.count, (v) => (f.count = v), { unit: '', min: lin ? 1 : 2, int: true }),
          !lin ? this.check(t('equalSpacing'), f.equal !== false, (v) => (f.equal = v)) : null),
        lin ? this.group(t('dir2'), this.check(t('dir2'), f.dir2on, (v) => { f.dir2on = v; this.renderPM(); }),
          f.dir2on ? [this.selBox(d2), axisBtns(d2, 'dir2'), h('div', { cls: 'prow' }, h('button', { cls: 'btn sm', onclick: () => { f.rev2 = !f.rev2; this.schedulePreview(); }, html: ICONS.reverse + ' ' + t('reverse') })),
            this.num(t('spacing'), f.spacing2, (v) => (f.spacing2 = v), {}), this.num(t('instances'), f.count2, (v) => (f.count2 = v), { unit: '', min: 1, int: true })] : null) : null,
        this.group(t('featsToPattern'), this.selBox(featsBox)),
      ],
      preview: () => { if (f.feats.length) this.previewFeature(f, insertIdx); },
      onOk: () => {
        if (!f.feats.length) { this.toast(t('errNoSeed')); return false; }
        this.pushUndo();
        if (isNew) this.insertFeature(f); else this.doc.features[insertIdx] = f;
        setTimeout(() => { this.rebuildAll(); this.saveCur(); }, 0);
      },
    });
  }
  cmdMirror() {
    if (this.skm) this.exitSketch(true);
    const seeds = this.sel.filter((s) => s.kind === 'feat' && !['sketch', 'plane'].includes(featureById(this.doc, s.id)?.type)).map((s) => s.id);
    const f = { id: this.newId(), type: 'mirror', name: this.newName('mirror'), feats: seeds, plane: this.selPlaneRef() };
    this.mirrorPM(f, true);
  }
  mirrorPM(f, isNew) {
    const insertIdx = isNew ? (this.doc.rollback ?? this.doc.features.length) : this.doc.features.findIndex((x) => x.id === f.id);
    const featsBox = this.featsBox(f, t('featsToMirror'));
    const refItem = (r) => (r.kind === 'std' ? { kind: 'std', which: r.which } : r.kind === 'feat' ? { kind: 'feat', id: r.id } : { kind: 'face', face: 0, frame: r.frame });
    const plBox = { key: 'pl', label: t('mirrorPlane'), icon: 'plane', accepts: ['plane', 'face'], items: f.plane ? [refItem(f.plane)] : [], hint: t('mirrorPlane'), next: 'feats',
      convert: (it) => (it.kind === 'std' || (it.kind === 'feat' && featureById(this.doc, it.id)?.type === 'plane') || (it.kind === 'face' && it.frame) ? it : null),
      onChange: (items) => { const it = items[0]; f.plane = !it ? null : it.kind === 'std' ? { kind: 'std', which: it.which } : it.kind === 'feat' ? { kind: 'feat', id: it.id } : { kind: 'frame', frame: it.frame }; } };
    this.wantPlanes = true;
    this.openPM({
      title: t('mirror'), icon: 'mirror', feat: f, boxes: [plBox, featsBox], active: f.plane ? 'feats' : 'pl',
      onClose: () => { this.wantPlanes = false; },
      render: () => [this.group(t('mirrorPlane'), this.selBox(plBox)), this.group(t('featsToMirror'), this.selBox(featsBox))],
      preview: () => { if (f.feats.length && f.plane) this.previewFeature(f, insertIdx); },
      onOk: () => {
        if (!f.plane || !f.feats.length) { this.toast(t('errNoSeed')); return false; }
        this.pushUndo();
        if (isNew) this.insertFeature(f); else this.doc.features[insertIdx] = f;
        setTimeout(() => { this.rebuildAll(); this.saveCur(); }, 0);
      },
    });
    this.refreshScene();
  }
  // ---------- מישור ייחוס ----------
  cmdPlane() {
    if (this.skm) this.exitSketch(true);
    const f = { id: this.newId(), type: 'plane', name: this.newName('plane'), ref: this.selPlaneRef(), offset: 10, flip: false };
    this.planePM(f, true);
  }
  planePM(f, isNew) {
    const insertIdx = isNew ? (this.doc.rollback ?? this.doc.features.length) : this.doc.features.findIndex((x) => x.id === f.id);
    const refItem = (r) => (r.kind === 'std' ? { kind: 'std', which: r.which } : r.kind === 'feat' ? { kind: 'feat', id: r.id } : { kind: 'face', face: 0, frame: r.frame });
    const box = { key: 'ref', label: t('refs'), icon: 'plane', accepts: ['plane', 'face'], items: f.ref ? [refItem(f.ref)] : [], hint: t('pickPlane'),
      convert: (it) => (it.kind === 'std' || (it.kind === 'feat' && featureById(this.doc, it.id)?.type === 'plane') || (it.kind === 'face' && it.frame) ? it : null),
      onChange: (items) => { const it = items[0]; f.ref = !it ? null : it.kind === 'std' ? { kind: 'std', which: it.which } : it.kind === 'feat' ? { kind: 'feat', id: it.id } : { kind: 'frame', frame: it.frame }; } };
    this.wantPlanes = true;
    const draw = () => {
      // תצוגה מקדימה של המישור
      this.view.clear('preview');
      if (!f.ref) return;
      const pre = this.pm.prefix || (this.pm.prefix = rebuild(this.doc, { upto: insertIdx }));
      const base = refFrame(this.doc, f.ref, pre.frames); if (!base) return;
      const n = f.flip ? v3.mul(base.n, -1) : base.n;
      const fr = { o: v3.add(base.o, v3.mul(base.n, (f.flip ? -1 : 1) * (f.offset || 0))), u: base.u, v: base.v, n };
      const s = this.modelSize() * 0.6;
      const c = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([x, y]) => toWorld(fr, x, y));
      this.view.groups.preview.add(this.view.segs([...c[0], ...c[1], ...c[1], ...c[2], ...c[2], ...c[3], ...c[3], ...c[0]], 0xd09000, 2.4, {}));
      this.view.render();
    };
    this.openPM({
      title: t('plane'), icon: 'plane', feat: f, boxes: [box],
      onClose: () => { this.wantPlanes = false; },
      render: () => [this.group(t('refs'), this.selBox(box), this.num(t('offset'), f.offset, (v) => (f.offset = v), { icon: 'smartDim' }), this.check(t('flip'), f.flip, (v) => (f.flip = v)))],
      preview: draw,
      onOk: () => {
        if (!f.ref) { this.toast(t('pickPlane')); return false; }
        f.offset = (f.flip ? -1 : 1) * Math.abs(f.offset); f.flip = false;
        this.pushUndo();
        if (isNew) this.insertFeature(f); else this.doc.features[insertIdx] = f;
        setTimeout(() => { this.rebuildAll(); this.saveCur(); }, 0);
      },
    });
    this.refreshScene();
  }
  editFeature(id) {
    const f0 = featureById(this.doc, id); if (!f0) return;
    if (this.skm) return;
    const f = JSON.parse(JSON.stringify(f0));
    this.sel = [];
    if (f.type === 'sketch') return this.editSketch(id);
    if (f.type === 'extrude') return this.extrudePM(f, false);
    if (f.type === 'revolve') return this.revolvePM(f, false);
    if (f.type === 'fillet' || f.type === 'chamfer') return this.edgePM(f, false);
    if (f.type === 'lpattern' || f.type === 'cpattern') return this.patternPM(f, false);
    if (f.type === 'mirror') return this.mirrorPM(f, false);
    if (f.type === 'plane') return this.planePM(f, false);
    if (f.type === 'move') return this.movePM(f, false);
    if (f.type === 'combine') return this.combinePM(f, false);
    if (f.type === 'shell') return this.shellPM(f, false);
    if (f.type === 'loft') return this.loftPM(f, false);
    if (f.type === 'sweep') return this.sweepPM(f, false);
    if (f.type === 'pushpull') {
      const idx = this.doc.features.findIndex((x) => x.id === f.id); const fr = f.face;
      let cx = 0, cy = 0; for (const l of fr.loops[0]) { cx += l[0]; cy += l[1]; } cx /= fr.loops[0].length; cy /= fr.loops[0].length;
      return this.dragValuePM(f, { origin: toWorld(fr, cx, cy), dir: fr.n, title: 'Push/Pull', icon: 'extrude', init: f.dist, idx, apply: (v) => { f.dist = v; } });
    }
  }

  // ================= הערכה =================
  cmdMass() {
    if (!this.res || this.res.body.isEmpty()) { this.toast(t('noBody')); return; }
    const render = () => {
      const mat = MATERIALS.find((m) => m.key === (this.doc.material || 'none')) || MATERIALS[0];
      const mp = massProps(this.res.body, mat.density);
      const row = (k, v) => h('div', { cls: 'mrow' }, h('span', { dir: 'auto' }, k), h('b', { dir: 'ltr' }, v));
      return [
        this.group(t('material'), this.sel_(null, MATERIALS.map((m) => [m.key, t('m_' + m.key)]), mat.key, (v) => { this.pushUndo(); this.doc.material = v; this.renderPM(); this.renderTree(); this.saveCur(); }),
          row(t('density'), `${mat.density} kg/m³`)),
        this.group(t('mass'),
          row(t('massLbl'), mp.mass >= 1 ? `${fmt(mp.mass, 3)} kg` : `${fmt(mp.mass * 1000, 2)} g`),
          row(t('volume'), `${fmt(mp.volume, 2)} mm³`),
          row(t('area'), `${fmt(mp.area, 2)} mm²`),
          row(t('com'), `X ${fmt(mp.com[0])}  Y ${fmt(mp.com[1])}  Z ${fmt(mp.com[2])}`),
          row(t('bbox'), `${fmt(mp.bmax[0] - mp.bmin[0])} × ${fmt(mp.bmax[1] - mp.bmin[1])} × ${fmt(mp.bmax[2] - mp.bmin[2])}`),
          row(t('bodies'), String(mp.bodies))),
      ];
    };
    this.openPM({ title: t('mass'), icon: 'mass', noOk: true, accepts: [], render });
  }
  cmdMeasure() {
    if (this.skm) this.exitSketch(true);
    this.measure = { items: [] };
    this.openPM({
      title: t('measure'), icon: 'measure', noOk: true, accepts: ['edge', 'face'], msg: t('measureHint'), flyout: false,
      onSelect: () => true,
      onClose: () => { this.measure = null; this.view.beginLabels('ms'); this.view.endLabels('ms'); this.refreshScene(); },
      render: () => {
        const out = [];
        const m = this.measure; if (!m) return out;
        const row = (k, v) => h('div', { cls: 'mrow' }, h('span', { dir: 'auto' }, k), h('b', { dir: 'ltr' }, v));
        const r = this.measureResult();
        if (r) out.push(this.group(t('measure'), ...r.map(([k, v]) => row(k, v))));
        out.push(h('div', { cls: 'prow' }, h('button', { cls: 'btn', onclick: () => { m.items = []; this.renderPM(); this.refreshScene(); } }, t('clear'))));
        return out;
      },
    });
  }
  measureTap(ev) {
    const it = this.pickAt(ev, ['edge', 'face']);
    if (!it) return;
    // הצמדה לקודקוד קרוב
    const m = this.measure;
    let pt = it.point;
    const tolPx = ev.type === 'touch' ? 18 : 10;
    if (it.kind === 'edge') {
      const e = it.edge;
      const cand = e.kind === 'line' ? [e.a, e.b, v3.mul(v3.add(e.a, e.b), 0.5)] : [e.c];
      let best = null, bd = Infinity;
      for (const c of cand) { const p = this.view.project(c); const d = Math.hypot(p[0] - ev.sx, p[1] - ev.sy); if (d < bd) { bd = d; best = c; } }
      it.vertex = bd < tolPx ? best : null;
    } else if (this.view.bodyGeo) {
      const { pos } = this.view.bodyGeo; let bd = tolPx, best = null;
      for (let i = 0; i < pos.length; i += 3) { const p = this.view.project([pos[i], pos[i + 1], pos[i + 2]]); const d = Math.hypot(p[0] - ev.sx, p[1] - ev.sy); if (d < bd && p[2] < 1) { bd = d; best = [pos[i], pos[i + 1], pos[i + 2]]; } }
      if (best) { it.vertex = best; }
      it.pt = pt;
    }
    if (m.items.length >= 2) m.items = [];
    m.items.push(it);
    this.renderPM(); this.refreshScene();
  }
  measureResult() {
    const m = this.measure; if (!m || !m.items.length) return null;
    const out = [];
    const L = (k) => (getLang() === 'he' ? k[0] : k[1]);
    const ptOf = (it) => it.vertex || (it.kind === 'edge' && it.edge.kind === 'arc' ? it.edge.c : null) || it.pt || it.point;
    if (m.items.length === 1) {
      const it = m.items[0];
      if (it.kind === 'edge') {
        const e = it.edge;
        if (e.kind === 'line') out.push([t('length'), fmt(v3.len(v3.sub(e.b, e.a)), 3) + ' mm']);
        else { out.push([t('diameter'), 'Ø' + fmt(e.r * 2, 3) + ' mm'], [t('radius'), 'R' + fmt(e.r, 3) + ' mm']); out.push([L(['אורך קשת', 'Arc length']), fmt(e.r * e.sweep, 3) + ' mm']); }
      } else if (it.kind === 'face') {
        out.push([t('area'), fmt(it.info.area, 3) + ' mm²']);
        if (it.vertex) out.push([L(['נקודה', 'Point']), it.vertex.map((x) => fmt(x)).join(', ')]);
      }
      return out;
    }
    const [a, b] = m.items;
    if (a.kind === 'face' && b.kind === 'face' && a.info.planar && b.info.planar && Math.abs(v3.dot(a.info.normal, b.info.normal)) > 0.9999 && !a.vertex && !b.vertex) {
      const d = Math.abs(v3.dot(a.info.normal, v3.sub(b.info.point, a.info.point)));
      out.push([L(['מרחק ניצב', 'Normal distance']), fmt(d, 3) + ' mm']);
      return out;
    }
    if (a.kind === 'face' && b.kind === 'face' && a.info.planar && b.info.planar && !a.vertex && !b.vertex) {
      out.push([t('angle'), fmt((Math.acos(Math.min(1, Math.abs(v3.dot(a.info.normal, b.info.normal)))) * 180) / Math.PI, 2) + '°']);
    }
    const p = ptOf(a), q = ptOf(b);
    if (p && q) {
      const d = v3.sub(q, p);
      out.push([L(['מרחק', 'Distance']), fmt(v3.len(d), 3) + ' mm'], [t('dX'), fmt(Math.abs(d[0]), 3)], [t('dY'), fmt(Math.abs(d[1]), 3)], [t('dZ'), fmt(Math.abs(d[2]), 3)]);
    }
    return out;
  }
  drawMeasure() {
    const v = this.view;
    v.beginLabels('ms');
    const m = this.measure;
    if (m && m.items.length) {
      const ptOf = (it) => it.vertex || (it.kind === 'edge' && it.edge.kind === 'arc' ? it.edge.c : null) || it.pt || it.point;
      const pts = m.items.map(ptOf).filter(Boolean);
      pts.forEach((p, i) => v.label('ms:p' + i, '', p, 'lbl mdot'));
      if (pts.length === 2) {
        v.groups.hl.add(v.segs([...pts[0], ...pts[1]], 0xd02090, 2, { depthTest: false, order: 9 }));
        const r = this.measureResult();
        if (r && r.length) v.label('ms:d', r[0][1], v3.mul(v3.add(pts[0], pts[1]), 0.5), 'lbl mlbl');
      } else {
        const r = this.measureResult(); if (r && r.length && pts[0]) v.label('ms:d', r[0][1], pts[0], 'lbl mlbl');
      }
    }
    v.endLabels('ms');
  }
  cmdSection() {
    if (this.section && !this.pm) { this.section = null; this.showBody(); this.toast(t('section') + ' ✕'); return; }
    const s = this.section || { which: 'front', frame: STD.front, offset: 0, flip: false };
    const old = this.section;
    this.section = s;
    const plBox = { key: 'pl', label: t('sectionPlane'), icon: 'plane', accepts: ['plane', 'face'], items: [{ kind: 'std', which: s.which || 'front' }],
      convert: (it) => (it.kind === 'std' || (it.kind === 'feat' && featureById(this.doc, it.id)?.type === 'plane') || (it.kind === 'face' && it.frame) ? it : null),
      onChange: (items) => { const it = items[0]; if (!it) return; s.which = it.which; s.frame = it.kind === 'std' ? STD[it.which] : it.kind === 'feat' ? this.res.frames.get(it.id) : it.frame; s.offset = 0; this.renderPM(); } };
    const slider = () => {
      const size = this.modelSize();
      const r = h('input', { type: 'range', min: -size, max: size, step: size / 200, value: s.offset, oninput: (e) => { s.offset = +e.target.value; this.showBody(); const n = $('#pm .secnum input'); if (n) n.value = fmt(s.offset); } });
      return h('div', { cls: 'prow' }, r);
    };
    this.openPM({
      title: t('section'), icon: 'section', boxes: [plBox], flyout: true, isSection: true,
      msg: getLang() === 'he' ? 'גרור את החץ הכתום כדי להזיז את מישור החתך' : 'Drag the orange arrow to move the section plane',
      render: () => [this.group(t('sectionPlane'), this.selBox(plBox),
        h('div', { cls: 'prow axbtns' }, ...['front', 'top', 'right'].map((w) => h('button', { cls: 'btn sm' + (s.which === w ? ' on' : ''), onclick: () => { s.which = w; s.frame = STD[w]; plBox.items = [{ kind: 'std', which: w }]; this.renderPM(); this.showBody(); } }, t('v_' + w)))),
        h('div', { cls: 'secnum' }, this.num(t('offset'), s.offset, (v) => { s.offset = v; this.showBody(); }, {})), slider(),
        this.check(t('flip'), s.flip, (v) => { s.flip = v; this.showBody(); }))],
      preview: () => this.showBody(),
      onOk: () => { this.showBody(); },
      onCancel: () => { this.section = old; },
      onClose: () => { this.view.beginLabels('sec:'); this.view.endLabels('sec:'); },
    });
    this.showBody();
  }

  helpDialog() {
    const he = getLang() === 'he';
    const body = h('div', { cls: 'help', dir: he ? 'rtl' : 'ltr', html: he ? `
<h3>ניווט באייפד</h3>
<ul><li><b>אצבע אחת – גרירה:</b> סיבוב המודל</li><li><b>שתי אצבעות:</b> הזזה + צביטה לזום</li><li><b>עט אפל:</b> ציור, בחירה וגרירת ישויות. ריחוף עם העט מציג תצוגה מקדימה</li><li><b>הקשה עם אצבע</b> עובדת כמו לחיצה (בחירה/הנחת נקודה)</li><li><b>לחיצה ארוכה</b> = תפריט הקשר (כמו קליק ימני)</li><li>במקלדת: Ctrl+Z ביטול, Esc יציאה מכלי, F התאמה לחלון, Ctrl+1..8 מבטים, רווח – תפריט מבטים</li></ul>
<h3>זרימת עבודה (כמו בסולידוורקס)</h3>
<ol><li>בוחרים מישור (קדמי/עליון/ימני) בעץ או פאה מישורית במודל ← <b>סקיצה</b></li><li>מציירים קווים, מלבנים, מעגלים… יחסים אופקי/אנכי ונקודות מתלכדות נוספים אוטומטית</li><li><b>מידה חכמה</b>: הקשה על קו = אורך, מעגל = קוטר, שתי ישויות = מרחק/זווית. כשהסקיצה מוגדרת במלואה היא הופכת לשחורה</li><li>יציאה מהסקיצה (הפינה הימנית-עליונה) ← <b>בליטה בשיחול / חיתוך / סיבוב</b></li><li>עריכה: הקשה על פיצ'ר בעץ ← עריכת פיצ'ר / עריכת סקיצה. סרגל הגלגול לאחור נגרר בעץ</li></ul>
<h3>טיפים</h3>
<ul><li>לסיבוב צריך <b>קו מרכז</b> בסקיצה – הוא ישמש כציר</li><li>רדיוס ושיפוע: בוחרים צלעות במודל (הקשה), אפשר כמה ביחד</li><li>מערך/מראה: בוחרים את הפיצ'רים מהעץ (או מהעץ הצף באזור הגרפיקה)</li><li>הקובץ נשמר אוטומטית באייפד. ייצוא STL להדפסה ושיתוף דרך תפריט קובץ</li></ul>` : `
<h3>iPad navigation</h3><ul><li><b>One finger drag:</b> rotate</li><li><b>Two fingers:</b> pan + pinch zoom</li><li><b>Apple Pencil:</b> draw, select and drag entities. Hovering shows previews</li><li>Finger tap = click. Long press = context menu</li><li>Keyboard: Ctrl+Z, Esc, F (zoom to fit), Ctrl+1..8 views, Space view menu</li></ul>
<h3>Workflow</h3><ol><li>Select a plane or planar face → <b>Sketch</b></li><li>Draw; horizontal/vertical/coincident relations are inferred</li><li><b>Smart Dimension</b> – sketch turns black when fully defined</li><li>Exit sketch (confirmation corner) → Extrude / Cut / Revolve</li><li>Tap features in the tree to edit. Drag the rollback bar</li></ol>` });
    this.dialog(t('helpTitle'), body);
  }
}

installDirect(App.prototype);
export const app = new App();
window.__app = app;
app.init().catch((e) => { console.error(e); const s = document.getElementById('splash'); if (s) s.innerHTML = '<p style="color:#b00">Error: ' + e.message + '</p>'; });
