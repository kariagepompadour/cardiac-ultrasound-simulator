"""Data / preprocessing regression tests.   Run:  python3 -m pytest tests/test_data.py -v
Needs the built bundle in app/data (python3 preprocess/assemble.py ...) and, for the source-data tests,
data_src/duke/pm0008 (symlink to the downloaded Duke case; skipped when absent)."""
import copy, gzip, json, os, shutil, sys, tempfile
import numpy as np, pytest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "preprocess"))
from bundle import Bundle, BundleError, sector_label_image, image_stats
import dukeio, annulus4d, views as V
from dukeio import FrameInfo, DukeDataError, select_timeline, read_landmarks

APP = os.path.join(ROOT, "app", "data")
CASE = os.path.join(ROOT, "data_src", "duke", "pm0008")
need_case = pytest.mark.skipif(not os.path.isdir(CASE), reason="source case not available")

@pytest.fixture(scope="module")
def b(): return Bundle(APP)
@pytest.fixture(scope="module")
def man(): return json.load(open(os.path.join(APP, "manifest.json")))

def frame(ph, tag="2.000", ref=False):
    return FrameInfo(case="t", path=f"t_g{ph:03d}_s{tag}.nii.gz", phase_pct=ph, spacing_tag=tag, is_ref=ref)

# ---- 1. coordinate system / left-right ------------------------------------------------------------------
def _markup(cs, pts):
    return {"markups": [{"coordinateSystem": cs, "controlPoints": [{"label": k, "position": list(v)} for k, v in pts.items()]}]}
def test_lps_to_ras_flip(tmp_path):
    p = tmp_path / "m.json"; p.write_text(json.dumps(_markup("LPS", {"a": (10, 20, 30)})))
    assert np.allclose(read_landmarks(str(p))["a"], (-10, -20, 30))
def test_ras_unchanged_and_unknown_rejected(tmp_path):
    p = tmp_path / "m.json"; p.write_text(json.dumps(_markup("RAS", {"a": (10, 20, 30)})))
    assert np.allclose(read_landmarks(str(p))["a"], (10, 20, 30))
    p.write_text(json.dumps(_markup("", {"a": (1, 2, 3)})))
    with pytest.raises(DukeDataError): read_landmarks(str(p))
def test_landmarks_lie_in_expected_labels(b, man):
    """After LPS->RAS each landmark must be within 2 mm of its expected structure (a flipped x/y would be >30 mm off)."""
    lm = man["landmarks_ras_mm_by_source_phase"][0]          # source phase 0
    def dist(k, labs):
        idx = np.argwhere(np.isin(b.vol[0], labs))[:, ::-1] * b.h + b.origin
        return float(np.linalg.norm(idx - np.array(lm[k]), axis=1).min())
    assert dist("Left Ventricle Apex", (1, 5)) < 2
    assert dist("Left Ventricle Base", (1, 5)) < 2
    assert dist("Inferior Vena Cava Ostium Centroid", (4,)) < 2
    assert dist("Aortic Commissure (1)", (7,)) < 2
    assert dist("Tricuspid Valve Centroid", (2, 4)) < 2
    flipped = {k: (-v[0], -v[1], v[2]) for k, v in lm.items()}
    idx = np.argwhere(np.isin(b.vol[0], (1, 5)))[:, ::-1] * b.h + b.origin
    assert np.linalg.norm(idx - np.array(flipped["Left Ventricle Apex"]), axis=1).min() > 20   # the test would catch a flip
def test_left_right_orientation(b):
    """In RAS the patient's LV must be at smaller x (more Left) than the RV."""
    assert b.centroid(0, 1)[0] < b.centroid(0, 2)[0]
    assert b.centroid(0, 3)[0] < b.centroid(0, 4)[0]          # LA left of RA
    assert b.centroid(0, 7)[2] > b.centroid(0, 1)[2] - 5      # aorta not below LV centroid

# ---- 2. affine / shape ------------------------------------------------------------------------------
@need_case
def test_source_affine_and_shape_uniform():
    r = dukeio.timeline_report(dukeio.scan_case(CASE))
    assert r["same_affine"] and r["same_shape"] and not r["duplicates"]
@need_case
def test_voxel_volume_from_affine():
    f = [x for x in dukeio.scan_case(CASE) if not x.is_ref][0]
    assert abs(f.voxel_volume_mm3 - abs(np.linalg.det(f.affine[:3, :3]))) < 1e-6
    assert np.allclose(sorted(f.voxel_mm), sorted(np.linalg.norm(f.affine[:3, :3], axis=0)), atol=1e-6)
def test_voxel_volume_anisotropic_synthetic():
    A = np.diag([0.5, 0.4, 2.0, 1.0]); A[0, 0] = -0.5          # flipped axis: |det| must still be positive
    assert abs(dukeio.voxel_volume(A) - 0.4) < 1e-9

def test_common_grid_resampling_preserves_physical_position():
    """A block placed at a known world position must land at the same world position after resampling to another grid."""
    aff_a = np.diag([0.5, 0.5, 2.0, 1.0]); aff_a[:3, 3] = [10, 20, 30]
    aff_b = np.diag([1.0, 1.0, 1.0, 1.0]); aff_b[:3, 3] = [8, 18, 28]
    a = np.zeros((40, 40, 20), np.uint8); a[10:20, 10:20, 5:10] = 3              # voxel centres: world x 15..19.5, y 25..29.5, z 40..48
    out = dukeio.to_common_grid(a, aff_a, aff_b, (20, 20, 40))
    idx = np.argwhere(out == 3); w = idx @ aff_b[:3, :3].T + aff_b[:3, 3]
    assert abs(w[:, 0].min() - 15) <= 1.0 and abs(w[:, 0].max() - 19.5) <= 1.0 and abs(w[:, 2].min() - 40) <= 1.0 and abs(w[:, 2].max() - 48) <= 1.0   # within half a source voxel (z slab is 2 mm)
    vol_a = (a == 3).sum() * 0.5 * 0.5 * 2.0; vol_b = (out == 3).sum() * 1.0
    assert abs(vol_b - vol_a) / vol_a < 0.15                                    # physical volume conserved (voxel-size aware)
    flipped = dukeio.to_common_grid(a, aff_a, np.diag([-1.0, 1, 1, 1]) + np.diag([0, 0, 0, 0]), (20, 20, 40))
    assert flipped.shape == (20, 20, 40)

# ---- 3. phase order / duplicates / gaps ---------------------------------------------------------------
def test_timeline_ok_sorted():
    fr = [frame(p) for p in (30, 0, 90, 10, 20, 40, 50, 60, 70, 80)]
    assert [f.phase_pct for f in select_timeline(fr)] == list(range(0, 100, 10))
def test_timeline_duplicate_raises():
    fr = [frame(p) for p in range(0, 100, 10)] + [frame(30, "1.000")]
    with pytest.raises(DukeDataError, match="duplicate"): select_timeline(fr)
    assert len(select_timeline(fr, spacing_tag="2.000")) == 10  # explicit choice resolves it
def test_timeline_gap_raises():
    fr = [frame(p) for p in range(0, 100, 10) if p != 50]
    with pytest.raises(DukeDataError, match="missing"): select_timeline(fr)
def test_ref_frame_excluded_and_phase100_excluded():
    fr = [frame(p) for p in range(0, 100, 10)] + [frame(75, "0.500", ref=True), frame(100)]
    assert [f.phase_pct for f in select_timeline(fr)] == list(range(0, 100, 10))

# ---- 4. cycle boundary continuity + volumes ----------------------------------------------------------
def dice(a, c):
    s = a.sum() + c.sum(); return 2 * (a & c).sum() / s if s else 1.0
def test_cycle_boundary_not_worse_than_interior(b):
    step = [dice(b.vol[i] == 1, b.vol[(i + 1) % b.nphase] == 1) for i in range(b.nphase)]
    assert step[-1] >= min(step) - 1e-9 and step[-1] > 0.9     # 29 -> 0 is an ordinary step
    for l in (1, 2, 3, 4, 5, 7, 8):
        assert dice(b.vol[-1] == l, b.vol[0] == l) > 0.85, l
def test_lv_volume_and_ef(b):
    v = np.array([b.volume_ml(p, 1) + b.volume_ml(p, 11) for p in range(b.nphase)])   # cavity = label 1 + supplemented papillary (11)
    edv, esv = v.max(), v.min(); ef = (edv - esv) / edv
    assert 80 < edv < 200 and 20 < esv < 80 and 0.5 < ef < 0.85
    assert np.argmax(v) in (0, 1, 2, b.nphase - 1, b.nphase - 2) # ED near the R wave
def test_lv_volume_matches_source_phases(b, man):
    """Interpolated bundle must hit the source volumes at source phases (within resampling error)."""
    for pct in man["phases"]["source_pct"]:
        v = b.volume_ml(b.source_phase_index(pct), 1) + b.volume_ml(b.source_phase_index(pct), 11)
        assert 20 < v < 200
    vv = lambda pct: b.volume_ml(b.source_phase_index(pct), 1) + b.volume_ml(b.source_phase_index(pct), 11)
    ed, es = vv(0), vv(40)
    assert abs(ed - 122.6) < 4 and abs(es - 35.7) < 4          # pm0008 values from the source CT (Phase 0 audit)
def test_myocardial_volume_stable(b):
    v = np.array([b.volume_ml(p, 5) for p in range(b.nphase)])
    assert v.min() > 60 and (v.max() - v.min()) / v.mean() < 0.25
    assert np.abs(np.diff(np.r_[v, v[0]])).max() / v.mean() < 0.08   # no jumps between frames

# ---- 5. valves ---------------------------------------------------------------------------------------
@pytest.mark.parametrize("name,up,down", [("mitral", 3, 1), ("aortic", 1, 7), ("tricuspid", 4, 2), ("pulmonic", 2, 8)])
def test_annulus_normal_continuity_and_flow(b, man, name, up, down):
    v = man["valves"][name]["interpolated"]; n = len(v["normal"])
    N = np.array(v["normal"]); C = np.array(v["centroid"])
    assert np.allclose(np.linalg.norm(N, axis=1), 1, atol=1e-3)
    ang = [annulus4d.angle_deg(N[i], N[(i + 1) % n]) for i in range(n)]       # includes 29 -> 0
    assert max(ang) < 20, (name, max(ang))
    for p in range(n):                                          # points along flow: upstream centroid -> downstream centroid
        d = b.centroid(p, down) - b.centroid(p, up)
        assert np.dot(N[p], d / np.linalg.norm(d)) > 0.2, (name, p)
    R = np.array(v["ring"]); assert R.shape[1:] == (24, 3)
def test_annulus_sign_unified_across_valves(man):
    """Phase 0 had flipped normals for mitral / tricuspid / pulmonic; all four must now follow flow."""
    for k in ("mitral", "aortic", "tricuspid", "pulmonic"):
        assert "flow" in man["valves"][k]

# ---- 6. standard views --------------------------------------------------------------------------------
KNOWN_FAIL = {}   # filled from the documented limitations only
@pytest.fixture(scope="module")
def vv(b, man):
    return V.plan_views(b, man["valves"], 0)[0]
@pytest.mark.parametrize("name", ["A4C", "A2C", "A3C", "PLAX", "PSAX_AV", "PSAX_MV", "PSAX_PM", "PSAX_AP"])
def test_standard_view_at_end_diastole(b, vv, name):
    v = vv[name]; ds = 0.8
    lab, th, r = sector_label_image(b, 0, v, v["depth_mm"], v["half_deg"], 129, ds)
    assert V.check_view(name, image_stats(lab, th, r, ds)) == []
def test_views_have_status_text(man):
    for k, v in man["views"].items(): assert v["status_ja"]
    assert "未完成" in man["views"]["SC4C"]["status_ja"]
def test_probe_pose_orthonormal(man):
    for k, v in man["views"].items():
        p, e, d = map(np.array, (v["p"], v["e1"], v["d"]))
        assert abs(np.linalg.norm(e) - 1) < 1e-3 and abs(np.linalg.norm(d) - 1) < 1e-3 and abs(e @ d) < 1e-3, k

# ---- 7. SDF / labels ---------------------------------------------------------------------------------
def test_labels_9_10_excluded_with_reason(man):
    ex = man["labels_not_interpolated"]; assert {str(k) for k in (ex if isinstance(ex, dict) else {x["id"]: 1 for x in ex})} >= {"9", "10"}
def test_sdf_cache_identity_changes():
    import sdf4d
    base = sdf4d.cache_meta("abc", 1, ((0, 1), (0, 1), (0, 1)), (1, 1, 2), 2)
    k0 = sdf4d.meta_key(base)
    for mod in (dict(src_sha="abd"), dict(label=2), dict(roi=((0, 2), (0, 1), (0, 1))), dict(sampling=(1, 1, 1)), dict(pool=1)):
        args = dict(src_sha="abc", label=1, roi=((0, 1), (0, 1), (0, 1)), sampling=(1, 1, 2), pool=2); args.update(mod)
        assert sdf4d.meta_key(sdf4d.cache_meta(args["src_sha"], args["label"], args["roi"], args["sampling"], args["pool"])) != k0, mod
    assert "algo" in json.dumps(base).lower() or "version" in json.dumps(base).lower()
def test_sdf_roundtrip_two_balls():
    import sdf4d
    z, y, x = np.mgrid[:40, :40, :40]
    m = ((x - 12) ** 2 + (y - 20) ** 2 + (z - 20) ** 2 < 64) | ((x - 28) ** 2 + (y - 20) ** 2 + (z - 20) ** 2 < 36)
    s = sdf4d.sdf_of_mask(m, (1, 1, 1)); assert ((s < 0) == m).mean() > 0.995

# ---- 8. load error handling --------------------------------------------------------------------------
def _copy_bundle(tmp):
    shutil.copytree(APP, tmp, dirs_exist_ok=True); return tmp
def test_missing_manifest(tmp_path):
    with pytest.raises(BundleError): Bundle(str(tmp_path))
def test_truncated_data_detected(tmp_path):
    d = _copy_bundle(str(tmp_path / "x")); raw = gzip.open(os.path.join(d, "labels4d.u8.gz")).read()
    with gzip.open(os.path.join(d, "labels4d.u8.gz"), "wb") as f: f.write(raw[:-1000])
    with pytest.raises(BundleError, match="length"): Bundle(d)
def test_corrupted_data_detected(tmp_path):
    d = _copy_bundle(str(tmp_path / "x")); raw = bytearray(gzip.open(os.path.join(d, "labels4d.u8.gz")).read())
    raw[len(raw) // 2] ^= 3
    with gzip.open(os.path.join(d, "labels4d.u8.gz"), "wb") as f: f.write(bytes(raw))
    with pytest.raises(BundleError, match="sha256"): Bundle(d)


# ------------------------------------------------------------------ Phase 2: papillary muscles (label 11)
def test_papillary_only_replaces_cavity_and_touches_myocardium(b, man):
    import scipy.ndimage as ndi
    assert man["labels"]["11"]["name"] == "papillary_muscle"
    for p in range(0, b.nphase, 3):
        pm = b.vol[p] == 11
        assert 800 < pm.sum() < 12000                                    # 0.8-12 mL: plausible total papillary volume
        dil = ndi.binary_dilation(pm, iterations=2)
        touch = (dil & (b.vol[p] == 5)).sum()
        assert touch > 0.2 * pm.sum() ** (2 / 3)                          # embedded in / attached to the myocardium
        lab, n = ndi.label(pm)
        assert n >= 2                                                     # two muscles (AL / PM), no bridging mass
        sizes = np.bincount(lab.ravel())[1:]
        assert sorted(sizes)[-2] > 0.15 * sizes.sum()                     # both muscles present
