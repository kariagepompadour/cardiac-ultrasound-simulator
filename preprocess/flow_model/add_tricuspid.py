#!/usr/bin/env python3
"""Add the schematic tricuspid inflow table to app/data/flow_model.json (same method as the LV table, RV label 2).

usage: python3 add_tricuspid.py <flow_model.json> <dir with manifest.json + labels4d.u8.gz>
Adds  "tricuspid": {"q_tv": [30 open-rate mL/s], "apex_ras_mm": [x,y,z], "rv_volume_ml": [30], "events_pct_rr": {...}}.
q_tv = positive RV volume increase (forward difference), moved into the TV open window (TVO..TVC) in proportion
to (raw volume x open fraction), as for the LV (c9c_reproduce.redistribute_magnitude).  Schematic, not measured.
"""
import gzip, json, sys
from pathlib import Path
import numpy as np

fp, d = Path(sys.argv[1]), Path(sys.argv[2])
flow = json.loads(fp.read_text()); m = json.loads((d/"manifest.json").read_text())
g = m["grid"]; nx, ny, nz = g["nx"], g["ny"], g["nz"]; n = m["phases"]["n"]; h = g["spacing_mm"]; org = np.array(g["origin_ras_mm"])
raw = np.frombuffer(gzip.decompress((d/"labels4d.u8.gz").read_bytes()), np.uint8).reshape(n, nz, ny, nx)
rv = np.array([np.count_nonzero(raw[p] == 2) for p in range(n)]) * h**3 / 1000
ev = m["structures_params"]["open_curve"]["model"]["events_pct_rr"]; o, c = ev["TVO"], ev["TVC"]
def frac(a, b):
    segs = [(o, c)] if o <= c else [(o, 100.0), (0.0, c)]
    return sum(max(0.0, min(b, y) - max(a, x)) for x, y in segs) / (b - a)
f = [frac(p*100/n, (p+1)*100/n) for p in range(n)]
dv = np.roll(rv, -1) - rv
mag = np.maximum(dv, 0); w = mag * np.array(f); dt = flow["reference_rr_s"] / n
q = np.zeros(n)
for p in range(n):
    if f[p] > 0: q[p] = mag.sum() * w[p] / w.sum() / (dt * f[p])
assert abs((q * dt * np.array(f)).sum() - mag.sum()) < 1e-6
# RV apex: the RV voxel farthest from the tricuspid annulus centroid, at the phase of largest RV volume
pe = int(rv.argmax()); tc = np.array(m["valves"]["tricuspid"]["interpolated"]["centroid"][pe])
kk, jj, ii = np.nonzero(raw[pe] == 2); pts = org + np.stack([ii, jj, kk], 1) * h
apex = pts[np.linalg.norm(pts - tc, axis=1).argmax()]
flow["tricuspid"] = {"q_tv": [round(float(x), 6) for x in q], "apex_ras_mm": [round(float(x), 3) for x in apex],
                     "rv_volume_ml": [round(float(x), 3) for x in rv], "events_pct_rr": {"TVO": o, "TVC": c},
                     "note": "RV volume increase moved into the TV open window; schematic, not measured; outflow not modelled"}
fp.write_text(json.dumps(flow, separators=(",", ":")) + "\n")
print("RV volume", rv.min().round(1), rv.max().round(1), "peak q_tv", q.max().round(1), "ml/s; apex", apex.round(1), "TV open phases", [p for p in range(n) if f[p] > 0][:3], "...")
