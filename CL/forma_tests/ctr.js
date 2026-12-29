const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block', hasTouch: true }); const p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  const cdp = await ctx.newCDPSession(p); const sleep = (ms) => p.waitForTimeout(ms); const ev = (fn, a) => p.evaluate(fn, a);
  let fails = 0; const check = (n, ok, i) => { console.log(ok ? 'PASS' : 'FAIL', n, i === undefined ? '' : JSON.stringify(i)); if (!ok) fails++; };
  const pm = (type, x, y) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen' });
  const stroke = async (a, c, n = 12) => { await pm('mousePressed', a[0], a[1]); for (let i = 1; i <= n; i++) { await pm('mouseMoved', a[0] + (c[0] - a[0]) * i / n, a[1] + (c[1] - a[1]) * i / n); await sleep(15); } await pm('mouseReleased', c[0], c[1]); await sleep(300); };
  await p.goto('http://localhost:8765/forma/'); await sleep(1500); await p.click('.pcard.new'); await sleep(1000);
  // plate 120x100x10, holes Ø10 at (30,30) and (90,70), extruded via sketch region
  await ev(async () => {
    const a = window.__app; const K = await import('/forma/js/kernel.js');
    const L = (p1, p2) => ({ id: a.newId('c'), t: 'line', a: p1, b: p2 });
    const curves = [L([0,0],[120,0]), L([120,0],[120,100]), L([120,100],[0,100]), L([0,100],[0,0]), { id: a.newId('c'), t: 'circle', c: [30,30], r: 5 }, { id: a.newId('c'), t: 'circle', c: [90,70], r: 5 }];
    const sk = { id: a.newId('s'), name: 'S', frame: { ...K.GROUND }, curves, bodyId: null, groups: {} }; a.doc.sketches.push(sk); a.changed();
    const big = a.regionsOf(sk).reduce((m, x) => x.area > m.area ? x : m);
    a.sel = [{ kind: 'region', skId: sk.id, key: big.key }]; a.startOp('extrude'); a.op.fields[0].set(10); await new Promise(r => setTimeout(r, 300)); a.commitOp(); await new Promise(r => setTimeout(r, 400));
    a.sel = []; a.refreshAll(); a.scene.fit(a.modelBox());
  });
  await sleep(500);
  const circ = await ev(() => { const bv = [...window.__app.scene.bodyViews.values()][0]; const { edgeCircles } = window; return null; });
  // measure single circular edge
  await ev(() => { window.__app.tool = 'measure'; window.__app.measure = { picks: [] }; window.__app.refreshAll(); }); await sleep(200);
  const rim = await ev(() => window.__app.scene.project([35, 30, 10]).slice(0, 2));
  await ev(([x, y]) => window.__app.measureTap({ sx: x, sy: y, type: 'touch' }), rim); await sleep(200);
  const mt = await ev(() => window.__app.measure.text); check('measure circular edge shows diameter', /Ø 10/.test(mt || ''), mt);
  check('center marks shown in measure', await ev(() => window.__app.scene.groups.centers.children.length) > 0);
  await p.screenshot({ path: 'ctr_measure.png' });
  const rim2 = await ev(() => window.__app.scene.project([95, 70, 10]).slice(0, 2));
  await ev(([x, y]) => window.__app.measureTap({ sx: x, sy: y, type: 'touch' }), rim2); await sleep(200);
  const mt2 = await ev(() => window.__app.measure.text); check('center distance between holes', /Center distance 72\.111/.test(mt2 || ''), mt2);
  await ev(() => { const a = window.__app; a.tool = null; a.measure = null; a.sel = []; a.refreshAll(); }); await sleep(200);
  check('no center marks in select mode', await ev(() => window.__app.scene.groups.centers.children.length) === 0);
  // sketch on the top face: pen stroke from near hole center to near other hole center
  const top = await ev(() => window.__app.scene.project([60, 50, 10]).slice(0, 2));
  await ev(() => window.__app.enterSketch()); await sleep(200);
  const c1 = await ev(() => window.__app.scene.project([30.8, 30.6, 10]).slice(0, 2)), c2 = await ev(() => window.__app.scene.project([89.4, 70.7, 10]).slice(0, 2));
  // first tap on face picks plane: use the same stroke start on the face
  const f1 = await ev(() => window.__app.scene.project([60, 8, 10]).slice(0, 2)), f2 = await ev(() => window.__app.scene.project([75, 8, 10]).slice(0, 2));
  await stroke(f1, f2); await ev(() => window.__app.endDraw && window.__app.endDraw()); await sleep(200);
  await stroke(c1, c2);
  console.log('ALL', JSON.stringify(await ev(() => window.__app.doc.sketches.map(s => ({ o: s.frame.o, h: !!s.hidden, c: s.curves.map(c => c.t === 'line' ? [c.a.map(v => +v.toFixed(3)), c.b.map(v => +v.toFixed(3))] : c.t) })))));
  const info = await ev(() => { const a = window.__app; const sk = a.doc.sketches.find(s => !s.hidden && s.frame.o[2] > 5) || a.doc.sketches[a.doc.sketches.length - 1]; const c = sk.curves[sk.curves.length - 1]; return { o: sk.frame.o, line: c.t === 'line' ? [c.a, c.b] : c.t, centers: a.scene.groups.centers.children.length }; });
  const L = info.line; const near = (P, x, y) => Array.isArray(P) && Math.hypot(P[0] - x, P[1] - y) < 1e-4;
  check('pen line snapped exactly to both hole centers', Array.isArray(L) && ((near(L[0], 30, 30) && near(L[1], 90, 70)) || (near(L[0], 30 - info.o[0], 30 - info.o[1]))), info);
  check('center marks shown in sketch', info.centers > 0);
  await p.screenshot({ path: 'ctr_sketch.png' });
  // מקרה 2: סקיצה חדשה שמתחילה ישר במרכז חור
  await ev(() => { const a = window.__app; a.exitSketch(); a.doc.sketches = a.doc.sketches.filter(s => s.frame.o[2] < 5 && s.frame.o[2] > -1); a.refreshAll(); a.enterSketch(); }); await sleep(300);
  const d1 = await ev(() => window.__app.scene.project([90.5, 69.6, 10]).slice(0, 2)), d2 = await ev(() => window.__app.scene.project([110, 69.6, 10]).slice(0, 2));
  await stroke(d1, d2);
  const s2 = await ev(() => { const a = window.__app; const sk = a.doc.sketches[a.doc.sketches.length - 1]; const c = sk.curves[sk.curves.length - 1]; return { o: sk.frame.o, n: sk.frame.n, a: c.a }; });
  check('new sketch starting at hole center is on the top face, starts at the center', s2.n[2] > 0.999 && Math.abs(s2.o[2] - 10) < 1e-6 && Math.hypot(s2.a[0] - 90, s2.a[1] - 70) < 1e-4, s2);
  await p.screenshot({ path: 'ctr_sketch2.png' });
  console.log('FAILS', fails); await b.close();
})();
