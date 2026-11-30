#!/usr/bin/env python3
"""Phase 2: valve / sub-valvular parameters derived from the Duke 4D model, and papillary-muscle voxels.

Provenance classes used throughout (written to the manifest):
  dataset      - taken directly from the Duke labelmaps / landmarks (valve annulus rings, aortic commissure positions)
  derived      - computed from dataset measurements by a stated rule (valve opening curves from chamber-volume flows,
                 mitral commissure / anterior-leaflet directions from the rings and the aortic position)
  supplemented - NOT in the dataset; modelled from textbook anatomy (leaflet shape, chordae, papillary muscles,
                 pulmonic commissure angles, isovolumic timing is NOT forced: it falls out of the flow thresholds)

Leaflet geometry itself is generated at run time (app/js/structures.js) from these parameters, so the 3-D view and
every echo plane read exactly the same triangles.  Valve-leaflet concept (thin shells hinged on the annulus that extend
downstream and tent shut; flow-driven opening with a small lead and a first-order lag) follows Echosim
(https://github.com/peterdoubell/Echosim, MIT, Copyright (c) 2026 Lasker Daemon); see docs/DATA_SOURCES.md.
"""
from __future__ import annotations
import gzip, hashlib, json, os, sys
import numpy as np
from scipy.interpolate import CubicSpline

sys.path.insert(0, os.path.dirname(__file__))
from bundle import Bundle

LABEL_PAP = 11
N_OPEN = 240                      # dense samples per cycle for the opening curves
T_REF = 0.8                       # s, reference cycle (75 bpm) used to turn Echosim's second-based lead / lag into phase
# Echosim valve-opening constants (flow x peak at which a valve is fully open; lead / lag in seconds)
OPEN_Q = dict(mitral=0.2, tricuspid=0.2, aortic=0.2, pulmonic=0.12)
LEAD, LEAD_O, TAU = 0.011, 0.007, 0.008


def unit(v):
    v = np.asarray(v, float); return v / np.linalg.norm(v)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


# ---------------------------------------------------------------------------------------------- opening curves
def chamber_volumes(b: Bundle):
    return {l: np.array([b.volume_ml(p, l) + (b.volume_ml(p, LABEL_PAP) if l == 1 else 0.0) for p in range(b.nphase)]) for l in (1, 2)}


# Supplemented timing (NOT measurable from the 10-phase CT data; textbook-scale values, in % of the 75 bpm R-R = 0.8 s)
IVCT_PCT, IVRT_PCT = 4.0, 5.0            # isovolumic contraction / relaxation of the left ventricle (~32 ms / ~40 ms)
RIGHT_OFFSETS_PCT = dict(TVC_after_MVC=1.5, PVO_after_AVO=1.0, PVC_after_AVC=3.0, TVO_after_MVO=1.5)   # M1<T1, A2<P2 ordering
RAMP_OPEN_PCT, RAMP_CLOSE_PCT = 3.0, 3.0


def _cyc(x): return np.mod(x, 100.0)


def opening_curves(b: Bundle):
    """Per-valve open fraction (0..1) at N_OPEN phases of the cycle.

    DERIVED from the data: the moments of mitral closure (end of the late-diastolic LV volume rise, i.e. peak LV volume)
    and aortic closure (end of ejection, dV_LV/dt crossing zero), and the SHAPE of each valve's opening while open
    (Echosim-style flow -> opening map applied to the flows -dV_LV/dt, +dV_LV/dt: E-wave full opening, drift toward
    closure in diastasis, A-wave re-opening; early-ejection opening and drift to closure for the aortic valve).
    SUPPLEMENTED: isovolumic durations (the 10-phase CT cannot resolve ~40 ms intervals: the raw volume curves overlap
    the aortic opening with the mitral closure) and the right-heart event offsets, which impose the textbook order
    MVC < TVC < AVO < PVO ... AVC < PVC < MVO < TVO.  Pulmonic / tricuspid shapes reuse the left-heart flow shapes.
    """
    n = b.nphase; V = chamber_volumes(b)
    ph = np.arange(n + 1) / n
    t = np.arange(N_OPEN) / N_OPEN
    cs = CubicSpline(ph, np.r_[V[1], V[1][0]], bc_type="periodic")
    vlv, dv = cs(t), cs(t, 1) / T_REF                        # mL, mL/s at the reference cycle
    qin, qout = np.maximum(dv, 0), np.maximum(-dv, 0)
    # --- data-derived event phases (% of R-R)
    i_max = int(np.argmax(vlv)); i_min = int(np.argmin(vlv))
    def zero_cross(lo_i, hi_i, rising):
        idx = [(i % N_OPEN) for i in range(lo_i, hi_i)]
        for i in idx:
            a_, b_ = dv[i - 1], dv[i]
            if (a_ <= 0 < b_) if rising else (a_ >= 0 > b_): return 100.0 * i / N_OPEN
        return None
    mvc = 100.0 * i_max / N_OPEN                                     # peak LV volume
    avc = zero_cross(i_min - 40, i_min + 40, True)                  # end of ejection: dV/dt goes - -> +
    if avc is None: avc = 100.0 * i_min / N_OPEN
    ev = dict(MVC=mvc, AVO=_cyc(mvc + IVCT_PCT), AVC=avc, MVO=_cyc(avc + IVRT_PCT))
    ev.update(TVC=_cyc(ev["MVC"] + RIGHT_OFFSETS_PCT["TVC_after_MVC"]), PVO=_cyc(ev["AVO"] + RIGHT_OFFSETS_PCT["PVO_after_AVO"]),
              PVC=_cyc(ev["AVC"] + RIGHT_OFFSETS_PCT["PVC_after_AVC"]), TVO=_cyc(ev["MVO"] + RIGHT_OFFSETS_PCT["TVO_after_MVO"]))
    pct = 100.0 * t
    def gate(t_open, t_close):
        """1 inside the open window with smooth ramps; 0 (closed) at t_open / t_close."""
        d_open = _cyc(pct - t_open); width = _cyc(t_close - t_open)
        up = smoothstep(0, RAMP_OPEN_PCT, d_open); dn = 1 - smoothstep(width - RAMP_CLOSE_PCT, width, d_open)
        return np.where(d_open < width, up * dn, 0.0)
    # --- flow shapes (Echosim flow -> opening map: smoothstep of the flow read slightly ahead, then a first-order lag)
    dt = T_REF / N_OPEN; L, Lo = int(round(LEAD / T_REF * N_OPEN)), int(round(LEAD_O / T_REF * N_OPEN))
    def lag(tgt):
        o = tgt[-1]; out = np.zeros(N_OPEN)
        for _ in range(2):
            for i in range(N_OPEN): o += (tgt[i] - o) * (1 - np.exp(-dt / TAU)); out[i] = o
        return out
    def shape(q, k, floor):
        full = OPEN_Q[k] * q.max(); lead = np.minimum(np.roll(q, -Lo), np.roll(q, -L))
        return lag(floor + (1 - floor) * smoothstep(0, full, lead))
    shp = dict(mitral=shape(qin, "mitral", 0.45), aortic=shape(qout, "aortic", 0.55))
    shp["tricuspid"], shp["pulmonic"] = shp["mitral"], shp["aortic"]
    wins = dict(mitral=(ev["MVO"], ev["MVC"]), aortic=(ev["AVO"], ev["AVC"]), tricuspid=(ev["TVO"], ev["TVC"]), pulmonic=(ev["PVO"], ev["PVC"]))
    curves = {k: 0.02 + 0.98 * gate(*wins[k]) * shp[k] for k in wins}
    info = dict(events_pct_rr=ev, supplemented=dict(IVCT_pct=IVCT_PCT, IVRT_pct=IVRT_PCT, right_offsets_pct=RIGHT_OFFSETS_PCT, ramp_pct=[RAMP_OPEN_PCT, RAMP_CLOSE_PCT]),
                data_derived=dict(MVC="peak LV volume (incl. papillary muscles)", AVC="dV_LV/dt zero crossing at end of ejection", shapes="flow-shape from LV dV/dt"),
                peak_flow_ml_s=dict(inflow=float(qin.max()), outflow=float(qout.max())))
    return curves, info, dict(qin=qin, qout=qout)


def valve_events(curves, thr=0.1):
    """Phase (% of R-R) of each opening / closing crossing of the 10 % open level."""
    ev = {}
    for k, c in curves.items():
        op, cl = [], []
        for i in range(N_OPEN):
            a, bb = c[i - 1], c[i]
            if a <= thr < bb: op.append(100 * i / N_OPEN)
            if a > thr >= bb: cl.append(100 * i / N_OPEN)
        ev[k] = dict(open=op, close=cl)
    return ev


# ---------------------------------------------------------------------------------------------- ring helpers
def ring_angles(ring, c, n):
    """Unwrapped angle of every ring point about the axis n (ring[0] = 0)."""
    ring, c, n = np.asarray(ring, float), np.asarray(c, float), unit(n)
    v = ring - c; v = v - np.outer(v @ n, n)
    e1 = v[0]; e2 = np.cross(n, e1)
    return np.unwrap(np.arctan2(v @ e2, v @ e1)), e1, e2


def frac_index(ring, c, n, pt):
    """Fractional ring index (0..K) of the point pt, by angle about the valve axis."""
    th, e1, e2 = ring_angles(ring, c, n)
    n = unit(n); v = np.asarray(pt, float) - c; v = v - n * (v @ n)
    t = np.arctan2(v @ e2, v @ e1)
    sgn = 1.0 if th[-1] > th[0] else -1.0
    t = th[0] + ((sgn * (t - th[0])) % (2 * np.pi)) * sgn
    K = len(ring); th_ext = np.r_[th, th[0] + sgn * 2 * np.pi]
    x = np.interp(t * sgn, th_ext * sgn, np.arange(K + 1))
    return float(x % K)


def aortic_cusps(man):
    """Commissure positions (fractional ring index) and cusp names from the Duke landmarks (dataset)."""
    ao = man["valves"]["aortic"]["interpolated"]; lms = man["landmarks_ras_mm_by_source_phase"]
    src = man["phases"]["source_pct"]; n = man["phases"]["n"]
    comm, cusp = [], {"left": [], "posterior": [], "right": []}
    for i, pct in enumerate(src):
        ip = int(round(pct / 100 * n)) % n
        args = (ao["ring"][ip], ao["centroid"][ip], ao["normal"][ip])
        comm.append(sorted(frac_index(*args, lms[i][f"Aortic Commissure ({k})"]) for k in (1, 2, 3)))
        for nm in cusp: cusp[nm].append(frac_index(*args, lms[i][f"Aortic Coronary Cusp ({nm})"]))
    comm = np.array(comm); K = len(ao["ring"][0])
    med = np.median(comm, 0)
    spread = float(np.abs(comm - med).max())
    cm = lambda a: float(np.degrees(np.angle(np.mean(np.exp(1j * np.array(a) / K * 2 * np.pi)))) % 360 / 360 * K)
    return dict(commissures=[float(x) for x in med], commissure_spread_idx=spread, cusp_centre_idx={k: cm(v) for k, v in cusp.items()}, ring_points=K)


# ---------------------------------------------------------------------------------------------- mitral frames
def mitral_frames(man, b):
    """Per phase: anterior-leaflet direction (toward the aortic annulus) and the antero-lateral / postero-medial commissure ring indices."""
    n = man["phases"]["n"]; V = man["valves"]; out = dict(AL_idx=[], PM_idx=[])
    mi, ao = V["mitral"]["interpolated"], V["aortic"]["interpolated"]
    for p in range(n):
        c = np.array(mi["centroid"][p]); nf = unit(mi["normal"][p]); ring = np.array(mi["ring"][p])
        ap = np.array(ao["centroid"][p]) - c; ap = unit(ap - nf * (ap @ nf))          # anterior direction
        com = unit(np.cross(nf, ap))                                                  # commissural axis
        lv, rv = b.centroid(p, 1), b.centroid(p, 2)
        sep = rv - lv; sep = sep - nf * (sep @ nf)
        lat = -com if com @ sep > 0 else com                                          # lateral = away from the septum
        v = ring - c; v = v - np.outer(v @ nf, nf)
        out["AL_idx"].append(int(np.argmax(v @ lat))); out["PM_idx"].append(int(np.argmin(v @ lat)))
    return out


# ---------------------------------------------------------------------------------------------- papillary muscles
PAP = dict(f_root=0.40, f_tip=0.68, off_deg=35.0, r_root=5.2, r_tip=3.2, tip_frac_of_radius=0.52, embed_mm=2.5)


def _wall_dist(b, ph, p0, d, maxd=60.0, step=0.5):
    for s in np.arange(0, maxd, step):
        if int(b.label_at(ph, p0 + d * s)[()]) not in (1, LABEL_PAP): return float(s)
    return maxd


def papillary(b: Bundle, man):
    """Place two papillary muscles per phase and return (labels_with_muscles, tracks).

    The Duke LV cavity has no separate papillary muscles (cavity solidity 0.96 in diastole; the systolic irregularity is
    trabeculation merged into the myocardium label), so muscles are *added*: only voxels that are LV cavity (label 1)
    become label 11, nothing in the myocardium label is changed, and each muscle starts in the wall (embedded) so it is
    connected to the myocardium by construction.
    """
    n = b.nphase; src = man["phases"]["source_pct"]; lms = man["landmarks_ras_mm_by_source_phase"]
    apex_src = np.array([lms[i]["Left Ventricle Apex"] for i in range(len(src))], float)
    ph_src = np.array(src) / 100.0
    apex = np.array([[np.interp(p / n, np.r_[ph_src, 1.0], np.r_[apex_src[:, k], apex_src[0, k]]) for k in range(3)] for p in range(n)])
    vol = b.vol.copy(); tracks = dict(root=[], tip=[], base_in=[], r_root=PAP["r_root"], r_tip=PAP["r_tip"], names=["anterolateral", "posteromedial"])
    mi = man["valves"]["mitral"]["interpolated"]
    off = np.radians(PAP["off_deg"])
    vox0 = b.origin
    for p in range(n):
        M = np.array(mi["centroid"][p]); A = apex[p]; a = unit(M - A); L = np.linalg.norm(M - A)
        lv, rv = b.centroid(p, 1), b.centroid(p, 2)
        sep = rv - lv; sep = unit(sep - a * (sep @ a)); lat = -sep
        post = np.array([0, -1.0, 0]); post = unit(post - a * (post @ a) - lat * (post @ lat))
        row_root, row_tip, row_in = [], [], []
        segs = []
        for sgn in (+1, -1):                                   # +1 antero-lateral, -1 postero-medial
            d = unit(post * np.cos(off) + sgn * lat * np.sin(off))
            cb = A + a * L * PAP["f_root"]; ct = A + a * L * PAP["f_tip"]
            wb = _wall_dist(b, p, cb, d); wt = _wall_dist(b, p, ct, d)
            root = cb + d * wb; tip = ct + d * (PAP["tip_frac_of_radius"] * wt)
            base_in = root + d * PAP["embed_mm"]
            row_root.append(root.tolist()); row_tip.append(tip.tolist()); row_in.append(base_in.tolist()); segs.append((base_in, tip))
        tracks["root"].append(row_root); tracks["tip"].append(row_tip); tracks["base_in"].append(row_in)
        # paint capsule voxels (only where the label is LV cavity)
        lo = np.floor((np.min([s for sg in segs for s in sg], 0) - 12 - vox0) / b.h).astype(int).clip(0)
        hi = np.ceil((np.max([s for sg in segs for s in sg], 0) + 12 - vox0) / b.h).astype(int)
        hi = np.minimum(hi, [b.nx, b.ny, b.nz])
        ii = np.stack(np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]), np.arange(lo[2], hi[2]), indexing="ij"), -1)
        P = ii * b.h + vox0
        sub = vol[p, lo[2]:hi[2], lo[1]:hi[1], lo[0]:hi[0]]                       # [z,y,x]
        subT = np.transpose(sub, (2, 1, 0))
        mask = np.zeros(subT.shape, bool)
        for (s0, s1) in segs:
            dv = s1 - s0; ll = dv @ dv
            t = np.clip(((P - s0) @ dv) / ll, 0, 1)
            dist = np.linalg.norm(P - (s0 + t[..., None] * dv), axis=-1)
            rad = PAP["r_root"] + (PAP["r_tip"] - PAP["r_root"]) * t
            mask |= dist <= rad
        paint = mask & (subT == 1)
        subT[paint] = LABEL_PAP
        vol[p, lo[2]:hi[2], lo[1]:hi[1], lo[0]:hi[0]] = np.transpose(subT, (2, 1, 0))
    return vol, tracks, apex


# ---------------------------------------------------------------------------------------------- main
def build(app_in: str, app_out: str):
    b = Bundle(app_in)                                     # v1 bundle (verifies the hash)
    man = json.load(open(os.path.join(app_in, "manifest.json")))
    assert man["version"] == 1, "input manifest must be the version-1 base bundle"
    curves, cinfo, flows = opening_curves(b)
    events = valve_events(curves)
    ao = aortic_cusps(man)
    mf = mitral_frames(man, b)
    vol2, tracks, apex = papillary(b, man)
    raw = vol2.tobytes(); sha = hashlib.sha256(raw).hexdigest()
    os.makedirs(app_out, exist_ok=True)
    with gzip.open(os.path.join(app_out, "labels4d.u8.gz"), "wb", compresslevel=9) as f: f.write(raw)
    m = dict(man); m["version"] = 2; m["data_sha256"] = sha
    m["labels"] = dict(man["labels"]); m["labels"]["11"] = dict(name="papillary_muscle", ja="乳頭筋（補完）", interpolated=False, provenance="supplemented",
                                                               note="Duke labelmap has no separate papillary muscles; added inside the LV cavity only (label 1 -> 11). Counts as LV cavity for volumes.")
    pv_comm = [float(x) for x in (np.array([0, 8, 16]) + 3.0)]
    m["structures_params"] = dict(
        generator="structures.js v1", rev=1,
        open_curve=dict(n=N_OPEN, reference_rr_s=T_REF, curves={k: [round(float(x), 4) for x in v] for k, v in curves.items()}, thresholds_flow_x_peak=OPEN_Q,
                        provenance="derived+supplemented", model=cinfo, crossings_10pct_open_pct_rr=events),
        aortic=dict(provenance="dataset", **ao),
        pulmonic=dict(provenance="supplemented", commissures=pv_comm, note="no pulmonic landmarks in the dataset: equally spaced commissures"),
        mitral=dict(provenance="derived", AL_idx=mf["AL_idx"], PM_idx=mf["PM_idx"], note="anterior leaflet faces the aortic annulus; antero-lateral commissure = ring point farthest from the septum"),
        papillary=dict(provenance="supplemented", params=PAP, tracks=tracks, label=LABEL_PAP),
    )
    json.dump(m, open(os.path.join(app_out, "manifest.json"), "w"), ensure_ascii=False)
    print("wrote", app_out, "events", {k: {a: [round(x, 1) for x in v] for a, v in e.items()} for k, e in events.items()})
    print("aortic commissures", ao["commissures"], "spread", ao["commissure_spread_idx"])
    return m


if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2])
