"""Procedural composite thorax around the Duke 4D heart (PLACEHOLDER, NOT CT-derived).

Lets every Phase-3 function (body-surface probe, rib/lung shadowing, subcostal / IVC views, 3-D layers, registration checks) be built and tested without the
TotalSegmentator download.  ingest_totalseg.py writes the SAME file format from a real CT case and replaces this output.
The thorax is built AROUND the heart: the heart (all 30 phases) is never deformed or moved; chest dimensions are grown until it fits with margin.
The lung-free 'windows' (pericardium touching the chest wall, cardiac notch) are swept out of the heart silhouette so that the standard windows exist.

usage: python3 preprocess/thorax/synthetic_thorax.py <app_data_dir> <out_dir>
"""
import gzip, hashlib, json, sys, os
import numpy as np
import scipy.ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from labels import THORAX_LABELS

RES = 2.0
BOX = dict(x=(-262.0, 244.0), y=(-214.0, 140.0), z=(1555.0, 1965.0))
XM = 18.0                      # sternal midline (x). Heart spans x -91..61 => ~43 mm right and ~109 mm left of midline (typical)


def load_heart(app_dir):
    man = json.load(open(f"{app_dir}/manifest.json")); g = man["grid"]
    raw = np.frombuffer(gzip.open(f"{app_dir}/labels4d.u8.gz").read(), np.uint8).reshape(30, g["nz"], g["ny"], g["nx"])
    return man, g, raw


def sweep(M, vec_mm, step_mm=4.0, length_mm=90.0):
    """union of M translated along vec (mm) -> boolean, voxel shifts"""
    out = M.copy(); v = np.array(vec_mm, float); v /= np.linalg.norm(v)
    for t in np.arange(step_mm, length_mm + 1e-6, step_mm):
        s = np.round(v * t / RES).astype(int)                      # (x,y,z)
        a = np.roll(M, shift=(s[2], s[1], s[0]), axis=(0, 1, 2)); out |= a
    return out


def tube(xs, ys, zs, pts, r):
    out = np.zeros((len(zs), len(ys), len(xs)), bool); pts = np.array(pts, float); R = int(np.ceil(r / RES)) + 2
    for a, b in zip(pts[:-1], pts[1:]):
        n = max(2, int(np.linalg.norm(b - a) / 1.5))
        for t in np.linspace(0, 1, n):
            c = a + (b - a) * t
            i0 = int(round((c[0] - xs[0]) / RES)); j0 = int(round((c[1] - ys[0]) / RES)); k0 = int(round((c[2] - zs[0]) / RES))
            sl = (slice(max(0, k0 - R), k0 + R + 1), slice(max(0, j0 - R), j0 + R + 1), slice(max(0, i0 - R), i0 + R + 1))
            Zs, Ys, Xs = np.meshgrid(zs[sl[0]], ys[sl[1]], xs[sl[2]], indexing="ij")
            out[sl] |= ((Xs - c[0]) ** 2 + (Ys - c[1]) ** 2 + (Zs - c[2]) ** 2) <= r * r
    return out


def build(app_dir):
    man, g, raw = load_heart(app_dir); o = np.array(g["origin_ras_mm"]); h = g["spacing_mm"]
    nx, ny, nz = [int(round((BOX[a][1] - BOX[a][0]) / RES)) + 1 for a in "xyz"]
    xs = BOX["x"][0] + RES * np.arange(nx); ys = BOX["y"][0] + RES * np.arange(ny); zs = BOX["z"][0] + RES * np.arange(nz)
    X = xs[None, None, :]; Y = ys[None, :, None]; Z = zs[:, None, None]
    union = (raw > 0).any(0)
    ii = np.round((xs - o[0]) / h).astype(int); jj = np.round((ys - o[1]) / h).astype(int); kk = np.round((zs - o[2]) / h).astype(int)
    H = np.zeros((nz, ny, nx), bool)
    kv = (kk >= 0) & (kk < g["nz"]); jv = (jj >= 0) & (jj < g["ny"]); iv = (ii >= 0) & (ii < g["nx"])
    H[np.ix_(kv, jv, iv)] = union[np.ix_(kk[kv], jj[jv], ii[iv])]
    H = ndi.binary_closing(H, iterations=1)
    idx = np.argwhere(H); hmin = [float(xs[idx[:, 2].min()]), float(ys[idx[:, 1].min()]), float(zs[idx[:, 0].min()])]; hmax = [float(xs[idx[:, 2].max()]), float(ys[idx[:, 1].max()]), float(zs[idx[:, 0].max()])]
    Hd = ndi.binary_dilation(H, iterations=3)                                               # heart + 6 mm
    # ---- chest envelope (superellipse), grown until the heart fits in the pleural cavity
    yc, ax, ay = -25.0, 160.0, 130.0
    def cav_xy(ax, ay): return (np.abs((X - XM) / (ax - 30)) ** 2.4 + np.abs((Y - yc) / (ay - 30)) ** 2.4) <= 1.0
    for _ in range(40):
        if (Hd & ~cav_xy(ax, ay)).sum() == 0: break
        ax += 4; ay += 4
    body = (np.abs((X - XM) / ax) ** 2.4 + np.abs((Y - yc) / ay) ** 2.4) <= 1.0
    body = np.broadcast_to(body, (nz, ny, nx)) & (Z < 1950.0)
    cxy = np.broadcast_to(cav_xy(ax, ay), (nz, ny, nx))
    # ---- diaphragm dome (heart sits on the central tendon; lateral/posterior drop-off)
    zd = 1722.0 - 0.0036 * (xs[None, :] - 0.0) ** 2 - 0.0030 * np.minimum(ys[:, None] - 10.0, 0.0) ** 2 + 0.0 * xs[None, :]      # anterior part flat: the liver lies directly under the epigastric wall
    zd = zd + 8.0 * (xs[None, :] > XM)                                                       # right dome slightly higher
    colH = H.any(0); lowz = np.where(colH, zs[np.argmax(H, axis=0)], 1e9)
    zd = np.minimum(zd, ndi.minimum_filter(lowz, size=7) - 3.0); zd = ndi.gaussian_filter(zd, 2.0)
    zd = np.minimum(zd, ndi.minimum_filter(lowz, size=5) - 3.0)
    ZD = zd[None, :, :]
    cav = cxy & (Z > ZD) & (Z < 1925.0)
    dist = ndi.distance_transform_edt(body, sampling=RES)
    lab = np.zeros((nz, ny, nx), np.uint8)
    lab[body] = 33
    lab[body & (dist < 2.6)] = 20; lab[body & (dist >= 2.6) & (dist < 14)] = 21; lab[body & (dist >= 14) & (dist < 30)] = 22
    # ---- spine / posterior mediastinum
    ysp = yc - (ay - 30) + 46
    spine = ((X - (XM + 4)) ** 2 / 22.0 ** 2 + (Y - ysp) ** 2 / 20.0 ** 2 <= 1.0) & (Z > 1560)
    spine |= ((X - (XM + 4)) ** 2 / 12.0 ** 2 + (Y - (ysp - 30)) ** 2 / 18.0 ** 2 <= 1.0)
    spine = np.broadcast_to(spine, (nz, ny, nx))
    med = np.broadcast_to((np.abs(X - (XM - 6)) < 46) & (Y < ysp + 30), (nz, ny, nx))     # posterior mediastinum (aorta/oesophagus)
    # ---- ribs (obliquely tilted bands in the chest wall), costal cartilage anteriorly, sternum
    wallring = (np.abs((X - XM) / (ax - 30 + 14)) ** 2.4 + np.abs((Y - yc) / (ay - 30 + 14)) ** 2.4) <= 1.0
    wallring = np.broadcast_to(wallring, (nz, ny, nx)) & ~cxy & body
    zr = 1846.0 - 0.30 * (Y - yc) - 0.0 * X
    band = np.broadcast_to(((zr - Z) % 28.0) < 10.0, (nz, ny, nx)) & wallring & (Z < 1905) & (Z > 1600)
    antmask = np.broadcast_to((Y > yc + 0.30 * (ay - 30)) & (np.abs(X - XM) < 64) & (np.abs(X - XM) > 14), (nz, ny, nx))
    lab[band & antmask] = 24; lab[band & ~antmask] = 23
    epig = np.broadcast_to((Y > yc + 0.2 * (ay - 30)) & (np.abs(X - XM) < 14.0 + 0.9 * np.maximum(0.0, 1735.0 - Z)) & (Z < 1735.0), (nz, ny, nx))     # subcostal angle / epigastric gap: no costal cartilage below the xiphoid
    lab[band & epig & wallring] = 22
    ster = np.broadcast_to((np.abs(X - XM) < 14) & (Y > yc + 0.45 * (ay - 30)), (nz, ny, nx)) & wallring & (Z > 1705) & (Z < 1905)
    lab[ster] = 25
    # ---- lungs: pleural cavity minus heart(+pericardial fat), minus lung-free windows swept out of the heart silhouette
    Hs = ndi.binary_dilation(H, iterations=4)                                               # pericardium + fat (8 mm)
    win = np.zeros_like(H)
    for v in [(0, 1, 0), (-0.4, 0.8, -0.45), (-0.55, 0.7, 0.0), (0.3, 0.9, 0.2), (-0.25, 0.85, -0.2)]:
        win |= sweep(Hs, v, 4.0, 110.0)
    win = ndi.binary_dilation(win, iterations=5) & (Y > yc - 30) & (X < XM + 8)                              # anterior half only; cardiac notch + contact area
    lungs = cav & ~Hs & ~win & ~spine & ~med
    lab[cav] = 32
    lab[lungs] = 26
    lab[spine] = 31
    # ---- diaphragm shell + liver under it
    diaph = (Z <= ZD) & (Z > ZD - 4.0) & cxy
    liver = (((X - 62) / 112.0) ** 2 + ((Y + 18) / 88.0) ** 2 <= 1.0) | (((X - (-18)) / 66.0) ** 2 + ((Y - 52) / 50.0) ** 2 <= 1.0)
    liver = np.broadcast_to(liver, (nz, ny, nx)) & (Z < ZD - 4.0) & (Z > ZD - 90.0) & (dist > 24) & ~spine
    lab[liver] = 27
    lab[diaph & ~spine] = 28
    # ---- aorta: ascending aorta leaves the heart crop at its top; arch then descending left of the spine
    a7 = (raw == 7).any(0); kz = np.argwhere(a7)[:, 0].max(); cen = np.argwhere(a7[kz]).mean(0)
    ctop = np.array([o[0] + cen[1] * h, o[1] + cen[0] * h, o[2] + kz * h])
    path = [ctop, ctop + [0, -4, 14], [XM - 5, ctop[1] - 20, 1905], [XM - 22, ysp + 26, 1890], [XM - 24, ysp + 22, 1840], [XM - 24, ysp + 20, 1560]]
    aor = tube(xs, ys, zs, path, 12.5)
    lab[aor & ~spine & (lab != 27)] = 30
    # ---- IVC: from the RA floor down through the diaphragm into the liver
    ost = np.array(man["landmarks_ras_mm_by_source_phase"][0]["Inferior Vena Cava Ostium Centroid"])
    ra = (raw == 4); lowra = o[2] + min(np.argwhere(ra[p])[:, 0].min() for p in range(30)) * h
    ivc_top = np.array([ost[0], ost[1], ost[2] + 9.0])
    ivc = tube(xs, ys, zs, [ivc_top, [ost[0] + 3, ost[1] - 4, ost[2] - 22], [ost[0] + 8, ost[1] - 8, 1712], [ost[0] + 12, ost[1] - 12, 1640], [ost[0] + 14, ost[1] - 14, 1570]], 10.0)
    # heart region: thorax tissue near the heart is pericardial/mediastinal tissue; inside the heart voxel union nothing (heart 4D volume has priority)
    lab[Hs & (lab == 26)] = 32
    lab[Hs & (lab == 27)] = 32
    lab[H] = 32                                                    # under the heart's own labels: soft tissue (never visible; heart has priority)
    lab[ivc & ~spine] = 29                                         # IVC written last: its top end lies inside the RA voxels (heart label has priority) -> continuous IVC-RA junction
    meta = dict(grid=dict(nx=nx, ny=ny, nz=nz, spacing_mm=RES, origin_ras_mm=[BOX["x"][0], BOX["y"][0], BOX["z"][0]], layout="uint8[k][j][i] (i fastest)"),
                landmarks=dict(sternal_midline_x=XM, ivc_top_ras=ivc_top.tolist(), aorta_junction_ras=ctop.tolist(), diaphragm_dome_z_under_heart=float(ZD[0][np.ix_(range(ny), range(nx))][H.any(0)].max())),
                fit=dict(body_axes_mm=[ax, ay], heart_bbox_min=hmin, heart_bbox_max=hmax))
    return lab, meta


def write(lab, meta, out_dir, provenance="synthetic_placeholder"):
    raw = lab.tobytes(); gz = gzip.compress(raw, 9)
    os.makedirs(out_dir, exist_ok=True); open(f"{out_dir}/thorax.u8.gz", "wb").write(gz)
    meta = dict(format="cardiac-sim-thorax", version=1, provenance=provenance, **meta, data_sha256=hashlib.sha256(raw).hexdigest(),
                labels={str(k): v for k, v in THORAX_LABELS.items()},
                notice_ja="CT由来ではない手続き的な暫定の胸郭です。複数の別個体を合成した解剖モデルであり、1人の実CTではありません。実CT症例からの胸郭は ingest_totalseg.py で置換します。",
                notice_en="Procedurally generated placeholder thorax, NOT derived from a CT scan. A composite anatomical model (never a single patient's real CT). Real-CT thorax from ingest_totalseg.py replaces it.")
    json.dump(meta, open(f"{out_dir}/thorax_manifest.json", "w"), ensure_ascii=False, indent=1)
    return len(gz)


if __name__ == "__main__":
    app, out = sys.argv[1:3]
    lab, meta = build(app); n = write(lab, meta, out)
    u, c = np.unique(lab, return_counts=True); print("labels:", dict(zip(u.tolist(), c.tolist())), "gz bytes", n); print(meta["fit"], meta["landmarks"])
