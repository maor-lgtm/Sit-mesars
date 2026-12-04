// OpenCascade (occt-import-js 0.0.23) — קריאת STEP/IGES ב-worker כדי לא לתקוע את הממשק
importScripts('occt-import-js.js');
let ready = null;
onmessage = async (ev) => {
  try {
    if (!ready) ready = occtimportjs({ locateFile: (p) => p });
    const occt = await ready;
    const params = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.35 };
    const r = occt.ReadFile(ev.data.format, ev.data.buffer, params);
    postMessage({ ok: true, result: r });
  } catch (e) { postMessage({ ok: false, error: String(e && e.message || e) }); }
};
