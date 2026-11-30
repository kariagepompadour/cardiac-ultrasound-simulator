#!/usr/bin/env python3
"""Merge bundle manifest + valve tracks + planned standard views into the final app manifest."""
import json, os, shutil, sys
sys.path.insert(0, os.path.dirname(__file__))
from bundle import Bundle
from views import plan_views

NOTICES = [
    "心臓単体モデル（Duke 4D Heart pm0008）。胸壁・肋骨・肺・肝臓・横隔膜は未実装で、肋間や音響窓は再現していません。",
    "エコー像の背景（ラベル0）は実際の胸郭組織ではなく、モデル範囲外を示す仮のテクスチャです。",
    "弁尖・腱索・乳頭筋は未実装です。弁は弁輪リング（接触面から推定、平面近似ではなく3次元の輪）のみ表示します。",
    "スペックルは空間に固定した乱数場で、組織の動きには追従しません。",
    "教育用の模式的なシミュレーションであり、診断用ではありません。",
]
VIEW_STATUS = {
    "A4C": "標準断面（弁尖・乳頭筋なし）", "A2C": "標準断面（弁尖・乳頭筋なし）", "A3C": "標準断面（弁尖・乳頭筋なし）",
    "PLAX": "標準断面（弁尖なし）", "PSAX_AV": "未完成（大動脈弁尖なし）", "PSAX_MV": "未完成（僧帽弁尖・腱索なし）",
    "PSAX_PM": "未完成（乳頭筋が独立構造ではない）", "PSAX_AP": "標準断面", "SC4C": "未完成（肝臓・横隔膜・心窩部窓なし）",
}

def main(bundle_dir, valves_json, out_dir):
    b = Bundle(bundle_dir)
    valves = json.load(open(valves_json))
    views, info = plan_views(b, valves)
    for k, v in views.items():
        v["status_ja"] = VIEW_STATUS[k]
    m = dict(b.m)
    m["valves"] = {k: dict(flow=v["flow"], source_phases_pct=v["source_phases_pct"], interpolated=v["interpolated"],
                           radius_mm_source=v["source"]["radius_mm"], planarity_rms_mm_source=v["source"]["planarity_rms_mm"],
                           planarity_max_mm_source=v["source"]["planarity_max_mm"],
                           smoothing=v["smoothing"]) for k, v in valves.items() if v["available"]}
    m["views"] = views
    m["views_info"] = info
    m["notices_ja"] = NOTICES
    os.makedirs(out_dir, exist_ok=True)
    json.dump(m, open(os.path.join(out_dir, "manifest.json"), "w"), ensure_ascii=False)
    shutil.copyfile(os.path.join(bundle_dir, "labels4d.u8.gz"), os.path.join(out_dir, "labels4d.u8.gz"))
    print("wrote", out_dir, os.path.getsize(os.path.join(out_dir, "manifest.json")) / 1e3, "kB manifest")

if __name__ == "__main__":
    main(*sys.argv[1:4])
