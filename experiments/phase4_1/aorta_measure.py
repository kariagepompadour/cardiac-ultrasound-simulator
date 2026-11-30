#!/usr/bin/env python3
"""4.1-E: where and how thick is the aortic connection in the INTEGRATED model (Duke label 7 per phase + thorax label 30)?
usage: aorta_measure.py <app/data> [out.json]
For every phase: composite lumen on a 1 mm crop; the connecting path = minimum-cost route (cost ~ 1/(distance-to-wall+0.5)) between the Duke aorta voxel nearest to the CT aorta and the CT aorta voxel nearest to the Duke aorta;
cross-section area = lumen component containing the path point in the plane perpendicular to the smoothed path tangent.  Reported: min area on the connecting segment (mm2) and its equivalent diameter,
area at the Duke root (max over the Duke part of the path, 20 mm before the junction) and in the CT ascending aorta (20 mm after), segment length, offset between the Duke aorta top and the CT aorta."""
import sys, json, gzip, numpy as np
from scipy import ndimage as ndi
from skimage.graph import route_through_array
d = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else None
M = json.load(open(f"{d}/manifest.json")); g = M["grid"]; h = g["spacing_mm"]; o = np.array(g["origin_ras_mm"]); nph = M["phases"]["n"] if "phases" in M else 30
H = np.frombuffer(gzip.open(f"{d}/labels4d.u8.gz").read(), np.uint8).reshape(nph, g["nz"], g["ny"], g["nx"])
Tm = json.load(open(f"{d}/thorax_manifest.json")); tg = Tm["grid"]; th = tg["spacing_mm"]; to = np.array(tg["origin_ras_mm"])
T = np.frombuffer(gzip.open(f"{d}/thorax.u8.gz").read(), np.uint8).reshape(tg["nz"], tg["ny"], tg["nx"])
c0 = np.array(Tm["landmarks"]["aorta_junction_ras"]); R = 60
ax = [np.arange(c0[i] - R, c0[i] + R + 1) for i in range(3)]; Z, Y, X = np.meshgrid(ax[2], ax[1], ax[0], indexing="ij")
def look(vol, org, hh, P):
    i = np.rint((P[0] - org[0]) / hh).astype(int); j = np.rint((P[1] - org[1]) / hh).astype(int); k = np.rint((P[2] - org[2]) / hh).astype(int)
    ok = (i >= 0) & (j >= 0) & (k >= 0) & (i < vol.shape[-1]) & (j < vol.shape[-2]) & (k < vol.shape[-3]); r = np.full(i.shape, 255, np.uint8); r[ok] = vol[..., :, :, :][k[ok], j[ok], i[ok]]; return r
Tc = look(T, to, th, (X, Y, Z)); org = np.array([ax[0][0], ax[1][0], ax[2][0]])
def xs_area(lum, p, t):
    t = t / (np.linalg.norm(t) + 1e-9); a = np.cross(t, [1, 0, 0] if abs(t[0]) < .9 else [0, 1, 0]); a /= np.linalg.norm(a); b = np.cross(t, a)
    u = np.arange(-40, 41); UU, VV = np.meshgrid(u, u, indexing="ij"); P = p[:, None, None] + a[:, None, None] * UU + b[:, None, None] * VV   # xyz order, voxel units == mm
    sl = ndi.map_coordinates(lum.astype(np.uint8), [P[2], P[1], P[0]], order=0, mode="constant") > 0
    lb, n = ndi.label(sl); l0 = lb[40, 40]
    if l0 == 0: return 0.0
    return float((lb == l0).sum())
res = []
for ph in range(nph):
    Hc = look(H[ph], o, h, (X, Y, Z)); duke = (Hc == 7); ct = ((Hc == 0) | (Hc == 255)) & (Tc == 30); lum = duke | ct   # Hc==255 = outside the Duke grid: the thorax decides there (Phase 5.1c fix; previously only Hc==0 counted)
    r = dict(phase=ph)
    if not duke.any() or not ct.any(): res.append(r); continue
    dist = ndi.distance_transform_edt(lum)
    # route between the two lumen 'centres' (deepest voxel of each part) so the connection itself lies inside the path
    di = np.argwhere(duke)[np.argmax(dist[duke])]; ci = np.argwhere(ct)[np.argmax(dist[ct])]
    cost = np.where(lum, 1.0 / (dist + 0.5), 1e6)
    try: path, _ = route_through_array(cost, tuple(di), tuple(ci), fully_connected=True, geometric=True)
    except Exception as e: r["error"] = str(e); res.append(r); continue
    P = np.array(path, float)[:, ::-1]                      # x,y,z
    if len(P) < 5: r["error"] = "path too short"; res.append(r); continue
    k = 4; Ps = np.array([P[max(0, i - k):i + k + 1].mean(0) for i in range(len(P))]); tg_ = np.gradient(Ps, axis=0)
    areas = np.array([xs_area(lum, Ps[i], tg_[i]) for i in range(0, len(P))])
    L = float(np.sum(np.linalg.norm(np.diff(P, axis=0), axis=1)))
    inside_duke = np.array([duke[tuple(np.round(p[::-1]).astype(int))] for p in P]); inside_ct = np.array([ct[tuple(np.round(p[::-1]).astype(int))] for p in P])
    seg = np.where(~inside_duke & ~inside_ct)[0]; seg = seg if len(seg) else np.arange(len(P))
    # area on the connecting segment and 20 mm of margin on either side
    s_lo = max(0, seg.min() - 20); s_hi = min(len(P), seg.max() + 21)
    amin = float(areas[seg].min()) if len(seg) else None
    r.update(path_len_mm=round(L, 1), n_connecting_voxels=int(len(seg)), min_area_connecting_mm2=amin, min_equiv_diam_mm=round(2 * np.sqrt(amin / np.pi), 1) if amin else None,
             duke_root_area_mm2=float(areas[s_lo:seg.min() + 1].max()) if seg.min() > 0 else float(areas[:5].max()), ct_aorta_area_mm2=float(areas[seg.max():s_hi].max()),
             min_area_whole_path_mm2=float(areas.min()), offset_duke_top_to_ct_mm=round(float(np.linalg.norm(P[0] - P[-1])), 1))
    res.append(r)
ok = [r for r in res if "min_area_connecting_mm2" in r]
summ = dict(phases=len(res), measured=len(ok), min_area_connecting_over_cycle=min(r["min_area_connecting_mm2"] for r in ok if r["min_area_connecting_mm2"] is not None) if ok else None,
            max_area_connecting_over_cycle=max(r["min_area_connecting_mm2"] for r in ok if r["min_area_connecting_mm2"] is not None) if ok else None,
            median_duke_root_area_mm2=float(np.median([r["duke_root_area_mm2"] for r in ok])) if ok else None, median_ct_aorta_area_mm2=float(np.median([r["ct_aorta_area_mm2"] for r in ok])) if ok else None)
print(json.dumps(summ)); 
if out: json.dump(dict(summary=summ, per_phase=res), open(out, "w"), indent=1)
