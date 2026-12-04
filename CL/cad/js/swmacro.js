// SolidWorks macro export: generates a VBA text macro (.swb) that rebuilds the part
// natively in SolidWorks — planes, sketches with relations and dimensions, and features.
import { Sketch, isDim } from './sketch.js';
import { STD, toWorld, v3, featureById } from './model.js';
import { dimAnchor } from './dimgeom.js';

const STD_KEYS = ['front', 'top', 'right']; // SolidWorks feature-tree order: Front=1, Top=2, Right=3
const m = (mm) => num(mm / 1000);
const num = (x) => { if (!Number.isFinite(x) || Math.abs(x) < 1e-12) return '0'; let s = x.toFixed(10).replace(/0+$/, '').replace(/\.$/, ''); return s === '-0' ? '0' : s; };
const vb = (b) => (b ? 'True' : 'False');
const qs = (s) => '"' + String(s).replace(/"/g, '""') + '"';
const ident = (id) => id.replace(/[^A-Za-z0-9_]/g, '_');

// Map a sketch frame onto a SolidWorks plane: standard plane index + offset along its normal
function swPlaneFor(frame) {
  for (let i = 0; i < 3; i++) {
    const s = STD[STD_KEYS[i]];
    if (Math.abs(Math.abs(v3.dot(s.n, frame.n)) - 1) < 1e-6) {
      const off = v3.dot(frame.o, s.n);
      return { k: i + 1, off, std: s };
    }
  }
  return null;
}

const SKETCH_REL = {
  horizontal: 'sgHORIZONTAL2D', vertical: 'sgVERTICAL2D', horizontalPts: 'sgHORIZONTALPOINTS2D', verticalPts: 'sgVERTICALPOINTS2D',
  parallel: 'sgPARALLEL', perpendicular: 'sgPERPENDICULAR', collinear: 'sgCOLINEAR', equal: 'sgSAMELENGTH',
  tangentLC: 'sgTANGENT', tangentCC: 'sgTANGENT', midpoint: 'sgATMIDDLE', onLine: 'sgCOINCIDENT', onCircle: 'sgCOINCIDENT',
  concentric: 'sgCONCENTRIC', fix: 'sgFIXED', symmetric: 'sgSYMMETRIC',
};

export { edgePoint };
export function toSWMacro(doc, res) {
  const L = [];
  const warn = [];
  const subs = [];
  const calls = [];
  const upto = doc.rollback ?? doc.features.length;
  const feats = doc.features.slice(0, upto).filter((f) => !f.suppressed);
  const done = new Set();

  for (const f of feats) {
    const name = 'B_' + ident(f.id);
    const S = [];
    S.push(`Sub ${name}()`, '  On Error GoTo EH', `  CurName = ${qs(f.name)}`, `  CurId = ${qs(f.id)}`);
    let ok = true;
    if (f.type === 'plane') {
      const fr = res.frames.get(f.id); const pl = fr && swPlaneFor(fr);
      if (!pl) { warn.push(`${f.name}: plane is not parallel to a standard plane — skipped`); ok = false; }
      else S.push(`  Dim p As Object: Set p = GetPlane(${pl.k}, ${m(pl.off)})`, `  If Not p Is Nothing Then Feats.Add CurId, p`, Math.abs(pl.off) > 1e-9 ? '  If Not p Is Nothing Then p.Name = CurName' : "  ' coincides with a standard plane");
    } else if (f.type === 'sketch') {
      const fr = res.frames.get(f.id); const pl = fr && swPlaneFor(fr);
      if (!pl) { warn.push(`${f.name}: sketch plane is not parallel to a standard plane — skipped`); ok = false; }
      else sketchSub(S, f, new Sketch(JSON.parse(JSON.stringify(f.data))), fr, pl);
    } else if (f.type === 'extrude') {
      if (!done.has(f.sketch)) { ok = false; warn.push(`${f.name}: its sketch was not created`); }
      else {
        const both = f.end === 'throughBoth';
        const T = (e) => (e === 'through' || e === 'throughBoth' ? 1 : e === 'mid' ? 6 : 0);
        const single = both ? false : (!f.dir2 || f.end === 'mid');
        const d1 = m(+f.depth || 10), d2 = m(+f.depth2 || 10);
        S.push('  Part.ClearSelection2 True', `  Feats(${qs(f.sketch)}).Select2 False, 0`, '  Dim nf As Object');
        if (f.op === 'cut') S.push(`  Set nf = FM.FeatureCut4(${vb(single)}, False, ${vb(!!f.rev)}, ${T(f.end)}, ${both ? 1 : T(f.end2)}, ${d1}, ${d2}, False, False, False, False, 0, 0, False, False, False, False, False, True, True, True, True, False, 0, 0, False, False)`);
        else S.push(`  Set nf = FM.FeatureExtrusion3(${vb(single)}, False, ${vb(!!f.rev)}, ${T(f.end)}, ${both ? 1 : T(f.end2)}, ${d1}, ${d2}, False, False, False, False, 0, 0, False, False, False, False, True, True, True, 0, 0, False)`);
        S.push('  AddFeat nf');
      }
    } else if (f.type === 'revolve') {
      if (!done.has(f.sketch)) { ok = false; warn.push(`${f.name}: its sketch was not created`); }
      else {
        const sf = featureById(doc, f.sketch);
        const sk = new Sketch(sf.data);
        const axis = sk.ent(f.axis) || sk.entities.find((e) => e.t === 'line' && e.cons);
        const ang = (Math.min(360, +f.angle || 360) * Math.PI) / 180;
        S.push('  Part.ClearSelection2 True', `  Feats(${qs(f.sketch)}).Select2 False, 0`);
        if (axis) S.push(`  If Segs.Exists(${qs(f.sketch + ':' + axis.id)}) Then Segs(${qs(f.sketch + ':' + axis.id)}).Select4 True, SD(16)`);
        S.push('  Dim nf As Object',
          `  Set nf = FM.FeatureRevolve2(True, True, False, ${vb(f.op === 'cut')}, ${vb(!!f.rev)}, False, ${f.mid ? 6 : 0}, 0, ${num(ang)}, 0, False, False, 0, 0, 0, 0, 0, True, True, True)`,
          '  AddFeat nf');
      }
    } else if (f.type === 'fillet' || f.type === 'chamfer') {
      S.push('  Part.ClearSelection2 True');
      for (const e of f.edges || []) { const p = edgePoint(e); S.push(`  SelAt "EDGE", ${m(p[0])}, ${m(p[1])}, ${m(p[2])}, True, 1`); }
      S.push('  Dim nf As Object');
      if (f.type === 'fillet') S.push('  Dim a0 As Variant, a1 As Variant, a2 As Variant, a3 As Variant, a4 As Variant, a5 As Variant, a6 As Variant',
        `  Set nf = FM.FeatureFillet3(195, ${m(+f.r || 1)}, 0, 0, 0, 0, 0, a0, a1, a2, a3, a4, a5, a6)`);
      else S.push(`  Set nf = FM.InsertFeatureChamfer(4, 1, ${m(+f.d || 1)}, 0.785398163397448, 0, 0, 0, 0)`);
      S.push('  AddFeat nf');
    } else if (f.type === 'mirror') {
      const fr = res.frames.get(f.plane?.kind === 'feat' ? f.plane.id : '') || (f.plane?.kind === 'std' ? STD[f.plane.which] : f.plane?.frame);
      const pl = fr && swPlaneFor(fr);
      if (!pl) { ok = false; warn.push(`${f.name}: mirror plane not supported — skipped`); }
      else {
        S.push('  Part.ClearSelection2 True', `  GetPlane(${pl.k}, ${m(pl.off)}).Select2 True, 2`);
        for (const id of f.feats || []) S.push(`  If Feats.Exists(${qs(id)}) Then Feats(${qs(id)}).Select2 True, 1`);
        S.push('  Dim nf As Object', '  Set nf = FM.InsertMirrorFeature2(False, False, False, False, 0)', '  AddFeat nf');
      }
    } else if (f.type === 'lpattern' || f.type === 'cpattern') {
      S.push('  Part.ClearSelection2 True');
      const dirSel = (d, mark, circ) => {
        if (!d) return false;
        if (d.kind === 'axis') {
          if (circ) S.push(`  StdAxis(${qs(d.name)}).Select2 True, ${mark}`);
          else S.push(`  StdPlane(${{ x: 3, y: 2, z: 1 }[d.name]}).Select2 True, ${mark}`);
          return true;
        }
        if (d.pt) { S.push(`  SelAt ${qs(d.skline ? 'EXTSKETCHSEGMENT' : d.face ? 'FACE' : 'EDGE')}, ${m(d.pt[0])}, ${m(d.pt[1])}, ${m(d.pt[2])}, True, ${mark}`); return true; }
        return false;
      };
      const lin = f.type === 'lpattern';
      if (!dirSel(lin ? f.dir : f.axis, 1, !lin)) { ok = false; warn.push(`${f.name}: pattern direction could not be transferred — skipped`); }
      else {
        if (lin && f.dir2on) dirSel(f.dir2, 2, false);
        for (const id of f.feats || []) S.push(`  If Feats.Exists(${qs(id)}) Then Feats(${qs(id)}).Select2 True, 4`);
        S.push('  Dim nf As Object');
        if (lin) {
          const n2 = f.dir2on ? Math.max(1, Math.round(f.count2 || 2)) : 1;
          S.push(`  Set nf = FM.FeatureLinearPattern2(${Math.max(1, Math.round(f.count || 2))}, ${m(+f.spacing || 10)}, ${n2}, ${m(+f.spacing2 || 10)}, ${vb(!!f.rev)}, ${vb(!!f.rev2)}, "NULL", "NULL", False)`);
        } else {
          const n = Math.max(2, Math.round(f.count || 4)); const total = ((+f.angle || 360) * Math.PI) / 180;
          const full = Math.abs((+f.angle || 360) - 360) < 1e-6;
          const step = f.equal !== false ? (full ? total / n : total / (n - 1)) : total;
          S.push('  On Error Resume Next', `  Set nf = FM.FeatureCircularPattern4(${n}, ${num(f.equal !== false ? total : step)}, ${vb(!!f.rev)}, "NULL", False, ${vb(f.equal !== false)}, False)`,
            `  If nf Is Nothing Then Set nf = FM.FeatureCircularPattern2(${n}, ${num(step)}, ${vb(!!f.rev)}, "NULL", False)`, '  On Error GoTo EH');
        }
        S.push('  AddFeat nf');
      }
    } else { ok = false; if (f.type === 'import') warn.push(`${f.name}: imported body cannot be rebuilt by the macro — import the original STEP in SolidWorks`); else if (!['sketch'].includes(f.type)) warn.push(`${f.name}: ${f.type} is not supported by the macro yet — recreate it in SolidWorks`); }
    S.push('  Exit Sub', 'EH:', '  Warn Err.Description', '  Resume Next', 'End Sub', '');
    if (ok) { subs.push(...S); calls.push(`  ${name}`); done.add(f.id); }
  }

  // ---------- assemble ----------
  L.push(`' PadCAD → SolidWorks macro`, `' Part: ${doc.name}`, `' Generated ${new Date().toISOString()}`,
    `' How to run: SolidWorks → Tools → Macro → Run… → choose this .swb file.`,
    `' The macro creates a new part and rebuilds the planes, sketches (with relations and dimensions) and features.`, '');
  L.push('Option Explicit', 'Dim swApp As Object', 'Dim Part As Object', 'Dim SM As Object', 'Dim FM As Object', 'Dim Ext As Object',
    'Dim Feats As Object', 'Dim Segs As Object', 'Dim Planes As Object', 'Dim MacroLog As String', 'Dim CurName As String', 'Dim CurId As String', '');
  L.push('Sub main()',
    '  Set swApp = Application.SldWorks',
    '  Set Feats = CreateObject("Scripting.Dictionary")',
    '  Set Segs = CreateObject("Scripting.Dictionary")',
    '  Set Planes = CreateObject("Scripting.Dictionary")',
    '  Dim tpl As String: tpl = swApp.GetUserPreferenceStringValue(8)',
    '  Set Part = swApp.NewDocument(tpl, 0, 0, 0)',
    '  If Part Is Nothing Then MsgBox "Could not create a new part. Set a default part template in Tools > Options > Default Templates.": Exit Sub',
    '  Set SM = Part.SketchManager: Set FM = Part.FeatureManager: Set Ext = Part.Extension',
    '  Dim oldInput As Boolean: oldInput = swApp.GetUserPreferenceToggle(10)',
    '  swApp.SetUserPreferenceToggle 10, False',
    ...calls,
    '  swApp.SetUserPreferenceToggle 10, oldInput',
    '  Part.ClearSelection2 True',
    '  Part.ShowNamedView2 "*Isometric", 7',
    '  Part.ViewZoomtofit2',
    '  Part.EditRebuild3',
    `  If MacroLog = "" Then MsgBox "PadCAD part rebuilt in SolidWorks." Else MsgBox "PadCAD part rebuilt with warnings:" & vbCrLf & MacroLog`,
    'End Sub', '');
  // helpers
  L.push(
    'Sub Warn(msg As String)', '  If msg <> "" Then MacroLog = MacroLog & CurName & ": " & msg & vbCrLf', 'End Sub', '',
    'Sub AddFeat(nf As Object)', '  If nf Is Nothing Then', '    Warn "feature could not be created"', '  Else', '    nf.Name = CurName', '    Feats.Add CurId, nf', '  End If', 'End Sub', '',
    'Function SD(mk As Long) As Object', '  Set SD = Part.SelectionManager.CreateSelectData', '  SD.Mark = mk', 'End Function', '',
    'Sub SelAt(typ As String, x As Double, y As Double, z As Double, app As Boolean, mk As Long)', '  Ext.SelectByID2 "", typ, x, y, z, app, mk, Nothing, 0', 'End Sub', '',
    'Sub SelOrigin(app As Boolean)', '  If Not Ext.SelectByID2("Point1@Origin", "EXTSKETCHPOINT", 0, 0, 0, app, 0, Nothing, 0) Then Ext.SelectByID2 "", "EXTSKETCHPOINT", 0, 0, 0, app, 0, Nothing, 0', 'End Sub', '',
    'Sub Sel(o As Object, app As Boolean)', '  If Not o Is Nothing Then o.Select4 app, Nothing', 'End Sub', '',
    'Sub AddC(code As String)', '  Part.SketchAddConstraints code', '  Part.ClearSelection2 True', 'End Sub', '',
    'Function SP(seg As Object, k As Integer) As Object',
    '  On Error Resume Next',
    '  Dim sl As SldWorks.SketchLine, sa As SldWorks.SketchArc',
    '  If seg.GetType = 0 Then',
    '    Set sl = seg',
    '    If k = 0 Then Set SP = sl.GetStartPoint2 Else Set SP = sl.GetEndPoint2',
    '  Else',
    '    Set sa = seg',
    '    If k = 0 Then',
    '      Set SP = sa.GetStartPoint2',
    '    ElseIf k = 1 Then',
    '      Set SP = sa.GetEndPoint2',
    '    Else',
    '      Set SP = sa.GetCenterPoint2',
    '    End If',
    '  End If',
    'End Function', '',
    'Sub SetDim(dd As Object, v As Double)', '  On Error Resume Next', '  If dd Is Nothing Then Warn "a dimension could not be added": Exit Sub', '  dd.GetDimension2(0).SystemValue = v', 'End Sub', '',
    'Function StdPlane(k As Integer) As Object',
    '  Dim f As Object, n As Integer',
    '  Set f = Part.FirstFeature',
    '  Do While Not f Is Nothing',
    '    If f.GetTypeName2 = "RefPlane" Then',
    '      n = n + 1',
    '      If n = k Then Set StdPlane = f: Exit Function',
    '    End If',
    '    Set f = f.GetNextFeature',
    '  Loop',
    'End Function', '',
    'Function GetPlane(k As Integer, off As Double) As Object',
    '  Dim key As String: key = k & "|" & Format(off, "0.0000000")',
    '  If Planes.Exists(key) Then Set GetPlane = Planes(key): Exit Function',
    '  Dim base As Object: Set base = StdPlane(k)',
    '  If Abs(off) < 0.0000001 Then',
    '    Set GetPlane = base',
    '  Else',
    '    Part.ClearSelection2 True',
    '    base.Select2 False, 0',
    '    Dim flags As Long: flags = 8',
    '    If off < 0 Then flags = flags + 256',
    '    Set GetPlane = FM.InsertRefPlane(flags, Abs(off), 0, 0, 0, 0)',
    '    Part.ClearSelection2 True',
    '  End If',
    '  If Not GetPlane Is Nothing Then Planes.Add key, GetPlane',
    'End Function', '',
    'Function StdAxis(a As String) As Object',
    '  Dim key As String: key = "axis_" & a',
    '  If Planes.Exists(key) Then Set StdAxis = Planes(key): Exit Function',
    '  Part.ClearSelection2 True',
    '  If a = "x" Then StdPlane(1).Select2 False, 0: StdPlane(2).Select2 True, 0',
    '  If a = "y" Then StdPlane(1).Select2 False, 0: StdPlane(3).Select2 True, 0',
    '  If a = "z" Then StdPlane(2).Select2 False, 0: StdPlane(3).Select2 True, 0',
    '  Part.InsertAxis2 True',
    '  Set StdAxis = Part.FeatureByPositionReverse(0)',
    '  Part.ClearSelection2 True',
    '  If Not StdAxis Is Nothing Then Planes.Add key, StdAxis',
    'End Function', '');
  L.push(...subs);
  return { text: L.join('\r\n') + '\r\n', warnings: warn };
}

function edgePoint(e) {
  if (e.kind === 'line') return v3.mul(v3.add(e.a, e.b), 0.5);
  const w0 = v3.cross(e.ax, e.u0); const a = (e.sweep || Math.PI * 2) / 2;
  return v3.add(e.c, v3.add(v3.mul(e.u0, e.r * Math.cos(a)), v3.mul(w0, e.r * Math.sin(a))));
}

function sketchSub(S, f, sk, frame, pl) {
  // convert our sketch coordinates to the SolidWorks plane's sketch coordinates (meters)
  const o2 = v3.mul(pl.std.n, pl.off);
  const P2 = (x, y) => { const w = v3.sub(toWorld(frame, x, y), o2); return [v3.dot(w, pl.std.u), v3.dot(w, pl.std.v)]; };
  const W = (x, y) => toWorld(frame, x, y); // model space (mm)
  const ents = sk.entities;
  const n = Math.max(1, ents.length);
  S.push(`  Dim s(1 To ${n}) As Object`, '  Dim dd As Object', '  Part.ClearSelection2 True',
    `  GetPlane(${pl.k}, ${m(pl.off)}).Select2 False, 0`, '  SM.InsertSketch True', '  SM.AddToDB = True');
  const idx = new Map();
  const refs = new Map(); // point id → list of VBA expressions for SolidWorks sketch points
  const addRef = (pid, expr) => { if (!refs.has(pid)) refs.set(pid, []); refs.get(pid).push(expr); };
  ents.forEach((e, i) => {
    const k = i + 1; idx.set(e.id, k);
    const s = `s(${k})`;
    if (e.t === 'line') {
      const a = sk.pt(e.a), b = sk.pt(e.b); const A = P2(a.x, a.y), B = P2(b.x, b.y);
      S.push(`  Set ${s} = SM.${e.cons ? 'CreateCenterLine' : 'CreateLine'}(${m(A[0])}, ${m(A[1])}, 0, ${m(B[0])}, ${m(B[1])}, 0)`);
      addRef(e.a, `SP(${s}, 0)`); addRef(e.b, `SP(${s}, 1)`);
      S.push(`  If Not ${s} Is Nothing Then Segs.Add ${qs(f.id + ':' + e.id)}, ${s}`);
    } else if (e.t === 'circle') {
      const c = sk.pt(e.c); const C = P2(c.x, c.y);
      S.push(`  Set ${s} = SM.CreateCircleByRadius(${m(C[0])}, ${m(C[1])}, 0, ${m(e.r)})`);
      if (e.cons) S.push(`  If Not ${s} Is Nothing Then ${s}.ConstructionGeometry = True`);
      addRef(e.c, `SP(${s}, 2)`);
    } else if (e.t === 'arc') {
      const c = sk.pt(e.c), a = sk.pt(e.a), b = sk.pt(e.b); const C = P2(c.x, c.y), A = P2(a.x, a.y), B = P2(b.x, b.y);
      // orientation is preserved when the SW plane axes match our frame; otherwise flip direction
      const flip = v3.dot(v3.cross(pl.std.u, pl.std.v), frame.n) < 0;
      S.push(`  Set ${s} = SM.CreateArc(${m(C[0])}, ${m(C[1])}, 0, ${m(A[0])}, ${m(A[1])}, 0, ${m(B[0])}, ${m(B[1])}, 0, ${flip ? -1 : 1})`);
      if (e.cons) S.push(`  If Not ${s} Is Nothing Then ${s}.ConstructionGeometry = True`);
      addRef(e.c, `SP(${s}, 2)`); addRef(e.a, `SP(${s}, 0)`); addRef(e.b, `SP(${s}, 1)`);
    } else if (e.t === 'point') {
      const p = sk.pt(e.p); const Q = P2(p.x, p.y);
      S.push(`  Set ${s} = SM.CreatePoint(${m(Q[0])}, ${m(Q[1])}, 0)`);
      addRef(e.p, s);
    }
  });
  S.push('  SM.AddToDB = False', '  Part.ClearSelection2 True');
  // merge shared endpoints
  // נקודות ייחוס מהגוף — קבועות
  for (const [pid, list] of refs) if (pid !== 'O' && sk.pt(pid)?.fixed) S.push(`  Sel ${list[0]}, False: AddC "sgFIXED"`);
  for (const [pid, list] of refs) {
    if (pid === 'O') { for (const r of list) S.push(`  SelOrigin False: Sel ${r}, True: AddC "sgCOINCIDENT"`); continue; }
    for (let i = 1; i < list.length; i++) S.push(`  Sel ${list[0]}, False: Sel ${list[i]}, True: AddC "sgMERGEPOINTS"`);
  }
  const selP = (pid, app) => (pid === 'O' ? `SelOrigin ${vb(app)}` : refs.has(pid) ? `Sel ${refs.get(pid)[0]}, ${vb(app)}` : null);
  const selE = (eid, app) => (idx.has(eid) ? `Sel s(${idx.get(eid)}), ${vb(app)}` : null);
  const chain = (parts) => (parts.every(Boolean) ? parts.join(': ') : null);
  // relations
  for (const c of sk.cons) {
    if (isDim(c)) continue;
    const code = SKETCH_REL[c.t]; if (!code) continue;
    let line = null;
    switch (c.t) {
      case 'horizontal': case 'vertical': line = chain([selE(c.l, false)]); break;
      case 'horizontalPts': case 'verticalPts': line = chain([selP(c.a, false), selP(c.b, true)]); break;
      case 'parallel': case 'perpendicular': case 'collinear': line = chain([selE(c.l1, false), selE(c.l2, true)]); break;
      case 'equal': case 'concentric': case 'tangentCC': line = chain([selE(c.e1, false), selE(c.e2, true)]); break;
      case 'tangentLC': line = chain([selE(c.l, false), selE(c.e, true)]); break;
      case 'midpoint': case 'onLine': line = chain([selP(c.p, false), selE(c.l, true)]); break;
      case 'onCircle': line = chain([selP(c.p, false), selE(c.e, true)]); break;
      case 'fix': line = chain([selP(c.p, false)]); break;
      case 'symmetric': line = chain([selP(c.a, false), selP(c.b, true), selE(c.l, true)]); break;
    }
    if (line) S.push(`  ${line}: AddC "${code}"`);
  }
  // dimensions
  for (const c of sk.cons) {
    if (!isDim(c) || c.driven) continue;
    let sel = null, fn = 'AddDimension2', val = c.value / 1000;
    switch (c.t) {
      case 'dist': sel = chain([selP(c.a, false), selP(c.b, true)]); if (c.mode === 'h') fn = 'AddHorizontalDimension2'; if (c.mode === 'v') fn = 'AddVerticalDimension2'; break;
      case 'pldist': sel = chain([selP(c.p, false), selE(c.l, true)]); break;
      case 'lldist': sel = chain([selE(c.l1, false), selE(c.l2, true)]); break;
      case 'diam': case 'rad': sel = chain([selE(c.e, false)]); break;
      case 'angle': sel = chain([selE(c.l1, false), selE(c.l2, true)]); val = (c.value * Math.PI) / 180; break;
    }
    if (!sel) continue;
    const anc = dimAnchor(sk, c); const off = c.off || [0, 0];
    const lp = W(anc[0] + off[0], anc[1] + off[1]);
    S.push(`  ${sel}: Set dd = Part.${fn}(${m(lp[0])}, ${m(lp[1])}, ${m(lp[2])}): SetDim dd, ${num(val)}: Part.ClearSelection2 True`);
  }
  S.push('  SM.InsertSketch True', '  Dim sf As Object: Set sf = Part.FeatureByPositionReverse(0)',
    '  If Not sf Is Nothing Then sf.Name = CurName: Feats.Add CurId, sf');
}
