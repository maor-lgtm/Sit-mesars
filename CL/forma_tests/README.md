# Forma tests

Run a static server from CL/ on port 8765 (python3 -m http.server 8765), then:

- node smoke.js — extrude with hole, fillet, sheet metal, export (PDF/DXF/one STEP), far-from-origin plate, save/reload
- node ctr.js — circle centers: measure Ø, center distance, pen snapping to hole centers, sketch plane from a hole center

Requires playwright (preinstalled in the cloud container).
