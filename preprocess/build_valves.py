#!/usr/bin/env python3
"""Valve annulus rings for every source phase + periodic interpolation to the bundle phases."""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import dukeio as D, annulus4d as A, sdf4d as S


def smooth_rings(rings, sigma=0.8):
    n = len(rings)
    k = np.arange(-2, 3)
    w = np.exp(-0.5 * (k / sigma) ** 2); w /= w.sum()
    out = []
    for i in range(n):
        d = {}
        for key in ("centroid", "normal", "ring"):
            acc = sum(w[j] * rings[(i + kk) % n][key] for j, kk in enumerate(k))
            d[key] = acc / np.linalg.norm(acc) if key == "normal" else acc
        out.append(d)
    return out


def build_valves(case_dir, nphase, spacing_tag=None):
    tl = D.load_timeline(case_dir, spacing_tag)
    L, aff, phases = tl["labels"], tl["affine"], tl["phases"]
    res = {}
    for v in A.VALVES:
        rings = [A.annulus_from_labels(L[i], aff, v) for i in range(len(phases))]
        if any(r is None for r in rings):
            res[v] = dict(available=False, reason="contact surface missing in some phase")
            continue
        cont = A.continuity(rings)
        t = np.arange(nphase) * 100.0 / nphase
        sm = smooth_rings(rings, sigma=0.8)
        cont_sm = A.continuity(sm)
        def interp(key):
            arr = np.stack([r[key] for r in sm])
            return S.periodic_interp(arr, phases, t, "cubic")
        cen, ring = interp("centroid"), interp("ring")
        nrm = interp("normal"); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
        res[v] = dict(
            available=True, flow="upstream->downstream (normal points along normal blood flow)",
            source_phases_pct=phases,
            source=dict(centroid=[r["centroid"].round(3).tolist() for r in rings],
                        normal=[r["normal"].round(4).tolist() for r in rings],
                        ring=[r["ring"].round(2).tolist() for r in rings],
                        radius_mm=[round(r["radius_mm"], 2) for r in rings],
                        area_mm2=[round(r["area_mm2"], 1) for r in rings],
                        planarity_rms_mm=[round(r["planarity_rms_mm"], 2) for r in rings],
                        planarity_max_mm=[round(r["planarity_max_mm"], 2) for r in rings]),
            continuity=cont, continuity_smoothed=cont_sm,
            smoothing="periodic gaussian over source phases, sigma=0.8 phase steps (applied before interpolation)",
            interpolated=dict(nphase=nphase, centroid=cen.round(2).tolist(), normal=nrm.round(4).tolist(),
                              ring=ring.round(1).tolist()))
    return res, tl


if __name__ == "__main__":
    case_dir, out = sys.argv[1], sys.argv[2]
    res, _ = build_valves(case_dir, int(sys.argv[3]) if len(sys.argv) > 3 else 30, "2.000")
    json.dump(res, open(out, "w"))
    for v, r in res.items():
        if r["available"]:
            c = r["continuity"]
            print(v, "radius", r["source"]["radius_mm"][0], "planarity rms/max", r["source"]["planarity_rms_mm"][0], r["source"]["planarity_max_mm"][0],
                  "raw max normal step", round(max(c["normal_change_deg"]), 1), "smoothed", round(max(r["continuity_smoothed"]["normal_change_deg"]), 1), "centroid step raw/sm", round(max(c["centroid_move_mm"]), 1), round(max(r["continuity_smoothed"]["centroid_move_mm"]), 1))
