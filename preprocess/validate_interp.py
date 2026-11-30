#!/usr/bin/env python3
"""Leave-one-phase-out validation of SDF temporal interpolation (review item 10).

For each case and each of the 10 source phases (including phase 0 and 90, i.e. across the cycle boundary)
the phase is withheld and predicted from the other nine by
   copy   : label of the temporally nearest remaining phase
   linear : periodic linear interpolation of the per-label SDFs
   cubic  : periodic cubic-spline interpolation of the per-label SDFs
Metrics (all vs. the withheld ground truth on the same pooled grid):
   Dice per label, LV-cavity / myocardium volume error [%], number of connected components per label
   (continuity: components with >= 50 voxels), and a cycle-boundary check (phase 90 -> 0).
"""
import json, os, sys, time
import numpy as np
import scipy.ndimage as ndi

sys.path.insert(0, os.path.dirname(__file__))
import dukeio as D, sdf4d as S, build_bundle as B

LABS = S.SDF_LABELS


def load_sdf(case_dir, cache_dir, spacing_tag):
    frames = D.scan_case(case_dir, with_hash=True)
    tl_info = D.select_timeline(frames, spacing_tag)
    tl = D.load_timeline(case_dir, spacing_tag)
    L, aff = tl["labels"], tl["affine"]
    vox = D.voxel_sizes(aff)
    roi = B.roi_voxels(L, np.ceil(14.0 / vox).astype(int))
    sl = tuple(slice(a, b) for a, b in roi)
    sdf = None
    for ip, fi in enumerate(tl_info):
        for il, lab in enumerate(LABS):
            arr, _ = S.cached_sdf(cache_dir, fi.path, fi.sha256, lambda ip=ip, lab=lab: (L[ip][sl] == lab), lab, roi, vox, B.POOL)
            if sdf is None:
                sdf = np.empty((len(tl_info), len(LABS)) + arr.shape, np.float16)
            sdf[ip, il] = arr
    pooled_vox = vox.copy(); pooled_vox[:2] *= B.POOL
    return tl["phases"], sdf, pooled_vox


def predict(sdf, phases, i, kind):
    keep = [j for j in range(len(phases)) if j != i]
    ph = [phases[j] for j in keep]
    best = None; arg = None
    for il in range(len(LABS)):
        v = S.periodic_interp(sdf[keep, il].astype(np.float32), ph, np.array([phases[i]], float), kind)[0]
        if best is None:
            best = v; arg = np.zeros(v.shape, np.uint8)
        else:
            m = v < best; best = np.where(m, v, best); arg[m] = il
    lab = np.asarray(LABS, np.uint8)[arg]
    lab[best > 0] = 0
    return lab


def predict_copy(sdf, phases, i):
    keep = [j for j in range(len(phases)) if j != i]
    # temporally nearest remaining phase on the circle
    dist = [min(abs(phases[j] - phases[i]), 100 - abs(phases[j] - phases[i])) for j in keep]
    j = keep[int(np.argmin(dist))]
    return S.labels_from_sdf(sdf[j].astype(np.float32), LABS)


def dice(a, b):
    d = a.sum() + b.sum()
    return float(2 * (a & b).sum() / d) if d else float("nan")


def ncomp(mask, min_vox=50):
    lab, n = ndi.label(mask)
    if n == 0:
        return 0
    cnt = np.bincount(lab.ravel())[1:]
    return int((cnt >= min_vox).sum())


def run_case(case_dir, cache_dir, spacing_tag):
    phases, sdf, pv = load_sdf(case_dir, cache_dir, spacing_tag)
    vvox = float(np.prod(pv)) / 1000.0
    res = dict(case=os.path.basename(case_dir), phases=phases, labels=LABS, methods={})
    for kind in ("copy", "linear", "cubic"):
        rows = []
        for i in range(len(phases)):
            gt = S.labels_from_sdf(sdf[i].astype(np.float32), LABS)
            pr = predict_copy(sdf, phases, i) if kind == "copy" else predict(sdf, phases, i, kind)
            d = [dice(gt == l, pr == l) for l in LABS]
            vol_gt = {l: float((gt == l).sum()) * vvox for l in (1, 5)}
            vol_pr = {l: float((pr == l).sum()) * vvox for l in (1, 5)}
            rows.append(dict(phase=phases[i], dice=d,
                             lv_vol_err_pct=100 * (vol_pr[1] - vol_gt[1]) / vol_gt[1],
                             myo_vol_err_pct=100 * (vol_pr[5] - vol_gt[5]) / vol_gt[5],
                             ncomp_gt=[ncomp(gt == l) for l in LABS], ncomp_pred=[ncomp(pr == l) for l in LABS]))
        res["methods"][kind] = rows
        print(res["case"], kind, "mean Dice", np.round(np.nanmean([r["dice"] for r in rows], axis=0), 3),
              "LV vol err %.1f%% (max abs %.1f)" % (np.mean([abs(r["lv_vol_err_pct"]) for r in rows]),
                                                      max(abs(r["lv_vol_err_pct"]) for r in rows)), flush=True)
    return res


if __name__ == "__main__":
    out = sys.argv[1]
    cache = sys.argv[2]
    jobs = [a.split(":") for a in sys.argv[3:]]          # case_dir:spacing_tag
    allres = []
    for cd, tag in jobs:
        t0 = time.time()
        allres.append(run_case(cd, cache, tag))
        json.dump(allres, open(out, "w"))
        print("done", cd, round(time.time() - t0), "s", flush=True)
