#!/usr/bin/env python3
"""Run screen_cases.py one case per subprocess; a case that is killed (out of memory on the 3 GB VM) or exceeds the time limit is recorded as rejected, not retried.
  python3 preprocess/thorax/screen_driver.py --zip ... --app app/data --out build/screen --budget 165"""
import argparse, glob, json, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
ap = argparse.ArgumentParser(); ap.add_argument("--zip", required=True); ap.add_argument("--app", required=True); ap.add_argument("--out", required=True); ap.add_argument("--budget", type=float, default=165); ap.add_argument("--per-case", type=float, default=120); a = ap.parse_args()
import fetch_totalseg_case as F
src = F.Src(zip_path=a.zip); ents = F.central_directory(src); cases = sorted({e["name"].split("/")[0] for e in ents if "/" in e["name"]}); t0 = time.time(); here = os.path.dirname(os.path.abspath(__file__))
for c in cases:
    fo = os.path.join(a.out, c + ".json")
    if os.path.exists(fo) and "screening aborted" not in open(fo).read(): continue
    if time.time() - t0 > a.budget - 20: break
    ctsz = [e for e in ents if e["name"] == f"{c}/ct.nii.gz"]; mb = (ctsz[0].get("usize") or ctsz[0].get("size") or 0) / 1e6 if ctsz else -1
    try:
        p = subprocess.run([sys.executable, os.path.join(here, "screen_cases.py"), "--app", a.app, "--zip", a.zip, "--out", a.out, "--cases", c], capture_output=True, text=True, timeout=min(a.per_case, a.budget - (time.time() - t0)))
        rc = p.returncode
    except subprocess.TimeoutExpired: rc = "timeout"
    if not os.path.exists(fo) or "screening aborted" in open(fo).read():
        json.dump(dict(case=c, rejected=f"screening aborted on the 3 GB VM (rc={rc}; CT file {mb:.0f} MB uncompressed)"), open(fo, "w")); print(c, "ABORTED", rc, flush=True)
    else: print(c, "done", flush=True)
print("files", len(glob.glob(os.path.join(a.out, "s*.json"))), "elapsed", round(time.time() - t0))
