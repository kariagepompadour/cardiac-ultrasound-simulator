"""Registration / placement verification of thorax + Duke heart (all 30 phases).  Writes docs/images/thorax_registration_*.png and a metrics JSON.
usage: python3 preprocess/thorax/verify_registration.py <app_data_dir> <thorax_dir> <out_json> [<out_png_prefix>]"""
import gzip, json, sys
import numpy as np
import scipy.ndimage as ndi

def load(app, th):
    man = json.load(open(f"{app}/manifest.json")); g = man["grid"]
    heart = np.frombuffer(gzip.open(f"{app}/labels4d.u8.gz").read(), np.uint8).reshape(30, g["nz"], g["ny"], g["nx"])
    tm = json.load(open(f"{th}/thorax_manifest.json")); tg = tm["grid"]
    thx = np.frombuffer(gzip.open(f"{th}/thorax.u8.gz").read(), np.uint8).reshape(tg["nz"], tg["ny"], tg["nx"])
    return man, g, heart, tm, tg, thx

def heart_on_thorax(heart_p, g, tg):
    """nearest-voxel resample of one heart phase on the thorax grid (0 outside crop)"""
    o = np.array(g["origin_ras_mm"]); to = np.array(tg["origin_ras_mm"]); r = tg["spacing_mm"]
    xs = to[0] + r * np.arange(tg["nx"]); ys = to[1] + r * np.arange(tg["ny"]); zs = to[2] + r * np.arange(tg["nz"])
    ii = np.round((xs - o[0]) / g["spacing_mm"]).astype(int); jj = np.round((ys - o[1]) / g["spacing_mm"]).astype(int); kk = np.round((zs - o[2]) / g["spacing_mm"]).astype(int)
    kv = (kk >= 0) & (kk < g["nz"]); jv = (jj >= 0) & (jj < g["ny"]); iv = (ii >= 0) & (ii < g["nx"])
    out = np.zeros((tg["nz"], tg["ny"], tg["nx"]), np.uint8); out[np.ix_(kv, jv, iv)] = heart_p[np.ix_(kk[kv], jj[jv], ii[iv])]
    return out

def metrics(app, th):
    man, g, heart, tm, tg, thx = load(app, th); r = tg["spacing_mm"]; to = np.array(tg["origin_ras_mm"]); M = {}
    LUNG, RIB, CART, STERN, LIV, DIA, IVC, AOR, SPINE = 26, 23, 24, 25, 27, 28, 29, 30, 31
    d_lung = ndi.distance_transform_edt(thx != LUNG, sampling=r); d_bone = ndi.distance_transform_edt(~np.isin(thx, [RIB, CART, STERN]), sampling=r)
    d_stern = ndi.distance_transform_edt(thx != STERN, sampling=r); d_liv = ndi.distance_transform_edt(thx != LIV, sampling=r); d_dia = ndi.distance_transform_edt(thx != DIA, sampling=r)
    lab0, n0 = ndi.label(thx == 0); outside = np.isin(lab0, np.unique(np.concatenate([lab0[0].ravel(), lab0[-1].ravel(), lab0[:, 0].ravel(), lab0[:, -1].ravel(), lab0[:, :, 0].ravel(), lab0[:, :, -1].ravel()]))) & (lab0 > 0)
    d_air = ndi.distance_transform_edt(~outside, sampling=r)
    over = []; ivc_in = []; mind = dict(lung=1e9, bone=1e9, liver=1e9, diaphragm=1e9, skin=1e9); 
    for p in range(30):
        Hh = heart_on_thorax(heart[p], g, tg) > 0
        ov = int((Hh & (thx >= 20) & (thx != 32) & (thx != 0) & (thx != 29) & (thx != 30)).sum()); over.append(ov)      # heart voxels inside a non-pericardial thorax tissue (IVC/aorta ends overlap by design: heart label has priority)
        ivc_in.append(int((Hh & (thx == 29)).sum()))
        mind["lung"] = min(mind["lung"], float(d_lung[Hh].min())); mind["bone"] = min(mind["bone"], float(d_bone[Hh].min()))
        mind["liver"] = min(mind["liver"], float(d_liv[Hh].min())); mind["diaphragm"] = min(mind["diaphragm"], float(d_dia[Hh].min())); mind["skin"] = min(mind["skin"], float(d_air[Hh].min()))
    M["heart_overlap_voxels_per_phase_max"] = int(max(over)); M["ivc_end_inside_heart_voxels_max"] = int(max(ivc_in)); M["min_distance_heart_to_mm"] = mind
    # heart long axis (apex = farthest LV point from the mitral annulus / base) and anterior-wall distance
    lv = np.argwhere(heart[0] == 1); mv = np.array(man["valves"]["mitral"]["interpolated"]["ring"][0]).mean(0)
    o = np.array(g["origin_ras_mm"]); P = o + lv[:, ::-1] * g["spacing_mm"]; apex = P[np.argmax(np.linalg.norm(P - mv, axis=1))]
    ax_ = (apex - mv) / np.linalg.norm(apex - mv); M["lv_long_axis_ras"] = ax_.round(3).tolist(); M["apex_ras"] = apex.round(1).tolist()
    # apex -> skin distance along the outward direction (anterior-left-inferior of the long axis)
    def ray_to_air(p0, d, maxd=250.0):
        for t in np.arange(0, maxd, 1.0):
            q = p0 + d * t; i = np.round((q - to) / r).astype(int)
            if (i < 0).any() or i[0] >= tg["nx"] or i[1] >= tg["ny"] or i[2] >= tg["nz"]: return None
            if outside[i[2], i[1], i[0]]: return float(t)
        return None
    M["apex_to_skin_mm_along_long_axis"] = ray_to_air(apex, ax_)
    # sternum: distance of the anterior-most heart point to sternum; midline offset
    Hu = np.zeros_like(thx, bool)
    for p in range(0, 30, 5): Hu |= heart_on_thorax(heart[p], g, tg) > 0
    M["heart_to_sternum_min_mm"] = float(d_stern[Hu].min())
    # aortic continuity: ascending aorta label 7 top slice vs the thorax aorta tube: distance between top-of-7 centroid and nearest label-30 voxel
    jct = np.array(tm["landmarks"]["aorta_junction_ras"]); idx = np.argwhere(thx == AOR); pa = to + idx[:, ::-1] * r
    M["aorta_junction_gap_mm"] = float(np.linalg.norm(pa - jct, axis=1).min())
    # IVC-RA continuity: min distance between IVC (label 29) voxels and RA voxels over phases
    pi = to + np.argwhere(thx == IVC)[:, ::-1] * r; gaps = []
    for p in range(30):
        pr = o + np.argwhere(heart[p] == 4)[::7, ::-1] * g["spacing_mm"]
        from scipy.spatial import cKDTree
        gaps.append(float(cKDTree(pr).query(pi)[0].min()))
    M["ivc_ra_gap_mm_max_over_phases"] = max(gaps); M["ivc_ra_gap_mm_min_over_phases"] = min(gaps)
    # diaphragm-liver: liver voxels directly under diaphragm shell
    dm = thx == DIA; M["diaphragm_voxels"] = int(dm.sum()); M["liver_touching_diaphragm_frac"] = float((ndi.binary_dilation(dm, iterations=2) & (thx == LIV)).sum() > 0)
    # lung-heart: fraction of heart surface touching pericardial tissue / lung within 10 mm
    Hs0 = Hu & ~ndi.binary_erosion(Hu); M["heart_surface_within_10mm_of_lung_frac"] = float((d_lung[Hs0] < 10).mean())
    M["notes"] = "composite model; heart (Duke pm0008) is not moved or deformed"
    return M

def images(app, th, prefix):
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    man, g, heart, tm, tg, thx = load(app, th); r = tg["spacing_mm"]; to = np.array(tg["origin_ras_mm"])
    PROV = "SYNTHETIC placeholder" if tm.get("provenance") == "synthetic_placeholder" else "real-CT (TotalSegmentator v2 case " + str(tm.get("source", {}).get("case")) + ")"
    comb = thx.copy(); Hh = heart_on_thorax(heart[0], g, tg); comb[Hh > 0] = 34 + Hh[Hh > 0]
    import matplotlib.colors as mc
    cols = {0: "#000000", 20: "#e0b090", 21: "#f5e6a8", 22: "#a05050", 23: "#ffffff", 24: "#c8c8ff", 25: "#ffffff", 26: "#3a6a8a", 27: "#8a5a2a", 28: "#ffd24d", 29: "#3060ff", 30: "#ff3030", 31: "#c0c0c0", 32: "#555555", 33: "#6a4a4a"}
    lut = np.zeros((60, 3)); 
    for k, c in cols.items(): lut[k] = mc.to_rgb(c)
    hc = {1: "#ff5050", 2: "#5090ff", 3: "#ffa0a0", 4: "#80b0ff", 5: "#c03030", 6: "#aa8844", 7: "#ff3030", 8: "#2040ff", 11: "#ffff00"}
    for k, c in hc.items(): lut[34 + k] = mc.to_rgb(c)
    to_ = to; 
    def ext(a0, a1, n0, n1): return [to_[a0] , to_[a0] + r * n0, to_[a1], to_[a1] + r * n1]
    pos = np.array(tm["landmarks"]["aorta_junction_ras"]); hc0 = np.array(g["origin_ras_mm"]) + np.argwhere((heart > 0).any(0))[:, ::-1].mean(0) * g["spacing_mm"]
    fig, ax = plt.subplots(1, 3, figsize=(18, 6))
    k = int(round((hc0[2] - to[2]) / r)); ax[0].imshow(lut[comb[k]], origin="lower", extent=[to[0], to[0] + r * tg["nx"], to[1], to[1] + r * tg["ny"]]); ax[0].set_title(f"axial z={hc0[2]:.0f}  (x: patient Right ->, y: Anterior up)")
    j = int(round((hc0[1] - to[1]) / r)); ax[1].imshow(lut[comb[:, j, :]], origin="lower", extent=[to[0], to[0] + r * tg["nx"], to[2], to[2] + r * tg["nz"]]); ax[1].set_title(f"coronal y={hc0[1]:.0f}")
    i = int(round(((hc0[0] - 30) - to[0]) / r)); ax[2].imshow(lut[comb[:, :, i]], origin="lower", extent=[to[1], to[1] + r * tg["ny"], to[2], to[2] + r * tg["nz"]]); ax[2].set_title(f"sagittal x={hc0[0] - 30:.0f}")
    for a in ax: a.set_aspect("equal")
    fig.suptitle("Composite model: " + PROV + " thorax + Duke pm0008 heart (phase 0)  — NOT a single patient's CT"); fig.tight_layout(); fig.savefig(prefix + "_slices.png", dpi=70); plt.close(fig)

if __name__ == "__main__":
    app, th, outj = sys.argv[1:4]; M = metrics(app, th); json.dump(M, open(outj, "w"), indent=1); print(json.dumps(M, indent=1))
    if len(sys.argv) > 4: images(app, th, sys.argv[4])
