#!/usr/bin/env python3
"""Build the static thorax bundle (thorax.u8.gz + thorax_manifest.json) from ONE TotalSegmentator-v2 dataset case, registered to the Duke heart (pm0008).
Dependencies: numpy, scipy.  NIfTI is read by nifti_min.py (no nibabel needed).

  python3 preprocess/thorax/screen_cases.py ...            (stage A, all cases, light)
  python3 preprocess/fetch_totalseg_case.py fetch --zip data_src/Totalsegmentator_dataset_small_v201.zip --case s0123 --out build/case
  python3 preprocess/thorax/ingest_totalseg.py --case build/case/s0123 --app app/data --out build/thorax_s0123 --case-id s0123
  python3 preprocess/thorax/verify_registration.py app/data build/thorax_s0123 build/thorax_s0123/registration.json build/thorax_s0123/reg
  (then: node preprocess/search_views_thorax.mjs <dir with heart bundle + this thorax> ...; python3 preprocess/apply_thorax_views.py ...)

Taken from the CT case: TotalSegmentator v2 segmentations (lungs, liver, sternum, costal cartilages, ribs, vertebrae, aorta, inferior vena cava, heart (registration)); raw CT HU for the body surface,
subcutaneous fat and chest-wall muscle (the dataset has no skin class); derived: diaphragm (shell at lung/liver and heart/liver interfaces), mediastinal tissue (heart dilated by 4 mm).
Registration: similarity transform CT -> Duke frame (register.py).  The Duke heart is NEVER moved or deformed.  Result: a COMPOSITE anatomical model, not a single patient's CT.

Phase 3.2 rules implemented here
  * every NIfTI label is checked individually against the CT grid (shape and affine); any mismatch aborts.
  * the anatomical evaluation (per structure and per cardiac phase: max / mean / union overlap of the Duke heart with lung L/R, ribs, sternum, cartilage, liver, vertebrae; distances; apex)
    is computed on the CT labels BEFORE anything is overwritten, and stored in the manifest.
  * bridging tubes for IVC / aorta may only replace soft tissue (labels 21,22,27,28,32,33 and the vessel itself); they never overwrite lung, bone, cartilage, skin.  Voxels they could not
    write are counted (`bridges.blocked_voxels`) - continuity is then reported as broken instead of being forced.
  * no tissue is extended beyond the CT field of view unless --fov-extrude-mm is given (default 0); the fraction of the thorax box inside the CT field of view is reported.
  * connectivity (3-D, 26-neighbour) of aorta / IVC is reported on the CT masks and on the final volume.
"""
import argparse, gzip, hashlib, json, os, sys
import numpy as np
import scipy.ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nifti_min, register as RG
from labels import THORAX_LABELS
from synthetic_thorax import BOX, RES, load_heart, write, tube

LUNG_L = ["lung_upper_lobe_left", "lung_lower_lobe_left"]; LUNG_R = ["lung_upper_lobe_right", "lung_middle_lobe_right", "lung_lower_lobe_right"]; LUNG = LUNG_L + LUNG_R
RIBS = [f"rib_{s}_{i}" for s in ("left", "right") for i in range(1, 13)]
VERT = [f"vertebrae_T{i}" for i in range(6, 13)] + ["vertebrae_L1", "vertebrae_L2"]
UNKNOWN = 34                              # outside the CT field of view
SOFT_OK = (21, 22, 27, 28, 32, 33)         # labels a bridging tube is allowed to replace (soft tissue only)


def load_masks_checked(seg_dir, groups, singles, ct_shape, ct_aff, crop=None):
    """Every NIfTI label is checked individually (shape + affine).  Labels of one group are OR-ed immediately into one boolean volume (memory: 60 full masks would need > 3 GB)."""
    out, checks, present = {}, {}, {}
    for gname, names in list(groups.items()) + [(n, [n]) for n in singles]:
        acc = None
        for n in names:
            f = os.path.join(seg_dir, n + ".nii.gz")
            if not os.path.exists(f): continue
            a, aff = nifti_min.read(f); ok_s = bool(a.shape == tuple(ct_shape)); ok_a = bool(np.allclose(aff, ct_aff, atol=1e-3)); checks[n] = dict(shape_ok=ok_s, affine_ok=ok_a)
            if ok_s and ok_a:
                m = (a > 0) if crop is None else (a[crop] > 0); present[n] = bool(m.any()); del a
                if acc is None: acc = m
                else: np.logical_or(acc, m, out=acc)
        if acc is not None: out[gname] = acc
    return out, checks, present


def comps(m, min_vox=1):
    lb, n = ndi.label(m, structure=np.ones((3, 3, 3)))
    if n == 0: return lb, []
    sz = ndi.sum(m, lb, range(1, n + 1)); return lb, sorted([int(x) for x in sz if x >= min_vox], reverse=True)


def geodesic_bridge(out, Hh, xs, ys, zs, start, code, apply_bridge, radius=10.0, crop_mm=48.0, seed_mm=3.5):
    """3.3-D: shortest path from the Duke vessel end `start` to the CT vessel (label `code`) that runs through traversable voxels only (soft tissue, the Duke heart union, the vessel itself) -
    lung / bone / cartilage / skin / unknown are never entered.  A tube of `radius` mm around the path is then written into SOFT tissue only (apply_bridge keeps the allow-list)."""
    ix = int(round((start[0] - xs[0]) / RES)); iy = int(round((start[1] - ys[0]) / RES)); iz = int(round((start[2] - zs[0]) / RES)); c = int(round(crop_mm / RES))
    z0, z1 = max(0, iz - c), min(len(zs), iz + c + 1); y0, y1 = max(0, iy - c), min(len(ys), iy + c + 1); x0, x1 = max(0, ix - c), min(len(xs), ix + c + 1)
    sub = out[z0:z1, y0:y1, x0:x1]; trav = np.isin(sub, SOFT_OK) | Hh[z0:z1, y0:y1, x0:x1] | (sub == code); tgt = (sub == code) & ~Hh[z0:z1, y0:y1, x0:x1]
    Z, Y, X = np.meshgrid(zs[z0:z1], ys[y0:y1], xs[x0:x1], indexing="ij"); near = (np.sqrt((X - start[0]) ** 2 + (Y - start[1]) ** 2 + (Z - start[2]) ** 2) <= seed_mm)
    seeds = near & trav; info = dict(method="geodesic through soft tissue", radius_mm=radius, from_ras=list(map(float, start)), seeds=int(seeds.sum()), found=False)
    if not seeds.any() or not tgt.any(): apply_bridge("aorta", np.zeros(out.shape, bool), code); bridges_ = {"tube_voxels": 0, "written": 0, "blocked_voxels": 0, "replaced_labels": {}, "blocked_labels": {}}; bridges_.update(info); return bridges_
    dist = np.full(sub.shape, -1, np.int32); dist[seeds] = 0; front = seeds.copy(); hit = None; n = 0
    nb = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
    while front.any() and n < 60 and hit is None:
        n += 1; new = np.zeros_like(front)
        for dz, dy, dx in nb: new |= np.roll(front, (dz, dy, dx), (0, 1, 2))
        new &= trav & (dist < 0); dist[new] = n; front = new
        h_ = new & tgt
        if h_.any(): hit = np.argwhere(h_)[0]
    if hit is None: apply_bridge("aorta", np.zeros(out.shape, bool), code); r_ = {"tube_voxels": 0, "written": 0, "blocked_voxels": 0, "replaced_labels": {}, "blocked_labels": {}}; r_.update(info, steps=n); return r_
    path = [tuple(hit)]; cur = tuple(hit)
    while dist[cur] > 0:
        for dz, dy, dx in nb:
            q = (cur[0] + dz, cur[1] + dy, cur[2] + dx)
            if all(0 <= q[i] < sub.shape[i] for i in range(3)) and dist[q] == dist[cur] - 1: cur = q; path.append(q); break
        else: break
    pts = np.array([[xs[x0 + p[2]], ys[y0 + p[1]], zs[z0 + p[0]]] for p in path[::-1]])
    tb = tube(xs, ys, zs, pts[:: max(1, len(pts) // 12)].tolist() + [pts[-1].tolist()], radius); b = apply_bridge("aorta", tb, code)
    labs = {str(int(l)): int((sub[tuple(np.array(path).T)] == l).sum()) for l in np.unique(sub[tuple(np.array(path).T)])}
    return dict(b, **dict(info, found=True), steps=n, path_length_mm=float(n * RES), path_voxels=len(path), path_labels=labs, to_ras=pts[-1].tolist(), path_ras=pts[:: max(1, len(pts) // 12)].round(1).tolist())


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--case", required=True, help="folder with ct.nii.gz and segmentations/"); ap.add_argument("--app", required=True, help="app/data (Duke heart bundle)")
    ap.add_argument("--out", required=True); ap.add_argument("--case-id", default=None); ap.add_argument("--no-scale", action="store_true"); ap.add_argument("--no-refine", action="store_true")
    ap.add_argument("--zenodo", default="10.5281/zenodo.8367169"); ap.add_argument("--vert-range", nargs=2, type=int, metavar=("FIRST_T","LAST_T"), default=None, help="thoracic vertebrae T<first>..T<last> to use as spine (label 31). Default: T6..T12 + L1, L2. The SHIPPED app/data thorax was built with 8 12 (T8..T12 only)."); ap.add_argument("--fov-extrude-mm", type=float, default=0.0); ap.add_argument("--refine-bone", action="store_true", help="3.3-C: small rigid pose refinement minimising Duke-heart overlap with sternum/cartilage/rib"); ap.add_argument("--refine-max-t", type=float, default=4.0); ap.add_argument("--refine-max-rot", type=float, default=3.0); ap.add_argument("--aorta-geodesic", action="store_true", help="3.3-D: connect the Duke aortic root to the CT aorta through SOFT tissue only (geodesic path), never through lung/bone"); ap.add_argument("--keep-bone", action="store_true", help="3.3-C: heart-priority overwrite does not replace sternum/cartilage/rib/spine voxels (run-time heart priority still resolves per-phase)"); a = ap.parse_args()
    global VERT
    if a.vert_range: VERT = [f"vertebrae_T{i}" for i in range(a.vert_range[0], a.vert_range[1] + 1)]
    seg = os.path.join(a.case, "segmentations"); case_id = a.case_id or os.path.basename(os.path.normpath(a.case))
    man, g, heart = load_heart(a.app); o = np.array(g["origin_ras_mm"]); h = g["spacing_mm"]; duke = RG.DukeHeart(heart, g)
    ct, A = nifti_min.read(os.path.join(a.case, "ct.nii.gz")); vox = np.sqrt((A[:3, :3] ** 2).sum(0)); print("CT", ct.shape, "voxel", vox.round(2)); full_shape, full_aff = ct.shape, A.copy()
    # memory: work on a crop around the heart (+/- 250 mm) - the thorax box of the app is far smaller than that (3 GB VM)
    hm, _ = nifti_min.read(os.path.join(seg, "heart.nii.gz")); hb = np.argwhere(hm > 0)
    if len(hb) == 0: print("REQUIRED structures missing/empty: ['heart']"); sys.exit(2)
    pad = np.ceil(250 / vox).astype(int); lo = np.maximum(hb.min(0) - pad, 0); hi = np.minimum(hb.max(0) + pad + 1, ct.shape); crop = tuple(slice(int(l), int(h_)) for l, h_ in zip(lo, hi)); del hm
    ct = ct[crop].astype(np.float32); A = A.copy(); A[:3, 3] = (full_aff @ np.array([lo[0], lo[1], lo[2], 1.0]))[:3]; print("crop", ct.shape, "of", full_shape)
    M, chk, present = load_masks_checked(seg, dict(lungL=LUNG_L, lungR=LUNG_R, ribs=RIBS, vert=VERT), ["liver", "sternum", "costal_cartilages", "aorta", "inferior_vena_cava", "heart"], full_shape, full_aff, crop)
    bad = [k for k, v in chk.items() if not (v["shape_ok"] and v["affine_ok"])]
    if bad: print("ABORT: labels whose shape / affine differ from the CT (resampling is not implemented):", bad); sys.exit(1)
    miss = [n for n in LUNG + ["liver", "sternum", "heart"] if not present.get(n)]
    if miss: print("REQUIRED structures missing/empty:", miss); sys.exit(2)
    Z = lambda k: M[k] if k in M else np.zeros(ct.shape, bool)
    ribs, lungL, lungR, vert = Z("ribs"), Z("lungL"), Z("lungR"), Z("vert"); lung = lungL | lungR
    heart_ct = M["heart"]; cart = Z("costal_cartilages"); stern, liver = M["sternum"], M["liver"]
    # ---- body mask (per axial slice hole filling: the lungs are open to the outside through the trachea) ----------------------------------------------------------
    body = ct > -300; body = ndi.binary_opening(body, iterations=2); lb, n = ndi.label(body)
    if n > 1: sizes = ndi.sum(body, lb, range(1, n + 1)); body = lb == (1 + int(np.argmax(sizes)))
    body = np.stack([ndi.binary_fill_holes(body[:, :, k]) for k in range(body.shape[2])], 2); body = ndi.binary_closing(body, iterations=2)
    # ---- field-of-view coverage ------------------------------------------------------------------------------------------------------------------------------------
    def touches(m):
        idx = np.argwhere(m) + lo; l_, h_ = idx.min(0), idx.max(0); return [int(l_[k] == 0) + 2 * int(h_[k] == full_shape[k] - 1) for k in range(3)]       # per voxel axis: 1 = touches low face, 2 = high face
    hidx = np.argwhere(heart_ct); marg = np.minimum(hidx.min(0) + lo, np.array(full_shape) - 1 - (hidx.max(0) + lo)) * vox
    coverage = dict(ct_shape=list(full_shape), crop_shape=list(ct.shape), voxel_mm=vox.round(3).tolist(), heart_min_margin_to_fov_mm=[float(x) for x in marg], lungs_touch_fov=touches(lung), liver_touches_fov=touches(liver),
                    body_touches_fov=touches(body), note="values 1/2 per voxel axis = structure touches the low/high face of the CT field of view (truncated)")
    # ---- registration + evaluation BEFORE any overwriting ---------------------------------------------------------------------------------------------------------
    w = np.zeros(ct.shape, np.uint8); w[lung | liver | cart] = 1; w[ribs | stern | vert] = 2
    ctx = RG.Ctx(A, ct.shape, heart_ct, w, vox); fit = RG.fit(ctx, duke, no_scale=a.no_scale, no_refine=a.no_refine); R, s, t = fit["R"], fit["s"], fit["t"]
    print(f"whole-heart registration: scale {s:.3f}, objective {fit['objective']:.3f} (start {fit['objective_initial']:.3f}), mask recall {fit['mask_recall']:.2f} precision {fit['mask_precision']:.2f}")
    structs = dict(lung_left=lungL, lung_right=lungR, ribs=ribs, sternum=stern, cartilage=cart, liver=liver, vertebrae=vert)
    refine = None
    if a.refine_bone:
        rf = RG.refine_bone(ctx, duke, R, s, t, ribs | stern | cart, fit["objective"], RG.make_scorer(ctx, duke), max_t=a.refine_max_t, max_rot=a.refine_max_rot)
        R, t = rf["R"], rf["t"]; obj2 = RG.make_scorer(ctx, duke)(R, s, t); refine = dict(rf, R=None, t=None, objective_after=float(obj2[0]), objective_before=fit["objective"], mask_recall_after=obj2[1], mask_precision_after=obj2[2]); fit.update(R=R, t=t, objective=float(obj2[0]), mask_recall=obj2[1], mask_precision=obj2[2])
    ev = RG.evaluate(ctx, duke, R, s, t, structs, body)
    for k in RG.STRUCT_KEYS + ["any_forbidden"]: print(f"  Duke heart inside {k:13s}: max over phases {100 * ev[k]['max']:.2f}%  mean {100 * ev[k]['mean']:.2f}%  union(30 phases) {100 * ev[k]['union']:.2f}%")
    print("  min distance Duke heart -> CT structure (mm):", {k: (None if v is None else round(v, 1)) for k, v in ev["min_distance_mm"].items()}, "| apex -> skin along long axis (mm):", ev["apex"]["distance_to_skin_along_axis_mm"])
    # ---- label volume in CT space ---------------------------------------------------------------------------------------------------------------------------------
    dist = ndi.distance_transform_edt(body, sampling=vox)
    lab = np.zeros(ct.shape, np.uint8); lab[body] = 33
    fat = (ct > -190) & (ct < -30) & body; mus = (ct >= -29) & (ct < 150) & body
    lab[fat & (dist < 40)] = 21; lab[mus & (dist < 40)] = 22; lab[body & (dist < 2.5)] = 20
    hd = ndi.binary_dilation(heart_ct, iterations=int(round(4 / vox.mean()))); lab[hd & (lab != 21)] = 32
    lab[lung] = 26; lab[liver] = 27; lab[ribs] = 23; lab[cart] = 24; lab[stern] = 25; lab[vert] = 31
    for nme, code in (("aorta", 30), ("inferior_vena_cava", 29)):
        if nme in M: lab[M[nme] & ~ribs & ~vert & ~heart_ct] = code
    dia = ndi.binary_dilation(lung, iterations=2) & ndi.binary_dilation(liver, iterations=2) & body; dia |= ndi.binary_dilation(heart_ct, iterations=2) & ndi.binary_dilation(liver, iterations=3)
    lab[dia & (lab != 23) & (lab != 25) & (lab != 31)] = 28
    lab[heart_ct] = 32
    # ---- 3-D connectivity of the great vessels on the CT masks --------------------------------------------------------------------------------------------------
    vcc = {}
    for nme in ("aorta", "inferior_vena_cava"):
        if nme in M and M[nme].any():
            _, cs = comps(M[nme], 30); idx = np.argwhere(M[nme]); vcc[nme] = dict(voxels=int(M[nme].sum()), components_ge30vox=cs[:6], main_fraction=float(cs[0] / max(1, sum(cs))) if cs else 0.0, extent_mm=((idx.max(0) - idx.min(0)) * vox).round(1).tolist())
        else: vcc[nme] = None
    # ---- resample to the Duke thorax grid (nearest) ----------------------------------------------------------------------------------------------------------------
    nx, ny, nz = [int(round((BOX[k][1] - BOX[k][0]) / RES)) + 1 for k in "xyz"]; xs = BOX["x"][0] + RES * np.arange(nx); ys = BOX["y"][0] + RES * np.arange(ny); zs = BOX["z"][0] + RES * np.arange(nz)
    out = np.zeros((nz, ny, nx), np.uint8); Yg, Xg = np.meshgrid(ys, xs, indexing="ij"); n_inside = 0; n_ext = 0
    for k, zz in enumerate(zs):
        pts = np.stack([Xg.ravel(), Yg.ravel(), np.full(Xg.size, zz)], 1); ii = ctx.to_ct(pts, R, s, t); ins = ctx.inside(ii)
        idx = (ctx.Ai[:3, :3] @ ((pts - t) @ R / s).T).T + ctx.Ai[:3, 3]; beyond = np.abs(idx[:, 2] - np.clip(idx[:, 2], 0, ct.shape[2] - 1)) * vox[2] * s
        use = ins.copy()
        if a.fov_extrude_mm > 0: use |= ((~ins) & (beyond < a.fov_extrude_mm) & (idx[:, 0] >= 0) & (idx[:, 0] <= ct.shape[0] - 1) & (idx[:, 1] >= 0) & (idx[:, 1] <= ct.shape[1] - 1))
        near = np.rint(np.clip(idx, 0, np.array(ct.shape) - 1)).astype(int); v = np.full(Xg.size, UNKNOWN, np.uint8); v[use] = lab[near[use, 0], near[use, 1], near[use, 2]]   # outside the CT field of view = UNKNOWN (34), NOT air
        n_inside += int(ins.sum()); n_ext += int((use & ~ins).sum() > 0) * int((use & ~ins).sum()); out[k] = v.reshape(Yg.shape)
    fov = dict(thorax_box_fraction_inside_ct_fov=float(n_inside) / out.size, extruded_voxels=int(n_ext), extrude_mm=a.fov_extrude_mm,
               unknown_label=UNKNOWN, unknown_voxels=int((out == UNKNOWN).sum()), air_voxels_inside_fov=int(((out == 0)).sum()),
               note="0 mm = no tissue is created outside the CT field of view (default). Voxels of the thorax box outside the CT are UNKNOWN (label 34): neither air nor tissue; the probe is never placed there and beams reaching it are not treated as air.")
    # ---- bridges: IVC / aorta continuity to the Duke heart.  Soft tissue only; no lung / bone / cartilage / skin is overwritten. -------------------------------------
    # heart union voxels -> mediastinal tissue (the 4D heart has priority at run time); what is replaced is counted
    union = (heart > 0).any(0); ii = np.round((xs - o[0]) / h).astype(int); jj = np.round((ys - o[1]) / h).astype(int); kk = np.round((zs - o[2]) / h).astype(int)
    kv = (kk >= 0) & (kk < g["nz"]); jv = (jj >= 0) & (jj < g["ny"]); iv_ = (ii >= 0) & (ii < g["nx"]); Hh = np.zeros(out.shape, bool); Hh[np.ix_(kv, jv, iv_)] = union[np.ix_(kk[kv], jj[jv], ii[iv_])]
    pre_bridge = out.copy(); bridges = {}
    def apply_bridge(name, tb, code):
        want = tb & (out != code); allowed = want & np.isin(out, SOFT_OK); blocked = want & ~np.isin(out, SOFT_OK) & (out != 0)
        cnt = lambda m: {str(int(l)): int((pre_bridge[m] == l).sum()) for l in np.unique(pre_bridge[m])}
        out[allowed] = code; bridges[name] = dict(tube_voxels=int(tb.sum()), written=int(allowed.sum()), blocked_voxels=int(blocked.sum()), replaced_labels=cnt(allowed), blocked_labels=cnt(blocked)); return bridges[name]
    ost = np.array(man["landmarks_ras_mm_by_source_phase"][0]["Inferior Vena Cava Ostium Centroid"]); iv = np.argwhere(out == 29); ivc_top = (ost + [0, 0, 9.0])
    if len(iv):
        top = iv[np.argmax(iv[:, 0])]; ptop = np.array([xs[top[2]], ys[top[1]], zs[top[0]]]); near = iv[iv[:, 0] >= top[0] - 6]; r = float(np.clip(np.sqrt(len(near) * RES ** 2 / 6 / np.pi) * 1.0, 7.0, 13.0))
        apply_bridge("ivc", tube(xs, ys, zs, [ptop, ivc_top], r), 29); bridges["ivc"].update(radius_mm=r, length_mm=float(np.linalg.norm(ivc_top - ptop)), from_ras=ptop.tolist(), to_ras=ivc_top.tolist())
    a7 = (heart == 7).any(0); kz = np.argwhere(a7)[:, 0].max(); cen = np.argwhere(a7[kz]).mean(0); ctop = np.array([o[0] + cen[1] * h, o[1] + cen[0] * h, o[2] + kz * h]); av = np.argwhere(out == 30)
    if len(av):
        P = np.stack([xs[av[:, 2]], ys[av[:, 1]], zs[av[:, 0]]], 1); sel = P[P[:, 2] > ctop[2] - 10]
        if len(sel):
            q = sel[np.argmin(np.linalg.norm(sel - ctop, axis=1))]
            if a.aorta_geodesic: bridges["aorta"] = geodesic_bridge(out, Hh, xs, ys, zs, ctop, 30, apply_bridge)
            else: apply_bridge("aorta", tube(xs, ys, zs, [ctop, q], 12.0), 30); bridges["aorta"].update(radius_mm=12.0, length_mm=float(np.linalg.norm(ctop - q)), from_ras=ctop.tolist(), to_ras=q.tolist())
    keep29 = out == 29; bonekeep = np.isin(out, (23, 24, 25, 31)) if a.keep_bone else np.zeros(out.shape, bool); repl = out[Hh & ~keep29 & ~bonekeep]   # (Duke heart voxels keep priority even where the CT is unknown)
    unk_vox_in_heart = int(((out == UNKNOWN) & Hh).sum()); heart_overwrite = {str(int(l)): int((repl == l).sum()) for l in np.unique(repl)}; ovw = Hh & ~keep29
    if a.keep_bone: ovw &= ~np.isin(out, (23, 24, 25, 31))
    out[ovw] = 32
    # ---- final-volume connectivity of aorta / IVC (outside the heart) and their link to the Duke ostia ---------------------------------------------------------------------
    fin = {}
    for nme, code, tgt in (("ivc", 29, ivc_top), ("aorta", 30, ctop)):
        m = out == code; lbf, cs = comps(m, 1); d = {"voxels": int(m.sum()), "components": cs[:6]}
        if m.any():
            pidx = np.argwhere(m); P = np.stack([xs[pidx[:, 2]], ys[pidx[:, 1]], zs[pidx[:, 0]]], 1); dd = np.linalg.norm(P - tgt, axis=1); j = int(np.argmin(dd)); lab_id = lbf[tuple(pidx[j])]
            d.update(min_distance_to_duke_target_mm=float(dd[j]), component_containing_target_voxels=int((lbf == lab_id).sum()), largest_component_contains_target=bool((lbf == lab_id).sum() == cs[0]))
        fin[nme] = d
    meta = dict(grid=dict(nx=nx, ny=ny, nz=nz, spacing_mm=RES, origin_ras_mm=[BOX["x"][0], BOX["y"][0], BOX["z"][0]], layout="uint8[k][j][i] (i fastest)"),
                landmarks=dict(sternal_midline_x=float(np.median(xs[np.argwhere(out == 25)[:, 2]])) if (out == 25).any() else None, ivc_top_ras=ivc_top.tolist(), aorta_junction_ras=ctop.tolist()),
                fit=dict(note="real-CT case registered to the Duke frame"),
                source=dict(dataset="TotalSegmentator v2 dataset (CT, 1228 cases, 117 classes)", doi=a.zenodo, case=case_id, license="CC BY 4.0", url="https://zenodo.org/records/10047292", code="https://github.com/wasserth/TotalSegmentator",
                            citation="Wasserthal J et al. TotalSegmentator: robust segmentation of 104 anatomic structures in CT images. Radiology: Artificial Intelligence 2023;5(5):e230024."),
                input_checks=chk, coverage=coverage, fov=fov, ct_vessels=vcc, vessel_connectivity_final=fin, bridges=bridges, heart_priority_overwrite_voxels_by_label=heart_overwrite, unknown_voxels_overwritten_by_heart=unk_vox_in_heart,
                registration=dict(rotation=R.tolist(), scale=s, translation_mm=t.tolist(), objective=fit["objective"], heart_mask_overlap_score=0.5 * (fit["mask_recall"] + fit["mask_precision"]), mask_recall=fit["mask_recall"], mask_precision=fit["mask_precision"],
                                  overlap_before_overwrite=ev, bone_refine=refine, keep_bone_labels_in_heart_union=bool(a.keep_bone), n_heart_points_2mm=int(len(duke.union_pts)),
                                  overlap_points_after=int(round(ev["any_forbidden"]["union"] * len(duke.union_pts))),
                                  note="Duke heart is not moved or deformed. Composite anatomical model: heart of one subject, thorax of another subject; not a single patient's real CT."))
    n = write(out, meta, a.out, provenance="totalsegmentator_v2")
    m = json.load(open(os.path.join(a.out, "thorax_manifest.json"))); m["notice_ja"] = "合成解剖モデル：心臓はDuke 4D Heart（症例pm0008）、胸郭はTotalSegmentator v2データセットの症例 %s から作成（1人の実CTではありません）。" % case_id
    m["notice_en"] = "Composite anatomical model: heart = Duke 4D Heart (case pm0008), thorax = TotalSegmentator v2 dataset case %s. Not a single patient's real CT." % case_id
    json.dump(m, open(os.path.join(a.out, "thorax_manifest.json"), "w"), ensure_ascii=False, indent=1)
    print("bridges:", {k: {kk: v[kk] for kk in ("written", "blocked_voxels")} for k, v in bridges.items()}, "| fov inside fraction %.3f" % fov["thorax_box_fraction_inside_ct_fov"], "| final vessels:", {k: v["components"][:3] for k, v in fin.items()})
    print("wrote", a.out, "gz bytes", n, "labels", dict(zip(*[x.tolist() for x in np.unique(out, return_counts=True)])))


if __name__ == "__main__": main()
