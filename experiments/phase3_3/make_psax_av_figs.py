#!/usr/bin/env python3
"""4-C verification images: 3-D anatomy (axial / coronal / sagittal through the aortic valve), scan plane trace, sector wedge and body-surface probe position together,
and the scan-plane cut (composite labels).  usage: make_psax_av_figs.py <before_manifest.json> <after_manifest.json> <out.png> [view]"""
import sys, json, gzip, numpy as np, matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
ROOT = "app/data"; bm, am, out = sys.argv[1:4]; view = sys.argv[4] if len(sys.argv) > 4 else "PSAX_AV"
HM = json.load(open(f"{ROOT}/manifest.json")); hg = HM["grid"]; H = np.frombuffer(gzip.open(f"{ROOT}/labels4d.u8.gz").read(), np.uint8).reshape(30, hg["nz"], hg["ny"], hg["nx"])[0]; ho = np.array(hg["origin_ras_mm"])
TM = json.load(open(f"{ROOT}/thorax_manifest.json")); tg = TM["grid"]; T = np.frombuffer(gzip.open(f"{ROOT}/thorax.u8.gz").read(), np.uint8).reshape(tg["nz"], tg["ny"], tg["nx"]); to = np.array(tg["origin_ras_mm"]); th = tg["spacing_mm"]
AV = np.array(HM["valves"]["aortic"]["interpolated"]["centroid"][0])
COL = {0: "#ffffff", 20: "#e8b89a", 21: "#f5e3a0", 22: "#c46a5a", 23: "#d9d9d9", 24: "#9ad0c8", 25: "#ffffff", 26: "#b9d8f2", 27: "#8b5a2b", 28: "#ffd24d", 29: "#3060ff", 30: "#ff3030", 31: "#c0c0c0", 32: "#bdbdbd", 33: "#c8a8a8", 34: "#3a0050", 1: "#ff9aa0", 2: "#7fa0ff", 3: "#ffb36b", 4: "#69c9d0", 5: "#d94b4b", 6: "#a05050", 7: "#ff3030", 8: "#5a5aff", 11: "#f08080"}
lut = np.zeros((256, 3)); lut[:] = 1.0
for k, c in COL.items(): lut[k] = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
def comp(P):
    """composite label at RAS points P (n,3): heart label (phase 0) where non-zero else thorax"""
    i = np.rint((P[:, 0] - ho[0])).astype(int); j = np.rint((P[:, 1] - ho[1])).astype(int); k = np.rint((P[:, 2] - ho[2])).astype(int)
    ok = (i >= 0) & (j >= 0) & (k >= 0) & (i < hg["nx"]) & (j < hg["ny"]) & (k < hg["nz"]); L = np.zeros(len(P), np.uint8); L[ok] = H[k[ok], j[ok], i[ok]]
    a = np.rint((P[:, 0] - to[0]) / th).astype(int); b = np.rint((P[:, 1] - to[1]) / th).astype(int); c = np.rint((P[:, 2] - to[2]) / th).astype(int)
    ok2 = (a >= 0) & (b >= 0) & (c >= 0) & (a < tg["nx"]) & (b < tg["ny"]) & (c < tg["nz"]); Tl = np.full(len(P), 34, np.uint8); Tl[ok2] = T[c[ok2], b[ok2], a[ok2]]
    heart = (L > 0) & (L != 9) & (L != 10); return np.where(heart, L, Tl)
def slice_img(axis, val, R=170):
    u = np.arange(-R, R + 1, 1.0); a, b = np.meshgrid(u, u, indexing="ij"); P = np.zeros((a.size, 3)); ax = [i for i in range(3) if i != axis]
    P[:, axis] = val; P[:, ax[0]] = AV[ax[0]] + a.ravel(); P[:, ax[1]] = AV[ax[1]] + b.ravel(); return lut[comp(P).reshape(a.shape)].transpose(1, 0, 2), ax, u
def wedge(v, depth, half, n=40):
    th_ = np.radians(np.linspace(-half, half, n)); d = np.array(v["d"]); e = np.array(v["e1"]); p = np.array(v["p"]); arc = [p + depth * (np.cos(t) * d + np.sin(t) * e) for t in th_]; return np.array([p] + arc + [p])
fig, axs = plt.subplots(2, 4, figsize=(22, 11)); names = ["axial (z = AV)", "coronal (y = AV)", "sagittal (x = AV)"]
for row, (mf, tag) in enumerate(((bm, "BEFORE"), (am, "AFTER"))):
    V = json.load(open(mf))["views"][view]; W = wedge(V, V["depth_mm"], V["half_deg"])
    for col, axis in enumerate((2, 1, 0)):
        img, ax, u = slice_img(axis, AV[axis]); A = axs[row, col]; A.imshow(img, origin="lower", extent=[AV[ax[0]] - 170, AV[ax[0]] + 170, AV[ax[1]] - 170, AV[ax[1]] + 170])
        A.plot(W[:, ax[0]], W[:, ax[1]], "-", color="#0a0", lw=1.0); A.plot(V["p"][ax[0]], V["p"][ax[1]], "o", color="k", ms=8); A.plot(AV[ax[0]], AV[ax[1]], "x", color="m", ms=9, mew=2)
        e = np.array(V["e1"]); d = np.array(V["d"]); A.plot([V["p"][ax[0]] - e[ax[0]] * 80, V["p"][ax[0]] + e[ax[0]] * 80], [V["p"][ax[1]] - e[ax[1]] * 80, V["p"][ax[1]] + e[ax[1]] * 80], "--", color="#0a0", lw=0.8)
        A.set_title(f"{tag} {view}: {names[col]}\nprobe ● / sector (green) / AV centroid ×", fontsize=9); A.set_xlabel("RAS " + "xyz"[ax[0]]); A.set_ylabel("RAS " + "xyz"[ax[1]])
    # scan-plane cut
    p = np.array(V["p"]); d = np.array(V["d"]); e = np.array(V["e1"]); r = np.arange(1, V["depth_mm"], 1.0); a = np.radians(np.linspace(-V["half_deg"], V["half_deg"], 241)); R_, A_ = np.meshgrid(r, a, indexing="ij")
    P = p + (R_[..., None] * (np.cos(A_)[..., None] * d + np.sin(A_)[..., None] * e)); L = comp(P.reshape(-1, 3)).reshape(R_.shape); X = R_ * np.sin(A_); Y = R_ * np.cos(A_)
    B = axs[row, 3]; B.scatter(X.ravel(), -Y.ravel(), c=lut[L.ravel()], s=1.2, marker="s"); B.set_aspect("equal"); B.set_title(f"{tag}: scan plane (composite labels)\nliver (brown) = {100 * np.mean(L == 27):.1f}% of the sector", fontsize=9)
plt.tight_layout(); plt.savefig(out, dpi=80); print("wrote", out)
