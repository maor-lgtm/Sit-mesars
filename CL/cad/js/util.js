// עזרי DOM ומספרים
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'cls') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
export const evalNum = (s) => {
  const str = String(s).replace(/,/g, '.').replace(/[^0-9+\-*/().\se]/gi, '');
  if (!str.trim()) return NaN;
  try { const v = Function('"use strict";return (' + str + ')')(); return Number.isFinite(v) ? v : NaN; } catch (e) { return NaN; }
};
