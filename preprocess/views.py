"""Standard transthoracic views planned from anatomical landmarks (review item 4).

Instead of fixed angles/distances every view is derived from structures that must appear in it:

 A4C   plane through LV apex, mitral-annulus centre and tricuspid-annulus centre
 A3C   plane through LV apex, mitral centre and aortic-annulus centre
 A2C   plane through the LV axis, 60 deg from A3C (ASE spacing), on the side away from the RV
 PLAX  the A3C plane, but scanned from the anterior chest (beam perpendicular to LV axis, apex on screen left)
 PSAX  planes perpendicular to the LV long axis (apex->mitral centre) at fractions of its length;
       aortic level: perpendicular to the aortic-annulus normal, 10 mm above the annulus
 SC4C  the A4C plane scanned from below (inferior -> superior beam), flagged "incomplete"
       (no liver/diaphragm in this heart-only model)

Screen conventions (ASE): image right = lateral axis ``e1``, depth = ``d``.
 A4C : LV on screen right.  A2C : anterior wall right.  A3C : aortic root right.
 PLAX: apex left, aortic root right, RV on top.  PSAX: patient Left on screen right, RV on top.

Pose = dict(p, e1, d): p = sector apex (probe face centre) in RAS mm.
All vectors are unit vectors in the RAS world of the bundle.
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from bundle import Bundle, sector_label_image, image_stats  # noqa: E402

POST = np.array([0, -1.0, 0])
ANT = -POST
SUP = np.array([0, 0, 1.0])
LEFT = np.array([-1.0, 0, 0])      # RAS: patient left is -x


def unit(v):
    return v / np.linalg.norm(v)


def rot(vec, axis, deg):
    t = np.radians(deg)
    axis = unit(axis)
    return vec * np.cos(t) + np.cross(axis, vec) * np.sin(t) + axis * axis.dot(vec) * (1 - np.cos(t))


def perp(v, a):
    return v - v.dot(a) * a


def exit_distance(b: Bundle, phase: int, c, direction, start=0.0, step=1.0, max_d=200.0, heart_labels=(1, 2, 3, 4, 5, 6, 7, 8)):
    """Distance from c along direction until the ray has left all heart labels (for >=6 mm)."""
    last_in, out_run = 0.0, 0.0
    d = start
    while d < max_d:
        l = b.label_at(phase, c + direction * d)
        if l in heart_labels:
            last_in, out_run = d, 0.0
        else:
            out_run += step
            if out_run >= 6.0 and last_in > 0:
                break
        d += step
    return last_in


def plan_views(b: Bundle, valves: dict, phase: int = 0, depth: float = 160.0) -> dict:
    lm = b.m["landmarks_ras_mm_by_source_phase"][0]
    A = np.array(lm["Left Ventricle Apex"], float)
    M = np.array(valves["mitral"]["interpolated"]["centroid"][phase], float)
    T = np.array(valves["tricuspid"]["interpolated"]["centroid"][phase], float)
    Ao = np.array(valves["aortic"]["interpolated"]["centroid"][phase], float)
    Ao_n = unit(np.array(valves["aortic"]["interpolated"]["normal"][phase], float))
    a = unit(M - A)                                       # LV long axis, apex -> base
    Ll = float(np.linalg.norm(M - A))
    info = dict(lv_long_axis_mm=Ll, apex=A.tolist(), mitral=M.tolist(), tricuspid=T.tolist(), aortic=Ao.tolist())

    # in-plane lateral reference: from RV side toward LV side, in the 4-chamber plane
    e4 = unit(perp(M - T, a))                              # tricuspid -> mitral (toward LV), perp to axis
    n4 = unit(np.cross(a, e4))
    # 3C plane angle about the axis, measured from the 4C lateral axis
    dAo = perp(Ao - A, a)
    th3 = float(np.degrees(np.arctan2(dAo.dot(n4), dAo.dot(e4))))
    th3 = th3 % 180.0                                       # a plane has no direction: use 0..180
    info["theta_3C_deg"] = th3

    def lateral(theta):
        return unit(rot(e4, a, theta))

    V = {}
    # ---------- apical views: probe 18 mm beyond the apex, beam along the LV axis
    p_apex = A - 18.0 * a
    V["A4C"] = dict(p=p_apex, e1=e4, d=a)
    e3 = lateral(th3)
    if e3.dot(Ao - A) < 0:
        e3 = -e3                                           # aortic root on screen right
    V["A3C"] = dict(p=p_apex, e1=e3, d=a)
    e2 = lateral(th3 + 60.0)
    # anterior wall on screen right
    if e2.dot(ANT) < 0:
        e2 = -e2
    V["A2C"] = dict(p=p_apex, e1=e2, d=a)
    info["theta_2C_deg"] = th3 + 60.0

    # ---------- PLAX: 3C plane scanned from anterior chest
    plane_n = unit(np.cross(a, e3))
    # in-plane unit vector perpendicular to the LV axis, pointing posterior
    dp = unit(perp(POST, a))
    dp = unit(dp - dp.dot(plane_n) * plane_n)
    e_plax = unit(np.cross(plane_n, dp))                   # candidate screen-right
    if e_plax.dot(a) < 0:                                  # apex on screen left -> screen right = toward base
        e_plax = -e_plax
        # keep right-handed relation: e1 x d = elevation; sign only fixes mirror
    C = A + 0.62 * (Ao - A)                                # probe over the mid/basal LV so that apex and aortic root both fit the sector
    dist = exit_distance(b, phase, C, -dp)
    V["PLAX"] = dict(p=C - dp * (dist + 38.0), e1=e_plax, d=dp)

    # ---------- parasternal short axis (planes perpendicular to the LV axis)
    def psax(c, normal, name):
        d_ = unit(perp(POST, normal))
        e_ = unit(np.cross(d_, normal))
        if e_.dot(LEFT) < 0:
            e_ = -e_
        dist_ = exit_distance(b, phase, c, -d_)
        V[name] = dict(p=c - d_ * (dist_ + 20.0), e1=e_, d=d_)
        V[name]["plane_normal"] = normal

    # centre of the LV cavity at the level (in-plane)
    def level_centre(c0, n):
        P = np.array([c0 + (i * 1.0 - 40) * unit(np.cross(n, [1, 0, 0])) + (j * 1.0 - 40) * unit(np.cross(n, unit(np.cross(n, [1, 0, 0]))))
                      for i in range(81) for j in range(81)])
        lab = b.label_at(phase, P)
        m = lab == 1
        return P[m].mean(0) if m.sum() > 20 else c0

    for nm, f in (("PSAX_MV", None), ("PSAX_PM", 0.5), ("PSAX_AP", 0.2)):
        if nm == "PSAX_MV":
            c0 = M - 14.0 * a                               # below the annulus at leaflet-tip level (mitral leaflets are ~15 mm long)
        else:
            c0 = A + f * Ll * a
        psax(level_centre(c0, a), a, nm)
    # aortic-valve level: perpendicular to the aortic root axis, 10 mm above the annulus
    psax(Ao + 10.0 * Ao_n, Ao_n, "PSAX_AV")

    # ---------- subcostal 4C: the A4C plane scanned from below
    d_ideal = unit(SUP + POST)
    ds_ = unit(perp(d_ideal, unit(np.cross(a, e4))))        # in-plane direction closest to superior-posterior
    e_sc = unit(np.cross(unit(np.cross(a, e4)), ds_))
    if e_sc.dot(LEFT) < 0:
        e_sc = -e_sc
    Ch = (A + M + T) / 3.0
    dist = exit_distance(b, phase, Ch, -ds_)
    V["SC4C"] = dict(p=Ch - ds_ * (dist + 20.0), e1=e_sc, d=ds_)

    names = dict(
        A4C="心尖部四腔像", A2C="心尖部二腔像", A3C="心尖部三腔像(長軸)", PLAX="傍胸骨左室長軸像",
        PSAX_AP="傍胸骨短軸：心尖部", PSAX_PM="傍胸骨短軸：乳頭筋レベル", PSAX_MV="傍胸骨短軸：僧帽弁レベル",
        PSAX_AV="傍胸骨短軸：大動脈弁レベル", SC4C="心窩部四腔像")
    out = {}
    for k, v in V.items():
        out[k] = dict(name_ja=names[k], p=[round(float(x), 2) for x in v["p"]],
                      e1=[round(float(x), 4) for x in unit(v["e1"])], d=[round(float(x), 4) for x in unit(v["d"])],
                      depth_mm=depth if k not in ("PLAX", "SC4C") else 180.0, half_deg=50.0 if k == "PLAX" else 45.0)
    return out, info


# --------------------------------------------------------------------- acceptance criteria
LAB = dict(LV=1, RV=2, LA=3, RA=4, MYO=5, WALL=6, AO=7, PA=8)


def check_view(name: str, st: dict) -> list[str]:
    """Return list of failed criteria (empty = pass) for one view given image_stats()."""
    f = []
    A = lambda l: st[l]["area"]
    X = lambda l: st[l]["x"]
    Y = lambda l: st[l]["y"]
    if name == "A4C":
        for n in ("LV", "RV", "LA", "RA"):
            if A(LAB[n]) < 400: f.append(f"{n} area {A(LAB[n]):.0f} < 400")
        if not f:
            if not X(LAB["LV"]) > X(LAB["RV"]): f.append("LV not right of RV")
            if not Y(LAB["LA"]) > Y(LAB["LV"]): f.append("LA not deeper than LV")
            if not Y(LAB["RA"]) > Y(LAB["RV"]): f.append("RA not deeper than RV")
            if not X(LAB["LA"]) > X(LAB["RA"]): f.append("LA not right of RA")
    elif name == "A2C":
        for n in ("LV", "LA"):
            if A(LAB[n]) < 400: f.append(f"{n} area too small")
        if A(LAB["RV"]) > 0.08 * A(LAB["LV"]): f.append("RV visible in 2C")
        if A(LAB["RA"]) > 0.08 * A(LAB["LV"]): f.append("RA visible in 2C")
        if A(LAB["LV"]) > 0 and A(LAB["LA"]) > 0 and not Y(LAB["LA"]) > Y(LAB["LV"]): f.append("LA not deeper than LV")
    elif name == "A3C":
        for n in ("LV", "LA", "AO"):
            if A(LAB[n]) < 150: f.append(f"{n} area too small")
        if not f and not X(LAB["AO"]) > X(LAB["LA"]): f.append("aorta not right of LA")
        if A(LAB["RV"]) > 0.45 * A(LAB["LV"]): f.append("too much RV in 3C")
    elif name == "PLAX":
        for n in ("RV", "LV", "LA", "AO"):
            if A(LAB[n]) < 150: f.append(f"{n} area too small")
        if not f:
            if not Y(LAB["RV"]) < Y(LAB["LV"]): f.append("RV not shallower than LV")
            if not Y(LAB["LA"]) > Y(LAB["AO"]): f.append("LA not deeper than aorta")
            if not X(LAB["AO"]) > X(LAB["LV"]): f.append("aorta not right of LV")
    elif name in ("PSAX_AP", "PSAX_PM", "PSAX_MV"):
        for n in ("LV", "MYO"):
            if A(LAB[n]) < 150: f.append(f"{n} area too small")
        if A(LAB["RV"]) < 100: f.append("RV missing")
        if not f:
            if not Y(LAB["RV"]) < Y(LAB["LV"]): f.append("RV not anterior (shallower) to LV")
            if not X(LAB["RV"]) < X(LAB["LV"]): f.append("RV not on screen left of LV")
    elif name == "PSAX_AV":
        for n in ("AO", "LA"):
            if A(LAB[n]) < 100: f.append(f"{n} area too small")
        if A(LAB["RV"]) < 100: f.append("RVOT missing")
        if not f:
            if not Y(LAB["LA"]) > Y(LAB["AO"]): f.append("LA not deeper than aorta")
            if not Y(LAB["RV"]) < Y(LAB["AO"]): f.append("RVOT not shallower than aorta")
    elif name == "SC4C":
        for n in ("LV", "RV", "LA", "RA"):
            if A(LAB[n]) < 400: f.append(f"{n} area too small")
    return f


if __name__ == "__main__":
    bdir, vpath = sys.argv[1], sys.argv[2]
    b = Bundle(bdir)
    valves = json.load(open(vpath))
    views, info = plan_views(b, valves)
    print(json.dumps(info, indent=1))
    for k, v in views.items():
        ds = 0.8
        lab, th, r = sector_label_image(b, 0, v, v["depth_mm"], v["half_deg"], 129, ds)
        st = image_stats(lab, th, r, ds)
        fails = {}
        for ph in range(b.nphase):
            lab, th, r = sector_label_image(b, ph, v, v["depth_mm"], v["half_deg"], 129, ds)
            ff = check_view(k, image_stats(lab, th, r, ds))
            if ff: fails[ph] = ff
        print(k, "ED:", check_view(k, st) or "ok", "| failing phases of 30:", fails if fails else "none")
