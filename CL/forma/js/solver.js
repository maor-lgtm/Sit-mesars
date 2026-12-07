// Forma — פותר אילוצים לסקיצה (Gauss-Newton ממושקל, צעד בעל שינוי מינימלי)
// אילוצים נשמרים ב-sk.rules: { id, t, refs: [...], v?, s? }
//   refs של עקומה: 'cid'.  refs של נקודה: 'cid:a' | 'cid:b' | 'cid:c' | 'cid:s' | 'cid:e'
// חיבורים: קצוות שנוגעים זה בזה בתחילת הפתרון נשארים מחוברים (אלא אם העקומה "loose").

const hyp = Math.hypot;

export function ruleCurves(rule) { return rule.refs.map((r) => r.split(':')[0]); }

export function pruneRules(sk) {
  if (!sk.rules) return;
  const ids = new Set(sk.curves.map((c) => c.id));
  sk.rules = sk.rules.filter((r) => ruleCurves(r).every((id) => ids.has(id)));
}

// --- גישה לפרמטרים ---
function layout(sk, involved) {
  const slots = new Map(); const X = []; const owner = [];
  for (const c of sk.curves) {
    if (!involved.has(c.id) || c.lock) continue;
    const base = X.length;
    if (c.t === 'line') X.push(c.a[0], c.a[1], c.b[0], c.b[1]);
    else if (c.t === 'circle') X.push(c.c[0], c.c[1], c.r);
    else if (c.t === 'arc') X.push(c.c[0], c.c[1], c.r, c.a0, c.a1);
    else continue;
    slots.set(c.id, base); for (let i = base; i < X.length; i++) owner.push(c.id);
  }
  return { slots, X, owner };
}
function makeAccess(sk, slots) {
  const byId = new Map(sk.curves.map((c) => [c.id, c]));
  const val = (X, id) => {
    const c = byId.get(id); const b = slots.has(id) ? slots.get(id) : -1;
    if (c.t === 'line') return b < 0 ? { a: c.a, b: c.b } : { a: [X[b], X[b + 1]], b: [X[b + 2], X[b + 3]] };
    if (c.t === 'circle') return b < 0 ? { c: c.c, r: c.r } : { c: [X[b], X[b + 1]], r: X[b + 2] };
    if (c.t === 'arc') return b < 0 ? { c: c.c, r: c.r, a0: c.a0, a1: c.a1 } : { c: [X[b], X[b + 1]], r: X[b + 2], a0: X[b + 3], a1: X[b + 4] };
    return null;
  };
  const pt = (X, ref) => {
    const [id, w] = ref.split(':'); const g = val(X, id); if (!g) return [0, 0];
    if (w === 'a' || w === 'b') return g[w];
    if (w === 'c') return g.c;
    const an = w === 's' ? g.a0 : g.a1; return [g.c[0] + g.r * Math.cos(an), g.c[1] + g.r * Math.sin(an)];
  };
  return { byId, val, pt };
}

// --- משוואות לכל אילוץ ---
function residuals(rule, X, A) {
  const { val, pt } = A; const R = rule.refs;
  const L = (i) => val(X, R[i].split(':')[0]);
  const dir = (g) => [g.b[0] - g.a[0], g.b[1] - g.a[1]];
  switch (rule.t) {
    case 'h': { const g = L(0); return [g.b[1] - g.a[1]]; }
    case 'v': { const g = L(0); return [g.b[0] - g.a[0]]; }
    case 'par': { const d1 = dir(L(0)), d2 = dir(L(1)); return [(d1[0] * d2[1] - d1[1] * d2[0]) / (hyp(...d1) || 1)]; }
    case 'perp': { const d1 = dir(L(0)), d2 = dir(L(1)); return [(d1[0] * d2[0] + d1[1] * d2[1]) / (hyp(...d1) || 1)]; }
    case 'eq': { const a = L(0), b = L(1); return a.r !== undefined ? [a.r - b.r] : [hyp(...dir(a)) - hyp(...dir(b))]; }
    case 'len': return [hyp(...dir(L(0))) - rule.v];
    case 'rad': return [L(0).r - rule.v];
    case 'coin': { const p = pt(X, R[0]), q = pt(X, R[1]); return [p[0] - q[0], p[1] - q[1]]; }
    // אילוצים מול גוף: נקודה על נקודה קבועה (מוטלת מהגוף), ומרחק מצלע של גוף
    case 'at': { const p = pt(X, R[0]); return [p[0] - rule.p[0], p[1] - rule.p[1]]; }
    case 'bd': {
      const g = L(0); const P = g.a ? [(g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2] : g.c;
      if (!rule.lb) return [hyp(P[0] - rule.la[0], P[1] - rule.la[1]) - Math.abs(rule.v)];
      const dx = rule.lb[0] - rule.la[0], dy = rule.lb[1] - rule.la[1], n = hyp(dx, dy) || 1;
      return [((P[0] - rule.la[0]) * -dy + (P[1] - rule.la[1]) * dx) / n - rule.v];
    }
    // מרחק בין שתי עקומות: קו-קו (מרחק אמצע הראשון מהשני, עם סימן), קו-עיגול, עיגול-עיגול (מרכזים)
    case 'dd': {
      let a = L(0), b = L(1); let sw = 1;
      if (!b.a && a.a) { const t = a; a = b; b = t; sw = -1; }
      const P = a.a ? [(a.a[0] + a.b[0]) / 2, (a.a[1] + a.b[1]) / 2] : a.c;
      if (b.a) { const dx = b.b[0] - b.a[0], dy = b.b[1] - b.a[1], n = hyp(dx, dy) || 1; return [sw * ((P[0] - b.a[0]) * -dy + (P[1] - b.a[1]) * dx) / n - rule.v]; }
      return [hyp(P[0] - b.c[0], P[1] - b.c[1]) - Math.abs(rule.v)];
    }
    // זווית בין שני קווים: כיוונים מהקצה הקרוב לנקודת המפגש אל הקצה הרחוק
    case 'ang': {
      const g1 = L(0), g2 = L(1);
      const n1 = rule.e1 === 'a' ? g1.a : g1.b, f1 = rule.e1 === 'a' ? g1.b : g1.a, n2 = rule.e2 === 'a' ? g2.a : g2.b, f2 = rule.e2 === 'a' ? g2.b : g2.a;
      const u1 = [f1[0] - n1[0], f1[1] - n1[1]], u2 = [f2[0] - n2[0], f2[1] - n2[1]];
      const a = Math.atan2(rule.s * (u1[0] * u2[1] - u1[1] * u2[0]), u1[0] * u2[0] + u1[1] * u2[1]);
      return [(a - rule.v) * Math.min(hyp(...u1), hyp(...u2))];
    }
    case 'mid': { const g = L(0); const q = pt(X, R[1]); return [(g.a[0] + g.b[0]) / 2 - q[0], (g.a[1] + g.b[1]) / 2 - q[1]]; }
    case 'conc': { const a = L(0), b = L(1); return [a.c[0] - b.c[0], a.c[1] - b.c[1]]; }
    case 'tan': {
      const a = L(0), b = L(1);
      if (a.a) { const d = dir(a); const n = hyp(...d) || 1; const cr = ((b.c[0] - a.a[0]) * d[1] - (b.c[1] - a.a[1]) * d[0]) / n; return [rule.s * cr - b.r]; }
      const D = hyp(a.c[0] - b.c[0], a.c[1] - b.c[1]); return [rule.s > 0 ? D - (a.r + b.r) : D - Math.abs(a.r - b.r)];
    }
    case 'sym': {
      const A0 = L(0), B0 = L(1), ax = L(2); const d = dir(ax); const n2 = d[0] * d[0] + d[1] * d[1] || 1;
      const mir = (p) => { const t = ((p[0] - ax.a[0]) * d[0] + (p[1] - ax.a[1]) * d[1]) / n2; const f = [ax.a[0] + d[0] * t, ax.a[1] + d[1] * t]; return [2 * f[0] - p[0], 2 * f[1] - p[1]]; };
      if (A0.a) { const ma = mir(A0.a), mb = mir(A0.b); const [p, q] = rule.s > 0 ? [B0.b, B0.a] : [B0.a, B0.b]; return [ma[0] - p[0], ma[1] - p[1], mb[0] - q[0], mb[1] - q[1]]; }
      const mc = mir(A0.c); return [mc[0] - B0.c[0], mc[1] - B0.c[1], A0.r - B0.r];
    }
  }
  return [];
}

// --- נקודות קצה מחוברות (חיבור משתמע) ---
function endpointRefs(c) { return c.t === 'line' ? [c.id + ':a', c.id + ':b'] : c.t === 'arc' ? [c.id + ':s', c.id + ':e'] : []; }
function implicitCoincidences(sk, A, scale) {
  const tol = 1e-6 * (1 + scale); const pts = [];
  for (const c of sk.curves) { if (c.loose || c.cons && false) continue; for (const r of endpointRefs(c)) pts.push({ r, p: A.pt(null, r), id: c.id }); }
  const out = [];
  pts.sort((u, v) => u.p[0] - v.p[0]);
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length && pts[j].p[0] - pts[i].p[0] <= tol; j++) {
    if (pts[i].id === pts[j].id) continue;
    if (Math.abs(pts[i].p[1] - pts[j].p[1]) <= tol) out.push({ t: 'coin', refs: [pts[i].r, pts[j].r], implicit: true });
  }
  return out;
}

// --- אלגברה ---
function solveLin(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    if (Math.abs(A[p][i]) < 1e-14) continue;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let k = i + 1; k < n; k++) { const f = A[k][i] / A[i][i]; if (!f) continue; for (let j = i; j < n; j++) A[k][j] -= f * A[i][j]; b[k] -= f * b[i]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { if (Math.abs(A[i][i]) < 1e-14) { x[i] = 0; continue; } let s = b[i]; for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
  return x;
}

// פתרון. pins: רשימת refs (עקומה שלמה או נקודה) שעדיף שלא יזוזו.
export function solveSketch(sk, pins = []) {
  sk.rules = sk.rules || [];
  pruneRules(sk);
  let scale = 1; for (const c of sk.curves) for (const v of [...(c.a || []), ...(c.b || []), ...(c.c || []), c.r || 0]) scale = Math.max(scale, Math.abs(v));
  const A0 = makeAccess(sk, new Map());
  const implicit = implicitCoincidences(sk, A0, scale);
  // עקומות מעורבות: רכיבי קשירות שיש בהם אילוץ
  const parent = new Map(sk.curves.map((c) => [c.id, c.id]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const join = (ids) => { for (let i = 1; i < ids.length; i++) parent.set(find(ids[i]), find(ids[0])); };
  for (const r of [...sk.rules, ...implicit]) join(ruleCurves(r));
  const roots = new Set(sk.rules.map((r) => find(ruleCurves(r)[0])));
  const involved = new Set(sk.curves.filter((c) => roots.has(find(c.id))).map((c) => c.id));
  if (!involved.size) return { ok: true, iters: 0 };
  const rules = [...sk.rules, ...implicit.filter((r) => involved.has(ruleCurves(r)[0]))];
  const { slots, X, owner } = layout(sk, involved);
  if (!X.length) { // הכול נעול — רק בדיקה
    const A = makeAccess(sk, slots); const err = Math.max(0, ...rules.flatMap((r) => residuals(r, X, A).map(Math.abs)));
    return { ok: err < 1e-5 * (1 + scale), iters: 0 };
  }
  const A = makeAccess(sk, slots);
  // משקלים: מוצמד = קשה להזיז
  const invW = new Array(X.length).fill(1);
  for (const p of pins) {
    const [id, w] = p.split(':'); if (!slots.has(id)) continue; const b = slots.get(id); const c = A.byId.get(id);
    const n = c.t === 'line' ? 4 : c.t === 'circle' ? 3 : 5;
    const idx = !w ? [...Array(n).keys()] : w === 'a' ? [0, 1] : w === 'b' ? [2, 3] : w === 'c' ? [0, 1] : w === 'r' ? [2] : [0, 1, 2];
    for (const k of idx) invW[b + k] = 1e-4;
  }
  // זוויות של קשתות: משקל שמתאים ליחידות (רדיאנים מול מ"מ)
  for (const [id, b] of slots) { const c = A.byId.get(id); if (c.t === 'arc') { const r = Math.max(1e-6, c.r); invW[b + 3] /= r * r; invW[b + 4] /= r * r; } }
  const F = (x) => { const out = []; for (const r of rules) for (const v of residuals(r, x, A)) out.push(v); return out; };
  const tol = 1e-7 * (1 + scale);
  let x = X.slice(); let r = F(x); let nr = Math.max(0, ...r.map(Math.abs)); let it = 0;
  const h = 1e-7 * (1 + scale);
  for (; it < 60 && nr > tol; it++) {
    const m = r.length, n = x.length;
    const J = Array.from({ length: m }, () => new Float64Array(n));
    for (let j = 0; j < n; j++) {
      const o = x[j]; x[j] = o + h; const rp = F(x); x[j] = o;
      for (let i = 0; i < m; i++) J[i][j] = (rp[i] - r[i]) / h;
    }
    // (J W⁻¹ Jᵀ + μI) y = -r ; dx = W⁻¹ Jᵀ y
    const M2 = Array.from({ length: m }, () => new Array(m).fill(0));
    for (let i = 0; i < m; i++) for (let k = i; k < m; k++) { let s = 0; const Ji = J[i], Jk = J[k]; for (let j = 0; j < n; j++) if (Ji[j] && Jk[j]) s += Ji[j] * invW[j] * Jk[j]; M2[i][k] = M2[k][i] = s; }
    let tr = 0; for (let i = 0; i < m; i++) tr += M2[i][i]; const mu = 1e-10 * (tr / m + 1);
    for (let i = 0; i < m; i++) M2[i][i] += mu;
    const y = solveLin(M2, r.map((v) => -v));
    const dx = new Array(n).fill(0); for (let i = 0; i < m; i++) if (y[i]) for (let j = 0; j < n; j++) if (J[i][j]) dx[j] += invW[j] * J[i][j] * y[i];
    let step = 1, acc = false;
    const n2 = (v) => v.reduce((s, q) => s + q * q, 0); const base = n2(r);
    for (let ls = 0; ls < 10; ls++) {
      const xn = x.map((v, j) => v + dx[j] * step); const rn = F(xn);
      if (n2(rn) < base || ls === 9) { x = xn; r = rn; acc = true; break; }
      step /= 2;
    }
    if (!acc) break;
    nr = Math.max(0, ...r.map(Math.abs));
  }
  const ok = nr <= 1e-5 * (1 + scale) && x.every(Number.isFinite);
  if (ok) {
    for (const [id, b] of slots) {
      const c = A.byId.get(id);
      if (c.t === 'line') { c.a = [x[b], x[b + 1]]; c.b = [x[b + 2], x[b + 3]]; }
      else if (c.t === 'circle') { c.c = [x[b], x[b + 1]]; c.r = Math.abs(x[b + 2]); }
      else if (c.t === 'arc') { c.c = [x[b], x[b + 1]]; c.r = Math.abs(x[b + 2]); c.a0 = x[b + 3]; c.a1 = x[b + 4]; }
    }
  }
  return { ok, iters: it, err: nr };
}

// מצב התחלתי של אילוץ (סימנים/זיווג) לפי הגאומטריה הנוכחית
export function initRule(sk, rule) {
  const A = makeAccess(sk, new Map()); const g = (i) => A.val(null, rule.refs[i].split(':')[0]);
  if (rule.t === 'tan') {
    const a = g(0), b = g(1);
    if (a.a) { const d = [a.b[0] - a.a[0], a.b[1] - a.a[1]]; const cr = (b.c[0] - a.a[0]) * d[1] - (b.c[1] - a.a[1]) * d[0]; rule.s = cr >= 0 ? 1 : -1; }
    else { const D = hyp(a.c[0] - b.c[0], a.c[1] - b.c[1]); rule.s = Math.abs(D - (a.r + b.r)) <= Math.abs(D - Math.abs(a.r - b.r)) ? 1 : -1; }
  }
  if (rule.t === 'sym') {
    const A0 = g(0), B0 = g(1), ax = g(2);
    if (A0.a) {
      const d = [ax.b[0] - ax.a[0], ax.b[1] - ax.a[1]]; const n2 = d[0] * d[0] + d[1] * d[1] || 1;
      const mir = (p) => { const t = ((p[0] - ax.a[0]) * d[0] + (p[1] - ax.a[1]) * d[1]) / n2; const f = [ax.a[0] + d[0] * t, ax.a[1] + d[1] * t]; return [2 * f[0] - p[0], 2 * f[1] - p[1]]; };
      const ma = mir(A0.a), mb = mir(A0.b); const D = (p, q) => hyp(p[0] - q[0], p[1] - q[1]);
      rule.s = D(ma, B0.b) + D(mb, B0.a) < D(ma, B0.a) + D(mb, B0.b) ? 1 : -1;
    }
  }
  return rule;
}
export const pointOf = (sk, ref) => makeAccess(sk, new Map()).pt(null, ref);
