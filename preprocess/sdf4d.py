"""Signed-distance-field (SDF) based 4D label interpolation with an identity-checked cache.

Review items 8, 9, 10:
  8. Every cached SDF carries a metadata record (source sha256, label, ROI, sampling, pooling,
     dtype, algorithm version); a cache entry is only reused if the record matches exactly.
  9. The label table is explicit (``LABELS``); labels that are not interpolated are listed with the
     reason (``SDF_EXCLUDED``).
 10. ``periodic_interp`` handles the cycle boundary (phase 90% -> 100% == 0%).

SDF convention: negative inside the label, positive outside, millimetres.
"""
from __future__ import annotations

import hashlib
import json
import os

import numpy as np
import scipy.ndimage as ndi
from scipy.interpolate import CubicSpline

ALGO_VERSION = "sdf4d-1.0"

# Formal label table (source: MONAI Physio simpleware_medical/README.md; verified on pm0008 images).
LABELS = {
    0: dict(name="background", ja="背景（非解剖）", sdf=False),
    1: dict(name="left_ventricle_cavity", ja="左室内腔", sdf=True),
    2: dict(name="right_ventricle_cavity", ja="右室内腔", sdf=True),
    3: dict(name="left_atrium_cavity", ja="左房内腔", sdf=True),
    4: dict(name="right_atrium_cavity", ja="右房内腔（上下大静脈基部を含む）", sdf=True),
    5: dict(name="left_ventricle_myocardium", ja="左室心筋", sdf=True),
    6: dict(name="heart_other_wall", ja="心壁・その他（右室壁・心房壁・心外膜側の薄い殻）", sdf=True),
    7: dict(name="aorta", ja="大動脈（上行大動脈基部）", sdf=True),
    8: dict(name="pulmonary_artery", ja="肺動脈", sdf=True),
    9: dict(name="right_coronary_artery", ja="右冠動脈", sdf=False),
    10: dict(name="left_coronary_artery", ja="左冠動脈", sdf=False),
}
SDF_LABELS = [k for k, v in LABELS.items() if v["sdf"] and k != 0]
SDF_EXCLUDED = {
    9: "約1-3 mLの断片的な細管（径が2 mmスライス厚以下）。SDF線形/スプライン補間で体積・連続性が保てず、"
       "位相ごとに位置が不連続になるため時間補間の対象外（描画ではラベル0扱い）。",
    10: "同上。",
}


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def sdf_of_mask(mask: np.ndarray, sampling) -> np.ndarray:
    """Signed distance in mm (negative inside). Empty mask -> large positive."""
    if not mask.any():
        return np.full(mask.shape, 500.0, np.float32)
    out = ndi.distance_transform_edt(~mask, sampling=sampling)
    inn = ndi.distance_transform_edt(mask, sampling=sampling)
    d = np.where(mask, inn, out).astype(np.float32)
    # Zero level lies half-way between an inside and an outside voxel centre. The centre spacing
    # along the local normal n is s_n = 1/sqrt(sum((n_i/s_i)^2)) (anisotropic voxels!), so the
    # distance of a boundary-adjacent centre to the surface is 0.5*s_n.
    g = np.stack(np.gradient(d, *sampling), 0)
    nrm = np.sqrt((g ** 2).sum(0)) + 1e-6
    inv_s = 1.0 / np.asarray(sampling, np.float32)
    s_n = 1.0 / np.sqrt(np.maximum((((g / nrm) * inv_s.reshape((3,) + (1,) * mask.ndim)) ** 2).sum(0), 1e-6))
    sdf = np.where(mask, -(d - 0.5 * s_n), d - 0.5 * s_n)
    return sdf.astype(np.float32)


def pool_xy(a: np.ndarray, k: int = 2) -> np.ndarray:
    """Average-pool the first two axes by k (SDF is smooth, pooling is safe)."""
    nx = (a.shape[0] // k) * k; ny = (a.shape[1] // k) * k
    a = a[:nx, :ny]
    return a.reshape(nx // k, k, ny // k, k, *a.shape[2:]).mean(axis=(1, 3))


def cache_meta(src_sha: str, label: int, roi, sampling, pool: int) -> dict:
    return dict(algo=ALGO_VERSION, src_sha256=src_sha, label=int(label),
                roi=[[int(v) for v in r] for r in roi], sampling=[round(float(s), 6) for s in sampling],
                pool=int(pool), dtype="float16", sdf_convention="neg_inside_mm")


def meta_key(meta: dict) -> str:
    return hashlib.sha1(json.dumps(meta, sort_keys=True).encode()).hexdigest()[:20]


def cached_sdf(cache_dir: str, src_path: str, src_sha: str, mask_fn, label: int, roi, sampling, pool=2):
    """Return pooled float16 SDF for (file,label,roi,...) using an identity-checked cache."""
    os.makedirs(cache_dir, exist_ok=True)
    meta = cache_meta(src_sha, label, roi, sampling, pool)
    key = meta_key(meta)
    f_npy = os.path.join(cache_dir, key + ".npy")
    f_json = os.path.join(cache_dir, key + ".json")
    if os.path.exists(f_npy) and os.path.exists(f_json):
        try:
            if json.load(open(f_json)) == meta:
                return np.load(f_npy), True
        except Exception:
            pass
    m = mask_fn()
    s = sdf_of_mask(m, sampling)
    s = pool_xy(s, pool).astype(np.float16)
    np.save(f_npy, s)
    json.dump(meta, open(f_json, "w"))
    return s, False


# ---------------------------------------------------------------- temporal interpolation
def periodic_interp(stack: np.ndarray, phases_pct, t_pct: np.ndarray, kind="cubic") -> np.ndarray:
    """Interpolate stack[T,...] defined at ``phases_pct`` (period 100) to times ``t_pct``.

    kind='linear' or 'cubic' (periodic cubic spline). Returns [len(t_pct), ...].
    """
    ph = np.asarray(phases_pct, float)
    t = np.mod(np.asarray(t_pct, float), 100.0)
    T = len(ph)
    flat = stack.reshape(T, -1).astype(np.float32)
    if kind == "cubic":
        x = np.r_[ph, ph[0] + 100.0]
        y = np.vstack([flat, flat[:1]])
        cs = CubicSpline(x, y, bc_type="periodic", axis=0)
        t2 = np.where(t < ph[0], t + 100.0, t)
        return cs(t2).reshape((len(t),) + stack.shape[1:]).astype(np.float32)
    # periodic linear
    x = np.r_[ph[-1] - 100.0, ph, ph[0] + 100.0]
    y = np.vstack([flat[-1:], flat, flat[:1]])
    out = np.empty((len(t), flat.shape[1]), np.float32)
    for i, ti in enumerate(t):
        j = np.searchsorted(x, ti, side="right") - 1
        j = min(max(j, 0), len(x) - 2)
        w = (ti - x[j]) / (x[j + 1] - x[j])
        out[i] = (1 - w) * y[j] + w * y[j + 1]
    return out.reshape((len(t),) + stack.shape[1:])


def labels_from_sdf(sdf: np.ndarray, label_ids) -> np.ndarray:
    """sdf[L,...] -> label volume (argmin; positive everywhere -> 0)."""
    mn = sdf.min(0)
    am = sdf.argmin(0)
    lab = np.asarray(label_ids, np.uint8)[am]
    lab[mn > 0] = 0
    return lab
