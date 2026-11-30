#!/usr/bin/env python3
"""TEST FIXTURE (not real data): synthesises a TotalSegmentator-v2-style case (ct.nii.gz + segmentations/<class>.nii.gz, 1.5 mm, own scanner frame) from the synthetic thorax +
Duke heart, rotated / shifted / scaled, so that the ingest + registration pipeline can be tested end-to-end without the Zenodo download.
usage: python3 tests/tools/make_fake_ts_case.py <app_data_dir> <thorax_dir> <out_case_dir>"""
import os, sys, json, gzip
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../preprocess/thorax"))
import nifti_min
from verify_registration import load, heart_on_thorax

app, th, out = sys.argv[1:4]; os.makedirs(out + "/segmentations", exist_ok=True)
man, g, heart, tm, tg, thx = load(app, th); r = tg["spacing_mm"]; to = np.array(tg["origin_ras_mm"])
S0, ANG = 1.05, np.deg2rad(12.0); c = np.array([-15.0, 5.0, 1780.0]); Rz = np.array([[np.cos(ANG), -np.sin(ANG), 0], [np.sin(ANG), np.cos(ANG), 0], [0, 0, 1]]); off = np.array([210.0, -140.0, -1480.0])
vox = 1.5; ext_min = np.array([-262.0, -214.0, 1555.0]); ext_max = np.array([244.0, 140.0, 1965.0])
corn = np.array([[x, y, z] for x in (ext_min[0], ext_max[0]) for y in (ext_min[1], ext_max[1]) for z in (ext_min[2], ext_max[2])]); cc = (S0 * (Rz @ (corn - c).T)).T + c + off - (c - c)
lo, hi = cc.min(0) - 10, cc.max(0) + 10; shape = np.ceil((hi - lo) / vox).astype(int); A = np.eye(4); A[:3, :3] = np.eye(3) * vox; A[:3, 3] = lo; print("CT shape", shape)
Hh = heart_on_thorax(heart[0], g, tg)
lab = np.zeros(shape, np.uint8); hl = np.zeros(shape, np.uint8)
for k in range(shape[2]):
    xs = lo[0] + vox * np.arange(shape[0]); ys = lo[1] + vox * np.arange(shape[1]); Yg, Xg = np.meshgrid(ys, xs, indexing="ij"); P = np.stack([Xg.ravel(), Yg.ravel(), np.full(Xg.size, lo[2] + vox * k)], 1)
    D = (((P - c - off) @ Rz) / S0) + c; idx = np.rint((D - to) / r).astype(int); ok = (idx >= 0).all(1) & (idx < np.array([tg["nx"], tg["ny"], tg["nz"]])).all(1)
    v = np.zeros(len(P), np.uint8); h_ = np.zeros(len(P), np.uint8); v[ok] = thx[idx[ok, 2], idx[ok, 1], idx[ok, 0]]; h_[ok] = Hh[idx[ok, 2], idx[ok, 1], idx[ok, 0]]
    lab[:, :, k] = v.reshape(Yg.shape).T; hl[:, :, k] = h_.reshape(Yg.shape).T
lab[hl > 0] = 32
hu = np.full(shape, -1000, np.int16); table = {20: 30, 21: -100, 22: 50, 23: 600, 24: 150, 25: 500, 26: -800, 27: 60, 28: 40, 29: 40, 30: 40, 31: 450, 32: 40, 33: 30}
for l, v in table.items(): hu[lab == l] = v
hu[hl > 0] = 40; nifti_min.write(out + "/ct.nii.gz", hu, A)
def w(name, m): nifti_min.write(f"{out}/segmentations/{name}.nii.gz", m.astype(np.uint8), A)
chn = {"heart_ventricle_left": 1, "heart_ventricle_right": 2, "heart_atrium_left": 3, "heart_atrium_right": 4, "heart_myocardium": 5}
w("heart", (hl >= 1) & (hl <= 5))   # the real TotalSegmentator v2 dataset has a single heart class (no chambers)
lung = lab == 26; xi = np.arange(shape[0])[:, None, None]; zi = np.arange(shape[2])[None, None, :]
mid = (tm["landmarks"]["sternal_midline_x"] - c[0]) * S0 + c[0] + off[0]; xl = (mid - lo[0]) / vox                         # CT x index of the midline (rotation is small: use x only)
w("lung_upper_lobe_left", lung & (xi < xl) & (zi > shape[2] * 0.5)); w("lung_lower_lobe_left", lung & (xi < xl) & (zi <= shape[2] * 0.5))
w("lung_upper_lobe_right", lung & (xi >= xl) & (zi > shape[2] * 0.55)); w("lung_middle_lobe_right", lung & (xi >= xl) & (zi <= shape[2] * 0.55) & (zi > shape[2] * 0.4)); w("lung_lower_lobe_right", lung & (xi >= xl) & (zi <= shape[2] * 0.4))
rib = lab == 23; w("rib_left_5", rib & (xi < xl)); w("rib_right_5", rib & (xi >= xl)); w("costal_cartilages", lab == 24); w("sternum", lab == 25); w("liver", lab == 27); w("vertebrae_T9", lab == 31); w("aorta", lab == 30); w("inferior_vena_cava", lab == 29)
json.dump(dict(scale=S0, angle_deg=12.0, centre=c.tolist(), offset=off.tolist(), note="TEST FIXTURE, not real CT"), open(out + "/fixture.json", "w")); print("wrote", out)
