"""Apply a view-search result (preprocess/search_views.mjs -> JSON) to an app manifest: new probe poses + fixed-probe evaluation stats.
usage: python3 preprocess/apply_views.py <manifest.json> <view_search.json>"""
import json, sys
mp, sp = sys.argv[1:3]
m = json.load(open(mp)); s = json.load(open(sp))
for k, v in s.items():
    w = m["views"][k]; w.update({"p": v["p"], "e1": v["e1"], "d": v["d"]})
    n = 30 - len(v["failPhases"])
    w["status_ja"] = f"固定プローブで全周期評価: {n}/30位相で基準を満たす" + ("" if not v["failPhases"] else f"（不合格位相 {v['failPhases']}: {','.join(v['failFeatures'])}）")
    w["fixed_probe_eval"] = {"phases_pass": n, "fail_phases": v["failPhases"], "fail_features": v["failFeatures"], "search_offsets": v["offsets"]}
json.dump(m, open(mp, "w"), ensure_ascii=False)
print({k: m["views"][k]["fixed_probe_eval"]["phases_pass"] for k in s})
