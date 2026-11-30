#!/usr/bin/env python3
"""Rank TotalSegmentator-v2 dataset cases by how well their HEART matches the Duke pm0008 heart (size and shape), and by completeness of the thorax structures we need.
Only the small heart masks are read (zip Range / local zip); no full download.   Dependencies: numpy.

  python3 preprocess/thorax/choose_totalseg_case.py --app app/data --zip data_src/Totalsegmentator_dataset_small_v201.zip [--top 10] [--limit 0]
  -> prints the ranking, writes build/case_ranking.json; fetch the winner with preprocess/fetch_totalseg_case.py fetch --case sNNNN

Score = sum_i |ln(L_i / L_i^Duke)| over the three principal extents of the heart (whole-heart mask) + 0.5 |ln(V / V^Duke)|; a case is rejected when liver / sternum /
lungs / >=8 ribs per side are missing (empty masks) or the heart is closer than 30 mm to the CT field-of-view edge in z (thorax cut off).
Choosing the closest heart size minimises the registration scale and the pericardial gap; it does NOT make the composite a single patient.
"""
import argparse, gzip, json, os, sys, tempfile
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import nifti_min
import fetch_totalseg_case as F

HEART = ["heart"]            # the TotalSegmentator v2 dataset has one heart class (no chambers)


def extents(pts_mm):
    c = pts_mm - pts_mm.mean(0); w = np.linalg.eigvalsh(np.cov(c.T)); return 4.0 * np.sqrt(np.sort(w)[::-1])


def duke_reference(app):
    man = json.load(open(f"{app}/manifest.json")); g = man["grid"]; raw = np.frombuffer(gzip.open(f"{app}/labels4d.u8.gz").read(), np.uint8).reshape(30, g["nz"], g["ny"], g["nx"])
    m = (raw[0] >= 1) & (raw[0] <= 5); pts = np.argwhere(m) * g["spacing_mm"]; return extents(pts), float(m.sum()) * g["spacing_mm"] ** 3 / 1000.0


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--app", required=True); ap.add_argument("--zip"); ap.add_argument("--url"); ap.add_argument("--top", type=int, default=10); ap.add_argument("--limit", type=int, default=0); ap.add_argument("--out", default="build/case_ranking.json")
    a = ap.parse_args(); L_d, V_d = duke_reference(a.app); print("Duke heart extents (mm)", L_d.round(0), "volume (ml)", round(V_d))
    src = F.Src(a.zip, a.url); ents = F.central_directory(src); by = {}
    for e in ents:
        p = e["name"].split("/")
        if len(p) >= 3 and p[1] == "segmentations": by.setdefault(p[0], {})[p[2].replace(".nii.gz", "")] = e
    cases = sorted(by)[: a.limit or None]; res = []; tmp = tempfile.mkdtemp(prefix="tsrank_")
    for cid in cases:
        d = by[cid]; nonempty = lambda n: n in d and d[n]["csize"] > 200
        need = ["liver", "sternum", "lung_upper_lobe_left", "lung_lower_lobe_left", "lung_upper_lobe_right", "lung_lower_lobe_right"] + HEART
        nrl = sum(nonempty(f"rib_left_{i}") for i in range(1, 13)); nrr = sum(nonempty(f"rib_right_{i}") for i in range(1, 13))
        if not all(nonempty(n) for n in need) or nrl < 8 or nrr < 8: continue
        pts = []; ok = True; zr = None
        for n in HEART:
            f = os.path.join(tmp, "m.nii.gz"); F.extract(src, d[n], f); arr, A = nifti_min.read(f); idx = np.argwhere(arr > 0)
            if len(idx) == 0: ok = False; break
            pts.append((A[:3, :3] @ idx.T).T + A[:3, 3]); zr = (arr.shape[2], A)
        if not ok: continue
        P = np.concatenate(pts); L = extents(P); V = len(P) * abs(np.linalg.det(zr[1][:3, :3])) / 1000.0
        zk = np.concatenate([np.argwhere(nifti_min.read(os.path.join(tmp, "m.nii.gz"))[0] > 0)[:, 2]]); margin = min(zk.min(), zr[0] - 1 - zk.max()) * abs(zr[1][2, 2])
        if margin < 30: continue
        sc = float(np.abs(np.log(L / L_d)).sum() + 0.5 * abs(np.log(V / V_d))); res.append(dict(case=cid, score=sc, extents_mm=L.round(1).tolist(), volume_ml=round(V, 1), z_margin_mm=round(float(margin), 1)))
        print(f"{cid} score {sc:.3f} extents {L.round(0)} V {V:.0f} ml")
    res.sort(key=lambda r: r["score"]); os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True); json.dump(dict(duke_extents_mm=L_d.tolist(), duke_volume_ml=V_d, ranking=res), open(a.out, "w"), indent=1)
    print("\nTop candidates:"); [print(r) for r in res[: a.top]]


if __name__ == "__main__": main()
