// ייצוא למתכנן: DXF של סקיצות ו-PDF עם מבטים ומידות
import { dimGeometry, arrowSegs, fmt } from './dimgeom.js';
import { toWorld } from './model.js';

// ================= DXF (R12, נפתח ב-SolidWorks / AutoCAD / DraftSight) =================
export function sketchToDXF(sk, opts = {}) {
  const out = [];
  const g = (code, val) => out.push(String(code), String(val));
  const n = (v) => (Math.abs(v) < 1e-12 ? 0 : +v.toFixed(6));
  const bb = sk.bbox() || { x0: -10, y0: -10, x1: 10, y1: 10 };
  const size = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0, 10);
  const th = Math.max(2.5, +(size * 0.025).toFixed(1)); // גובה טקסט מידה
  // HEADER
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$INSUNITS'); g(70, 4);
  g(9, '$MEASUREMENT'); g(70, 1);
  g(9, '$EXTMIN'); g(10, n(bb.x0)); g(20, n(bb.y0)); g(30, 0);
  g(9, '$EXTMAX'); g(10, n(bb.x1)); g(20, n(bb.y1)); g(30, 0);
  g(0, 'ENDSEC');
  // TABLES: סוגי קו ושכבות
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 2);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0);
  g(0, 'LTYPE'); g(2, 'CENTER'); g(70, 0); g(3, 'Center ____ _ ____ _'); g(72, 65); g(73, 4); g(40, 20); g(49, 12); g(49, -3); g(49, 2); g(49, -3);
  g(0, 'ENDTAB');
  const layers = [['0', 7, 'CONTINUOUS'], ['SKETCH', 7, 'CONTINUOUS'], ['CONSTRUCTION', 8, 'CENTER'], ['DIMENSIONS', 5, 'CONTINUOUS'], ['POINTS', 3, 'CONTINUOUS']];
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length);
  for (const [name, col, lt] of layers) { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, col); g(6, lt); }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  // ENTITIES
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const line = (x1, y1, x2, y2, layer) => { g(0, 'LINE'); g(8, layer); g(10, n(x1)); g(20, n(y1)); g(30, 0); g(11, n(x2)); g(21, n(y2)); g(31, 0); };
  for (const e of sk.entities) {
    const layer = e.cons ? 'CONSTRUCTION' : 'SKETCH';
    if (e.t === 'line') { const a = sk.pt(e.a), b = sk.pt(e.b); line(a.x, a.y, b.x, b.y, layer); }
    else if (e.t === 'circle') { const c = sk.pt(e.c); g(0, 'CIRCLE'); g(8, layer); g(10, n(c.x)); g(20, n(c.y)); g(30, 0); g(40, n(e.r)); }
    else if (e.t === 'arc') {
      const { a0, sw, r, c } = sk.arcAngles(e);
      g(0, 'ARC'); g(8, layer); g(10, n(c.x)); g(20, n(c.y)); g(30, 0); g(40, n(r));
      g(50, n((a0 * 180) / Math.PI)); g(51, n(((a0 + sw) * 180) / Math.PI));
    } else if (e.t === 'point') { const p = sk.pt(e.p); g(0, 'POINT'); g(8, 'POINTS'); g(10, n(p.x)); g(20, n(p.y)); g(30, 0); }
  }
  if (opts.dims !== false) {
    const wpp = th / 9;
    for (const c of sk.cons) {
      const gm = dimGeometry(sk, c, wpp); if (!gm) continue;
      for (const l of gm.lines) line(l[0], l[1], l[2], l[3], 'DIMENSIONS');
      for (const [tip, d] of gm.arrows) {
        const { b0, b1 } = arrowSegs(tip, d, th);
        g(0, 'SOLID'); g(8, 'DIMENSIONS'); g(10, n(tip[0])); g(20, n(tip[1])); g(30, 0); g(11, n(b0[0])); g(21, n(b0[1])); g(31, 0); g(12, n(b1[0])); g(22, n(b1[1])); g(32, 0); g(13, n(b1[0])); g(23, n(b1[1])); g(33, 0);
      }
      const txt = gm.text.replace('Ø', '%%c').replace('°', '%%d');
      g(0, 'TEXT'); g(8, 'DIMENSIONS'); g(10, n(gm.lp[0])); g(20, n(gm.lp[1])); g(30, 0); g(40, th); g(1, txt);
      g(72, 1); g(73, 2); g(11, n(gm.lp[0])); g(21, n(gm.lp[1] + th * 0.3)); g(31, 0);
    }
  }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// ================= ציור סקיצה על קנבס =================
export function drawSketch(ctx, sk, box, opts = {}) {
  // box: {x,y,w,h} בפיקסלים. מחזיר את קנה המידה
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const e of sk.entities) for (const [x, y] of sk.polyline(e, 32)) add(x, y);
  if (x0 === Infinity) return null;
  // הערכה ראשונה, ואז כוללים את המידות
  let s = Math.min(box.w / Math.max(x1 - x0, 1e-6), box.h / Math.max(y1 - y0, 1e-6)) * 0.8;
  for (let pass = 0; pass < 2; pass++) {
    for (const c of sk.cons) { const gm = dimGeometry(sk, c, 1 / s); if (!gm) continue; for (const l of gm.lines) { add(l[0], l[1]); add(l[2], l[3]); } add(gm.lp[0], gm.lp[1]); }
    s = Math.min(box.w / Math.max(x1 - x0, 1e-6), box.h / Math.max(y1 - y0, 1e-6)) * 0.88;
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const X = (x) => box.x + box.w / 2 + (x - cx) * s;
  const Y = (y) => box.y + box.h / 2 - (y - cy) * s;
  const k = opts.k || 1;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const e of sk.entities) {
    if (e.t === 'point') { const p = sk.pt(e.p); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 3 * k, 0, Math.PI * 2); ctx.fill(); continue; }
    const pl = sk.polyline(e, 128);
    ctx.beginPath();
    pl.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.strokeStyle = e.cons ? '#7a8496' : '#000';
    ctx.lineWidth = (e.cons ? 1.2 : 2.6) * k;
    ctx.setLineDash(e.cons ? [14 * k, 5 * k, 3 * k, 5 * k] : []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // ראשית
  if (X(0) > box.x && X(0) < box.x + box.w && Y(0) > box.y && Y(0) < box.y + box.h) {
    ctx.strokeStyle = '#c02020'; ctx.lineWidth = 1.6 * k;
    ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(0) + 26 * k, Y(0)); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(0), Y(0) - 26 * k); ctx.stroke();
  }
  // מידות
  const font = 22 * k;
  ctx.font = `600 ${font}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const c of sk.cons) {
    const gm = dimGeometry(sk, c, 1 / s); if (!gm) continue;
    const col = c.driven ? '#666' : '#0b3d91';
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.3 * k;
    ctx.beginPath();
    for (const l of gm.lines) { ctx.moveTo(X(l[0]), Y(l[1])); ctx.lineTo(X(l[2]), Y(l[3])); }
    ctx.stroke();
    for (const [tip, d] of gm.arrows) {
      const { b0, b1 } = arrowSegs(tip, d, (14 * k) / s);
      ctx.beginPath(); ctx.moveTo(X(tip[0]), Y(tip[1])); ctx.lineTo(X(b0[0]), Y(b0[1])); ctx.lineTo(X(b1[0]), Y(b1[1])); ctx.closePath(); ctx.fill();
    }
    const tw = ctx.measureText(gm.text).width;
    ctx.fillStyle = '#fff'; ctx.fillRect(X(gm.lp[0]) - tw / 2 - 4 * k, Y(gm.lp[1]) - font * 0.62, tw + 8 * k, font * 1.24);
    ctx.fillStyle = col; ctx.fillText(gm.text, X(gm.lp[0]), Y(gm.lp[1]));
  }
  ctx.restore();
  return s;
}

// ================= בניית PDF מתמונות JPEG =================
export async function canvasesToPDF(canvases) {
  const enc = new TextEncoder();
  const parts = []; let len = 0; const offs = [];
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const W = 842, H = 595; // A4 לרוחב בנקודות
  const nP = canvases.length;
  // אובייקטים: 1 קטלוג, 2 דפים, לכל דף: דף, תוכן, תמונה
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const obj = (id, body) => { offs[id] = len; push(`${id} 0 obj\n`); if (Array.isArray(body)) body.forEach(push); else push(body); push('\nendobj\n'); };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const kids = []; for (let i = 0; i < nP; i++) kids.push(`${3 + i * 3} 0 R`);
  obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${nP} >>`);
  for (let i = 0; i < nP; i++) {
    const c = canvases[i];
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const jpg = new Uint8Array(await blob.arrayBuffer());
    const pid = 3 + i * 3, cid = pid + 1, iid = pid + 2;
    obj(pid, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im${i} ${iid} 0 R >> >> /Contents ${cid} 0 R >>`);
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im${i} Do Q`;
    obj(cid, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    obj(iid, [`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream']);
  }
  const xref = len; const total = 3 + nP * 3;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  push(x + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// ================= דף שרטוט: מסגרת וטבלת כותרת =================
export const PAGE = { w: 1754, h: 1240, m: 36, S: 2 };
export function newPage() {
  // רזולוציה כפולה (≈300dpi) לפרטים חדים; ציור בקואורדינטות לוגיות
  const c = document.createElement('canvas'); c.width = PAGE.w * PAGE.S; c.height = PAGE.h * PAGE.S;
  const ctx = c.getContext('2d');
  ctx.scale(PAGE.S, PAGE.S);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PAGE.w, PAGE.h);
  ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeRect(PAGE.m, PAGE.m, PAGE.w - 2 * PAGE.m, PAGE.h - 2 * PAGE.m);
  return { c, ctx };
}
// rows: [[label, value], ...]
export function titleBlock(ctx, title, rows, rtl) {
  const bw = 640, rh = 40, bh = 70 + rows.length * rh;
  const x = PAGE.w - PAGE.m - bw, y = PAGE.h - PAGE.m - bh;
  ctx.save();
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, bw, bh);
  ctx.strokeStyle = '#000'; ctx.lineWidth = 2.5; ctx.strokeRect(x, y, bw, bh);
  ctx.fillStyle = '#f1f3f6'; ctx.fillRect(x + 1, y + 1, bw - 2, 68);
  ctx.beginPath(); ctx.moveTo(x, y + 70); ctx.lineTo(x + bw, y + 70); ctx.stroke();
  ctx.fillStyle = '#000'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px Arial, sans-serif'; ctx.textAlign = 'center';
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.fillText(title, x + bw / 2, y + 36);
  ctx.lineWidth = 1;
  rows.forEach(([k, v], i) => {
    const yy = y + 70 + i * rh;
    if (i) { ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + bw, yy); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(x + 200, yy); ctx.lineTo(x + 200, yy + rh); ctx.stroke();
    ctx.font = '22px Arial, sans-serif'; ctx.fillStyle = '#444';
    ctx.textAlign = 'center'; ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.fillText(k, x + 100, yy + rh / 2);
    ctx.font = 'bold 22px Arial, sans-serif'; ctx.fillStyle = '#000';
    ctx.direction = /[\u0590-\u05FF]/.test(v) ? 'rtl' : 'ltr';
    ctx.fillText(v, x + 200 + (bw - 200) / 2, yy + rh / 2);
  });
  ctx.font = '16px Arial'; ctx.fillStyle = '#888'; ctx.textAlign = 'left'; ctx.direction = 'ltr';
  ctx.fillText('PadCAD', PAGE.m + 10, PAGE.h - PAGE.m - 14);
  ctx.restore();
  return { x, y, w: bw, h: bh };
}
// מידה כוללת על תמונת מבט (קו עם חצים וטקסט)
export function overallDim(ctx, a, b, off, text, k = 1) {
  // a,b: נקודות במסך; off: וקטור היסט בפיקסלים
  const A = [a[0] + off[0], a[1] + off[1]], B = [b[0] + off[0], b[1] + off[1]];
  const d = [B[0] - A[0], B[1] - A[1]]; const L = Math.hypot(d[0], d[1]) || 1; const u = [d[0] / L, d[1] / L];
  const on = Math.hypot(off[0], off[1]) || 1; const nu = [off[0] / on, off[1] / on];
  ctx.save(); ctx.strokeStyle = '#0b3d91'; ctx.fillStyle = '#0b3d91'; ctx.lineWidth = 1.5 * k;
  ctx.beginPath();
  ctx.moveTo(a[0] + nu[0] * 6, a[1] + nu[1] * 6); ctx.lineTo(A[0] + nu[0] * 10, A[1] + nu[1] * 10);
  ctx.moveTo(b[0] + nu[0] * 6, b[1] + nu[1] * 6); ctx.lineTo(B[0] + nu[0] * 10, B[1] + nu[1] * 10);
  ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
  const ar = 16 * k;
  for (const [p, s] of [[A, -1], [B, 1]]) {
    ctx.beginPath(); ctx.moveTo(p[0], p[1]);
    ctx.lineTo(p[0] - s * u[0] * ar - u[1] * ar * 0.33, p[1] - s * u[1] * ar + u[0] * ar * 0.33);
    ctx.lineTo(p[0] - s * u[0] * ar + u[1] * ar * 0.33, p[1] - s * u[1] * ar - u[0] * ar * 0.33); ctx.closePath(); ctx.fill();
  }
  const m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  ctx.translate(m[0], m[1]);
  let ang = Math.atan2(u[1], u[0]); if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
  ctx.rotate(ang);
  ctx.font = `600 ${22 * k}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = '#fff'; ctx.fillRect(-tw / 2 - 4, -26 * k, tw + 8, 24 * k);
  ctx.fillStyle = '#0b3d91'; ctx.fillText(text, 0, -4);
  ctx.restore();
}
// מידות אורדינטה: base = קו הייחוס, marks = [{p: מיקום במסך, text}], dir 'h' (מעל) או 'v' (מימין)
export function ordinateDims(ctx, edge, marks, dir, gap = 46) {
  ctx.save(); ctx.strokeStyle = '#0b3d91'; ctx.fillStyle = '#0b3d91'; ctx.lineWidth = 1.2;
  ctx.font = '600 19px Arial, sans-serif'; ctx.textBaseline = 'middle';
  let last = -1e9;
  const sorted = [...marks].sort((a, b) => a.p - b.p);
  for (const m of sorted) {
    if (Math.abs(m.p - last) < 24) continue; last = m.p;
    ctx.beginPath();
    if (dir === 'h') { ctx.moveTo(m.p, edge - 6); ctx.lineTo(m.p, edge - gap); ctx.stroke(); ctx.save(); ctx.translate(m.p, edge - gap - 4); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'left'; ctx.fillText(m.text, 0, 0); ctx.restore(); }
    else { ctx.moveTo(edge + 6, m.p); ctx.lineTo(edge + gap, m.p); ctx.stroke(); ctx.textAlign = 'left'; ctx.fillText(m.text, edge + gap + 4, m.p); }
  }
  ctx.restore();
}
// הערת קוטר עם קו מוביל
export function holeCallout(ctx, p, rPx, text) {
  const a = -Math.PI / 4; const sx = p[0] + Math.cos(a) * rPx, sy = p[1] + Math.sin(a) * rPx;
  const ex = sx + 46, ey = sy - 46;
  ctx.save(); ctx.strokeStyle = '#0b3d91'; ctx.fillStyle = '#0b3d91'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(ex + 10, ey); ctx.stroke();
  const ar = 12, ang = Math.atan2(sy - ey, sx - ex);
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - ar * Math.cos(ang - 0.3), sy - ar * Math.sin(ang - 0.3)); ctx.lineTo(sx - ar * Math.cos(ang + 0.3), sy - ar * Math.sin(ang + 0.3)); ctx.closePath(); ctx.fill();
  ctx.font = '600 21px Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width; ctx.fillStyle = '#fff'; ctx.fillRect(ex + 12, ey - 13, tw + 8, 26);
  ctx.fillStyle = '#0b3d91'; ctx.fillText(text, ex + 16, ey);
  // סימן מרכז
  ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.setLineDash([8, 3, 2, 3]);
  ctx.beginPath(); ctx.moveTo(p[0] - rPx - 8, p[1]); ctx.lineTo(p[0] + rPx + 8, p[1]); ctx.moveTo(p[0], p[1] - rPx - 8); ctx.lineTo(p[0], p[1] + rPx + 8); ctx.stroke();
  ctx.restore();
}
// טבלה פשוטה
export function table(ctx, x, y, w, cols, rows, rtl) {
  const rh = 34; const widths = cols.map((c) => c.w * w);
  ctx.save(); ctx.font = 'bold 19px Arial, sans-serif'; ctx.textBaseline = 'middle'; ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.fillStyle = '#eef2f7'; ctx.fillRect(x, y, w, rh); ctx.strokeStyle = '#8a94a6'; ctx.lineWidth = 1;
  let cx = x;
  cols.forEach((c, i) => { ctx.fillStyle = '#111'; ctx.textAlign = 'left'; ctx.fillText(c.t, cx + 8, y + rh / 2); cx += widths[i]; });
  ctx.font = '18px Arial, sans-serif';
  let yy = y + rh;
  for (const r of rows) {
    // שבירת שורה בעמודה האחרונה
    const lines = []; const last = String(r[r.length - 1]); const maxW = widths[widths.length - 1] - 16;
    let cur = '';
    for (const wd of last.split(' ')) { const tst = cur ? cur + ' ' + wd : wd; if (ctx.measureText(tst).width > maxW && cur) { lines.push(cur); cur = wd; } else cur = tst; }
    lines.push(cur);
    const h = Math.max(rh, 10 + lines.length * 24);
    if (yy + h > PAGE.h - PAGE.m - 10) break;
    cx = x;
    r.forEach((v, i) => {
      ctx.fillStyle = '#111'; ctx.textAlign = 'left';
      if (i === r.length - 1) lines.forEach((ln, k) => ctx.fillText(ln, cx + 8, yy + 17 + k * 24));
      else ctx.fillText(String(v), cx + 8, yy + h / 2);
      cx += widths[i];
    });
    ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke();
    yy += h;
  }
  ctx.strokeRect(x, y, w, yy - y);
  cx = x; for (let i = 0; i < widths.length - 1; i++) { cx += widths[i]; ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx, yy); ctx.stroke(); }
  ctx.restore();
  return yy;
}
export { fmt, toWorld };
