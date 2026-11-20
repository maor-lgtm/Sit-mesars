'use strict';
/* מידות מהשטח — צילום והוספת מידות על התמונה */

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const COLORS = ['#ff3b30', '#ff9f0a', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ffffff', '#000000'];
const UNITS = { mm: 'מ"מ', cm: 'ס"מ', m: "מ'", none: '' };
const MAX_IMG = 3200;          // הקטנת תמונות גדולות מאוד
const SNAP_DEG = 4;            // טווח יישור אוטומטי במעלות
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/* ================= אחסון (IndexedDB) ================= */
const DB = {
  db: null,
  async open() {
    this.db = await new Promise((res, rej) => {
      const r = indexedDB.open('site-measure', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  _req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  _store(mode) { return this.db.transaction('projects', mode).objectStore('projects'); },
  all() { return this.db ? this._req(this._store('readonly').getAll()) : Promise.resolve([]); },
  get(id) { return this._req(this._store('readonly').get(id)); },
  put(p) { return this.db ? this._req(this._store('readwrite').put(p)) : Promise.resolve(); },
  del(id) { return this._req(this._store('readwrite').delete(id)); },
};

/* ================= מצב ================= */
const S = {
  p: null,            // הפרויקט הפתוח
  img: null,          // תמונה מפוענחת
  tool: 'dim',
  color: COLORS[0],
  view: { s: 1, x: 0, y: 0 },   // מסך = תמונה * s + (x,y)
  sel: null,          // id של פריט נבחר
  undo: [], redo: [],
  snap: true,
};

const canvas = $('#canvas');
const ctx = canvas.getContext('2d');
const loupe = $('#loupe');
const lctx = loupe.getContext('2d');
let dpr = window.devicePixelRatio || 1;

/* ================= עזרים ================= */
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), ms);
}
function hint(msg) {
  const h = $('#hint');
  h.textContent = msg; h.classList.remove('hide');
  clearTimeout(hint._t);
  hint._t = setTimeout(() => h.classList.add('hide'), 3500);
}
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return dist(px, py, x1 + t * dx, y1 + t * dy);
}
function fmtNum(n) {
  const a = Math.abs(n);
  const d = a >= 100 ? 0 : a >= 10 ? 1 : 2;
  return String(+n.toFixed(d));
}
const isNumeric = (v) => /^\s*\d+(?:[.,]\d+)?\s*$/.test(v || '');
const parseNum = (v) => parseFloat(String(v).replace(',', '.'));

/* ================= כיול ================= */
function refItem() { return S.p && S.p.items.find((i) => i.type === 'dim' && i.ref && isNumeric(i.value)); }
function scaleFactor() {   // יחידות אמיתיות לפיקסל
  const r = refItem();
  if (!r) return null;
  const L = dist(r.x1, r.y1, r.x2, r.y2);
  return L > 0 ? parseNum(r.value) / L : null;
}
function autoValue(it) {
  const f = scaleFactor();
  return f ? dist(it.x1, it.y1, it.x2, it.y2) * f : null;
}
function dimLabel(it) {
  const u = UNITS[S.p.unit] || '';
  if (it.value && it.value.trim()) {
    return isNumeric(it.value) ? `${it.value.trim()}${u ? ' ' + u : ''}` : it.value.trim();
  }
  const a = autoValue(it);
  if (a != null) return `≈${fmtNum(a)}${u ? ' ' + u : ''}`;
  return '?';
}
function updateCalibBadge() {
  const b = $('#calibBadge');
  const r = refItem();
  b.hidden = !r;
  if (r) b.textContent = `✓ מכויל לפי ${r.value} ${UNITS[S.p.unit] || ''}`;
}

/* ================= היסטוריה ================= */
function snapshot() { return JSON.stringify(S.p.items); }
function pushUndo() {
  S.undo.push(snapshot());
  if (S.undo.length > 100) S.undo.shift();
  S.redo = [];
  updateUndoBtns();
}
function undo() {
  if (!S.undo.length) return;
  S.redo.push(snapshot());
  S.p.items = JSON.parse(S.undo.pop());
  S.sel = null; changed(false);
}
function redo() {
  if (!S.redo.length) return;
  S.undo.push(snapshot());
  S.p.items = JSON.parse(S.redo.pop());
  S.sel = null; changed(false);
}
function updateUndoBtns() {
  $('#btnUndo').disabled = !S.undo.length;
  $('#btnRedo').disabled = !S.redo.length;
}

/* ================= שמירה ================= */
let saveTimer = null;
function changed(withUndoBtns = true) {
  updateUndoBtns(); updateSelBar(); updateCalibBadge(); render();
  scheduleSave();
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 600);
}
async function saveNow() {
  clearTimeout(saveTimer);
  if (!S.p) return;
  S.p.updated = Date.now();
  try {
    S.p.thumb = makeThumb();
    await DB.put(S.p);
  } catch (e) {
    console.error(e);
    toast('שגיאה בשמירה: ' + e.message);
  }
}
function makeThumb() {
  const W = 360, k = W / Math.max(S.img.width, S.img.height);
  const c = document.createElement('canvas');
  c.width = Math.round(S.img.width * k); c.height = Math.round(S.img.height * k);
  const x = c.getContext('2d');
  x.scale(k, k);
  x.drawImage(S.img, 0, 0);
  drawItems(x, { thumb: true });
  return c.toDataURL('image/jpeg', 0.7);
}

/* ================= טעינת תמונה ================= */
async function loadImageFromBlob(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('לא ניתן לפתוח את התמונה')); img.src = url; });
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
async function normalizeImage(file) {
  const img = await loadImageFromBlob(file);
  const m = Math.max(img.naturalWidth, img.naturalHeight);
  if (m <= MAX_IMG && /jpe?g|png|webp/i.test(file.type)) return file;
  const k = Math.min(1, MAX_IMG / m);
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
}

async function newProjectFromFile(file) {
  if (!file) return;
  try {
    toast('טוען תמונה…', 1500);
    const blob = await normalizeImage(file);
    const d = new Date();
    const p = {
      id: uid(),
      name: `צילום ${d.toLocaleDateString('he-IL')} ${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`,
      created: Date.now(), updated: Date.now(),
      unit: localStorage.getItem('lastUnit') || 'cm',
      size: 1,
      image: blob,
      items: [],
    };
    await openProject(p);
    saveNow();
    hint('גרור אצבע על התמונה כדי למתוח קו מידה');
  } catch (e) {
    console.error(e);
    toast('שגיאה: ' + e.message, 4000);
  }
}

async function openProject(p) {
  S.p = p;
  S.img = await loadImageFromBlob(p.image);
  S.undo = []; S.redo = []; S.sel = null;
  $('#projName').value = p.name || '';
  showScreen('editor');
  resize();
  fitView();
  changed();
}

/* ================= מסכים ================= */
function showScreen(id) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  if (id === 'home') renderHome();
}

async function renderHome() {
  const list = $('#projectList');
  let ps = [];
  try { ps = await DB.all(); } catch (e) { console.error(e); }
  ps.sort((a, b) => b.updated - a.updated);
  list.innerHTML = '';
  $('#emptyMsg').hidden = ps.length > 0;
  for (const p of ps) {
    const el = document.createElement('div');
    el.className = 'card';
    const img = document.createElement('img');
    img.src = p.thumb || ''; img.alt = '';
    const meta = document.createElement('div'); meta.className = 'meta';
    const n = document.createElement('div'); n.className = 'name'; n.textContent = p.name || 'ללא שם';
    const dt = document.createElement('div'); dt.className = 'date';
    const cnt = p.items.filter((i) => i.type === 'dim').length;
    dt.textContent = `${new Date(p.updated).toLocaleDateString('he-IL')} · ${cnt} מידות`;
    meta.append(n, dt);
    el.append(img, meta);
    el.onclick = () => openProject(p);
    list.append(el);
  }
}

/* ================= תצוגה (זום/הזזה) ================= */
function resize() {
  dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  render();
}
function fitView() {
  if (!S.img) return;
  const r = canvas.getBoundingClientRect();
  const pad = 16;
  const s = Math.min((r.width - pad * 2) / S.img.width, (r.height - pad * 2) / S.img.height);
  S.view.s = s;
  S.view.x = (r.width - S.img.width * s) / 2;
  S.view.y = (r.height - S.img.height * s) / 2;
  render();
}
function zoomAt(sx, sy, factor) {
  const v = S.view;
  const minS = Math.min(canvas.clientWidth / S.img.width, canvas.clientHeight / S.img.height) * 0.5;
  const ns = Math.max(minS, Math.min(v.s * factor, 12));
  const ix = (sx - v.x) / v.s, iy = (sy - v.y) / v.s;
  v.s = ns; v.x = sx - ix * ns; v.y = sy - iy * ns;
  render();
}
const toImg = (sx, sy) => ({ x: (sx - S.view.x) / S.view.s, y: (sy - S.view.y) / S.view.s });

/* ================= ציור ================= */
function unitSize() {   // גודל בסיס של קווים וטקסט, ביחידות תמונה
  return (Math.max(S.img.width, S.img.height) / 420) * (S.p.size || 1);
}

function render() {
  if (!S.img || !S.p) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b0c0e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const v = S.view;
  ctx.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.x, dpr * v.y);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(S.img, 0, 0);
  drawItems(ctx, { screenScale: v.s, sel: S.sel, draft: drag && drag.kind === 'new' ? drag.item : null });
}

const textBoxes = new Map();   // id -> {x,y,w,h} לבדיקת לחיצה על טקסט

function drawItems(c, opt = {}) {
  const u = unitSize();
  const items = S.p.items.slice();
  if (opt.draft) items.push(opt.draft);
  for (const it of items) {
    if (it.type === 'dim') drawDim(c, it, u, opt);
    else if (it.type === 'text') drawText(c, it, u, opt);
  }
  // ידיות לפריט הנבחר
  if (opt.sel && opt.screenScale) {
    const it = S.p.items.find((i) => i.id === opt.sel);
    if (it && it.type === 'dim') {
      const r = 11 / opt.screenScale;
      for (const [x, y] of [[it.x1, it.y1], [it.x2, it.y2]]) {
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
        c.fillStyle = 'rgba(255,255,255,.35)'; c.fill();
        c.lineWidth = 2.5 / opt.screenScale; c.strokeStyle = '#fff'; c.stroke();
        c.beginPath(); c.arc(x, y, 2 / opt.screenScale, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
      }
    }
  }
}

function drawDim(c, it, u, opt) {
  const { x1, y1, x2, y2 } = it;
  const L = dist(x1, y1, x2, y2);
  if (L < 0.5) return;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const ux = (x2 - x1) / L, uy = (y2 - y1) / L;  // כיוון הקו
  const nx = -uy, ny = ux;                         // ניצב
  const lw = Math.max(1.6 * u, 1);
  const ah = Math.min(9 * u, L / 3);               // גודל ראש חץ
  const aw = ah * 0.45;
  const tick = 7 * u;
  const selected = opt.sel === it.id;
  const col = it.color || COLORS[0];

  c.save();
  c.lineCap = 'round';
  // קו מתאר כהה לניגודיות על כל רקע
  const strokeAll = (w, s) => {
    c.lineWidth = w; c.strokeStyle = s;
    c.beginPath();
    c.moveTo(x1 + ux * ah * 0.6, y1 + uy * ah * 0.6); c.lineTo(x2 - ux * ah * 0.6, y2 - uy * ah * 0.6);
    c.moveTo(x1 + nx * tick, y1 + ny * tick); c.lineTo(x1 - nx * tick, y1 - ny * tick);
    c.moveTo(x2 + nx * tick, y2 + ny * tick); c.lineTo(x2 - nx * tick, y2 - ny * tick);
    c.stroke();
  };
  if (selected) strokeAll(lw + 6 * u, 'rgba(255,255,255,.45)');
  strokeAll(lw + 1.6 * u, 'rgba(0,0,0,.55)');
  strokeAll(lw, col);

  // ראשי חץ
  const arrow = (tx, ty, dx, dy) => {
    c.beginPath();
    c.moveTo(tx, ty);
    c.lineTo(tx + dx * ah + nx * aw, ty + dy * ah + ny * aw);
    c.lineTo(tx + dx * ah - nx * aw, ty + dy * ah - ny * aw);
    c.closePath();
    c.fillStyle = col; c.fill();
    c.lineWidth = 0.8 * u; c.strokeStyle = 'rgba(0,0,0,.55)'; c.stroke();
  };
  arrow(x1, y1, ux, uy);
  arrow(x2, y2, -ux, -uy);

  // תווית
  const label = dimLabel(it);
  const fs = 15 * u;
  c.font = `700 ${fs}px system-ui, -apple-system, Arial, sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  let a = ang;
  if (a > Math.PI / 2 || a < -Math.PI / 2) a += Math.PI;
  const tw = c.measureText(label).width;
  const pw = tw + fs * 0.7, ph = fs * 1.35;
  c.translate((x1 + x2) / 2, (y1 + y2) / 2);
  c.rotate(a);
  c.fillStyle = it.ref ? '#e9ffe9' : 'rgba(255,255,255,.93)';
  roundRect(c, -pw / 2, -ph / 2, pw, ph, ph * 0.25);
  c.fill();
  c.lineWidth = Math.max(1.2 * u, 1); c.strokeStyle = it.ref ? '#1a9e3c' : col; c.stroke();
  c.fillStyle = '#111';
  c.fillText(label, 0, fs * 0.05);
  c.restore();
}

function drawText(c, it, u, opt) {
  const lines = (it.text || '').split('\n');
  const fs = 14 * u * (it.scale || 1);
  c.save();
  c.font = `600 ${fs}px system-ui, -apple-system, Arial, sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const w = Math.max(...lines.map((l) => c.measureText(l).width), fs) + fs * 0.8;
  const lh = fs * 1.3;
  const h = lh * lines.length + fs * 0.4;
  const bx = it.x - w / 2, by = it.y - h / 2;
  if (!opt.thumb) textBoxes.set(it.id, { x: bx, y: by, w, h });
  if (opt.sel === it.id) {
    c.lineWidth = 4 * u; c.strokeStyle = 'rgba(255,255,255,.6)';
    roundRect(c, bx - 2 * u, by - 2 * u, w + 4 * u, h + 4 * u, fs * 0.35); c.stroke();
  }
  c.fillStyle = it.color === '#ffffff' ? 'rgba(0,0,0,.7)' : 'rgba(255,255,255,.92)';
  roundRect(c, bx, by, w, h, fs * 0.3); c.fill();
  c.lineWidth = Math.max(1.2 * u, 1); c.strokeStyle = it.color; c.stroke();
  c.fillStyle = it.color === '#ffffff' ? '#fff' : (it.color === '#ffd60a' ? '#6b5a00' : it.color);
  lines.forEach((l, i) => c.fillText(l, it.x, by + fs * 0.2 + lh * (i + 0.5)));
  c.restore();
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/* ================= זכוכית מגדלת ================= */
function showLoupe(sx, sy) {
  const Z = 2.2, W = 150;
  loupe.style.display = 'block';
  // הצגה בצד הנגדי לאצבע
  const stageW = canvas.clientWidth;
  loupe.classList.toggle('right', sx < stageW / 2 && sy < 200);
  lctx.setTransform(1, 0, 0, 1, 0, 0);
  lctx.fillStyle = '#000'; lctx.fillRect(0, 0, W, W);
  const srcW = (W / Z) * dpr;
  lctx.imageSmoothingEnabled = true;
  lctx.drawImage(canvas, sx * dpr - srcW / 2, sy * dpr - srcW / 2, srcW, srcW, 0, 0, W, W);
  lctx.strokeStyle = '#fff'; lctx.lineWidth = 1;
  lctx.beginPath();
  lctx.moveTo(W / 2, W / 2 - 18); lctx.lineTo(W / 2, W / 2 - 5);
  lctx.moveTo(W / 2, W / 2 + 5); lctx.lineTo(W / 2, W / 2 + 18);
  lctx.moveTo(W / 2 - 18, W / 2); lctx.lineTo(W / 2 - 5, W / 2);
  lctx.moveTo(W / 2 + 5, W / 2); lctx.lineTo(W / 2 + 18, W / 2);
  lctx.stroke();
  lctx.strokeStyle = '#000';
  lctx.beginPath(); lctx.arc(W / 2, W / 2, 2.5, 0, Math.PI * 2); lctx.stroke();
}
const hideLoupe = () => (loupe.style.display = 'none');

/* ================= בדיקת פגיעה ================= */
function hitTest(ix, iy) {
  const tol = 22 / S.view.s;
  // קודם ידיות של הנבחר
  const sel = S.p.items.find((i) => i.id === S.sel);
  if (sel && sel.type === 'dim') {
    if (dist(ix, iy, sel.x1, sel.y1) < tol) return { item: sel, part: 'p1' };
    if (dist(ix, iy, sel.x2, sel.y2) < tol) return { item: sel, part: 'p2' };
  }
  for (let k = S.p.items.length - 1; k >= 0; k--) {
    const it = S.p.items[k];
    if (it.type === 'text') {
      const b = textBoxes.get(it.id);
      if (b && ix >= b.x - tol / 3 && ix <= b.x + b.w + tol / 3 && iy >= b.y - tol / 3 && iy <= b.y + b.h + tol / 3) return { item: it, part: 'body' };
    } else if (it.type === 'dim') {
      if (distToSeg(ix, iy, it.x1, it.y1, it.x2, it.y2) < Math.max(tol * 0.8, 9 * unitSize())) return { item: it, part: 'body' };
    }
  }
  return null;
}

function snapPoint(ax, ay, bx, by) {
  if (!S.snap) return { x: bx, y: by };
  const ang = Math.abs(Math.atan2(by - ay, bx - ax) * 180 / Math.PI);
  if (ang < SNAP_DEG || ang > 180 - SNAP_DEG) return { x: bx, y: ay };
  if (Math.abs(ang - 90) < SNAP_DEG) return { x: ax, y: by };
  return { x: bx, y: by };
}

/* ================= מגע / עכבר ================= */
const pointers = new Map();
let drag = null;   // {kind:'new'|'p1'|'p2'|'move'|'pan'|'pinch', ...}
let lastTap = { t: 0, id: null };

function localXY(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('pointerdown', (e) => {
  if (!S.img) return;
  canvas.setPointerCapture(e.pointerId);
  const pt = localXY(e);
  pointers.set(e.pointerId, pt);

  if (pointers.size === 2) {
    // מעבר לצביטה — ביטול פעולה בתהליך
    if (drag && drag.kind !== 'pan' && drag.kind !== 'pinch' && drag.before) {
      S.p.items = JSON.parse(drag.before);
    }
    const [a, b] = [...pointers.values()];
    drag = { kind: 'pinch', d0: dist(a.x, a.y, b.x, b.y), s0: S.view.s, mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...S.view } };
    hideLoupe(); render();
    return;
  }
  if (pointers.size > 2) return;

  const ip = toImg(pt.x, pt.y);
  const hit = hitTest(ip.x, ip.y);
  const start = { sx: pt.x, sy: pt.y, ix: ip.x, iy: ip.y, moved: false };

  if (hit && (hit.part === 'p1' || hit.part === 'p2')) {
    drag = { ...start, kind: hit.part, item: hit.item, before: snapshot() };
  } else if (hit && (hit.item.id === S.sel || S.tool === 'pan')) {
    drag = { ...start, kind: 'move', item: hit.item, before: snapshot(), orig: { ...hit.item }, hit };
  } else if (S.tool === 'dim') {
    drag = { ...start, kind: 'new', hit, item: { id: uid(), type: 'dim', x1: ip.x, y1: ip.y, x2: ip.x, y2: ip.y, value: '', color: S.color } };
  } else {
    drag = { ...start, kind: 'pan', hit, v0: { ...S.view } };
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId) || !drag) return;
  const pt = localXY(e);
  pointers.set(e.pointerId, pt);

  if (drag.kind === 'pinch') {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()];
    const d = dist(a.x, a.y, b.x, b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const v0 = drag.v0;
    const ns = Math.max(0.02, Math.min(v0.s * d / drag.d0, 12));
    const ix = (drag.mid0.x - v0.x) / v0.s, iy = (drag.mid0.y - v0.y) / v0.s;
    S.view.s = ns; S.view.x = mid.x - ix * ns; S.view.y = mid.y - iy * ns;
    render();
    return;
  }

  if (!drag.moved && dist(pt.x, pt.y, drag.sx, drag.sy) < 6) return;
  drag.moved = true;
  const ip = toImg(pt.x, pt.y);

  switch (drag.kind) {
    case 'pan':
      S.view.x = drag.v0.x + (pt.x - drag.sx);
      S.view.y = drag.v0.y + (pt.y - drag.sy);
      render();
      break;
    case 'new': {
      const q = snapPoint(drag.item.x1, drag.item.y1, ip.x, ip.y);
      drag.item.x2 = q.x; drag.item.y2 = q.y;
      render(); showLoupe(pt.x, pt.y);
      break;
    }
    case 'p1': case 'p2': {
      const it = drag.item;
      if (drag.kind === 'p1') { const q = snapPoint(it.x2, it.y2, ip.x, ip.y); it.x1 = q.x; it.y1 = q.y; }
      else { const q = snapPoint(it.x1, it.y1, ip.x, ip.y); it.x2 = q.x; it.y2 = q.y; }
      render(); showLoupe(pt.x, pt.y);
      break;
    }
    case 'move': {
      const dx = ip.x - drag.ix, dy = ip.y - drag.iy, o = drag.orig, it = drag.item;
      if (it.type === 'dim') { it.x1 = o.x1 + dx; it.y1 = o.y1 + dy; it.x2 = o.x2 + dx; it.y2 = o.y2 + dy; }
      else { it.x = o.x + dx; it.y = o.y + dy; }
      render();
      break;
    }
  }
});

function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (!drag) return;
  if (drag.kind === 'pinch') {
    if (pointers.size === 0) drag = null;
    else {  // נשארה אצבע אחת — ממשיכים בהזזה
      const [p] = [...pointers.values()];
      drag = { kind: 'pan', sx: p.x, sy: p.y, moved: true, v0: { ...S.view } };
    }
    return;
  }
  const d = drag; drag = null;
  hideLoupe();

  if (!d.moved) { onTap(d); return; }

  if (d.kind === 'new') {
    const L = dist(d.item.x1, d.item.y1, d.item.x2, d.item.y2) * S.view.s;
    if (L < 14) { render(); return; }
    pushUndo();
    S.p.items.push(d.item);
    S.sel = d.item.id;
    changed();
    openDimDialog(d.item, true);
  } else if (d.kind === 'p1' || d.kind === 'p2' || d.kind === 'move') {
    S.undo.push(d.before); S.redo = [];
    changed();
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function onTap(d) {
  const now = Date.now();
  const hit = d.hit || hitTest(d.ix, d.iy);
  if (hit) {
    const it = hit.item;
    const dbl = lastTap.id === it.id && now - lastTap.t < 400;
    if (S.sel === it.id || dbl) openEditor(it);
    S.sel = it.id;
    lastTap = { t: now, id: it.id };
    updateSelBar(); render();
    return;
  }
  lastTap = { t: now, id: null };
  if (S.tool === 'text') {
    const it = { id: uid(), type: 'text', x: d.ix, y: d.iy, text: '', color: S.color };
    openTextDialog(it, true);
    return;
  }
  if (S.sel) { S.sel = null; updateSelBar(); render(); return; }
  if (S.tool === 'dim') hint('גרור אצבע מנקודה לנקודה כדי למתוח קו מידה');
}

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const pt = localXY(e);
  zoomAt(pt.x, pt.y, Math.exp(-e.deltaY * 0.0015));
}, { passive: false });

/* ================= בחירה ================= */
function updateSelBar() {
  const it = S.p && S.p.items.find((i) => i.id === S.sel);
  if (!it) S.sel = null;
  $('#selBar').hidden = !it;
}
function openEditor(it) { it.type === 'dim' ? openDimDialog(it, false) : openTextDialog(it, false); }
function deleteItem(id) {
  pushUndo();
  S.p.items = S.p.items.filter((i) => i.id !== id);
  if (S.sel === id) S.sel = null;
  changed();
}

/* ================= דיאלוגים ================= */
function buildColors(container, current, onPick) {
  container.innerHTML = '';
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.type = 'button'; b.style.background = c;
    b.className = c === current ? 'sel' : '';
    b.onclick = () => { container.querySelectorAll('button').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); onPick(c); };
    container.append(b);
  }
}
function openSheet(id) { $(id).hidden = false; }
function closeSheet(id) { $(id).hidden = true; }
$$('.sheet').forEach((sh) => {
  sh.addEventListener('click', (e) => {
    if (e.target === sh || e.target.hasAttribute('data-close')) {
      sh.hidden = true;
      if (sh._onCancel) { const f = sh._onCancel; sh._onCancel = null; f(); }
    }
  });
});

function openDimDialog(it, isNew) {
  const dlg = $('#dimDialog');
  let color = it.color;
  $('#dimTitle').textContent = isNew ? 'מידה חדשה' : 'עריכת מידה';
  $('#dimValue').value = it.value || '';
  $('#dimUnit').textContent = UNITS[S.p.unit] || '';
  $('#dimRef').checked = !!it.ref;
  const a = autoValue(it);
  $('#dimAuto').textContent = a != null && !it.ref ? `השאר ריק לחישוב אוטומטי: ≈${fmtNum(a)} ${UNITS[S.p.unit] || ''}` :
    (refItem() ? '' : 'אפשר להשאיר ריק ולמלא אחר כך');
  buildColors(dlg.querySelector('.colors'), color, (c) => (color = c));
  dlg._onCancel = null;
  openSheet('#dimDialog');
  setTimeout(() => $('#dimValue').focus(), 80);

  $('#dimForm').onsubmit = (e) => {
    e.preventDefault();
    const val = $('#dimValue').value.trim();
    const ref = $('#dimRef').checked;
    if (ref && !isNumeric(val)) { toast('למידת ייחוס צריך להזין מספר'); return; }
    if (!isNew) pushUndo();
    if (ref) S.p.items.forEach((i) => { if (i.id !== it.id) i.ref = false; });
    it.value = val; it.ref = ref; it.color = color;
    S.color = color;
    closeSheet('#dimDialog');
    changed();
    if (ref) toast('הכיול עודכן — מידות ריקות יחושבו אוטומטית');
  };
  $('#dimDelete').onclick = () => {
    closeSheet('#dimDialog');
    if (isNew) { S.p.items = S.p.items.filter((i) => i.id !== it.id); S.undo.pop(); S.sel = null; changed(); }
    else deleteItem(it.id);
  };
}

function openTextDialog(it, isNew) {
  const dlg = $('#textDialog');
  let color = it.color;
  $('#textValue').value = it.text || '';
  buildColors(dlg.querySelector('.colors'), color, (c) => (color = c));
  openSheet('#textDialog');
  setTimeout(() => $('#textValue').focus(), 80);
  $('#textForm').onsubmit = (e) => {
    e.preventDefault();
    const txt = $('#textValue').value.trim();
    closeSheet('#textDialog');
    if (!txt) { if (!isNew) deleteItem(it.id); return; }
    pushUndo();
    it.text = txt; it.color = color; S.color = color;
    if (isNew) S.p.items.push(it);
    S.sel = it.id;
    changed();
  };
  $('#textDelete').onclick = () => { closeSheet('#textDialog'); if (!isNew) deleteItem(it.id); };
}

/* ================= ייצוא ================= */
async function exportBlob() {
  const c = document.createElement('canvas');
  c.width = S.img.width; c.height = S.img.height;
  const x = c.getContext('2d');
  x.drawImage(S.img, 0, 0);
  drawItems(x, { thumb: true });
  return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
}
function exportName() {
  const n = (S.p.name || 'מידות').replace(/[\\/:*?"<>|]+/g, '-').trim();
  return `${n}.jpg`;
}
async function doShare() {
  try {
    const blob = await exportBlob();
    const file = new File([blob], exportName(), { type: 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: S.p.name });
    } else {
      toast('השיתוף לא נתמך בדפדפן הזה — מוריד את הקובץ');
      download(blob);
    }
  } catch (e) {
    if (e.name !== 'AbortError') toast('שגיאה בשיתוף: ' + e.message);
  }
}
function download(blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = exportName();
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ================= חיבור כפתורים ================= */
function setTool(t) {
  S.tool = t;
  $$('.toolbar .tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  hint({ dim: 'גרור אצבע מנקודה לנקודה כדי למתוח מידה', text: 'הקש על התמונה כדי להוסיף הערה', pan: 'גרור להזזת התמונה או של פריט · שתי אצבעות לזום' }[t]);
}
$$('.toolbar .tool').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));

$('#fileCamera').onchange = (e) => { newProjectFromFile(e.target.files[0]); e.target.value = ''; };
$('#fileGallery').onchange = (e) => { newProjectFromFile(e.target.files[0]); e.target.value = ''; };

$('#btnBack').onclick = async () => { await saveNow(); S.p = null; S.img = null; showScreen('home'); };
$('#projName').oninput = (e) => { if (S.p) { S.p.name = e.target.value; scheduleSave(); } };
$('#btnUndo').onclick = undo;
$('#btnRedo').onclick = redo;
$('#btnZoomIn').onclick = () => zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.4);
$('#btnZoomOut').onclick = () => zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1 / 1.4);
$('#btnFit').onclick = fitView;
$('#selEdit').onclick = () => { const it = S.p.items.find((i) => i.id === S.sel); if (it) openEditor(it); };
$('#selDelete').onclick = () => S.sel && deleteItem(S.sel);
$('#btnExport').onclick = () => openSheet('#exportDialog');
$('#exShare').onclick = doShare;
$('#exDownload').onclick = async () => download(await exportBlob());

function refreshMenu() {
  $$('#unitSeg button').forEach((b) => b.classList.toggle('sel', b.dataset.unit === S.p.unit));
  $('#sizeVal').textContent = Math.round((S.p.size || 1) * 100) + '%';
  $('#snapToggle').checked = S.snap;
}
$('#btnMenu').onclick = () => { refreshMenu(); openSheet('#menu'); };
$$('#unitSeg button').forEach((b) => (b.onclick = () => {
  S.p.unit = b.dataset.unit; localStorage.setItem('lastUnit', S.p.unit);
  refreshMenu(); changed();
}));
$('#sizeDown').onclick = () => { S.p.size = Math.max(0.4, +((S.p.size || 1) - 0.2).toFixed(1)); refreshMenu(); changed(); };
$('#sizeUp').onclick = () => { S.p.size = Math.min(4, +((S.p.size || 1) + 0.2).toFixed(1)); refreshMenu(); changed(); };
$('#snapToggle').onchange = (e) => { S.snap = e.target.checked; localStorage.setItem('snap', S.snap ? '1' : '0'); };
$('#clearCalib').onclick = () => {
  if (!refItem()) { toast('אין כיול פעיל'); return; }
  pushUndo(); S.p.items.forEach((i) => (i.ref = false)); changed(); toast('הכיול בוטל');
};
$('#btnDeleteProject').onclick = async () => {
  if (!confirm('למחוק את הצילום וכל המידות שעליו?')) return;
  clearTimeout(saveTimer);
  try { await DB.del(S.p.id); } catch (e) { console.error(e); }
  closeSheet('#menu');
  S.p = null; S.img = null;
  showScreen('home');
};

document.addEventListener('keydown', (e) => {
  if (!S.p || e.target.matches('input, textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) deleteItem(S.sel);
  else if (e.key === 'Escape') { S.sel = null; updateSelBar(); render(); }
});

window.addEventListener('resize', () => { if (S.img) resize(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

/* ================= הפעלה ================= */
(async function init() {
  S.snap = localStorage.getItem('snap') !== '0';
  try { await DB.open(); } catch (e) { console.error(e); toast('אחסון לא זמין — הצילומים לא יישמרו'); }
  showScreen('home');
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
