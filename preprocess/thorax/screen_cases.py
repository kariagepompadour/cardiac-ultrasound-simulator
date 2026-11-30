#!/usr/bin/env python3
"""Stage A of the case selection (Phase 3.2): a LIGHT evaluation of every case of the TotalSegmentator v2 small subset (102 cases).
Per case (3 mm grids, no CT resampling, no tissue overwriting): coarse heart registration (the same code as the final ingest), per-structure / per-phase overlap of the Duke heart with CT
tissue, acoustic-window proxies (parasternal / apical / subcostal), great-vessel presence and connectivity, field-of-view coverage, heart size.  Results are cached per case.

  python3 preprocess/thorax/screen_cases.py --app app/data --zip data_src/Totalsegmentator_dataset_small_v201.zip --out build/screen [--worker 0 --nworkers 3]
  python3 preprocess/thorax/screen_cases.py --app app/data --out build/screen --summarize build/screen_summary.json

Selection priority (requested): 1 feasibility of the standard views, 2 parasternal / apical / subcostal windows, 3 anatomical consistency (overlap), 4 aorta / IVC connection,
5 heart size and shape, 6 data size.  Stage A uses proxies for 1-2; stage B (search_views_thorax.mjs on the shortlisted cases) decides.  No anatomy is edited to make a view work."""
import argparse, glob, json, os, sys, tempfile, time
import numpy as np
import scipy.ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, ".."))
import nifti_min, register as RG
import fetch_totalseg_case as F
from synthetic_thorax import load_heart

LUNG_L = ["lung_upper_lobe_left", "lung_lower_lobe_left"]; LUNG_R = ["lung_upper_lobe_right", "lung_middle_lobe_right", "lung_lower_lobe_right"]
RIBS = [f"rib_{s}_{i}" for s in ("left", "right") for i in range(1, 13)]; VERT = [f"vertebrae_T{i}" for i in range(6, 13)] + ["vertebrae_L1", "vertebrae_L2"]
NEED = ["heart", "liver", "sternum", "costal_cartilages", "aorta", "inferior_vena_cava"] + LUNG_L + LUNG_R + RIBS + VERT


def ds(a): return a[::2, ::2, ::2]


def largest(m):
    lb, n = ndi.label(m)
    if n <= 1: return m
    sz = ndi.sum(m, lb, range(1, n + 1)); return lb == (1 + int(np.argmax(sz)))


def comps(m, min_vox=30):
    lb, n = ndi.label(m, structure=np.ones((3, 3, 3)))
    if n == 0: return []
    sz = np.sort(ndi.sum(m, lb, range(1, n + 1)))[::-1]; return [int(x) for x in sz if x >= min_vox]


FULL = {"heart", "aorta", "inferior_vena_cava", "liver"}          # kept at full resolution; all other masks are stored 2x-decimated at once (memory: a 539-slice CT with 60 masks needs > 3 GB otherwise)


def screen_case(src, ents, cid, duke, tmp):
    t0 = time.time(); M = {}; ANY = {}; A = None; shape = None; chk = {}
    got = {os.path.basename(e["name"]).replace(".nii.gz", ""): e for e in ents if e["name"].startswith(cid + "/segmentations/")}
    ct_e = [e for e in ents if e["name"] == f"{cid}/ct.nii.gz"][0]; F.extract(src, ct_e, os.path.join(tmp, "ct.nii.gz")); ct, Ac = nifti_min.read(os.path.join(tmp, "ct.nii.gz"))
    for n in NEED:
        if n not in got: continue
        F.extract(src, got[n], os.path.join(tmp, "m.nii.gz")); a, aff = nifti_min.read(os.path.join(tmp, "m.nii.gz"))
        chk[n] = bool(a.shape == ct.shape and np.allclose(aff, Ac, atol=1e-3))                           # every mask is checked against the CT grid individually
        if chk[n]: b = a > 0; ANY[n] = bool(b.any()); M[n] = b if n in FULL else np.ascontiguousarray(ds(b))
        del a
    out = dict(case=cid, ct_shape=list(ct.shape), voxel_mm=np.sqrt((Ac[:3, :3] ** 2).sum(0)).round(3).tolist(), grid_mismatch=[k for k, v in chk.items() if not v], missing=[n for n in NEED if n not in got])
    need_ok = all(n in M and ANY[n] for n in ["heart", "liver", "sternum"] + LUNG_L + LUNG_R) and sum(f"rib_left_{i}" in M and ANY[f"rib_left_{i}"] for i in range(1, 13)) >= 8 and sum(f"rib_right_{i}" in M and ANY[f"rib_right_{i}"] for i in range(1, 13)) >= 8
    if not need_ok or out["grid_mismatch"]: out["rejected"] = "required structure missing/empty or grid mismatch"; return out
    vox = np.sqrt((Ac[:3, :3] ** 2).sum(0)); D = lambda n: ds(M[n]) if n in FULL else M[n]; z = lambda L: np.any([D(n) for n in L if n in M], 0)      # z(): union at the 3 mm (decimated) grid
    bodyf = ct > -300; body = largest(ndi.binary_opening(ds(bodyf), iterations=1)); body = np.stack([ndi.binary_fill_holes(body[:, :, k]) for k in range(body.shape[2])], 2)      # per axial slice: the lungs are open to the outside through the trachea, a 3-D fill would not close them
    A3 = Ac.copy(); A3[:3, :3] = Ac[:3, :3] * 2; vox3 = vox * 2; shp3 = body.shape
    lungL, lungR = z(LUNG_L), z(LUNG_R); ribs = z(RIBS); ster = D("sternum"); cart = D("costal_cartilages") if "costal_cartilages" in M else np.zeros(shp3, bool); liver = D("liver"); vert = z(VERT); heart = D("heart")
    w = np.zeros(shp3, np.uint8); w[lungL | lungR | liver | cart] = 1; w[ribs | ster | vert] = 2
    ctx = RG.Ctx(A3, shp3, heart, w, vox3); fit = RG.fit(ctx, duke, log=lambda *a: None)
    structs = dict(lung_left=lungL, lung_right=lungR, ribs=ribs, sternum=ster, cartilage=cart, liver=liver, vertebrae=vert)
    ev = RG.evaluate(ctx, duke, fit["R"], fit["s"], fit["t"], structs, body)
    win = RG.window_proxy(ctx, duke, fit["R"], fit["s"], fit["t"], lungL | lungR | ribs | ster | vert, body)
    # size (heart-mask principal extents / volume vs Duke)
    P = (Ac[:3, :3] @ np.argwhere(M["heart"][::2, ::2, ::2]).T * 2).T; ext = 4.0 * np.sqrt(np.sort(np.linalg.eigvalsh(np.cov((P - P.mean(0)).T)))[::-1]); V = float(M["heart"].sum()) * float(np.prod(vox)) / 1000.0
    Pd = duke.pts0; extd = 4.0 * np.sqrt(np.sort(np.linalg.eigvalsh(np.cov((Pd - Pd.mean(0)).T)))[::-1]); Vd = float(duke.vol0.sum()) * duke.h ** 3 / 1000.0
    size_score = float(np.abs(np.log(ext / extd)).sum() + 0.5 * abs(np.log(V / Vd)))
    # coverage: structures touching the field-of-view faces, heart margins
    def touches(m):
        idx = np.argwhere(m); lo, hi = idx.min(0), idx.max(0); return [int(lo[a] == 0) + 2 * int(hi[a] == m.shape[a] - 1) for a in range(3)]
    hi_ = np.argwhere(M["heart"]); marg = np.minimum(hi_.min(0), np.array(ct.shape) - 1 - hi_.max(0)) * vox
    cov = dict(heart_min_margin_to_fov_mm=[float(x) for x in marg], lung_touches_fov=touches(z(LUNG_L + LUNG_R)), liver_touches_fov=touches(M["liver"]), body_touches_fov=touches(bodyf[::2, ::2, ::2]),
               z_axis_voxel_dir=Ac[:3, 2].tolist())
    # vessels
    ves = {}
    for nm in ("aorta", "inferior_vena_cava"):
        if nm in M and M[nm].any():
            cs = comps(M[nm]); idx = np.argwhere(M[nm]); ext_mm = ((idx.max(0) - idx.min(0)) * vox).tolist()
            e = ndi.distance_transform_edt(~M["heart"][::2, ::2, ::2], sampling=vox3); idd = np.argwhere(M[nm][::2, ::2, ::2]); dmin = float(e[idd[:, 0], idd[:, 1], idd[:, 2]].min()) if len(idd) else None
            ves[nm] = dict(voxels=int(M[nm].sum()), components=cs[:5], main_component_fraction=float(cs[0] / max(1, sum(cs))) if cs else 0.0, extent_mm=ext_mm, min_distance_to_heart_mask_mm=dmin)
        else: ves[nm] = None
    out.update(fit=dict(scale=fit["s"], objective=fit["objective"], mask_recall=fit["mask_recall"], mask_precision=fit["mask_precision"], rotation_deg_from_axes=float(np.degrees(np.arccos(np.clip((np.trace(fit["R"]) - 1) / 2, -1, 1))))),
               overlap=ev, windows=win, size=dict(extents_mm=ext.round(1).tolist(), volume_ml=round(V, 1), duke_extents_mm=extd.round(1).tolist(), duke_volume_ml=round(Vd, 1), score=size_score), coverage=cov, vessels=ves, seconds=round(time.time() - t0, 1))
    return out


def composite(r, w=None):
    """Stage-A score in [0,1] (higher is better) + the pieces.  Weights follow the requested priority."""
    if "rejected" in r: return dict(total=0.0, rejected=r["rejected"])
    wd = r["windows"]; W = 0.45 * wd["parasternal"]["best_unblocked_fraction"] + 0.30 * wd["apical"]["best_unblocked_fraction"] + 0.25 * wd["subcostal"]["best_unblocked_fraction"]
    ov = r["overlap"]["any_forbidden"]["mean"]; O = float(1 - np.clip(ov / 0.15, 0, 1))
    v = r["vessels"]; chk = []
    for nm in ("aorta", "inferior_vena_cava"):
        x = v[nm]; chk.append(x is not None and x["main_component_fraction"] >= 0.8 and (x["min_distance_to_heart_mask_mm"] is not None and x["min_distance_to_heart_mask_mm"] <= 35))
    ivc = v["inferior_vena_cava"]; chk.append(ivc is not None and ivc["extent_mm"] is not None and max(ivc["extent_mm"]) >= 60)
    cv = r["coverage"]; chk.append(min(cv["heart_min_margin_to_fov_mm"]) >= 30)
    chk.append(not any(t for t in cv["lung_touches_fov"]))                                              # lungs fully inside the field of view (no apex / base cut)
    V = float(np.mean(chk)); S = float(np.exp(-r["size"]["score"] / 0.25))
    tot = 0.45 * W + 0.20 * O + 0.20 * V + 0.10 * S + 0.05 * 1.0
    return dict(total=float(tot), windows=float(W), overlap=O, vessels_coverage=V, size=S, checks=[bool(c) for c in chk])


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--app", required=True); ap.add_argument("--zip"); ap.add_argument("--out", required=True); ap.add_argument("--worker", type=int, default=0); ap.add_argument("--nworkers", type=int, default=1)
    ap.add_argument("--summarize"); ap.add_argument("--cases", nargs="*"); a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
    if a.summarize:
        rows = []
        for f in sorted(glob.glob(os.path.join(a.out, "s*.json"))):
            r = json.load(open(f)); r["score"] = composite(r); rows.append(r)
        rows.sort(key=lambda r: -r["score"]["total"]); json.dump(rows, open(a.summarize, "w"), indent=1)
        print("case   total  win(para/apic/sub)       overlap_mean  vessels/cov  size_score  scale  ext_mm")
        for r in rows[:25]:
            s = r["score"]
            if "rejected" in s: print(r["case"], "rejected"); continue
            wd = r["windows"]; print(f'{r["case"]}  {s["total"]:.3f}  {wd["parasternal"]["best_unblocked_fraction"]:.2f}/{wd["apical"]["best_unblocked_fraction"]:.2f}/{wd["subcostal"]["best_unblocked_fraction"]:.2f}  {r["overlap"]["any_forbidden"]["mean"]:.3f}  {s["vessels_coverage"]:.2f}  {r["size"]["score"]:.3f}  {r["fit"]["scale"]:.2f}  {r["size"]["extents_mm"]}')
        print("rejected:", sum("rejected" in r["score"] for r in rows), "of", len(rows)); return
    man, g, heart = load_heart(a.app); duke = RG.DukeHeart(heart, g)
    src = F.Src(zip_path=a.zip); ents = F.central_directory(src); cases = sorted({e["name"].split("/")[0] for e in ents if "/" in e["name"]})
    if a.cases: cases = a.cases
    cases = [c for i, c in enumerate(cases) if i % a.nworkers == a.worker]
    for cid in cases:
        fo = os.path.join(a.out, cid + ".json")
        if os.path.exists(fo) and "screening aborted" not in open(fo).read(): continue         # an aborted (memory) result is retried
        with tempfile.TemporaryDirectory(prefix="scr_") as tmp:
            try: r = screen_case(src, ents, cid, duke, tmp)
            except Exception as e: r = dict(case=cid, rejected="error: " + repr(e)[:200])
        json.dump(r, open(fo, "w")); print(cid, "rejected" if "rejected" in r else f'ok {r.get("seconds")}s', flush=True)


if __name__ == "__main__": main()
