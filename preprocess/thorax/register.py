"""Heart registration (Duke heart <-> a TotalSegmentator case) and the anatomical evaluation done BEFORE any tissue is overwritten.

The Duke heart is never moved or deformed: the CT case is moved into the Duke frame by a similarity transform  x_duke = s * R * x_ct + t.
Method (unchanged from Phase 3): whole-heart-mask principal axes, 4 proper sign combinations, best score; then a coarse-to-fine hill-climb over rotation / translation.
Phase 3.2 additions: (a) the objective uses several cardiac phases, (b) bone is penalised more than lung / liver, (c) a final fine stage (0.5 deg / 0.5 mm),
(d) `evaluate()` reports, per structure and per cardiac phase, how much of the Duke heart lies inside CT tissue (max / mean / union), plus distances and apex position.
All functions work on any CT grid (voxel arrays [i][j][k] + 4x4 affine to RAS mm), so the same code serves the coarse screening of 102 cases (3 mm grids) and the final ingest (1.5 mm).
"""
import numpy as np
import scipy.ndimage as ndi

DUKE_HEART_LABELS = (1, 5)          # LV, RV, LA, RA, LV myocardium  (labels 1..5 of the Duke bundle)
STRUCT_KEYS = ["lung_left", "lung_right", "ribs", "sternum", "cartilage", "liver", "vertebrae", "outside_body"]


class DukeHeart:
    """Points (RAS mm) of the Duke heart for every phase, sampled every `step` voxels (2 mm for h = 1 mm)."""
    def __init__(self, heart, grid, step=2):
        self.o = np.array(grid["origin_ras_mm"], float); self.h = float(grid["spacing_mm"]); self.step = step; self.nph = heart.shape[0]
        self.vol0 = (heart[0] >= DUKE_HEART_LABELS[0]) & (heart[0] <= DUKE_HEART_LABELS[1])
        self.pts = []
        for p in range(self.nph):
            m = (heart[p] >= DUKE_HEART_LABELS[0]) & (heart[p] <= DUKE_HEART_LABELS[1]); self.pts.append(self._to_ras(np.argwhere(m[::step, ::step, ::step]) * step))
        u = np.zeros(self.vol0.shape, bool)
        for p in range(self.nph): u |= (heart[p] >= DUKE_HEART_LABELS[0]) & (heart[p] <= DUKE_HEART_LABELS[1])
        self.vol_union = u; self.union_pts = self._to_ras(np.argwhere(u[::step, ::step, ::step]) * step)
        self.vol0d = ndi.binary_dilation(self.vol0, iterations=1)
        self.pts0 = self.pts[0]
        lv = heart[0] == 1; la = (heart[0] == 3) | (heart[0] == 4)
        self.lv_c = self._to_ras(np.argwhere(lv).mean(0)[None])[0]; self.base_c = self._to_ras(np.argwhere(la).mean(0)[None])[0]
        lvp = self._to_ras(np.argwhere(lv[::2, ::2, ::2]) * 2); self.apex = lvp[np.argmax(np.linalg.norm(lvp - self.base_c, axis=1))]
        self.long_axis = (self.apex - self.base_c) / np.linalg.norm(self.apex - self.base_c)

    def _to_ras(self, kji):                      # (k,j,i) voxel indices -> RAS (x,y,z)
        return self.o + np.asarray(kji, float)[:, ::-1] * self.h


def frame(P):
    c = P.mean(0); w, V = np.linalg.eigh(np.cov((P - c).T)); k = np.argsort(w)[::-1]; return c, np.sqrt(w[k]), V[:, k]


def rotm(ax, deg):
    c, s = np.cos(np.radians(deg)), np.sin(np.radians(deg)); i1, i2 = [k for k in range(3) if k != ax]; M = np.eye(3); M[i1, i1] = c; M[i1, i2] = -s; M[i2, i1] = s; M[i2, i2] = c; return M


class Ctx:
    """CT-side data of one case on one grid."""
    def __init__(self, A, shape, heart_ct, weights, vox):
        self.A = A; self.Ai = np.linalg.inv(A); self.shape = np.array(shape); self.heart = heart_ct; self.w = weights; self.vox = vox
        self.ct_pts = (A[:3, :3] @ np.argwhere(heart_ct)[::max(1, int(len(np.argwhere(heart_ct)) // 60000) or 1)].T).T + A[:3, 3]

    def to_ct(self, P, R, s, t):                 # Duke RAS points -> CT voxel indices (rounded)
        q = (P - t) @ R / s; return np.rint((self.Ai[:3, :3] @ q.T).T + self.Ai[:3, 3]).astype(int)

    def inside(self, ii): return (ii >= 0).all(1) & (ii < self.shape).all(1)


def make_scorer(ctx, duke, forb_w=1.5, phases=(0, 6, 12, 18, 24)):
    pts_ph = [duke.pts[p] for p in phases]; o, h = duke.o, duke.h; d0 = duke.vol0; d0d = duke.vol0d
    def score(R, s, t):
        ii = ctx.to_ct(duke.pts0, R, s, t); ok = ctx.inside(ii); a = float(ctx.heart[ii[ok, 0], ii[ok, 1], ii[ok, 2]].sum()) / len(duke.pts0)
        q = s * (ctx.ct_pts @ R.T) + t; jj = np.rint((q - o) / h).astype(int)[:, ::-1]; ok = (jj >= 0).all(1) & (jj < np.array(d0.shape)).all(1); b = float(d0d[jj[ok, 0], jj[ok, 1], jj[ok, 2]].sum()) / len(ctx.ct_pts)
        f = 0.0
        for P in pts_ph:
            ii = ctx.to_ct(P, R, s, t); ok = ctx.inside(ii); f += float(ctx.w[ii[ok, 0], ii[ok, 1], ii[ok, 2]].sum()) / (2.0 * len(P))        # weights 1 (lung/liver) or 2 (bone) -> /2 => [0,1]
        f /= len(pts_ph)
        return 0.5 * (a + b) - forb_w * f, a, b, f
    return score


def fit(ctx, duke, no_scale=False, no_refine=False, forb_w=1.5, log=print):
    score = make_scorer(ctx, duke, forb_w)
    cp, sp_, Vp = frame(ctx.ct_pts); cq, sq_, Vq = frame(duke.pts0); s = float(np.clip(np.mean(sq_ / sp_), 0.85, 1.15)) if not no_scale else 1.0
    cands = []
    for s1 in (1, -1):
        for s2 in (1, -1):
            R = Vq @ np.diag([s1, s2, s1 * s2]) @ Vp.T; t = cq - s * R @ cp; cands.append((score(R, s, t)[0], R, t))
    sc, R, t = max(cands, key=lambda c: c[0]); log("principal-axis candidates (objective): %s -> best %.3f" % ([round(c[0], 3) for c in cands], sc))
    n0 = sc
    if not no_refine:
        for step_r, step_t in ((6, 6), (3, 3), (1.5, 1.5), (0.75, 0.75), (0.4, 0.4)):
            improved = True; it = 0
            while improved and it < 40:
                improved = False; it += 1
                for ax in range(3):
                    for d in (-step_r, step_r):
                        R2 = rotm(ax, d) @ R; t2 = cq - s * R2 @ cp + (t - (cq - s * R @ cp)); v = score(R2, s, t2)[0]
                        if v > sc + 1e-5: sc, R, t, improved = v, R2, t2, True
                for ax in range(3):
                    for d in (-step_t, step_t):
                        t2 = t.copy(); t2[ax] += d; v = score(R, s, t2)[0]
                        if v > sc + 1e-5: sc, t, improved = v, t2, True
    obj, a, b, f = score(R, s, t)
    return dict(R=R, s=s, t=t, objective=float(obj), mask_recall=a, mask_precision=b, forbidden_weighted=f, objective_initial=float(n0), cands=[float(c[0]) for c in cands])


def refine_bone(ctx, duke, R, s, t, bone_mask, base_obj, score, max_t=4.0, max_rot=3.0, obj_tol=0.01, phases=(0, 4, 8, 12, 16, 20, 24, 28), log=print):
    """Phase 3.3-C: small local search (scale fixed, |dt| <= max_t mm, |drot| <= max_rot deg from the fitted pose) that minimises the overlap of the Duke heart (all listed phases)
    with sternum / costal cartilage / rib voxels, while the registration objective may not drop by more than obj_tol.  The Duke heart is never deformed; only the rigid pose of the CT thorax moves."""
    pts = [duke.pts[p] for p in phases]
    def bone_ov(R_, t_):
        tot = 0.0
        for P in pts:
            ii = ctx.to_ct(P, R_, s, t_); ok = ctx.inside(ii); tot += float(bone_mask[ii[ok, 0], ii[ok, 1], ii[ok, 2]].sum()) / len(P)
        return tot / len(pts)
    R0, t0 = R.copy(), t.copy(); ov0 = bone_ov(R, t); best = (ov0, R, t); log("bone overlap before refine: %.4f%% (objective %.3f)" % (100 * ov0, base_obj))
    def ok_pose(R_, t_):
        ang = np.degrees(np.arccos(np.clip((np.trace(R0.T @ R_) - 1) / 2, -1, 1)))
        return np.linalg.norm(t_ - t0) <= max_t and ang <= max_rot
    for step in (2.0, 1.0, 0.5):
        improved = True; it = 0
        while improved and it < 30 and best[0] > 0:
            improved = False; it += 1
            cands = []
            for ax in range(3):
                for d in (-step, step):
                    t2 = best[2].copy(); t2[ax] += d; cands.append((best[1], t2))
                    Rd = rotm(ax, d * 0.5); cen = duke.pts0.mean(0); cands.append((Rd @ best[1], Rd @ best[2] + cen - Rd @ cen))      # rotation about the Duke heart centroid
            for R2, t2 in cands:
                if not ok_pose(R2, t2): continue
                o2 = bone_ov(R2, t2)
                if o2 < best[0] - 1e-6 and score(R2, s, t2)[0] >= base_obj - obj_tol: best = (o2, R2, t2); improved = True
    log("bone overlap after refine: %.4f%%" % (100 * best[0]))
    return dict(R=best[1], t=best[2], bone_overlap_before=ov0, bone_overlap_after=best[0], shift_mm=float(np.linalg.norm(best[2] - t0)),
                rot_deg=float(np.degrees(np.arccos(np.clip((np.trace(R0.T @ best[1]) - 1) / 2, -1, 1)))))


def evaluate(ctx, duke, R, s, t, structs, body, dist_cap=80.0):
    """Per-structure, per-phase overlap of the Duke heart with CT tissue (evaluated BEFORE any overwriting).  structs: name -> bool array on the CT grid (keys STRUCT_KEYS minus outside_body)."""
    rep = {}; names = [k for k in STRUCT_KEYS if k != "outside_body"]
    allp = [duke.pts[p] for p in range(duke.nph)]
    def frac(P, mask, inv=False):
        ii = ctx.to_ct(P, R, s, t); ok = ctx.inside(ii); m = np.zeros(len(P), bool)
        v = mask[ii[ok, 0], ii[ok, 1], ii[ok, 2]]; m[ok] = ~v if inv else v
        return float(m.sum()) / len(P)
    for k in names: ph = [frac(P, structs[k]) for P in allp]; rep[k] = dict(per_phase=ph, max=max(ph), mean=float(np.mean(ph)), union=frac(duke.union_pts, structs[k]))
    ph = [frac(P, body, inv=True) for P in allp]; rep["outside_body"] = dict(per_phase=ph, max=max(ph), mean=float(np.mean(ph)), union=frac(duke.union_pts, body, inv=True))
    anyt = np.zeros(ctx.shape, bool)
    for k in names: anyt |= structs[k]
    ph = [frac(P, anyt) for P in allp]; rep["any_forbidden"] = dict(per_phase=ph, max=max(ph), mean=float(np.mean(ph)), union=frac(duke.union_pts, anyt))
    # distances (mm) from the Duke heart (all phases) to CT structures, on a crop around the heart
    ii = ctx.to_ct(duke.union_pts, R, s, t); lo = np.maximum(ii.min(0) - int(dist_cap / ctx.vox.min()), 0); hi = np.minimum(ii.max(0) + int(dist_cap / ctx.vox.min()) + 1, ctx.shape)
    sl = tuple(slice(a, b) for a, b in zip(lo, hi)); ic = ii - lo; ok = (ii >= lo).all(1) & (ii < hi).all(1); dist = {}
    bone = structs["ribs"] | structs["sternum"] | structs["vertebrae"]
    for k, m in (("lung", structs["lung_left"] | structs["lung_right"]), ("lung_left", structs["lung_left"]), ("lung_right", structs["lung_right"]), ("ribs", structs["ribs"]), ("sternum", structs["sternum"]), ("bone", bone), ("liver", structs["liver"]), ("skin", ~body)):
        mc = m[sl]
        if not mc.any(): dist[k] = None; continue
        e = ndi.distance_transform_edt(~mc, sampling=ctx.vox); dist[k] = float(e[ic[ok, 0], ic[ok, 1], ic[ok, 2]].min())
    rep["min_distance_mm"] = dist
    # apex: distance to skin along the outward long axis
    apx = ctx.to_ct(duke.apex[None], R, s, t)[0].astype(float); u = R.T @ duke.long_axis; u = u / np.linalg.norm(u); dv = ctx.Ai[:3, :3] @ u      # one CT-mm step along the outward long axis, in voxels
    p = apx.copy(); L = None
    for k in range(400):
        q = np.rint(p).astype(int)
        if not ((q >= 0).all() and (q < ctx.shape).all()): break
        if not body[q[0], q[1], q[2]]: L = float(k) * s; break                                                                          # k CT-mm -> Duke mm
        p = p + dv
    rep["apex"] = dict(duke_apex_ras=duke.apex.tolist(), long_axis_ras=duke.long_axis.tolist(), distance_to_skin_along_axis_mm=L)
    return rep


def window_proxy(ctx, duke, R, s, t, block, body, n_pts=1200, n_dirs=29, step_mm=3.0, reach_mm=230.0, seed=0):
    """Cheap acoustic-window proxy.  For three families of beam directions (in the Duke frame: anterior = parasternal, apex-ward along the LV long axis = apical, antero-inferior = subcostal),
    the fraction of Duke heart points (phase 0) whose straight beam leaves the body without crossing lung or bone (cartilage is transparent).  The best direction of each family is kept
    (a sonographer chooses the angle).  This does not replace the full probe search; it only ranks cases cheaply."""
    rs = np.random.RandomState(seed); P = duke.pts0[rs.choice(len(duke.pts0), min(n_pts, len(duke.pts0)), replace=False)]
    def fib(d0, half_deg, n):
        d0 = np.asarray(d0, float) / np.linalg.norm(d0); a = np.cross(d0, [0, 0, 1.0]); a = a / np.linalg.norm(a) if np.linalg.norm(a) > 1e-6 else np.array([1.0, 0, 0]); b = np.cross(d0, a)
        out = [d0]
        for k in range(n - 1):
            th = np.radians(half_deg) * np.sqrt((k + 1) / (n - 1)); ph = k * 2.399963; out.append(np.cos(th) * d0 + np.sin(th) * (np.cos(ph) * a + np.sin(ph) * b))
        return out
    fam = {"parasternal": fib([-0.25, 1, 0.05], 28, n_dirs), "apical": fib(duke.long_axis, 22, n_dirs), "subcostal": fib([0.15, 0.65, -0.75], 25, n_dirs)}
    steps = np.arange(0, reach_mm, step_mm); out = {}
    for name, dirs in fam.items():
        best = 0.0; bestd = None
        for d in dirs:
            Q = P[:, None, :] + steps[None, :, None] * d[None, None, :]; ii = ctx.to_ct(Q.reshape(-1, 3), R, s, t); ok = ctx.inside(ii)
            blk = np.zeros(len(ii), bool); inb = np.zeros(len(ii), bool); blk[ok] = block[ii[ok, 0], ii[ok, 1], ii[ok, 2]]; inb[ok] = body[ii[ok, 0], ii[ok, 1], ii[ok, 2]]
            blk = blk.reshape(len(P), -1); inb = inb.reshape(len(P), -1); okm = ok.reshape(len(P), -1)
            first_out = np.where(((~inb) & okm).any(1), np.argmax((~inb) & okm, axis=1), -1)         # first sample outside the body (inside the CT field of view)
            allow = np.zeros(len(P), bool)
            for i in range(len(P)):
                j = first_out[i]
                if j >= 0: allow[i] = not blk[i, :j].any()
            fr = float(allow.mean())
            if fr > best: best, bestd = fr, d
        out[name] = dict(best_unblocked_fraction=best, best_direction_duke_frame=None if bestd is None else [float(x) for x in bestd])
    return out
