"""Python reader/sampler for the 4D label bundle (reference implementation used by tests and
view planning; the browser uses app/js/engine.js with the same conventions)."""
from __future__ import annotations

import gzip
import hashlib
import json
import os

import numpy as np


class BundleError(RuntimeError):
    pass


class Bundle:
    def __init__(self, directory: str, verify_hash: bool = True):
        self.dir = directory
        mp = os.path.join(directory, "manifest.json")
        if not os.path.exists(mp):
            raise BundleError(f"manifest.json not found in {directory}")
        self.m = json.load(open(mp))
        g = self.m["grid"]
        self.nx, self.ny, self.nz = g["nx"], g["ny"], g["nz"]
        self.h = float(g["spacing_mm"])
        self.origin = np.array(g["origin_ras_mm"], float)
        self.nphase = self.m["phases"]["n"]
        with gzip.open(os.path.join(directory, "labels4d.u8.gz"), "rb") as f:
            raw = f.read()
        want = self.nphase * self.nz * self.ny * self.nx
        if len(raw) != want:
            raise BundleError(f"label data length {len(raw)} != expected {want}")
        if verify_hash and hashlib.sha256(raw).hexdigest() != self.m["data_sha256"]:
            raise BundleError("sha256 mismatch: bundle data corrupted or manifest from a different build")
        self.vol = np.frombuffer(raw, np.uint8).reshape(self.nphase, self.nz, self.ny, self.nx)

    # ------------------------------------------------------------------ sampling
    def label_at(self, phase: int, P: np.ndarray, outside=255) -> np.ndarray:
        """Nearest-voxel label for world points P[...,3] (RAS mm). Outside grid -> ``outside``."""
        P = np.asarray(P, float)
        ijk = np.rint((P - self.origin) / self.h).astype(np.int64)
        ok = ((ijk[..., 0] >= 0) & (ijk[..., 0] < self.nx) & (ijk[..., 1] >= 0) & (ijk[..., 1] < self.ny) &
              (ijk[..., 2] >= 0) & (ijk[..., 2] < self.nz))
        out = np.full(P.shape[:-1], outside, np.uint8)
        i = ijk[ok]
        out[ok] = self.vol[phase % self.nphase, i[:, 2], i[:, 1], i[:, 0]]
        return out

    def source_phase_index(self, pct: int) -> int:
        """Bundle phase index of a source phase given in % (must be a multiple of the bundle step)."""
        step = self.m["phases"]["step_pct"]
        k = pct / step
        if abs(k - round(k)) > 1e-6:
            raise BundleError(f"source phase {pct}% is not on the bundle grid (step {step}%)")
        return int(round(k)) % self.nphase

    def volume_ml(self, phase: int, label: int) -> float:
        return float((self.vol[phase] == label).sum()) * self.h ** 3 / 1000.0

    def centroid(self, phase: int, label: int) -> np.ndarray:
        idx = np.argwhere(self.vol[phase] == label)
        return idx[:, ::-1].mean(0) * self.h + self.origin


# ---------------------------------------------------------------------------- planar sectors
def sector_samples(p, e1, d, depth=160.0, half_deg=45.0, n_lines=129, ds=0.8):
    """World positions of a sector scan: returns P[n_lines, n_s, 3], line angles, depths."""
    th = np.radians(np.linspace(-half_deg, half_deg, n_lines))
    r = np.arange(1, int(depth / ds) + 1) * ds
    dirs = np.cos(th)[:, None] * d[None] + np.sin(th)[:, None] * e1[None]
    P = p[None, None, :] + dirs[:, None, :] * r[None, :, None]
    return P, th, r


def sector_label_image(b: Bundle, phase: int, pose: dict, depth=160.0, half_deg=45.0, n_lines=129, ds=0.8):
    P, th, r = sector_samples(np.array(pose["p"], float), np.array(pose["e1"], float), np.array(pose["d"], float),
                              depth, half_deg, n_lines, ds)
    return b.label_at(phase, P), th, r


def image_stats(lab: np.ndarray, th: np.ndarray, r: np.ndarray, ds: float, labels=range(0, 9)):
    """Per label: area (mm^2), centroid lateral X (mm, + = screen right) and depth Y (mm)."""
    T, R = np.meshgrid(th, r, indexing="ij")
    X = R * np.sin(T)
    Y = R * np.cos(T)
    dA = R * (th[1] - th[0]) * ds              # polar area element
    out = {}
    for l in labels:
        m = lab == l
        a = float((dA * m).sum())
        if a > 0:
            out[int(l)] = dict(area=a, x=float((X * dA * m).sum() / a), y=float((Y * dA * m).sum() / a))
        else:
            out[int(l)] = dict(area=0.0, x=None, y=None)
    return out
