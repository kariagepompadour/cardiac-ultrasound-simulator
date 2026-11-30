#!/usr/bin/env python3
"""3.3-D: lumen continuity of the aorta in the INTEGRATED model (Duke heart label 7 per phase + thorax label 30), not only the thorax label volume.
usage: aorta_continuity.py <app_data_dir_with_heart> <thorax_dir> [out.json]
For every phase: composite lumen = (heart==7) | (heart empty & thorax==30) on a 1 mm crop around the Duke aortic root top; 6-connected components;
'neck radius' = largest erosion radius (mm, 1 mm steps) at which the Duke root and the CT aorta (>= MIN_CT voxels) are still one component."""
import sys, json, gzip, numpy as np
from scipy import ndimage as ndi
heart_dir, th_dir = sys.argv[1], sys.argv[2]; out = sys.argv[3] if len(sys.argv) > 3 else None
M = json.load(open(f"{heart_dir}/manifest.json")); g = M["grid"]; h = g["spacing_mm"]; o = np.array(g["origin_ras_mm"])
H = np.frombuffer(gzip.open(f"{heart_dir}/labels4d.u8.gz").read(), np.uint8).reshape(M["phases"]["n"] if "phases" in M else 30, g["nz"], g["ny"], g["nx"])
T_m = json.load(open(f"{th_dir}/thorax_manifest.json")); tg = T_m["grid"]; T = np.frombuffer(gzip.open(f"{th_dir}/thorax.u8.gz").read(), np.uint8).reshape(tg["nz"], tg["ny"], tg["nx"]); to = np.array(tg["origin_ras_mm"]); th = tg["spacing_mm"]
ctop = np.array(T_m["landmarks"]["aorta_junction_ras"]); R = 55
xs = np.arange(ctop[0] - R, ctop[0] + R + 1); ys = np.arange(ctop[1] - R, ctop[1] + R + 1); zs = np.arange(ctop[2] - R, ctop[2] + R + 1)
Z, Y, X = np.meshgrid(zs, ys, xs, indexing="ij")
def look(vol, org, hh, P):
    i = np.rint((P[0] - org[0]) / hh).astype(int); j = np.rint((P[1] - org[1]) / hh).astype(int); k = np.rint((P[2] - org[2]) / hh).astype(int)
    ok = (i >= 0) & (j >= 0) & (k >= 0) & (i < vol.shape[-1]) & (j < vol.shape[-2]) & (k < vol.shape[-3]); r = np.full(i.shape, 255, np.uint8); r[ok] = vol[..., :, :, :][k[ok], j[ok], i[ok]] if vol.ndim == 3 else 0; return r
Tc = look(T, to, th, (X, Y, Z)); res = []
MIN_CT = 400
for ph in range(H.shape[0]):
    Hc = look(H[ph], o, h, (X, Y, Z)); duke = (Hc == 7); ct = ((Hc == 0) | (Hc == 255)) & (Tc == 30); lum = duke | ct   # Hc==255 = outside the Duke grid: the thorax decides there (Phase 5.1c fix; previously only Hc==0 counted)
    top = np.where(duke.any((1, 2)))[0].max() if duke.any() else None; neck = -1; direct = False
    lab, n = ndi.label(lum); dl = set(np.unique(lab[duke])) - {0}; cl = [l for l in np.unique(lab[ct]) if l and (lab == l).sum() >= MIN_CT]
    connected = any(l in dl for l in cl)
    if connected:
        for r in range(0, 12):
            er = ndi.binary_erosion(lum, iterations=r) if r else lum; lb, _ = ndi.label(er); a = set(np.unique(lb[duke & er])) - {0}; b = set(np.unique(lb[ct & er])) - {0}
            if a & b: neck = r
            else: break
    gap = None
    if duke.any() and ct.any(): dd = ndi.distance_transform_edt(~duke); gap = float(dd[ct].min())
    res.append(dict(phase=ph, duke_root_vox=int(duke.sum()), ct_aorta_vox=int(ct.sum()), connected=bool(connected), neck_radius_mm=neck, min_gap_duke_to_ct_mm=gap))
conn = sum(r["connected"] for r in res); print(f"connected in {conn}/{len(res)} phases; neck radius mm (min/median over connected): ", min([r['neck_radius_mm'] for r in res if r['connected']] or [None]), np.median([r['neck_radius_mm'] for r in res if r['connected']] or [0]))
print("gap duke->CT (mm) min/max:", min(r["min_gap_duke_to_ct_mm"] for r in res if r["min_gap_duke_to_ct_mm"] is not None), max(r["min_gap_duke_to_ct_mm"] for r in res if r["min_gap_duke_to_ct_mm"] is not None))
if out: json.dump(dict(connected_phases=conn, per_phase=res), open(out, "w"), indent=1)
