// מצב Visualization: פאנל חומרים וסביבה בסגנון Shapr3D
import { $, h } from './app.js';
import { I } from './icons.js';
import { MATS, MAT, MAT_CATS, ENVS, ENV, sphereCSS } from './materials.js';

const DEF_COLOR = '#a0a0a4';
const hex = (c) => (c || DEF_COLOR).toLowerCase();

export function installViz(P) {
  P.enterViz = function () {
    this.closeNumpad(); this.closeMenu(); this.endDraw(); if (this.op) this.cancelOp(true);
    this.sketchMode = false; this.tool = null; this.measure = null; this.softSel = false;
    this.sel = this.sel.filter((s) => s.bodyId).map((s) => ({ kind: 'body', bodyId: s.bodyId }));
    this.vizMode = true; this.vizTab = this.vizTab || 'material'; this.vizPick = null; this.vizQ = '';
    this.ws.classList.add('viz'); this.scene.setViz(true, this.doc.env || 'studio'); this.applyExposure(); this.setHint('');
    this.refreshAll(); this.renderViz();
  };
  P.exitViz = function () {
    this.vizMode = false; this.vizPick = null; this.ws.classList.remove('viz'); this.scene.setViz(false);
    const el = $('#vizpanel'); if (el) el.innerHTML = '';
    this.sel = []; this.setHint(''); this.refreshAll();
  };

  // הקשה על גוף במצב Visualization: אם נבחר חומר — מחילים אותו; אחרת בוחרים את הגוף
  P.vizTap = function (ev) {
    const it = this.pickAt(ev.sx, ev.sy, ['face']); const id = it && it.bodyId;
    if (!id) { this.sel = []; this.vizPick = null; this.refreshHL(); this.renderViz(); return; }
    if (this.vizPick) { this.applyMat([id], this.vizPick); return; }
    const i = this.sel.findIndex((s) => s.bodyId === id);
    if (i >= 0) this.sel.splice(i, 1); else this.sel.push({ kind: 'body', bodyId: id });
    this.refreshHL(); this.renderViz();
  };
  P.vizTargets = function () { return [...new Set(this.sel.filter((s) => s.bodyId).map((s) => s.bodyId))]; };
  P.applyMat = function (ids, matId, color) {
    const md = MAT[matId]; if (!ids.length) return;
    this.pushUndo();
    this.doc.bodies = this.doc.bodies.map((b) => (ids.includes(b.id) ? { ...b, mat: md ? matId : undefined, color: color || (md ? md.color : DEF_COLOR) } : b));
    this.changed(); this.renderViz();
    this.toast((md ? md.name : 'Default Material') + ' applied' + (ids.length > 1 ? ` to ${ids.length} bodies` : ''), 1100);
  };
  // צבע חדש לכל הגופים שמשתמשים באותו שילוב חומר+צבע
  P.recolorApplied = function (key, color, live) {
    const ids = this.doc.bodies.filter((b) => (b.mat || '') + '|' + hex(b.color) === key).map((b) => b.id); if (!ids.length) return key;
    this.doc.bodies = this.doc.bodies.map((b) => (ids.includes(b.id) ? { ...b, color } : b));
    this.scene.setBodies(this.doc.bodies); this.refreshHL(); if (!live) { this.scheduleSave(); this.renderViz(); }
    return key.split('|')[0] + '|' + hex(color);
  };

  P.renderViz = function () {
    const el = $('#vizpanel'); if (!el) return; el.innerHTML = '';
    if (!this.vizMode) return;
    const tab = (k, label) => h('button', { cls: 'vtab' + (this.vizTab === k ? ' on' : ''), onclick: () => { this.vizTab = k; this.renderViz(); } }, label);
    el.append(h('div', { cls: 'vtabs' }, tab('material', 'Material'), tab('env', 'Environment')));
    const body = h('div', { cls: 'vbody' }); el.append(body);
    if (this.vizTab === 'env') { this.renderEnvTab(body); return; }

    const tg = this.vizTargets();
    const search = h('input', { cls: 'vsearch', type: 'search', placeholder: 'Search', value: this.vizQ || '' });
    search.addEventListener('input', () => { this.vizQ = search.value; const pos = search.selectionStart; this.renderViz(); const s2 = $('#vizpanel .vsearch'); if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); } });
    body.append(search);
    body.append(h('div', { cls: 'vhint' }, this.vizPick ? `Tap bodies to apply ${MAT[this.vizPick] ? MAT[this.vizPick].name : 'Default Material'} · tap empty space to stop`
      : tg.length ? `${tg.length} ${tg.length > 1 ? 'bodies' : 'body'} selected — tap a material to apply` : 'Tap a material, then tap bodies to apply it'));

    // חומרים בשימוש
    const used = new Map();
    for (const b of this.doc.bodies) { if (b.hidden) continue; const k = (b.mat || '') + '|' + hex(b.color); if (!used.has(k)) used.set(k, { mat: b.mat, color: hex(b.color), ids: [] }); used.get(k).ids.push(b.id); }
    if (used.size && !this.vizQ) {
      body.append(h('div', { cls: 'vsec' }, 'Applied Materials'));
      for (const [k, u] of used) {
        const md = MAT[u.mat]; const canTint = !md || md.tint;
        let key = k;
        const inp = h('input', { type: 'color', value: u.color, cls: 'vcolor' });
        let pushed = false; const undo1 = () => { if (!pushed) { this.pushUndo(); pushed = true; } };
        inp.addEventListener('input', () => { undo1(); key = this.recolorApplied(key, inp.value, true); });
        inp.addEventListener('change', () => { undo1(); this.recolorApplied(key, inp.value, false); });
        const on = u.ids.every((id) => tg.includes(id)) && tg.length === u.ids.length;
        body.append(h('div', { cls: 'vrow applied' + (on ? ' on' : ''), onclick: (e) => { if (e.target.closest('.vhex')) return; this.sel = u.ids.map((id) => ({ kind: 'body', bodyId: id })); this.vizPick = null; this.refreshHL(); this.renderViz(); } },
          h('span', { cls: 'vsph', style: { background: sphereCSS(md, u.color) } }),
          h('span', { cls: 'vname' }, md ? md.name : 'Default Material', h('small', {}, `${u.ids.length} ${u.ids.length > 1 ? 'bodies' : 'body'}`)),
          canTint ? h('label', { cls: 'vhex', title: 'Change color' }, h('i', { style: { background: u.color } }), u.color.toUpperCase(), inp) : h('span', { cls: 'vhex dim' }, u.color.toUpperCase())));
      }
    }
    // הספרייה לפי קטגוריות
    const q = (this.vizQ || '').trim().toLowerCase();
    const card = (md) => h('button', { cls: 'vmat' + (this.vizPick === (md ? md.id : '_def') ? ' on' : ''), onclick: () => this.pickMat(md ? md.id : '_def') },
      h('span', { cls: 'vsph big', style: { background: sphereCSS(md, md ? md.color : DEF_COLOR) } }), h('span', { cls: 'vml' }, md ? md.name : 'Default Material'));
    if (!q || 'default material'.includes(q)) { body.append(h('div', { cls: 'vsec' }, 'Basic')); body.append(h('div', { cls: 'vgrid' }, card(null))); }
    for (const cat of MAT_CATS) {
      const list = MATS.filter((m) => m.cat === cat && (!q || m.name.toLowerCase().includes(q) || cat.toLowerCase().includes(q))); if (!list.length) continue;
      body.append(h('div', { cls: 'vsec' }, cat)); body.append(h('div', { cls: 'vgrid' }, list.map(card)));
    }
  };
  // הקשה על חומר: מחיל על הגופים הבחורים, ונשאר "בעט" כדי להחיל על גופים נוספים בהקשה
  P.pickMat = function (id) {
    const tg = this.vizTargets();
    if (tg.length) { this.applyMat(tg, id === '_def' ? null : id); this.vizPick = id; this.sel = []; this.refreshHL(); this.renderViz(); return; }
    this.vizPick = this.vizPick === id ? null : id; this.renderViz();
  };

  P.renderEnvTab = function (body) {
    const cur = this.doc.env || 'studio';
    body.append(h('div', { cls: 'vsec' }, 'Environment'));
    body.append(h('div', { cls: 'vgrid env' }, ENVS.map((e) => h('button', { cls: 'venv' + (e.id === cur ? ' on' : ''), onclick: () => { this.doc.env = e.id; this.scene.setViz(true, e.id); this.applyExposure(); this.scheduleSave(); this.renderViz(); } },
      h('span', { cls: 'vsw', style: { background: e.bg } }), h('span', { cls: 'vml' }, e.name)))));
    body.append(h('div', { cls: 'vsec' }, 'Brightness'));
    const r = h('input', { type: 'range', min: '0.5', max: '1.8', step: '0.05', value: String(this.doc.vizExp || 1), cls: 'vrange' });
    r.addEventListener('input', () => { this.doc.vizExp = +r.value; this.applyExposure(); });
    r.addEventListener('change', () => this.scheduleSave());
    body.append(r);
    body.append(h('div', { cls: 'vsec' }, 'Ground Shadow'));
    const sh = h('button', { cls: 'vtoggle' + (this.doc.noShadow ? '' : ' on'), onclick: () => { this.doc.noShadow = !this.doc.noShadow; this.applyExposure(); this.scheduleSave(); this.renderViz(); } }, h('i'), this.doc.noShadow ? 'Off' : 'On');
    body.append(sh);
    body.append(h('div', { cls: 'vsec' }, 'Render'));
    body.append(h('button', { cls: 'vbtn', onclick: () => this.takeScreenshot() }, h('span', { html: I.camera }), 'Save Image'));
  };
  P.applyExposure = function () {
    const s = this.scene; const e = ENV[this.doc.env || 'studio'] || ENV.studio;
    s.renderer.toneMappingExposure = 0.95 * e.exp * (this.doc.vizExp || 1);
    if (s.shadowRig) { s.shadowRig.plane.material.opacity = this.doc.noShadow ? 0 : 0.22; }
    s.needs = true;
  };
}
