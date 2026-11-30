# Codex 成果物の受領記録（Claude による評価）

| 課題 | 受領 | 保存先 | Claude の評価・扱い |
|---|---|---|---|
| C7 独立数値検証（Phase 5 の measure.js / ecg.js） | 第一次 | `codex_out/C7/` | 理想形状の Simpson・EF・FS は一致（約0.0002 %）。指摘2点（`diskWidths` の頂点一致、`dimensionValidity` の0 mm）は Phase 5.1 でも再現したため修正し、負例テスト（`tests/phase5_1.test.mjs` C7-1/1b/2）を追加。ECG は実クロックで再評価: データ準拠（R-R %）では全心拍数で重なりなし、生理学的補正モードでは約140 bpm 超で T終末が次拍P開始を越えるため画面警告を追加（E2E §11）。Phase 5.1 の measure2.js 等は未検証（Phase 5.1 完了後に依頼予定）。 |
| C4 僧帽弁・乳頭筋の文献整理 | 第一次 | `codex_out/C4/` | 弁輪幅25 mmと基部幅47 mmを単純に比較・合わせない、との指摘を採用（Phase 5.1 は弁輪「面」基準に変更済み）。文献値は教育用の参考で、モデルを強制変形しない。同一位相・同一断面での弁輪検証は実データ（ボリューム）が必要。乳頭筋は「輪郭」と「血液体積」を別々に記録する方針に沿い、ラベル1 / 1+11 の体積差を `docs/PHASE5_1_SIMPSON.md` に記録（約2〜3.5 %）。 |
| C5 スペックル生成（合成ファントム） | 第一次 | `codex_out/C5/` | 原理検証のみ。現行レンダラーでの同一断面比較は未実施のため、本体には未統合。Phase 5.1 後の画質改善の候補として保留。 |
| C6 物質座標スペックル追従（合成ファントム） | 第一次 | `codex_out/C6/` | 原理検証のみ。Duke の変位場は未検証。ストレインは今回スコープ外。本体には未統合。 |

実データ検証用のボリュームデータは、Phase 5.1 完了後に保存場所と形式を決めて連絡する（C1・C4・C5・C6・C8）。

## C1 / C8 follow-up (Phase 5.1c)

### C1 (aortic connection, s0999) — candidate.u8.gz NOT adopted
- Codex's new route search raised the clearance radius 4.24 → 7.79 mm with no new failures in 11 views × 30 phases, but the normal aorta shape is not reproduced → not installed (as Codex and the project owner decided).
- **Analysis-code defect confirmed and fixed (Claude, 2026-11-30).** `experiments/phase4_1/aorta_measure.py` and `experiments/phase3_3/aorta_continuity.py` treated CT lumen as `(Hc == 0) & (Tc == 30)`, but `look()` returns 255 outside the Duke grid, so the thorax aorta was dropped there. Now `((Hc == 0) | (Hc == 255)) & (Tc == 30)`. Originals kept as `/tmp/*.orig` only (not in the archive; the diff is one line each).
- Re-evaluation on the shipped app data (30 phases):

| measure | before fix | after fix |
|---|---|---|
| min connecting cross-section (mm²) over the cycle | 0 – 44 | **178 – 326** (equiv. diameter ≈ 15–20 mm) |
| median CT-aorta area (mm²) | 385 | 660 |
| neck radius, min / median (mm) | 0 / 1 | **5 / 5** |
| Codex candidate.u8.gz, connecting area | – | 337 – 348 (neck radius 10) |

- Meaning: the earlier "aortic neck is nearly closed" figures (Phase 3.3 / 4.1) were a measurement artefact, not an anatomical finding. The connection is a ~15–20 mm lumen in the shipped model. The candidate is wider still (≈21 mm) but the shape-vs-normal-aorta question Codex raised (orientation / overlap at the junction) is unaffected by this fix and stays open; no anatomy changed. Not reviewed by an echocardiographer.

### C8 (A4C / A2C acoustic window) — adopted as the standard presets
- Reproduced `codex_out/C8/candidate_poses.json` exactly in the UI (A4C dx −20, fan −12; A2C dx −5, dn +5, rot −12). Four Simpson traces (ideal and rendered contours) valid, no threshold touched, no anatomy changed. 2D EF 70.4 % (ideal) / 70.2 % (rendered) vs 3D 70.9 %. A2C ES only warns of foreshortening.
- `app/data/thorax_manifest.json` views A4C/A2C updated (p, e1, d, incidence, `acoustic_window_search` provenance). The other nine views are unchanged (Codex has not finished them).
- Full regression after adoption: JS unit tests all pass; e2e_phase5_1 43/43, e2e_phase5 46/46, e2e_sweep 17/17, e2e_browser 64/64, 0 FAIL. Hard-coded dx = −10 workarounds were removed from the e2e/image/perf tools.
- Effect on Simpson (docs/PHASE5_1_SIMPSON.md): A4C–A2C plane angle 77° → 89°; EF gap 6.2 → 0.5 points. The match comes from the volume underestimate being similar at ED and ES; it is not evidence of clinical validity.

### s0999 raw CT
Not recoverable here. The TotalSegmentator ZIP was read by HTTP range requests and was never stored; `data_src/` holds only Duke, and `build/fakecase` is a test fixture. Getting the raw CT + segmentations + affine means re-fetching only that one case (a few hundred MB via range reads with `preprocess/thorax/fetch_totalseg_case.py`, no full download), which I have not done.

### s0999 raw data kit (2026-11-30)
Fetched by the project owner on his Mac (the sandbox cannot reach zenodo.org): 118 files (CT 251×251×175 at 1.5 mm + 117 segmentations, one shared affine). Packaged as `s0999_raw_kit.tar.gz` (README_S0999.md inside). Re-running `ingest_totalseg.py` on it reproduces the shipped registration to <1e-12 and the grid exactly; 0.086 % of thorax voxels differ from the shipped volume (cause not isolated). Registration direction now read off the code: CT RAS q = (P_duke − t) @ R / s. The v2 small dataset has NO `pulmonary_artery` and no individual chambers (only whole `heart`, `aorta`, `pulmonary_vein`, `atrial_appendage_left`).

### C1_raw audit (Codex, 2026-11-30) — saved in codex_out/C1_raw
- Not adopted; the shipped thorax volume is unchanged (as instructed). Codex continues the phase-wise aorta composition study.
- Finding 1 confirmed: my first `reproduce.sh` omitted `--keep-bone --aorta-geodesic` (it also used the wrong spine range, see below). Fixed.
- Spine-label difference (6,619 voxels) — **cause found and reproduced**: the shipped volume was built with vertebrae T8–T12 only (shipped manifest `input_checks` lists only T8–T12), while the current `ingest_totalseg.py` default is T6–T12 + L1, L2. All 6,619 differing voxels are label 31 in the rebuild versus 33 (5,774), 0 (536), 20 (243), 22 (66) in the shipped one. New option `--vert-range 8 12` reproduces the shipped volume with 0 differing voxels (same `data_sha256`). The ingest default was left as is (spine T6–L2, which is the better anatomy but not what is shipped); the shipped model is unchanged. Whether the shipped build should switch to the wider spine is a separate decision and would need view/regression checks.
- Finding 2 (60,930 mm³ of native aorta replaced, ~93 % inside the Duke all-phase union) is Codex's measurement; I did not re-measure it. Consistent with my earlier fix of the Hc==255 analysis bug: the aortic connection is better than the old analysis said, but the shape is still not a normal aorta.

### C1_phase (Codex, native aorta retained, phase-wise composite) — saved in codex_out/C1_phase; NOT adopted (as instructed)
Reproduced by Claude (2026-11-30):
- `experiment.py` on s0999_raw_kit + codex_data_kit regenerates `thorax_strict.u8.gz` and `thorax_75pct.u8.gz` byte-identically; `results.json` and `path_metrics.json` numbers match (clearance proxy 4.241 → 5.827 mm; horizontal interface proxy unchanged at 147 mm²; 30/30 connection phases).
- strict vs shipped thorax: exactly 6,426 voxels, all 32 (mediastinal soft tissue) → 30 (aorta extension). Nothing else changes.
- `view_regression.mjs` on the current tree (A4C/A2C already at the C8 presets): no newly failing phase in 11 views × 30 phases. A4C, A2C, A3C, PLAX, PSAX_PM, PSAX_AP, SC4C, IVC_LONG, IVC_RA 30/30; PSAX_AV 23/30 and PSAX_MV 14/30 are the same as the shipped baseline (known limitation, recorded in the manifest `fixed_probe_eval`).
- With the corrected `aorta_measure.py` (Hc==255 fix): connecting cross-section min/max 285 / 896 mm² (shipped 178 / 326), neck radius 10 mm min (shipped 5), median CT-aorta area 770 mm² (shipped 660). Wider connection, but a static CT lumen against a moving Duke root: Codex lists the open checks — centerline-normal sections, phase-to-phase continuity incl. wrap, 3D overlaps, measurement/sweep E2E, specialist review. 268 mm³ of external vessel still overlaps the listed protected masks (same as shipped).
- Decision: keep the shipped thorax. Strict restoration stays a candidate until those checks pass; the 75 % variant adds 109–228 mm³ outside the sampled native mask and is not preferred.

## C8_remaining / C4_detail / C5_real (Codex, 2026-11-30) — saved in codex_out/
### C8_remaining (other nine views, 243 poses)
Reproduced with `tests/tools/c8_remaining_compare.mjs` + browser E2E. Adopted (manifest `views`, p/e1/d + incidence + provenance): **A3C, PLAX, SC4C**. **Rejected: PSAX_AP.**
- A3C and PLAX: the image plane is unchanged (same normal, LV axis/aortic root offsets identical); the probe slides / the fan rotates inside the plane. SC4C: LV long axis comes closer to the plane (7.5° → 3.4° at ED, 4.8° → 0.4° at ES).
- Known-tissue shadow (my count over all known samples, 5 phases): A3C 33.4 → 32.1 %, PLAX 28.3 → 24.8 % (Codex's label-weighted proxy: 6.2 → 0 %, 14.4 → 1.8 %); heart-label observable fraction rises (PLAX aorta 0.52 → 0.90, wall 0.83 → 0.97). Unknown fraction 0 → 0.0003 (A3C), 0 → 0 (PLAX, SC4C): **no artificial improvement from CT-unknown regions.** Caveat: the aorta occupies fewer samples in PLAX (2332 → 1334) because part of it leaves the sector; the root and valve remain (viewcheck 30/30, visibility 0.976).
- SC4C: known-tissue shadow measured by my count rose (15.1 → 19.3 %) while Codex's label-weighted proxy fell (1.7 → 1.1 %); the heart-label observability is equal or better, so the change is accepted mainly for the better LV axis alignment, not for shadow.
- PSAX_AP rejected: the plane crosses the LV long axis at 34 % of its length from the apex instead of 23 % (ED; 33 % vs 20 % at ES), papillary muscles appear in the section (0 → 55 samples) and the cavity grows 1047 → 1319 samples, unknown fraction 2.4 → 2.7 %: it is moving toward the mid-papillary level, i.e. an apical view in name only. The shadow gain was 1.1 → 0 %.
- PSAX_AV (loses phase 13, gains another), PSAX_MV, PSAX_PM (loses phase 6), IVC_LONG, IVC_RA unchanged, as Codex proposed.
- Regression after adoption: JS unit 131 pass; e2e_phase5_1 43/43; e2e_phase5 46/46; e2e_sweep 17/17 (PLAX→PSAX chain uses the new PLAX); e2e_browser 64/64; view criteria A3C/PLAX/SC4C 30/30 (PSAX_AV 23/30, PSAX_MV 14/30 as before).
### C4_detail
See docs/C4_MITRAL.md (cause = closure line placed on the commissure chord, 0.6 of AP from the posterior hinge; assignment and attachment arc are fine; geometry not changed; opt-in `coaptBow` and diagnostic tool added).
### C5_real
Correlated complex-Gaussian speckle prototype (coefficient of variation in myocardial ROIs 0.21–0.26 → 0.49–0.52 on 7 valid images). Research only, **not integrated**: not a rigorous ultrasound model, no tissue tracking. Saved in codex_out/C5_real.
