const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  let fails = 0; const check = (n, ok, i) => { console.log(ok ? 'PASS' : 'FAIL', n, i === undefined ? '' : JSON.stringify(i)); if (!ok) fails++; };
  await p.goto('http://localhost:8765/forma/'); await p.waitForTimeout(1500); await p.click('.pcard.new'); await p.waitForTimeout(1000);
  const r = await p.evaluate(async () => {
    const a = window.__app; const K = await import('/forma/js/kernel.js'); const out = {};
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const L = (p1, p2) => ({ id: a.newId('c'), t: 'line', a: p1, b: p2 });
    const ext = async (curves, d, o = [0, 0]) => { const sk = { id: a.newId('s'), name: 'S' + a.doc.nid, frame: { ...K.GROUND }, curves, bodyId: null, groups: {} }; a.doc.sketches.push(sk); a.changed(); const big = a.regionsOf(sk).reduce((m, x) => x.area > m.area ? x : m); a.sel = [{ kind: 'region', skId: sk.id, key: big.key }]; a.startOp('extrude'); a.op.fields[0].set(d); await wait(200); a.commitOp(); await wait(300); return a.doc.bodies[a.doc.bodies.length - 1]; };
    // 1. extrude box with a hole
    const b1 = await ext([L([0,0],[100,0]), L([100,0],[100,60]), L([100,60],[0,60]), L([0,60],[0,0]), { id: a.newId('c'), t: 'circle', c: [50, 30], r: 10 }], 20);
    out.vol1 = b1 && +b1.mf.volume().toFixed(1); out.genus = b1 && b1.mf.genus();
    // 2. fillet a vertical edge
    a.sel = []; a.refreshAll(); await wait(200);
    const bv = a.scene.bodyViews.get(b1.id); const segs = bv.edges; let idx = -1;
    for (let i = 0; i < segs.length / 6; i++) { const z1 = segs[i*6+2], z2 = segs[i*6+5]; if (Math.abs(segs[i*6] - 100) < 1e-3 && Math.abs(segs[i*6+1]) < 1e-3 && Math.abs(segs[i*6+3] - 100) < 1e-3 && Math.abs(z1 - z2) > 10) { idx = i; break; } }
    out.edgeFound = idx >= 0;
    if (idx >= 0) { a.sel = [a.edgeItem({ bodyId: b1.id, segs, seg: idx, point: [100, 0, 10] })]; a.startOp('fillet'); a.op.fields[0].set(5); await wait(300); a.commitOp(); await wait(300); out.vol2 = +a.doc.bodies.find(x => x.id === b1.id).mf.volume().toFixed(1); }
    // 3. sheet metal from an open L line
    const sk2 = { id: a.newId('s'), name: 'L', frame: { ...K.GROUND }, curves: [L([200, 0], [260, 0]), L([260, 0], [260, 40])], bodyId: null, groups: {} }; a.doc.sketches.push(sk2); a.sel = []; a.changed(); await wait(200);
    try { a.startOp('sheet'); await wait(300); a.commitOp(); await wait(300); } catch (e) { out.sheetErr = e.message; }
    const sb = a.doc.bodies[a.doc.bodies.length - 1]; out.sheet = !!(sb && a.sheetOf && a.sheetOf(sb)); out.nb = a.doc.bodies.length;
    // 4. export drawings
    a.sel = []; a.saveFiles = async (f) => { window.__files = f; return true; }; await a.exportMfg({ noDialog: true }); await wait(300);
    out.files = (window.__files || []).map(f => f.name);
    // 5. far from origin plate: top face stays one face
    const o = 5000; const b3 = await ext([L([o,o],[o+200,o]), L([o+200,o],[o+200,o+180]), L([o+200,o+180],[o,o+180]), L([o,o+180],[o,o]), { id: a.newId('c'), t: 'circle', c: [o+60, o+40], r: 5 }, { id: a.newId('c'), t: 'circle', c: [o+150, o+120], r: 5 }], 10);
    a.refreshAll(); await wait(200); const bv3 = a.scene.bodyViews.get(b3.id); out.farTops = bv3.info.faces.filter(f => Math.abs(f.normal[2]) > 0.99).length;
    out.circles3 = bv3._circles ? bv3._circles.length : (await import('/forma/js/geo.js')).edgeCircles(bv3.edges).length;
    // 6. save/reload round trip
    await a.saveNow(); out.id = a.doc.id;
    return out;
  });
  console.log(JSON.stringify(r));
  check('extrude with hole', r.vol1 > 100000 && r.genus === 1, [r.vol1, r.genus]);
  check('fillet reduces volume', r.edgeFound && r.vol2 < r.vol1 && r.vol2 > r.vol1 - 200, [r.vol1, r.vol2]);
  check('sheet metal from open line', r.sheet, r.sheetErr || r.nb);
  check('export has pdf, dxf and one full-model step', r.files.some(n => n.endsWith('.pdf')) && r.files.some(n => n.endsWith('.dxf')) && r.files.filter(n => n.endsWith('.step')).length === 1, r.files);
  check('far plate top is one face each side', r.farTops === 2, r.farTops);
  check('far plate circles detected (2 holes x 2 rims)', r.circles3 === 4, r.circles3);
  await p.reload(); await p.waitForTimeout(1500); await p.evaluate((id) => window.__app.openProject(id), r.id); await p.waitForTimeout(1200);
  check('reload keeps bodies', await p.evaluate(() => window.__app.doc.bodies.length) === r.nb + 1);
  check('no page errors', errs.length === 0, errs.slice(0, 3));
  console.log('FAILS', fails); await b.close();
})();
