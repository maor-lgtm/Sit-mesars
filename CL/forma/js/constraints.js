// Forma — פאנל אילוצים לסקיצה (Parallel, Perpendicular, ...)
// האילוצים מופעלים כפעולה גאומטרית חד-פעמית על הקווים הנבחרים
import { h, $, fmt } from './app.js';
import { solveSketch, initRule, pointOf } from './solver.js';
import { toWorld } from './kernel.js';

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
    const sk = n ? this.selCurves()[0].sk : null; const have = new Set(((sk && sk.rules) || []).map(this.ruleKey));
    const has = (k) => { try { const R = this.rulesFor(k, sk, cs); return R.length > 0 && R.every((r) => have.has(this.ruleKey(r))); } catch (e) { return false; } };
    const D = [
      { k: 'parallel', label: 'Parallel', ok: n >= 2 && all(isLine) },
      { k: 'perpendicular', label: 'Perpendicular', ok: n === 2 && all(isLine) },
      { k: 'tangent', label: 'Tangent', ok: n === 2 && rounds.length >= 1 },
      { k: 'coincident', label: 'Coincident', ok: n === 2 || (n === 1 && this.selBodyEdge()) },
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
    for (const d of D) if (d.ok && d.on === undefined) d.on = has(d.k);
    return D;
  };

  P.renderCons = function () {
    let el = $('#cons');
    if (!el) return;
    const show = this.doc && (!this.op || this.op.sketchEdit) && ((this.tool && this.isSketchTool(this.tool)) || this.draw || this.sel.some((s) => s.kind === 'curve'));
    el.classList.toggle('on', !!show); el.innerHTML = '';
    if (!show) return;
    for (const d of this.consDefs()) {
      if (d.sep) { el.append(h('div', { cls: 'csep' })); continue; }
      el.append(h('button', { cls: 'cons' + (d.ok ? '' : ' off') + (d.on ? ' on' : ''), title: d.label, onclick: () => { if (d.ok) this.applyCons(d.k); else this.toast(this.consHint(d.k)); } },
        h('span', { cls: 'cl' }, d.label), h('span', { cls: 'cic', html: CI[d.k] })));
    }
  };
  P.consHint = function (k) {
    return ({ parallel: 'Select two or more lines', perpendicular: 'Select two lines', tangent: 'Select a line and a circle/arc, or two circles', coincident: 'Select two curves, or a curve and a body edge', midpoint: 'Select a line and another curve', concentric: 'Select two circles or arcs', hv: 'Select one or more lines', equal: 'Select two or more lines, or circles/arcs', symmetry: 'Select two curves, then the symmetry line', disconnect: 'Select curves', lock: 'Select curves', construction: 'Select curves' })[k];
  };

  // ---------- אילוצים קבועים (נשמרים ב-sk.rules ונפתרים בכל עריכה) ----------
  P.ruleKey = (r) => r.t + '|' + [...r.refs].sort().join(',');
  // שינוי + פתרון; אם יש סתירה — חוזרים אחורה
  P.withSolve = function (sk, mutate, pins = [], msg) {
    const snap = JSON.stringify({ curves: sk.curves, rules: sk.rules || [] });
    this.pushUndo();
    mutate();
    const res = solveSketch(sk, pins);
    if (!res.ok) {
      const o = JSON.parse(snap); sk.curves = o.curves; sk.rules = o.rules; this.undoStack.pop();
      this.toast(msg || "Can't apply — it conflicts with other constraints");
      this.changed(); return false;
    }
    this.changed(); return true;
  };
  P.solveNow = function (sk, pins) { if (sk && sk.rules && sk.rules.length) solveSketch(sk, pins); };

  P.rulesFor = function (k, sk, cs) {
    const R = [];
    const ptsOf = (c) => isLine(c) ? [c.id + ':a', c.id + ':b'] : c.t === 'arc' ? [c.id + ':c', c.id + ':s', c.id + ':e'] : [c.id + ':c'];
    const near = (A, B) => { let best = null; for (const p of A) for (const q of B) { const dd = d2(pointOf(sk, p), pointOf(sk, q)); if (!best || dd < best.d) best = { d: dd, p, q }; } return best; };
    const ref = cs[0];
    switch (k) {
      case 'hv': for (const c of cs) { const v = sub(c.b, c.a); R.push({ t: Math.abs(v[0]) >= Math.abs(v[1]) ? 'h' : 'v', refs: [c.id] }); } break;
      case 'parallel': for (const c of cs.slice(1)) R.push({ t: 'par', refs: [ref.id, c.id] }); break;
      case 'perpendicular': R.push({ t: 'perp', refs: [ref.id, cs[1].id] }); break;
      case 'equal': for (const c of cs.slice(1)) R.push({ t: 'eq', refs: [ref.id, c.id] }); break;
      case 'concentric': R.push({ t: 'conc', refs: [ref.id, cs[1].id] }); break;
      case 'coincident': { const b = near(ptsOf(ref), ptsOf(cs[1])); R.push({ t: 'coin', refs: [b.p, b.q] }); break; }
      case 'midpoint': { const L = isLine(ref) ? ref : cs[1]; const X = L === ref ? cs[1] : ref; const m = mul(add(L.a, L.b), 0.5); const b = near([L.id + ':a'], ptsOf(X)); let q = b.q; let bd = Infinity; for (const r of ptsOf(X)) { const dd = d2(pointOf(sk, r), m); if (dd < bd) { bd = dd; q = r; } } R.push({ t: 'mid', refs: [L.id, q] }); break; }
      case 'tangent': { const line = cs.find(isLine); const rs = cs.filter(isRound); R.push({ t: 'tan', refs: line ? [line.id, rs[0].id] : [rs[0].id, rs[1].id] }); break; }
      case 'symmetry': R.push({ t: 'sym', refs: [cs[0].id, cs[1].id, cs[2].id] }); break;
    }
    return R.map((r) => initRule(sk, r));
  };

  // צלע של גוף שנבחרה יחד עם עקומה (ל-Coincident מול הגוף)
  P.selBodyEdge = function () { const es = this.sel.filter((s) => s.kind === 'edge' && s.edge); return es.length === 1 ? es[0] : null; };
  P.applyCons = function (k) {
    if (this.op && this.op.sketchEdit) this.cancelOp(true);
    const list = this.selCurves(); if (!list.length) return;
    const sk = list[0].sk; const cs = list.map((x) => x.c);
    if (k === 'coincident' && cs.length === 1 && this.selBodyEdge()) { const it = this.selBodyEdge(); this.coinBody(sk, cs[0], it.edge, it.bodyId); return; }
    if (k === 'construction') { this.toggleConstruction(); return; }
    if (k === 'lock') { this.pushUndo(); const v = !cs.every((c) => c.lock); cs.forEach((c) => { c.lock = v; }); this.toast(v ? 'Locked' : 'Unlocked'); this.changed(); return; }
    if (k === 'disconnect') {
      this.pushUndo(); const v = !cs.every((c) => c.loose); cs.forEach((c) => { c.loose = v; });
      if (v) { const ids = new Set(cs.map((c) => c.id)); sk.rules = (sk.rules || []).filter((r) => !(r.t === 'coin' && r.refs.some((x) => ids.has(x.split(':')[0])))); }
      this.toast(v ? 'Disconnected' : 'Reconnected'); this.changed(); return;
    }
    const add2 = this.rulesFor(k, sk, cs); sk.rules = sk.rules || [];
    const have = new Set(sk.rules.map(this.ruleKey));
    if (add2.every((r) => have.has(this.ruleKey(r)))) { // לחיצה חוזרת = הסרה
      const del = new Set(add2.map(this.ruleKey)); this.pushUndo(); sk.rules = sk.rules.filter((r) => !del.has(this.ruleKey(r))); this.toast('Constraint removed'); this.changed(); return;
    }
    this.withSolve(sk, () => { for (const r of add2) if (!have.has(this.ruleKey(r))) { r.id = this.newId('k'); sk.rules.push(r); } }, [cs[0].id]);
  };

  // ---------- תגיות אילוצים על השרטוט ----------
  const GLYPH = { h: 'H', v: 'V', par: '∥', perp: '⊥', eq: '=', conc: '◎', tan: 'T', coin: '•', mid: 'M', sym: '⇹' };
  P.renderRules = function () {
    const S = this.scene; S.beginLabels('rk:');
    const act = new Set(this.sel.filter((s) => s.kind === 'curve').map((s) => s.skId)); if (this.draw && this.draw.sk) act.add(this.draw.sk.id);
    if (!this.op || this.op.sketchEdit) for (const sk of this.doc.sketches) {
      if (!act.has(sk.id) || !sk.rules || sk.hidden) continue;
      const byId = new Map(sk.curves.map((c) => [c.id, c])); const cnt = new Map(); const wpp = S.wpp;
      const place = (cid, rule, glyph, cls) => {
        const c = byId.get(cid); if (!c) return;
        let p, t;
        if (isLine(c)) { p = mul(add(c.a, c.b), 0.5); t = unit(sub(c.b, c.a)); }
        else { const an = c.t === 'arc' ? (c.a0 + c.a1) / 2 + (c.a1 < c.a0 ? Math.PI : 0) : -Math.PI / 4; p = [c.c[0] + c.r * Math.cos(an), c.c[1] + c.r * Math.sin(an)]; t = [-Math.sin(an), Math.cos(an)]; }
        const w = String(glyph).length > 2 ? 30 + String(glyph).length * 6.5 : 24; const k0 = cnt.get(cid) || 34; cnt.set(cid, k0 + w + 6); const k = k0 + w / 2;
        // היסט במרחק קבוע על המסך (גם במבט אלכסוני): הצידה מהקו ולא באמצע שלו — כדי שהקשה על הקו תבחר אותו
        const nrm = [-t[1], t[0]]; const sp = S.project(toWorld(sk.frame, p[0], p[1]));
        const px = (v) => { const q2 = S.project(toWorld(sk.frame, p[0] + v[0] * wpp, p[1] + v[1] * wpp)); return Math.max(0.05, Math.hypot(q2[0] - sp[0], q2[1] - sp[1])); };
        const an = Math.min(24 / px(nrm), 120), at = Math.min(1 / px(t), 6);
        const q = add(add(p, mul(nrm, -wpp * an)), mul(t, wpp * at * k));
        const el = S.label('rk:' + rule.id + ':' + cid, glyph, toWorld(sk.frame, q[0], q[1]), 'rbadge ' + (cls || ''), (e) => { e.addEventListener('pointerdown', (ev) => ev.stopPropagation()); e.addEventListener('click', () => e._fn && e._fn(e)); });
        el._fn = (e) => this.ruleMenu(e, sk, rule);
      };
      for (const r of sk.rules) {
        if (!r.id) r.id = this.newId('k');
        if (r.t === 'len') place(r.refs[0], r, fmt(r.v) + ' mm', 'dim');
        else if (r.t === 'rad') place(r.refs[0], r, 'R ' + fmt(r.v), 'dim');
        else if (r.t === 'coin' || r.t === 'mid') place(r.refs[r.t === 'mid' ? 0 : 1].split(':')[0], r, GLYPH[r.t]);
        else if (r.t === 'sym') place(r.refs[2], r, GLYPH.sym);
        else if (r.t === 'ang') place(r.refs[1], r, fmt(r.v * 180 / Math.PI, 1) + '°', 'dim');
        else if (r.t === 'dd') place(r.refs[0], r, '↔ ' + fmt(Math.abs(r.v)) + ' mm', 'dim');
        else if (r.t === 'at') place(r.refs[0].split(':')[0], r, '⚓', 'body');
        else if (r.t === 'bd') place(r.refs[0], r, '⚓ ' + fmt(Math.abs(r.v)) + ' mm', 'dim body');
        else for (const id of r.refs) place(id.split(':')[0], r, GLYPH[r.t]);
      }
      for (const c of sk.curves) if (c.lock) place(c.id, { id: 'L' + c.id, t: 'lock', refs: [c.id] }, '🔒', 'lock');
    }
    S.endLabels('rk:');
  };
  P.ruleMenu = function (el, sk, rule) {
    const items = [];
    if (rule.t === 'lock') items.push({ label: 'Unlock', fn: () => { this.pushUndo(); const c = sk.curves.find((x) => x.id === rule.refs[0]); if (c) c.lock = false; this.changed(); } });
    else {
      if (rule.t === 'ang') items.push({ label: 'Edit angle', fn: () => { const A = sk.curves.find((x) => x.id === rule.refs[0]), B = sk.curves.find((x) => x.id === rule.refs[1]); if (A && B) this.numpad('Angle', +(rule.v * 180 / Math.PI).toFixed(2), '°', (v) => this.editAngle(sk, A, B, v)); } });
      if (rule.t === 'dd') items.push({ label: 'Edit distance', fn: () => { const A = sk.curves.find((x) => x.id === rule.refs[0]), B = sk.curves.find((x) => x.id === rule.refs[1]); if (A && B) this.numpad('Distance', Math.abs(rule.v), 'mm', (v) => this.editPair(sk, A, B, v)); } });
      if (rule.t === 'bd') items.push({ label: 'Edit distance from body', fn: () => this.numpad('Distance from edge', Math.abs(rule.v), 'mm', (v) => { if (v >= 0) this.withSolve(sk, () => { const nv = (rule.v < 0 ? -1 : 1) * v; const c = sk.curves.find((x) => x.id === rule.refs[0]); const P2 = this.bdPoint(sk, rule); let dv; if (rule.lb) { const dx = rule.lb[0] - rule.la[0], dy = rule.lb[1] - rule.la[1], n = Math.hypot(dx, dy) || 1, k = nv - this.bdSigned(rule, P2); dv = [-dy / n * k, dx / n * k]; } else { const d = Math.hypot(P2[0] - rule.la[0], P2[1] - rule.la[1]) || 1, k = (v - d) / d; dv = [(P2[0] - rule.la[0]) * k, (P2[1] - rule.la[1]) * k]; } if (c) this.moveComp(sk, c, dv); rule.v = nv; }, [rule.refs[0]]); }) });
      if (rule.t === 'len' || rule.t === 'rad') items.push({ label: 'Edit value', fn: () => this.numpad(rule.t === 'len' ? 'Length' : 'Radius', rule.v, 'mm', (v) => { if (v > 0) this.withSolve(sk, () => { rule.v = v; }, []); }) });
      items.push({ label: 'Delete constraint', danger: true, fn: () => { this.pushUndo(); sk.rules = sk.rules.filter((r) => r !== rule); this.changed(); } });
    }
    this.menu(el, items);
  };
}
