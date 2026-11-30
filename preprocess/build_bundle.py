#!/usr/bin/env python3
"""Offline pipeline: Duke 4D labelmaps -> browser 4D label bundle.

    python3 preprocess/build_bundle.py --case-dir data_src/duke/pm0008 --out app/data \
        --h 1.0 --nphase 30 --cache build/sdfcache

Output (all derived from CC BY Duke 4D Heart data, see docs/DATA_SOURCES.md):
  <out>/manifest.json       grid, phases, label table, provenance, landmarks, valve rings, views
  <out>/labels4d.u8.gz      uint8 [phase][z][y][x]  (RAS axis-aligned grid, x increases to patient Right)
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import sys
import time

import numpy as np
from scipy.ndimage import map_coordinates

sys.path.insert(0, os.path.dirname(__file__))
import dukeio as D  # noqa: E402
import sdf4d as S  # noqa: E402

POOL = 2


def roi_voxels(labels: np.ndarray, margin_vox, label_ids=(1, 2, 3, 4, 5, 6, 7, 8)):
    """Union bounding box (all phases) of the given labels, expanded by margin (voxels per axis)."""
    m = np.isin(labels, label_ids).any(0)
    idx = np.argwhere(m)
    lo = np.maximum(idx.min(0) - margin_vox, 0)
    hi = np.minimum(idx.max(0) + 1 + margin_vox, m.shape)
    # make xy extents a multiple of POOL
    for ax in (0, 1):
        n = hi[ax] - lo[ax]
        hi[ax] -= n % POOL
    return [(int(l), int(h)) for l, h in zip(lo, hi)]


def build(case_dir: str, out_dir: str, h: float = 1.0, nphase: int = 30, cache_dir: str = "build/sdfcache",
          margin_mm: float = 14.0, spacing_tag: str | None = None, kind: str = "cubic", verbose=True):
    t0 = time.time()
    frames = D.scan_case(case_dir, with_hash=True)
    tl_info = D.select_timeline(frames, spacing_tag)
    tl = D.load_timeline(case_dir, spacing_tag)
    L, aff = tl["labels"], tl["affine"]
    phases = tl["phases"]
    vox = D.voxel_sizes(aff)
    margin = np.ceil(margin_mm / vox).astype(int)
    roi = roi_voxels(L, margin)
    sl = tuple(slice(a, b) for a, b in roi)
    if verbose:
        print("ROI voxels", roi, "voxel mm", vox.round(3), "voxel vol", round(D.voxel_volume(aff), 4))

    # ---- per-phase, per-label SDF (cached with identity record) at pooled resolution
    nl = len(S.SDF_LABELS)
    sdf = None
    hits = 0
    for ip, fi in enumerate(tl_info):
        for il, lab in enumerate(S.SDF_LABELS):
            arr, hit = S.cached_sdf(cache_dir, fi.path, fi.sha256, lambda ip=ip, lab=lab: (L[ip][sl] == lab),
                                    lab, roi, vox, POOL)
            hits += hit
            if sdf is None:
                sdf = np.empty((len(tl_info), nl) + arr.shape, np.float16)
            sdf[ip, il] = arr
    if verbose:
        print("SDF ready", sdf.shape, "cache hits", hits, "/", sdf.shape[0] * nl, round(time.time() - t0, 1), "s")

    # ---- target grid: RAS axis-aligned box covering the ROI
    corners = np.array([[roi[0][a], roi[1][b], roi[2][c]] for a in (0, 1) for b in (0, 1) for c in (0, 1)], float)
    corners -= 0.5  # voxel edges
    cw = corners @ aff[:3, :3].T + aff[:3, 3]
    wmin, wmax = cw.min(0), cw.max(0)
    dims = np.ceil((wmax - wmin) / h).astype(int)           # (nx, ny, nz) in RAS order
    origin = wmin + 0.5 * h                                  # world position of voxel (0,0,0) centre
    nx, ny, nz = (int(v) for v in dims)
    if verbose:
        print("target grid", (nx, ny, nz), "h", h, "origin", origin.round(2))
    inv = np.linalg.inv(aff)
    pooled_src_offset = np.array([roi[0][0], roi[1][0], roi[2][0]], float)

    out = np.zeros((nphase, nz, ny, nx), np.uint8)
    t_pct = np.arange(nphase) * (100.0 / nphase)
    xs = origin[0] + np.arange(nx) * h
    ys = origin[1] + np.arange(ny) * h
    slab = 16
    for z0 in range(0, nz, slab):
        z1 = min(nz, z0 + slab)
        zs = origin[2] + np.arange(z0, z1) * h
        Z, Y, X = np.meshgrid(zs, ys, xs, indexing="ij")
        W = np.stack([X, Y, Z], -1).reshape(-1, 3)
        v = (W - aff[:3, 3]) @ inv[:3, :3].T                  # source voxel coords
        v = v - pooled_src_offset
        vp = v.copy()
        vp[:, :2] = (v[:, :2] - (POOL - 1) / 2.0) / POOL       # pooled coords
        cs = vp.T
        samp = np.empty((len(phases), nl, cs.shape[1]), np.float32)
        for ip in range(len(phases)):
            for il in range(nl):
                samp[ip, il] = map_coordinates(sdf[ip, il].astype(np.float32), cs, order=1, mode="nearest")
        # outside of the pooled ROI the 'nearest' fill would claim tissue; mark far outside as +big
        inside = ((vp[:, 0] >= -0.5) & (vp[:, 0] <= sdf.shape[2] - 0.5) & (vp[:, 1] >= -0.5) &
                  (vp[:, 1] <= sdf.shape[3] - 0.5) & (vp[:, 2] >= -0.5) & (vp[:, 2] <= sdf.shape[4] - 0.5))
        samp[:, :, ~inside] = 50.0
        s_all = S.periodic_interp(samp, phases, t_pct, kind)          # [nphase, nl, npts]
        for ti in range(nphase):
            lab = S.labels_from_sdf(s_all[ti], S.SDF_LABELS)
            out[ti, z0:z1] = lab.reshape(z1 - z0, ny, nx)
        del s_all
        if verbose:
            print(f"  slab z {z0}-{z1} / {nz}", round(time.time() - t0, 1), "s")

    # ---- write
    os.makedirs(out_dir, exist_ok=True)
    raw = out.tobytes()
    gz_path = os.path.join(out_dir, "labels4d.u8.gz")
    with gzip.GzipFile(gz_path, "wb", compresslevel=9, mtime=0) as f:
        f.write(raw)
    lms = []
    for lm in tl["landmarks"]:
        lms.append({k: [round(float(c), 3) for c in v] for k, v in lm.items()})
    man = dict(
        format="cardiac-4d-label-bundle", version=1,
        algo=S.ALGO_VERSION, temporal_interp=kind,
        case=os.path.basename(os.path.normpath(case_dir)),
        grid=dict(nx=nx, ny=ny, nz=nz, spacing_mm=h, origin_ras_mm=[round(float(c), 4) for c in origin],
                  axes="RAS: +x patient Right, +y Anterior, +z Superior; voxel (i,j,k) centre = origin + (i,j,k)*spacing",
                  layout="uint8[phase][k][j][i] (i fastest)"),
        phases=dict(n=nphase, period_pct=100, step_pct=100.0 / nphase,
                    source_pct=phases, note="phase p covers p*100/n % of the R-R interval; phase 0 = R wave"),
        labels={str(k): dict(name=v["name"], ja=v["ja"], interpolated=v["sdf"]) for k, v in S.LABELS.items()},
        labels_not_interpolated={str(k): v for k, v in S.SDF_EXCLUDED.items()},
        source=dict(files=[dict(name=os.path.basename(f.path), sha256=f.sha256, phase_pct=f.phase_pct,
                                shape=list(f.shape), voxel_mm=[round(x, 4) for x in f.voxel_mm],
                                voxel_volume_mm3=round(f.voxel_volume_mm3, 5)) for f in tl_info],
                    resampled_to_common_grid=tl["resampled"],
                    roi_voxels=roi, margin_mm=margin_mm,
                    landmark_coordinate_system="LPS (converted to RAS by x,y sign flip)"),
        landmarks_ras_mm_by_source_phase=lms,
        data_sha256=hashlib.sha256(raw).hexdigest(),
        attribution="Duke 4D Heart labelmaps, Dr. W. Paul Segars, Center for Virtual Imaging Trials, Duke University "
                    "(CC BY). Processed: ROI crop, SDF temporal interpolation, resampling to 1 mm.",
    )
    json.dump(man, open(os.path.join(out_dir, "manifest.json"), "w"), indent=1, ensure_ascii=False)
    if verbose:
        print("wrote", gz_path, os.path.getsize(gz_path) / 1e6, "MB; raw", len(raw) / 1e6, "MB;",
              round(time.time() - t0, 1), "s")
    return out, man


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--case-dir", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--h", type=float, default=1.0)
    ap.add_argument("--nphase", type=int, default=30)
    ap.add_argument("--cache", default="build/sdfcache")
    ap.add_argument("--spacing-tag", default=None)
    ap.add_argument("--kind", default="cubic", choices=["linear", "cubic"])
    a = ap.parse_args()
    build(a.case_dir, a.out, a.h, a.nphase, a.cache, spacing_tag=a.spacing_tag, kind=a.kind)
