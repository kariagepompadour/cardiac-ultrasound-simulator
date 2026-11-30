#!/usr/bin/env python3
"""Regenerates the markdown tables of docs/PHASE3_2.md from experiments/phase3_2/candidates.json (and screen_summary.json)."""
import json, os
D = os.path.dirname(os.path.abspath(__file__)); rows = json.load(open(f"{D}/candidates.json")); V = "PLAX PSAX_AV PSAX_MV PSAX_PM PSAX_AP A4C A2C A3C SC4C IVC_LONG IVC_RA".split()
out = ["### 候補比較表（詳細評価した13例）", "", "| 症例 | 段階A順位(/102) | 段階Aスコア | 心臓の食い込み 平均/最大/和集合 (%) | 窓(傍胸骨/心尖/心窩部) | " + " | ".join(v.replace("PSAX_", "PS_").replace("IVC_", "IVC") for v in V) + " | 30/30の断面数 | PLAX→PSAX走査 | IVC長軸(描画)成分数/長さmm | 貫入(軸) 最大mm | CT視野内の割合 |", "|" + "---|" * (len(V) + 11)]
for r in rows:
    o = r["overlap"]["any_forbidden"]; w = r["windows"]; legs = r["scan_legs"]; ok = all(l["valid"] == 1 for l in legs.values()); mv = r["scan"]["min_heart_visible_over_sweep"]
    out.append(f"| **{r['case']}** | {r['stageA_rank']} | {r['stageA_score']:.3f} | {100*o['mean']:.1f} / {100*o['max']:.1f} / {100*o['union']:.1f} | {w['parasternal']:.2f}/{w['apical']:.2f}/{w['subcostal']:.2f} | " + " | ".join(str(r["view_phases_pass"][v]) for v in V) + f" | {r['views_30of30']}/11 | {'全区間OK' if ok else '不成立区間あり'}（心臓可視最小 {mv}） | {r['ivc']['rendered_components']} / {r['ivc']['rendered_longest_mm']} | {r['penetration']['axis_max_mm']} | {100*r['fov_inside']:.0f}% |")
out += ["", "### 臓器別の重なり（採用 s0999 と旧既定 s1404、上書き前、Duke心臓の2 mm点に対する割合 %、30位相の 最大/平均/和集合）", "", "| 構造 | s0999 | s1404 |", "|---|---|---|"]
g = {r["case"]: r for r in rows}
for k, n in (("lung_left", "左肺"), ("lung_right", "右肺"), ("ribs", "肋骨"), ("sternum", "胸骨"), ("cartilage", "肋軟骨"), ("liver", "肝臓"), ("vertebrae", "椎骨"), ("any_forbidden", "いずれか（合計）")):
    f = lambda c: " / ".join(f"{100*g[c]['overlap'][k][x]:.2f}" for x in ("max", "mean", "union"))
    out.append(f"| {n} | {f('s0999')} | {f('s1404')} |")
open(f"{D}/tables.md", "w").write("\n".join(out) + "\n"); print("\n".join(out))
