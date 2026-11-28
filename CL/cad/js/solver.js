// פותר אילוצים גאומטריים (Levenberg-Marquardt) + ניתוח דרגות חופש
// F(x) מחזיר מערך שאריות; המטרה: לאפס את כולן.

export function numJacobian(F, x, r0) {
  const n = x.length, m = r0.length;
  const J = new Array(m);
  for (let i = 0; i < m; i++) J[i] = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const h = 1e-7 * Math.max(1, Math.abs(x[j]));
    const old = x[j];
    x[j] = old + h;
    const r1 = F(x);
    x[j] = old;
    for (let i = 0; i < m; i++) J[i][j] = (r1[i] - r0[i]) / h;
  }
  return J;
}

// פתרון מערכת לינארית סימטרית (אלימינציית גאוס עם ציר חלקי)
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => { const r = Array.from(row); r.push(b[i]); return r; });
  for (let c = 0; c < n; c++) {
    let p = c, best = Math.abs(M[c][c]);
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > best) { best = Math.abs(M[r][c]); p = r; }
    if (best < 1e-300) return null;
    if (p !== c) { const t = M[p]; M[p] = M[c]; M[c] = t; }
    const piv = M[c][c];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / piv;
      if (f === 0) continue;
      const Mr = M[r], Mc = M[c];
      for (let k = c; k <= n; k++) Mr[k] -= f * Mc[k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

const sq = (r) => { let s = 0; for (const v of r) s += v * v; return s; };

export function solveLM(F, x0, { maxIter = 60, tol = 1e-18 } = {}) {
  let x = Float64Array.from(x0);
  const n = x.length;
  let r = F(x);
  if (n === 0 || r.length === 0) return { x, ok: sq(r) < 1e-12, cost: sq(r) };
  let cost = sq(r);
  let lambda = 1e-6;
  for (let it = 0; it < maxIter && cost > tol; it++) {
    const J = numJacobian(F, x, r);
    const m = r.length;
    const A = new Array(n);
    const g = new Array(n).fill(0);
    for (let i = 0; i < n; i++) A[i] = new Float64Array(n);
    for (let k = 0; k < m; k++) {
      const Jk = J[k], rk = r[k];
      for (let i = 0; i < n; i++) {
        const v = Jk[i];
        if (v === 0) continue;
        g[i] += v * rk;
        const Ai = A[i];
        for (let j = 0; j < n; j++) Ai[j] += v * Jk[j];
      }
    }
    let improved = false;
    for (let tries = 0; tries < 12; tries++) {
      const Al = A.map((row, i) => { const c = Float64Array.from(row); c[i] += lambda * (1 + row[i]); return c; });
      const d = solveLinear(Al, g.map((v) => -v));
      if (!d) { lambda *= 10; continue; }
      const xn = Float64Array.from(x);
      let dn = 0;
      for (let i = 0; i < n; i++) { xn[i] += d[i]; dn += d[i] * d[i]; }
      const rn = F(xn);
      const cn = sq(rn);
      if (cn < cost) {
        x = xn; r = rn; cost = cn;
        lambda = Math.max(lambda / 5, 1e-12);
        improved = true;
        if (dn < 1e-24) it = maxIter;
        break;
      }
      lambda *= 8;
    }
    if (!improved) break;
  }
  return { x, ok: cost < 1e-10, cost };
}

// ניתוח דרגות חופש: דרגה של היעקוביאן ואילו משתנים נקבעו לחלוטין
export function analyzeDOF(F, x) {
  const n = x.length;
  const r = F(Float64Array.from(x));
  const m = r.length;
  if (n === 0) return { rank: 0, dof: 0, determined: [], redundant: 0 };
  if (m === 0) return { rank: 0, dof: n, determined: new Array(n).fill(false), redundant: 0 };
  const J = numJacobian(F, Float64Array.from(x), r).map((row) => Array.from(row));
  // RREF
  let maxAbs = 0;
  for (const row of J) for (const v of row) maxAbs = Math.max(maxAbs, Math.abs(v));
  const eps = 1e-6 * Math.max(1, maxAbs);
  const pivCols = [];
  let row = 0;
  for (let c = 0; c < n && row < m; c++) {
    let p = -1, best = eps;
    for (let i = row; i < m; i++) if (Math.abs(J[i][c]) > best) { best = Math.abs(J[i][c]); p = i; }
    if (p < 0) continue;
    [J[row], J[p]] = [J[p], J[row]];
    const pv = J[row][c];
    for (let k = 0; k < n; k++) J[row][k] /= pv;
    for (let i = 0; i < m; i++) {
      if (i === row) continue;
      const f = J[i][c];
      if (Math.abs(f) < 1e-300) continue;
      for (let k = 0; k < n; k++) J[i][k] -= f * J[row][k];
    }
    pivCols.push(c);
    row++;
  }
  const rank = pivCols.length;
  const isPiv = new Array(n).fill(false);
  pivCols.forEach((c) => (isPiv[c] = true));
  const free = [];
  for (let c = 0; c < n; c++) if (!isPiv[c]) free.push(c);
  // וקטורי מרחב האפס: לכל עמודה חופשית f: x_f=1, x_pivot_i = -R[i][f]
  const determined = new Array(n).fill(true);
  for (const f of free) {
    determined[f] = false;
    for (let i = 0; i < rank; i++) if (Math.abs(J[i][f]) > 1e-6) determined[pivCols[i]] = false;
  }
  return { rank, dof: n - rank, determined, redundant: m - rank };
}
