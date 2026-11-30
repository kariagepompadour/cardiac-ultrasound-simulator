"""Valve-annulus extraction per cardiac phase with anatomically oriented normals (review item 3).

The Duke labelmaps contain no leaflets.  Where two chambers touch across a valve orifice the
contact surface is a good proxy for the orifice/annulus (Phase 0, verified: annulus diameters are
adult-plausible).  Phase 0.1 changes:

* normal sign is fixed anatomically: it points in the direction of normal blood flow
  (upstream chamber -> downstream chamber); previously it was the raw SVD sign (random).
* the annulus is kept as a 3-D closed polyline (K points), not only a plane, and the
  deviation from the best-fit plane is reported (saddle shape / non-planarity).
* the angular parametrisation uses a fixed anatomical reference direction, so ring point k
  corresponds across phases.
"""
from __future__ import annotations

import numpy as np

# name: (upstream label, downstream label)  flow: upstream -> downstream
VALVES = {
    "mitral": (3, 1),      # LA -> LV
    "aortic": (1, 7),      # LV -> aorta
    "tricuspid": (4, 2),   # RA -> RV
    "pulmonic": (2, 8),    # RV -> pulmonary artery
}
K_RING = 24


def contact_points(labels: np.ndarray, affine: np.ndarray, a: int, b: int):
    """World positions (mm, RAS) of the midpoints between face-adjacent voxels of labels a and b,
    plus the face area (mm^2) each pair represents."""
    ma, mb = labels == a, labels == b
    pts, areas = [], []
    vs = np.linalg.norm(affine[:3, :3], axis=0)
    for ax in range(3):
        sl0 = [slice(None)] * 3
        sl1 = [slice(None)] * 3
        sl0[ax] = slice(0, -1)
        sl1[ax] = slice(1, None)
        sl0, sl1 = tuple(sl0), tuple(sl1)
        for p, q in ((ma, mb), (mb, ma)):
            pair = p[sl0] & q[sl1]
            idx = np.argwhere(pair).astype(float)
            if len(idx):
                idx[:, ax] += 0.5
                pts.append(idx)
                face = np.prod(np.delete(vs, ax))
                areas.append(np.full(len(idx), face))
    if not pts:
        return np.zeros((0, 3)), np.zeros(0)
    idx = np.vstack(pts)
    area = np.concatenate(areas)
    return idx @ affine[:3, :3].T + affine[:3, 3], area


def _ref_axis(n: np.ndarray) -> np.ndarray:
    for ref in (np.array([0, 1.0, 0]), np.array([-1.0, 0, 0])):   # Anterior, then patient Left
        u = ref - ref.dot(n) * n
        if np.linalg.norm(u) > 0.3:
            return u / np.linalg.norm(u)
    raise RuntimeError("degenerate normal")


def annulus_from_labels(labels, affine, valve: str, local_radius=35.0, k=K_RING):
    """Return dict(centroid, normal, u, v, ring[k,3], radius_mm, area_mm2, planarity_rms_mm, planarity_max_mm,
    n_points) or None if no contact."""
    up, down = VALVES[valve]
    P, A = contact_points(labels, affine, up, down)
    if len(P) < 20:
        return None
    c = P.mean(0)
    _, sv, vt = np.linalg.svd(P - c, full_matrices=False)
    n = vt[2]
    # --- anatomical sign: along flow (upstream -> downstream), local chamber centroids
    def local_centroid(lab):
        idx = np.argwhere(labels == lab)
        W = idx @ affine[:3, :3].T + affine[:3, 3]
        m = np.linalg.norm(W - c, axis=1) < local_radius
        return W[m].mean(0) if m.any() else W.mean(0)

    flow = local_centroid(down) - local_centroid(up)
    if n.dot(flow) < 0:
        n = -n
    u = _ref_axis(n)
    v = np.cross(n, u)
    q = (P - c)
    pu, pv, pn = q @ u, q @ v, q @ n
    th = np.arctan2(pv, pu)
    r = np.hypot(pu, pv)
    edges = np.linspace(-np.pi, np.pi, k + 1)
    ring = np.zeros((k, 3))
    rr = np.zeros(k)
    ok = np.zeros(k, bool)
    for i in range(k):
        m = (th >= edges[i]) & (th < edges[i + 1])
        if m.sum() >= 1:
            # robust extreme: 90th percentile of radius within the bin
            rb = r[m]
            thr = np.percentile(rb, 90)
            sel = m & (r >= thr)
            rr[i] = r[sel].mean()
            tc = th[sel].mean()
            ring[i] = c + rr[i] * (np.cos(tc) * u + np.sin(tc) * v) + pn[sel].mean() * n
            ok[i] = True
    if ok.sum() < k * 0.6:
        return None
    # fill empty bins by periodic linear interpolation, then light periodic smoothing
    if not ok.all():
        idx = np.arange(k)
        for ax in range(3):
            ring[:, ax] = np.interp(idx, idx[ok], ring[ok, ax], period=k)
    ring = (np.roll(ring, 1, 0) + 2 * ring + np.roll(ring, -1, 0)) / 4.0
    d_plane = (ring - c) @ n
    rad = np.linalg.norm(ring - c - np.outer(d_plane, n), axis=1)
    return dict(centroid=c, normal=n, u=u, v=v, ring=ring, radius_mm=float(rad.mean()),
                area_mm2=float(A.sum()), planarity_rms_mm=float(np.sqrt((d_plane ** 2).mean())),
                planarity_max_mm=float(np.abs(d_plane).max()), n_points=int(len(P)),
                svd_planarity_mm=float(sv[2] / np.sqrt(len(P))))


def angle_deg(a, b):
    c = np.clip(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b)), -1, 1)
    return float(np.degrees(np.arccos(c)))


def continuity(rings: list[dict]) -> dict:
    """Frame-to-frame (periodic) continuity of normal, centroid and ring shape for one valve."""
    n = len(rings)
    ang, move, ringd = [], [], []
    for i in range(n):
        a, b = rings[i], rings[(i + 1) % n]
        ang.append(angle_deg(a["normal"], b["normal"]))
        move.append(float(np.linalg.norm(a["centroid"] - b["centroid"])))
        ringd.append(float(np.linalg.norm(a["ring"] - b["ring"], axis=1).mean()))
    return dict(normal_change_deg=ang, centroid_move_mm=move, ring_point_move_mm=ringd)
