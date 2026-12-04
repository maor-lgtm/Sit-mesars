// Forma — פאנל אילוצים לסקיצה (Parallel, Perpendicular, ...)
// האילוצים מופעלים כפעולה גאומטרית חד-פעמית על הקווים הנבחרים
import { h, $ } from './app.js';

const S2 = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const CI = {
  parallel: S2('<path d="M5 19L15 5M10 19L20 5"/>'),
  perpendicular: S2('<path d="M5 19h14M7 19V5"/><path d="M7 14h5v5"/>'),
  tangent: S2('<circle cx="12" cy="14" r="5"/><path d="M3 9h18"/>'),
  coincident: S2('<path d="M4 20l8-8M12 12l8-6"/><circle cx="12" cy="12" r="2" fill="currentColor"/>'),
  midpoint: S2('<path d="M4 19L20 5"/><path d="M8 8l8 8"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/>'),
  concentric: S2('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
  hv: S2('<path d="M4 9h16" stroke-dasharray="2.5 2.5"/><path d="M4 15h16"/>'),
  equal: S2('<path d="M5 9h14M5 15h14"/>'),
  symmetry: S2('<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 6L4 12l5 6M15 6l5 6-5 6"/>'),
  disconnect: S2('<path d="M9 9H7a3 3 0 0 0 0 6h2M15 9h2a3 3 0 0 1 0 6h-2"/><path d="M10 12h1M13 12h1"/>'),
  lock: S2('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  construction: S2('<rect x="4" y="5" width="16" height="14" rx="1" stroke-dasharray="3 2.5"/>'),
};

const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const unit = (a) => { const L = Math.hypot(a[0], a[1]) || 1; return [a[0] / L, a[1] / L]; };
const isLine = (c) => c.t === 'line';
const isRound = (c) => c.t === 'circle' || c.t === 'arc';

export function installCons(P) {
  // הקווים הנבחרים (באותה סקיצה)
  P.selCurves = function () {
    const out = [];
    for (const it of this.sel) {
      if (it.kind !== 'curve') continue;
      const sk = this.sk(it.skId); const c = sk && sk.curves.find((x) => x.id === it.cid);
      if (c) out.push({ sk, c });
    }
    if (out.some((x) => x.sk !== out[0].sk)) return [];
    return out;
  };
  // הזזת קצה של קו יחד עם הקווים שמחוברים אליו
  P.setEnd = function (sk, c, which, p) { const old = c[which]; this.movePt(sk, old, p, c); c[which] = [...p]; };

  P.consDefs = function () {
    const cs = this.selCurves().map((x) => x.c); const n = cs.length;
    const lines = cs.filter(isLine), rounds = cs.filter(isRound);
    const all = (f) => n > 0 && cs.every(f);
    return [
      { k: 'parallel', label: 'Parallel', ok: n >= 2 && all(isLine) },
      { k: 'perpendicular', label: 'Perpendicular', ok: n === 2 && all(isLine) },
      { k: 'tangent', label: 'Tangent', ok: n === 2 && rounds.length >= 1 },
      { k: 'coincident', label: 'Coincident', ok: n === 2 },
      { k: 'midpoint', label: 'Midpoint', ok: n === 2 && lines.length >= 1 },
      { k: 'concentric', label: 'Concentric', ok: n === 2 && all(isRound) },
      { k: 'hv', label: 'Horizontal/Vertical', ok: n >= 1 && all(isLine) },
      { k: 'equal', label: 'Equal', ok: n >= 2 && (all(isLine) || all(isRound)) },
      { k: 'symmetry', label: 'Symmetry', ok: n === 3 && isLine(cs[2]) && ((isLine(cs[0]) && isLine(cs[1])) || (isRound(cs[0]) && isRound(cs[1]))) },
      { sep: true },
      { k: 'disconnect', label: 'Disconnect', ok: n >= 1, on: all((c) => c.loose) },
      { k: 'lock', label: 'Lock', ok: n >= 1, on: all((c) => c.lock) },
      { k: 'construction', label: 'Make Construction', ok: n >= 1, on: all((c) => c.cons) },
    ];
  };

  P.renderCons = function () {
    let el = $('#cons');
    if (!el) { el = h('div', { id: 'cons' }); $('#app').append(el); }
    const show = this.doc && !this.op && ((this.tool && this.isSketchTool(this.tool)) || this.draw || this.sel.some((s) => s.kind === 'curve'));
    el.classList.toggle('on', !!show); el.innerHTML = '';
    if (!show) return;
    for (const d of this.consDefs()) {
      if (d.sep) { el.append(h('div', { cls: 'csep' })); continue; }
      el.append(h('button', { cls: 'cons' + (d.ok ? '' : ' off') + (d.on ? ' on' : ''), title: d.label, onclick: () => { if (d.ok) this.applyCons(d.k); else this.toast(this.consHint(d.k)); } },
        h('span', { cls: 'cl' }, d.label), h('span', { cls: 'cic', html: CI[d.k] })));
    }
  };
  P.consHint = function (k) {
    return ({ parallel: 'Select two or more lines', perpendicular: 'Select two lines', tangent: 'Select a line and a circle/arc, or two circles', coincident: 'Select two curves', midpoint: 'Select a line and another curve', concentric: 'Select two circles or arcs', hv: 'Select one or more lines', equal: 'Select two or more lines, or circles/arcs', symmetry: 'Select two curves, then the symmetry line', disconnect: 'Select curves', lock: 'Select curves', construction: 'Select curves' })[k];
  };

  P.applyCons = function (k) {
    const list = this.selCurves(); if (!list.length) return;
    const sk = list[0].sk; const cs = list.map((x) => x.c);
    if (k === 'construction') { this.toggleConstruction(); return; }
    this.pushUndo();
    if (k === 'lock') { const v = !cs.every((c) => c.lock); cs.forEach((c) => { c.lock = v; }); this.toast(v ? 'Locked' : 'Unlocked'); this.changed(); return; }
    if (k === 'disconnect') { const v = !cs.every((c) => c.loose); cs.forEach((c) => { c.loose = v; }); this.toast(v ? 'Disconnected — edits no longer drag connected curves' : 'Reconnected'); this.changed(); return; }
    // הקו/עקומה הראשונה היא הייחוס; השאר זזים אליה. עקומה נעולה לא זזה.
    const movable = (c) => { if (c.lock) { this.toast('This curve is locked'); return false; } return true; };
    const ref = cs[0];
    const lenDir = (c) => { const v = sub(c.b, c.a); return [Math.hypot(...v), unit(v)]; };
    const setLineDir = (c, dir) => { const [L, d0] = lenDir(c); const s = dot(d0, dir) >= 0 ? 1 : -1; this.setEnd(sk, c, 'b', add(c.a, mul(dir, L * s))); };
    switch (k) {
      case 'hv': for (const c of cs) { if (!movable(c)) continue; const v = sub(c.b, c.a); setLineDir(c, Math.abs(v[0]) >= Math.abs(v[1]) ? [1, 0] : [0, 1]); } break;
      case 'parallel': { const [, d] = lenDir(ref); for (const c of cs.slice(1)) if (movable(c)) setLineDir(c, d); break; }
      case 'perpendicular': { const [, d] = lenDir(ref); if (movable(cs[1])) setLineDir(cs[1], [-d[1], d[0]]); break; }
      case 'equal': {
        if (isLine(ref)) { const [L] = lenDir(ref); for (const c of cs.slice(1)) if (movable(c)) { const [, d] = lenDir(c); this.setEnd(sk, c, 'b', add(c.a, mul(d, L))); } }
        else for (const c of cs.slice(1)) if (movable(c)) c.r = ref.r;
        break;
      }
      case 'concentric': if (movable(cs[1])) cs[1].c = [...ref.c]; break;
      case 'coincident': {
        const pts = (c) => isLine(c) ? [['a', c.a], ['b', c.b]] : [['c', c.c]];
        let best = null;
        for (const [, p] of pts(ref)) for (const [w, q] of pts(cs[1])) { const dd = d2(p, q); if (!best || dd < best.d) best = { d: dd, p, w }; }
        if (best && movable(cs[1])) { if (best.w === 'c') cs[1].c = [...best.p]; else this.setEnd(sk, cs[1], best.w, best.p); }
        break;
      }
      case 'midpoint': {
        const L = isLine(ref) ? ref : cs[1]; const X = L === ref ? cs[1] : ref;
        const m = mul(add(L.a, L.b), 0.5);
        if (!movable(X)) break;
        if (isLine(X)) { const w = d2(X.a, m) <= d2(X.b, m) ? 'a' : 'b'; this.setEnd(sk, X, w, m); } else X.c = m;
        break;
      }
      case 'tangent': {
        const line = cs.find(isLine);
        if (line) {
          const R = cs.find(isRound); if (!movable(R)) break;
          const d = unit(sub(line.b, line.a)); const nrm = [-d[1], d[0]]; const s = dot(sub(R.c, line.a), nrm);
          R.c = add(R.c, mul(nrm, (s >= 0 ? 1 : -1) * R.r - s));
        } else {
          const [A, B] = cs; if (!movable(B)) break; const v = sub(B.c, A.c); const D = Math.hypot(...v) || 1;
          const ext = A.r + B.r, int = Math.abs(A.r - B.r); const target = Math.abs(D - ext) <= Math.abs(D - int) ? ext : int;
          B.c = add(A.c, mul(unit(D > 1e-9 ? v : [1, 0]), target));
        }
        break;
      }
      case 'symmetry': {
        const ax = cs[2]; const d = unit(sub(ax.b, ax.a));
        const mir = (p) => { const v = sub(p, ax.a); const t = dot(v, d); const f = add(ax.a, mul(d, t)); return sub(mul(f, 2), p); };
        const [A, B] = cs; if (!movable(B)) break;
        if (isLine(A)) {
          const ma = mir(A.a), mb = mir(A.b);
          const swap = d2(B.a, mb) + d2(B.b, ma) < d2(B.a, ma) + d2(B.b, mb);
          this.setEnd(sk, B, 'a', swap ? mb : ma); this.setEnd(sk, B, 'b', swap ? ma : mb);
        } else { B.c = mir(A.c); B.r = A.r; }
        break;
      }
    }
    this.changed();
  };
}
