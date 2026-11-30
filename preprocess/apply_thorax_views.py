#!/usr/bin/env python3
"""Merge searched body-surface view poses into thorax_manifest.json (poses depend on the thorax, so they travel with it).
usage: python3 preprocess/apply_thorax_views.py <app_data_dir> <search_json> [<search_json> ...]   (later files override earlier ones per view)"""
import json, sys
VIEWS = {
    "A4C": ("心尖部四腔像", "Apical 4-chamber"), "A2C": ("心尖部二腔像", "Apical 2-chamber"), "A3C": ("心尖部三腔像（長軸）", "Apical 3-chamber (long axis)"),
    "PLAX": ("傍胸骨長軸像", "Parasternal long axis"), "PSAX_AV": ("傍胸骨短軸像：大動脈弁レベル", "PSAX: aortic valve level"), "PSAX_MV": ("傍胸骨短軸像：僧帽弁レベル", "PSAX: mitral valve level"),
    "PSAX_PM": ("傍胸骨短軸像：乳頭筋レベル", "PSAX: papillary muscle level"), "PSAX_AP": ("傍胸骨短軸像：心尖部", "PSAX: apex"), "SC4C": ("心窩部四腔像（肝経由）", "Subcostal 4-chamber (transhepatic)"),
    "IVC_LONG": ("下大静脈 長軸像（心窩部）", "IVC long axis (subcostal)"), "IVC_RA": ("下大静脈–右房接合部（心窩部）", "IVC-RA junction (subcostal)"),
}
app = sys.argv[1]; m = json.load(open(f"{app}/thorax_manifest.json")); views = {}
for f in sys.argv[2:]:
    for k, v in json.load(open(f)).items(): views[k] = v
out = {}
for k in VIEWS:
    if k not in views: continue
    v = views[k]; fe = v["fixed_probe_eval"]
    st = f"体表プローブ固定で全周期 {fe['phases_pass']}/30 位相が判定基準を満たす" + (f"（不合格位相 {fe['fail_phases']}）" if fe["fail_phases"] else "")
    out[k] = dict(name_ja=VIEWS[k][0], name_en=VIEWS[k][1], p=v["p"], e1=v["e1"], d=v["d"], depth_mm=v["depth_mm"], half_deg=v["half_deg"], incidence_deg=v["incidence_deg"], fixed_probe_eval=fe,
                  status_ja=st, status_en=f"Body-surface fixed probe: {fe['phases_pass']}/30 phases meet the view criteria" + (f" (fail phases {fe['fail_phases']})" if fe["fail_phases"] else ""),
                  window={"A4C": "apical", "A2C": "apical", "A3C": "apical", "PLAX": "parasternal", "PSAX_AV": "parasternal", "PSAX_MV": "parasternal", "PSAX_PM": "parasternal", "PSAX_AP": "parasternal",
                          "SC4C": "subcostal (transhepatic)", "IVC_LONG": "subcostal (transhepatic)", "IVC_RA": "subcostal (transhepatic)"}[k])
m["views"] = out; m["views_note"] = "Probe poses are searched ON the skin of THIS thorax (preprocess/search_views_thorax.mjs); a different thorax needs a new search."
json.dump(m, open(f"{app}/thorax_manifest.json", "w"), ensure_ascii=False, indent=1); print("views:", {k: v["fixed_probe_eval"]["phases_pass"] for k, v in out.items()})
