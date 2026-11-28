// גאומטריית מידות בסקיצה (משותף לתצוגה ולייצוא PDF/DXF)
const TAU = Math.PI * 2;
export const fmt = (x, d = 2) => { const v = Math.abs(x) < 1e-9 ? 0 : x; return (+v.toFixed(d)).toString(); };
export function norm2(v) { const L = Math.hypot(v[0], v[1]) || 1; return [v[0] / L, v[1] / L]; }
export function mid(sk, e) {
  if (e.t === 'line') { const a = sk.pt(e.a), b = sk.pt(e.b); return [(a.x + b.x) / 2, (a.y + b.y) / 2]; }
  const pl = sk.polyline(e, 16); return pl[Math.floor(pl.length / 2)];
}
export function foot(sk, lid, q) {
  const l = sk.ent(lid); const a = sk.pt(l.a), b = sk.pt(l.b);
  const dx = b.x - a.x, dy = b.y - a.y; const tt = ((q[0] - a.x) * dx + (q[1] - a.y) * dy) / (dx * dx + dy * dy || 1);
  return [a.x + tt * dx, a.y + tt * dy];
}
export function dirOf(sk, lid, s = 1) { const l = sk.ent(lid); const a = sk.pt(l.a), b = sk.pt(l.b); return [(b.x - a.x) * s, (b.y - a.y) * s]; }
export function lineX(sk, e1, e2) {
  const a = sk.pt(e1.a), b = sk.pt(e1.b), c = sk.pt(e2.a), d = sk.pt(e2.b);
  const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(den) < 1e-12) return null;
  const tt = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / den;
  return [a.x + tt * (b.x - a.x), a.y + tt * (b.y - a.y)];
}
export function dimAnchor(sk, c) {
  const P = (id) => { const p = sk.pt(id); return [p.x, p.y]; };
  switch (c.t) {
    case 'dist': { const a = P(c.a), b = P(c.b); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
    case 'pldist': { const q = P(c.p); const f = foot(sk, c.l, q); return [(q[0] + f[0]) / 2, (q[1] + f[1]) / 2]; }
    case 'lldist': { const q = P(sk.ent(c.l2).a); const f = foot(sk, c.l1, q); return [(q[0] + f[0]) / 2, (q[1] + f[1]) / 2]; }
    case 'diam': case 'rad': return P(sk.ent(c.e).c);
    case 'angle': { const X = lineX(sk, sk.ent(c.l1), sk.ent(c.l2)); return X || mid(sk, sk.ent(c.l1)); }
  }
  return [0, 0];
}
export function dimText(c) {
  const v = c.value;
  const s = c.t === 'diam' ? 'Ø' + fmt(v) : c.t === 'rad' ? 'R' + fmt(v) : c.t === 'angle' ? fmt(v, 2) + '°' : fmt(v);
  return c.driven ? '(' + s + ')' : s;
}
// מחזיר קווים, חצים (קצה+כיוון) ומיקום טקסט. wpp = יחידות סקיצה לפיקסל
export function dimGeometry(sk, c, wpp) {
  const P = (id) => { const p = sk.pt(id); return [p.x, p.y]; };
  const lines = []; const arrows = [];
  const anc = dimAnchor(sk, c); const off = c.off || [0, 0];
  const lp = [anc[0] + off[0], anc[1] + off[1]];
  const ext = wpp * 5;
  const linear = (a, b, dir) => {
    const n = [-dir[1], dir[0]];
    const hA = (lp[0] - a[0]) * n[0] + (lp[1] - a[1]) * n[1];
    const hB = (lp[0] - b[0]) * n[0] + (lp[1] - b[1]) * n[1];
    const A = [a[0] + n[0] * hA, a[1] + n[1] * hA], B = [b[0] + n[0] * hB, b[1] + n[1] * hB];
    const sA = Math.sign(hA) || 1, sB = Math.sign(hB) || 1;
    lines.push([a[0], a[1], A[0] + n[0] * ext * sA, A[1] + n[1] * ext * sA], [b[0], b[1], B[0] + n[0] * ext * sB, B[1] + n[1] * ext * sB]);
    const tA = (lp[0] - A[0]) * dir[0] + (lp[1] - A[1]) * dir[1]; const L = (B[0] - A[0]) * dir[0] + (B[1] - A[1]) * dir[1];
    const s0 = Math.min(0, tA, L), s1 = Math.max(0, tA, L);
    lines.push([A[0] + dir[0] * s0, A[1] + dir[1] * s0, A[0] + dir[0] * s1, A[1] + dir[1] * s1]);
    const sg = Math.sign(L) || 1;
    arrows.push([A, [-dir[0] * sg, -dir[1] * sg]], [B, [dir[0] * sg, dir[1] * sg]]);
  };
  try {
    if (c.t === 'dist') {
      const a = P(c.a), b = P(c.b);
      if (c.mode === 'h') linear(a, b, [1, 0]); else if (c.mode === 'v') linear(a, b, [0, 1]);
      else { const d = norm2([b[0] - a[0], b[1] - a[1]]); linear(a, b, d[0] || d[1] ? d : [1, 0]); }
    } else if (c.t === 'pldist' || c.t === 'lldist') {
      const q = c.t === 'pldist' ? P(c.p) : P(sk.ent(c.l2).a); const l = sk.ent(c.t === 'pldist' ? c.l : c.l1);
      const f = foot(sk, l.id, q); const d = norm2([q[0] - f[0], q[1] - f[1]]);
      linear(f, q, d[0] || d[1] ? d : [0, 1]);
    } else if (c.t === 'diam' || c.t === 'rad') {
      const e = sk.ent(c.e); const cc = P(e.c); const r = sk.radius(e);
      const u = norm2([lp[0] - cc[0], lp[1] - cc[1]]);
      const far = Math.max(r, Math.hypot(lp[0] - cc[0], lp[1] - cc[1]));
      const p1 = [cc[0] + u[0] * r, cc[1] + u[1] * r];
      if (c.t === 'diam') { const p0 = [cc[0] - u[0] * r, cc[1] - u[1] * r]; lines.push([p0[0], p0[1], cc[0] + u[0] * far, cc[1] + u[1] * far]); arrows.push([p1, u], [p0, [-u[0], -u[1]]]); }
      else { lines.push([cc[0], cc[1], cc[0] + u[0] * far, cc[1] + u[1] * far]); arrows.push([p1, u]); }
    } else if (c.t === 'angle') {
      const X = lineX(sk, sk.ent(c.l1), sk.ent(c.l2)); if (!X) return null;
      const u1 = norm2(dirOf(sk, c.l1, c.s1)), u2 = norm2(dirOf(sk, c.l2, c.s2));
      const rr = Math.hypot(lp[0] - X[0], lp[1] - X[1]);
      const a0 = Math.atan2(u1[1], u1[0]); let sw = Math.atan2(u2[1], u2[0]) - a0; while (sw < 0) sw += TAU; while (sw > TAU) sw -= TAU;
      const n = 24; let prev = null;
      for (let i = 0; i <= n; i++) { const an = a0 + (sw * i) / n; const q = [X[0] + rr * Math.cos(an), X[1] + rr * Math.sin(an)]; if (prev) lines.push([prev[0], prev[1], q[0], q[1]]); prev = q; }
      lines.push([X[0], X[1], X[0] + u1[0] * rr * 1.05, X[1] + u1[1] * rr * 1.05], [X[0], X[1], X[0] + u2[0] * rr * 1.05, X[1] + u2[1] * rr * 1.05]);
      const e1 = [X[0] + u1[0] * rr, X[1] + u1[1] * rr], e2 = [X[0] + rr * Math.cos(a0 + sw), X[1] + rr * Math.sin(a0 + sw)];
      arrows.push([e1, [u1[1], -u1[0]]], [e2, [-Math.sin(a0 + sw), Math.cos(a0 + sw)]]);
    } else return null;
  } catch (e) { return null; }
  return { lines, arrows, lp, text: dimText(c) };
}
// משולש חץ כשלושה קטעים
export function arrowSegs(tip, d, ar) {
  const n = [-d[1], d[0]];
  const b0 = [tip[0] - d[0] * ar + n[0] * ar * 0.33, tip[1] - d[1] * ar + n[1] * ar * 0.33], b1 = [tip[0] - d[0] * ar - n[0] * ar * 0.33, tip[1] - d[1] * ar - n[1] * ar * 0.33];
  return { tip, b0, b1 };
}
