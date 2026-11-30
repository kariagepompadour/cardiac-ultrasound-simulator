"""Phase 3 data-pipeline tests: registration metrics of the shipped thorax, NIfTI reader, case fetcher (zip + HTTP Range), case ranking, and the real-CT ingest pipeline
(exercised end-to-end on a synthetic TotalSegmentator-style fixture; NO real CT is used anywhere in this test suite)."""
import gzip, hashlib, http.server, io, json, os, re, subprocess, sys, threading, zipfile
import numpy as np
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "preprocess")); sys.path.insert(0, os.path.join(ROOT, "preprocess", "thorax"))
APP = os.path.join(ROOT, "app", "data")
SYN = os.path.join(ROOT, "app", "data_synthetic_thorax")   # deterministic synthetic thorax (tests designed on it)
REAL = APP                                                    # shipped thorax (real TotalSegmentator case, see thorax_manifest.json)
import nifti_min, fetch_totalseg_case as F  # noqa: E402
import verify_registration as V  # noqa: E402


def test_thorax_bundle_sha_and_provenance():
    m = json.load(open(f"{SYN}/thorax_manifest.json")); raw = gzip.open(f"{SYN}/thorax.u8.gz").read()
    assert hashlib.sha256(raw).hexdigest() == m["data_sha256"]; g = m["grid"]; assert len(raw) == g["nx"] * g["ny"] * g["nz"]
    assert m["provenance"] in ("synthetic_placeholder", "totalsegmentator_v2"); assert "views" in m and len(m["views"]) == 11
    if m["provenance"] == "synthetic_placeholder": assert "NOT derived from a CT" in m["notice_en"] and "CT由来ではない" in m["notice_ja"]


def test_heart_bundle_unchanged_by_thorax_work():
    man = json.load(open(f"{APP}/manifest.json")); assert hashlib.sha256(gzip.open(f"{APP}/labels4d.u8.gz").read()).hexdigest() == man["data_sha256"]


@pytest.fixture(scope="module")
def reg():
    return V.metrics(APP, SYN)


def test_registration_no_overlap_over_the_cycle(reg):
    assert reg["heart_overlap_voxels_per_phase_max"] == 0, "Duke heart (30 phases) must not penetrate lung / bone / liver / skin of the thorax"
    d = reg["min_distance_heart_to_mm"]; assert d["lung"] >= 4 and d["bone"] >= 8 and d["liver"] >= 8 and d["diaphragm"] >= 8 and d["skin"] >= 20


def test_registration_continuity(reg):
    assert reg["aorta_junction_gap_mm"] <= 2.5, "ascending aorta continues into the thoracic aorta"
    assert reg["ivc_ra_gap_mm_max_over_phases"] <= 1.5, "IVC reaches the RA in every phase"
    assert reg["liver_touching_diaphragm_frac"] == 1.0 and reg["diaphragm_voxels"] > 5000


def test_registration_geometry(reg):
    assert 30 <= reg["apex_to_skin_mm_along_long_axis"] <= 90; assert 20 <= reg["heart_to_sternum_min_mm"] <= 60
    ax = np.array(reg["lv_long_axis_ras"]); assert abs(np.linalg.norm(ax) - 1) < 1e-3 and ax[0] < 0 and ax[1] > 0 and ax[2] < 0, "long axis points to the left-anterior-inferior apex"


def test_nifti_roundtrip_and_nibabel(tmp_path):
    a = (np.random.RandomState(1).rand(7, 9, 5) * 100).astype(np.int16); A = np.diag([1.5, 1.5, 2.0, 1]); A[:3, 3] = [-10, 20, 30]; f = str(tmp_path / "x.nii.gz"); nifti_min.write(f, a, A)
    b, B = nifti_min.read(f); assert (a == b).all() and np.allclose(A, B)
    try:
        import nibabel as nib
    except ImportError:
        return
    n = nib.load(f); assert (np.asarray(n.dataobj) == a).all() and np.allclose(n.affine, A)


def _mock_zip(path):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("meta.csv", "image_id;age\ns0001;50\ns0002;60\n")
        for c in ("s0001", "s0002"):
            z.writestr(f"{c}/ct.nii.gz", b"CT" * 5000); z.writestr(f"{c}/segmentations/heart_ventricle_left.nii.gz", os.urandom(3000)); z.writestr(f"{c}/segmentations/rib_left_3.nii.gz", b"x" * 100); z.writestr(f"{c}/segmentations/kidney_left.nii.gz", b"k")


def test_fetch_local_zip_only_needed_files(tmp_path):
    z = str(tmp_path / "t.zip"); _mock_zip(z); src = F.Src(zip_path=z); ents = F.central_directory(src); assert len(ents) == 9
    out = tmp_path / "o"; want = [e for e in ents if e["name"].startswith("s0002/") and os.path.basename(e["name"]).replace(".nii.gz", "") in F.NEEDED + ["ct"]]
    for e in want: F.extract(src, e, str(out / e["name"]))
    assert (out / "s0002/ct.nii.gz").read_bytes() == b"CT" * 5000 and not (out / "s0002/segmentations/kidney_left.nii.gz").exists() and not (out / "s0001").exists()


def test_fetch_http_range(tmp_path):
    z = str(tmp_path / "t.zip"); _mock_zip(z); data = open(z, "rb").read(); hits = []
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(s):
            m = re.match(r"bytes=(\d+)-(\d+)", s.headers.get("Range", "")); a, b = int(m[1]), min(int(m[2]), len(data) - 1); hits.append(b - a + 1)
            s.send_response(206); s.send_header("Content-Range", f"bytes {a}-{b}/{len(data)}"); s.send_header("Content-Length", str(b - a + 1)); s.end_headers(); s.wfile.write(data[a:b + 1])
        def log_message(*a): pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        src = F.Src(url=f"http://127.0.0.1:{srv.server_port}/x.zip"); ents = F.central_directory(src); e = [x for x in ents if x["name"] == "s0001/ct.nii.gz"][0]; F.extract(src, e, str(tmp_path / "ct"))
    finally: srv.shutdown()
    assert (tmp_path / "ct").read_bytes() == b"CT" * 5000 and sum(hits) < len(data) * 3


@pytest.fixture(scope="module")
def fake_ingest(tmp_path_factory):
    d = tmp_path_factory.mktemp("fake"); case = d / "case" / "s9999"; out = d / "out"
    subprocess.run([sys.executable, os.path.join(ROOT, "tests/tools/make_fake_ts_case.py"), APP, SYN, str(case)], check=True, capture_output=True)
    r = subprocess.run([sys.executable, os.path.join(ROOT, "preprocess/thorax/ingest_totalseg.py"), "--case", str(case), "--app", APP, "--out", str(out), "--case-id", "s9999-FIXTURE"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    return out, r.stdout


def test_ingest_registers_a_rotated_scaled_case(fake_ingest):
    out, log = fake_ingest; m = json.load(open(out / "thorax_manifest.json")); reg = m["registration"]
    assert m["provenance"] == "totalsegmentator_v2" and m["source"]["license"] == "CC BY 4.0" and "not a single patient" in m["registration"]["note"]
    assert abs(reg["scale"] - 1 / 1.05) < 0.06, reg["scale"]; assert reg["heart_mask_overlap_score"] > 0.8, reg["heart_mask_overlap_score"]; assert reg["overlap_points_after"] == 0


def test_ingest_output_is_a_valid_thorax_and_matches_the_source(fake_ingest):
    out, _ = fake_ingest; ref = json.load(open(f"{SYN}/thorax_manifest.json")); g = json.load(open(out / "thorax_manifest.json"))["grid"]
    a = np.frombuffer(gzip.open(f"{SYN}/thorax.u8.gz").read(), np.uint8); b = np.frombuffer(gzip.open(out / "thorax.u8.gz").read(), np.uint8); assert a.shape == b.shape
    for lab, tol in ((26, 0.85), (27, 0.85), (31, 0.7)):
        A, B = a == lab, b == lab; assert 2 * (A & B).sum() / (A.sum() + B.sum()) > tol, lab
    m = V.metrics(APP, str(out)); assert m["heart_overlap_voxels_per_phase_max"] == 0 and m["ivc_ra_gap_mm_max_over_phases"] <= 1.5 and m["aorta_junction_gap_mm"] <= 3.0


def test_ingest_aborts_when_a_single_label_has_a_different_affine(fake_ingest, tmp_path):
    """Phase 3.2: every NIfTI label is checked against the CT grid individually; one shifted mask must abort the build (no silent resampling / misalignment)."""
    import shutil
    out, _ = fake_ingest; case = out.parent / "case" / "s9999"; bad = tmp_path / "case"; shutil.copytree(case, bad)
    a, A = nifti_min.read(str(bad / "segmentations" / "rib_left_5.nii.gz")); A2 = A.copy(); A2[:3, 3] += [3.0, 0, 0]; nifti_min.write(str(bad / "segmentations" / "rib_left_5.nii.gz"), a.astype(np.uint8), A2)
    r = subprocess.run([sys.executable, os.path.join(ROOT, "preprocess/thorax/ingest_totalseg.py"), "--case", str(bad), "--app", APP, "--out", str(tmp_path / "o"), "--case-id", "bad"], capture_output=True, text=True)
    assert r.returncode == 1 and "ABORT" in r.stdout and "rib_left_5" in r.stdout, r.stdout + r.stderr
    b2 = tmp_path / "case2"; shutil.copytree(case, b2); a, A = nifti_min.read(str(b2 / "segmentations" / "liver.nii.gz")); nifti_min.write(str(b2 / "segmentations" / "liver.nii.gz"), a[:-2].astype(np.uint8), A)     # shape mismatch
    r = subprocess.run([sys.executable, os.path.join(ROOT, "preprocess/thorax/ingest_totalseg.py"), "--case", str(b2), "--app", APP, "--out", str(tmp_path / "o2"), "--case-id", "bad2"], capture_output=True, text=True)
    assert r.returncode == 1 and "liver" in r.stdout, r.stdout + r.stderr


def test_ingest_reports_pre_overwrite_overlap_coverage_bridges_and_connectivity(fake_ingest):
    out, _ = fake_ingest; m = json.load(open(out / "thorax_manifest.json")); ev = m["registration"]["overlap_before_overwrite"]
    for k in ("lung_left", "lung_right", "ribs", "sternum", "cartilage", "liver", "vertebrae", "outside_body", "any_forbidden"): assert set(ev[k]) >= {"max", "mean", "union"}, k
    assert len(ev["any_forbidden"]["per_phase"]) >= 5 and "min_distance_mm" in ev and "apex" in ev
    assert all(v["shape_ok"] and v["affine_ok"] for v in m["input_checks"].values()) and m["fov"]["extruded_voxels"] == 0 and 0 < m["fov"]["thorax_box_fraction_inside_ct_fov"] <= 1
    for name, b in m["bridges"].items():                                  # a bridging tube may only replace soft tissue; anything else is counted as blocked, never overwritten
        assert set(b["replaced_labels"]) <= {"21", "22", "27", "28", "32", "33"}, (name, b["replaced_labels"]); assert b["blocked_voxels"] >= 0 and b["written"] >= 0
    assert set(m["vessel_connectivity_final"]) == {"ivc", "aorta"} and m["coverage"]["heart_min_margin_to_fov_mm"]


def test_case_ranking_prefers_the_matching_heart(tmp_path):
    sys.path.insert(0, os.path.join(ROOT, "preprocess", "thorax")); import choose_totalseg_case as C
    man = json.load(open(f"{APP}/manifest.json")); g = man["grid"]; raw = np.frombuffer(gzip.open(f"{APP}/labels4d.u8.gz").read(), np.uint8).reshape(30, g["nz"], g["ny"], g["nx"]); L_d, V_d = C.duke_reference(APP)
    assert 80 < L_d[0] < 200 and 400 < V_d < 1500, (L_d, V_d)
    z = str(tmp_path / "t.zip"); A = np.diag([1.5, 1.5, 1.5, 1]); rs = np.random.RandomState(0)
    def ell(shape, c, ax):
        i, j, k = np.indices(shape); return (((i - c[0]) / ax[0]) ** 2 + ((j - c[1]) / ax[1]) ** 2 + ((k - c[2]) / ax[2]) ** 2) <= 1
    with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
        for cid, sc in (("s0001", 1.0), ("s0002", 0.6)):
            for n, off in zip(C.HEART, (0, 6, 12, 18, 24)):
                m = ell((120, 120, 120), (50 + off * sc, 60, 60), (22 * sc, 18 * sc, 16 * sc)); f = io.BytesIO(); tmp = tmp_path / "m.nii.gz"; nifti_min.write(str(tmp), m.astype(np.uint8), A); zf.writestr(f"{cid}/segmentations/{n}.nii.gz", tmp.read_bytes())
            tmp = tmp_path / "n.nii.gz"; nifti_min.write(str(tmp), (rs.rand(30, 30, 30) > 0.5).astype(np.uint8), A); noise = tmp.read_bytes()
            for n in ["liver", "sternum", "lung_upper_lobe_left", "lung_lower_lobe_left", "lung_upper_lobe_right", "lung_lower_lobe_right"] + [f"rib_{s}_{i}" for s in ("left", "right") for i in range(1, 10)]: zf.writestr(f"{cid}/segmentations/{n}.nii.gz", noise)
    r = subprocess.run([sys.executable, os.path.join(ROOT, "preprocess/thorax/choose_totalseg_case.py"), "--app", APP, "--zip", z, "--out", str(tmp_path / "r.json")], capture_output=True, text=True); assert r.returncode == 0, r.stdout + r.stderr
    rk = json.load(open(tmp_path / "r.json"))["ranking"]; assert [x["case"] for x in rk] == ["s0001", "s0002"] or [x["case"] for x in rk][0] == "s0001", rk


# ---------------------------------------------------------------- shipped thorax = real TotalSegmentator v2 case (registered composite)
def test_shipped_thorax_is_a_real_totalsegmentator_case_with_honest_labelling():
    m = json.load(open(f"{REAL}/thorax_manifest.json")); raw = gzip.open(f"{REAL}/thorax.u8.gz").read()
    assert hashlib.sha256(raw).hexdigest() == m["data_sha256"]; assert m["provenance"] == "totalsegmentator_v2"
    s = m["source"]; assert s["license"] == "CC BY 4.0" and s["case"] and "zenodo" in s["url"] and "Radiology" in s["citation"]
    assert "not a single patient" in m["registration"]["note"].lower() and "Not a single patient" in m["notice_en"] and "1人の実CT" in m["notice_ja"]
    assert len(m["views"]) == 11


def test_shipped_thorax_registration_quality_is_reported_and_bounded():
    r = json.load(open(f"{REAL}/thorax_manifest.json"))["registration"]; assert 0.85 <= r["scale"] <= 1.15
    frac = r["overlap_points_after"] / r["n_heart_points_2mm"]
    assert frac < 0.06, f"Duke heart (union of 30 phases) inside CT lung/bone/liver: {frac:.3f}"      # s0999: 3.6 %; s1404 (old default) 5.7 %, 8.7 % with the first registration (docs/THORAX.md)
    assert r["heart_mask_overlap_score"] > 0.6
    ev = r["overlap_before_overwrite"]                                                                     # evaluated on the CT labels BEFORE the tissue overwrite (overwriting cannot hide overlap)
    assert ev["any_forbidden"]["max"] < 0.05 and ev["any_forbidden"]["mean"] < 0.04 and ev["any_forbidden"]["union"] < 0.06, ev["any_forbidden"]
    for k in ("ribs", "vertebrae", "outside_body"): assert ev[k]["union"] < 0.01, k
    for k in ("lung_left", "lung_right", "sternum", "cartilage", "liver"): assert ev[k]["union"] < 0.03, k


def test_shipped_thorax_inputs_vessels_and_fov_are_clean():
    m = json.load(open(f"{REAL}/thorax_manifest.json"))
    assert m["input_checks"] and all(v["shape_ok"] and v["affine_ok"] for v in m["input_checks"].values()) and m["fov"]["extruded_voxels"] == 0
    for k, v in m["vessel_connectivity_final"].items(): assert v["largest_component_contains_target"] and v["min_distance_to_duke_target_mm"] < 8, (k, v)
    assert m["ct_vessels"]["inferior_vena_cava"]["main_fraction"] > 0.99 and m["ct_vessels"]["aorta"]["main_fraction"] > 0.99
    assert m["coverage"]["lungs_touch_fov"] == [0, 0, 0] and min(m["coverage"]["heart_min_margin_to_fov_mm"]) > 30
    for k, b in m["bridges"].items(): assert set(b["replaced_labels"]) <= {"21", "22", "27", "28", "32", "33"}, k


def test_shipped_thorax_continuity_and_geometry():
    m = V.metrics(APP, REAL)
    # aorta: the bridging tube may not replace lung / bone / skin voxels (Phase 3.2), so a residual gap between the Duke aortic root and the CT aorta can remain: measured 5.6 mm for s0999 (1.5 mm for s1404 whose tube
    # was allowed to overwrite lung); bounded at 6 mm and listed in UNRESOLVED.md.  IVC (the long-axis teaching target) is continuous (<= 1.5 mm).
    assert m["aorta_junction_gap_mm"] <= 6.0 and m["ivc_ra_gap_mm_max_over_phases"] <= 1.5 and m["liver_touching_diaphragm_frac"] == 1.0 and m["diaphragm_voxels"] > 2000
    assert 25 <= m["apex_to_skin_mm_along_long_axis"] <= 100 and m["min_distance_heart_to_mm"]["skin"] >= 15


# ---------------------------------------------------------------- Phase 3.2: stage-A screening
def test_screening_rejects_a_case_with_missing_required_structures_and_ranks_by_score(fake_ingest, tmp_path):
    """The fixture has only one rib per side -> stage A must reject it (required structure missing), record why, and the driver must not crash; summarize ranks / lists rejections."""
    out, _ = fake_ingest; case = out.parent / "case" / "s9999"; z = tmp_path / "t.zip"
    with zipfile.ZipFile(z, "w", zipfile.ZIP_STORED) as zf:
        zf.write(case / "ct.nii.gz", "s9999/ct.nii.gz")
        for f in sorted((case / "segmentations").glob("*.nii.gz")): zf.write(f, f"s9999/segmentations/{f.name}")
    sc = tmp_path / "scr"
    r = subprocess.run([sys.executable, os.path.join(ROOT, "preprocess/thorax/screen_driver.py"), "--zip", str(z), "--app", APP, "--out", str(sc), "--budget", "150"], capture_output=True, text=True); assert r.returncode == 0, r.stdout + r.stderr
    j = json.load(open(sc / "s9999.json")); assert "rejected" in j and ("required structure" in j["rejected"] or "aborted" in j["rejected"]), j
    r = subprocess.run([sys.executable, os.path.join(ROOT, "preprocess/thorax/screen_cases.py"), "--app", APP, "--out", str(sc), "--summarize", str(tmp_path / "s.json")], capture_output=True, text=True); assert r.returncode == 0 and "rejected: 1 of 1" in r.stdout, r.stdout + r.stderr


def test_screening_score_prefers_low_overlap_and_good_windows():
    sys.path.insert(0, os.path.join(ROOT, "preprocess", "thorax")); import screen_cases as SC
    def case(ov, win):
        return dict(windows=dict(parasternal=dict(best_unblocked_fraction=win), apical=dict(best_unblocked_fraction=win), subcostal=dict(best_unblocked_fraction=win)), overlap=dict(any_forbidden=dict(mean=ov)),
                    vessels=dict(aorta=dict(main_component_fraction=1.0, min_distance_to_heart_mask_mm=5, extent_mm=[10, 10, 100]), inferior_vena_cava=dict(main_component_fraction=1.0, min_distance_to_heart_mask_mm=5, extent_mm=[10, 10, 100])),
                    coverage=dict(heart_min_margin_to_fov_mm=[60, 60, 60], lung_touches_fov=[0, 0, 0]), size=dict(score=0.2))
    a, b, c = SC.composite(case(0.01, 0.9))["total"], SC.composite(case(0.10, 0.9))["total"], SC.composite(case(0.01, 0.3))["total"]
    assert a > b and a > c and 0 <= b <= 1


# ---------------------------------------------------------------- Phase 3.3
def test_ingest_marks_outside_ct_fov_as_unknown_34_not_air(fake_ingest):
    """3.3-B: voxels of the thorax box outside the CT field of view are label 34 (UNKNOWN); air INSIDE the field of view stays 0; no artificial extension."""
    out, _ = fake_ingest; m = json.load(open(out / "thorax_manifest.json")); b = np.frombuffer(gzip.open(out / "thorax.u8.gz").read(), np.uint8)
    f = m["fov"]; n34 = int((b == 34).sum()); assert f["unknown_label"] == 34 and f["unknown_voxels"] == n34 and f["extrude_mm"] == 0
    assert abs(n34 / b.size - (1 - f["thorax_box_fraction_inside_ct_fov"])) < 0.02, (n34 / b.size, f)
    assert "34" in m["labels"] and int((b == 0).sum()) == f["air_voxels_inside_fov"]


def test_ingest_keep_bone_does_not_erase_bone_and_refine_is_bounded(fake_ingest, tmp_path):
    """3.3-C: with --keep-bone the heart-priority overwrite never replaces rib/cartilage/sternum/spine voxels; --refine-bone stays within its pose bounds and never worsens the overlap."""
    out, _ = fake_ingest; case = out.parent / "case" / "s9999"; o2 = tmp_path / "kb"
    r = subprocess.run([sys.executable, os.path.join(ROOT, "preprocess/thorax/ingest_totalseg.py"), "--case", str(case), "--app", APP, "--out", str(o2), "--case-id", "kb", "--keep-bone", "--refine-bone", "--refine-max-t", "2", "--refine-max-rot", "1"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    m = json.load(open(o2 / "thorax_manifest.json")); rf = m["registration"]["bone_refine"]; assert m["registration"]["keep_bone_labels_in_heart_union"] is True
    assert rf["shift_mm"] <= 2.0 + 1e-6 and rf["rot_deg"] <= 1.0 + 1e-6 and rf["bone_overlap_after"] <= rf["bone_overlap_before"] + 1e-9
    a = np.frombuffer(gzip.open(out / "thorax.u8.gz").read(), np.uint8); b = np.frombuffer(gzip.open(o2 / "thorax.u8.gz").read(), np.uint8)
    assert int(np.isin(b, (23, 24, 25, 31)).sum()) >= int(np.isin(a, (23, 24, 25, 31)).sum()) * 0.98
