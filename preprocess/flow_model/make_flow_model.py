#!/usr/bin/env python3
"""Build app/data/flow_model.json (schematic LV flow table) from the Codex C9c adopted model.

Pipeline (all inputs are the data bundle only):
  python3 c9c_reproduce.py --input-dir <dir with manifest.json + labels4d.u8.gz> --output-dir <scratch>
  python3 make_flow_model.py <scratch> <repo>/app/data/flow_model.json <dir with manifest.json>

The table holds, for the 71 axial sections (1 mm, normal to the mitral->apex axis) and 30 phases, the
open-rate flow (mL/s) through the proximal face of each section for the mitral inflow (q_mv) and the
LV outflow (q_av).  It is a continuity-based SCHEMATIC model (not measured flow).
"""
import csv, hashlib, json, sys
from pathlib import Path

scratch, out, mdir = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
rows = list(csv.DictReader(open(scratch/"selected_joint_floor_500_sigma_x2_sections.csv")))
n = 30
bins = sorted({int(r["bin"]) for r in rows})
assert bins == list(range(bins[0], bins[0]+len(bins))), "sections must be contiguous"
qmv = [[0.0]*len(bins) for _ in range(n)]
qav = [[0.0]*len(bins) for _ in range(n)]
for r in rows:
    p, b = int(r["phase"]), int(r["bin"])-bins[0]
    qmv[p][b] = round(float(r["q_mv_ml_s"]), 6)
    qav[p][b] = round(float(r["q_av_ml_s"]), 6)
m = json.loads((mdir/"manifest.json").read_text())
ev = m["structures_params"]["open_curve"]["model"]["events_pct_rr"]
res = json.loads((scratch/"results.json").read_text())
doc = {
    "format": "cardiac-lv-flow-table", "version": 1,
    "source": "Codex C9c adopted candidate (fixed sections, joint allocation, end pooling); see preprocess/flow_model/C9c_REPORT.md",
    "schematic": True, "not_for_diagnosis": True,
    "manifest_sha256": hashlib.sha256((mdir/"manifest.json").read_bytes()).hexdigest(),
    "data_sha256": m["data_sha256"],
    "n_phases": n, "reference_rr_s": m["structures_params"]["open_curve"]["reference_rr_s"],
    "events_pct_rr": {k: ev[k] for k in ("MVO", "MVC", "AVO", "AVC")},
    "axis": {"base_ras_mm": m["views_info"]["mitral"], "apex_ras_mm": m["views_info"]["apex"], "section_mm": 1.0},
    "bin_first": bins[0], "n_bins": len(bins),
    "units": "q_mv / q_av: open-rate flow (mL/s) through the proximal face of the section; positive = toward the apex (mv) / toward the base (av)",
    "sv_ml": res["comparisons"]["selected"]["sv_ml"],
    "q_mv": qmv, "q_av": qav,
}
out.write_text(json.dumps(doc, separators=(",", ":")) + "\n")
print(out, out.stat().st_size, "bytes;", len(bins), "bins")
