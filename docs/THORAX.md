# 胸郭統合 / Thorax integration (Phase 3)

> **重要 / IMPORTANT**
> 日本語: **既定の胸郭は、TotalSegmentator v2データセット（軽量版102例）の実CT症例 `s0999` から作ったものです**（Zenodo 10047263 / 8367169、CC BY 4.0）。ただし心臓はDuke 4D Heart（症例pm0008）なので、**「Duke心臓＋s0999の胸郭」の合成解剖モデルであり、単一患者の実CTではありません**。位置合わせは心臓全体マスクの相似変換（Duke心臓は不動・無変形）。**Duke心臓（30位相の和）の3.6％（平均2.4％、最大3.1％）が、CTの肺・骨・肝の領域に入ります。** 横隔膜は肺・肝の接触面から推定、体表・皮下脂肪・筋はCTのHU閾値、大動脈/IVCの心臓との接続は橋渡し（軟部組織のみ置換）。臨床的な妥当性の検証は未実施。症例選定・検証の全記録は **`docs/PHASE3_2.md`**。
> English: **The default thorax is built from real CT case `s0999` of the TotalSegmentator v2 dataset (small 102-case subset, CC BY 4.0).** The heart is still the Duke 4D Heart (pm0008): a **composite anatomical model, not a single patient's CT.** Whole-heart-mask similarity registration (the Duke heart is never moved or deformed); **3.6 % of the Duke heart (union over 30 phases; mean 2.4 %, max 3.1 %) lies inside the CT's lung/bone/liver.** Diaphragm estimated; body surface/fat/muscle from HU thresholds; vessel junctions bridged (soft tissue only). Not clinically validated. Full selection/verification record: **`docs/PHASE3_2.md`**.

## 同梱の実症例 s0999 / The shipped real case（Phase 3.2で s1404 から差し替え）
| 項目 | 内容 |
|---|---|
| 選定 | 102例を軽量スクリーニング → 上位＋比較13例を詳細評価（11断面探索・PLAX→PSAX連続走査・IVC連続性・貫入検証）→ s0999（`docs/PHASE3_2.md` §1–2、`experiments/phase3_2/`） |
| 注意（データセットの内容） | 軽量版には心臓が`heart` 1クラスのみ、皮膚・脂肪・筋・横隔膜のクラスなし。→ 位置合わせは心臓全体マスク、体表・脂肪・筋はHU閾値、横隔膜は推定 |
| 位置合わせ | 主軸フレーム4通り（符号）のうち最良＋回転/並進のヒルクライム（`register.py`）。倍率0.98。**上書き前**のCTラベルで臓器別・位相別に評価して manifest に保存 |
| 食い込み（上書き前、30位相の最大/平均/和集合） | 左肺 0.92/0.44/0.95％、右肺 1.61/1.36/1.56％、肋骨 0、胸骨 0.26/0.10/0.22％、肋軟骨 0.66/0.44/0.60％、肝 0.30/0.08/0.26％、椎骨 0、合計 3.10/2.40/3.55％ |
| 連続性（実測） | IVC–右房は連続（接続点まで0.5 mm）。**大動脈根とCT大動脈の間に5.6 mmの隙間**（橋渡しは軟部組織のみ置換し、肺ラベルは上書きしない）。肝–横隔膜は接する |
| 位置 | 心尖→皮膚（長軸方向）54.9 mm。最小距離：肋骨12.2 mm、胸骨0、肺0、肝0、皮膚31.5 mm |
| CT範囲 | CTは胸郭箱の43％のみ覆う。肺は視野端に接しないが、肝は尾側端で切れる。視野外に組織は作らない（空気） |
| 標準断面（固定プローブで基準を満たす位相数/30） | PLAX 29、PSAX_AV 23、PSAX_MV 15、PSAX_PM 29、PSAX_AP 30、A4C 30、A2C 30、A3C 30、SC4C 30、IVC_LONG 30、IVC_RA 30 |
| 旧既定 s1404 | `?thorax=s1404` で比較用に保持（PSAX_AV 0、PSAX_PM 0、IVC長軸が分断、食い込み5.7％） |
| 画像 | `docs/images/phase32_views_all11.png`、`phase32_plax_to_psax_sweep.png`、`phase32_ivc_before_after.png`、`phase32_registration.png`（s0999の登録・重なり）。`phase3_real_*.png` は s1404 時点の旧画像（比較用） |

## 構成 / Layout（以下の数値は主に仮の胸郭の設計値。実症例の値は上の表）
| 項目 | 内容 |
|---|---|
| ファイル | `app/data/thorax.u8.gz`（約0.2 MB）＋`thorax_manifest.json`。4D心臓（`labels4d.u8.gz`）とは**別の静的データ** |
| 格子 | 2 mm uint8、253×178×206（RAS mm、原点 [-262,-214,1555]）。展開後 9.3 MB |
| 出所の明示 | manifest `provenance` = `synthetic_placeholder` / `totalsegmentator_v2`。UIのバナーにも表示（日英） |
| ラベル | 20皮膚 21皮下脂肪 22胸壁筋 23肋骨 24肋軟骨 25胸骨 26肺 27肝 28横隔膜 29下大静脈 30大動脈(心外) 31脊椎 32縦隔/心膜周囲 33腹部軟部。0=体外空気 |
| 心臓は動かさない | Duke心臓は位置・形状とも一切変形しない。胸郭側を心臓に合わせる |

## 仮の胸郭の作り方（`?thorax=synthetic`、`app/data_synthetic_thorax/`、テストはこちらを使用）
胸骨正中 x=18。スーパー楕円の胸郭を「心臓が収まるまで」拡大。横隔膜ドーム（前方は平坦）、肝、肋骨（28 mm間隔・幅10 mm・斜走）、肋軟骨は胸骨縁（|x−18| 14〜64 mm）のみ、剣状突起下に肋骨弓の隙間（肝経由の窓）。肺は心臓シルエットから5方向に掃引した「肺の無い領域」を残して配置（＝傍胸骨・心尖部・肋骨弓下の**音響窓は設計で作った**もの）。大動脈・IVCはチューブで作り、IVC先端は右房内に9 mm入れて連続させる。

## 登録検証（`preprocess/thorax/verify_registration.py`、`tests/test_thorax.py`）
30位相すべてで: 心臓×肺/骨/肝/皮膚の重なり **0 voxel**、心臓–肺 最小6 mm、心臓–骨 10 mm、心臓–胸骨 33.5 mm、IVC–右房間隙 0.64 mm（4位相を含め最大でも≤1.5 mm）、大動脈連続の間隙 1.47 mm、肝と横隔膜は接する。画像: `docs/images/phase3_registration.png`（軸位・冠状・矢状）。

## プローブ（体表拘束）
プローブ位置はビーム方向に沿って**空気→体表の境界へスナップ**（接触0.5 mm食い込み）。体内に入らない。入射角55°超は警告。標準断面ボタンは体表上のポーズへ移動。奥行き（ビーム方向）スライダは胸郭ONでは無効。

## 音響（教育的近似）
肺 Z=0.26・減衰3 dB/mm、骨（肋骨・胸骨・脊椎）Z=7.0・3 dB/mm、肋軟骨は減衰0.3、皮膚・脂肪・筋・肝・横隔膜・IVC・大動脈にそれぞれ値。肋骨の後方陰影、肺による遮蔽、肋間・胸骨縁・心尖部・肋骨弓下の窓が出るが、**実際の患者の窓の良し悪しは再現しない**（窓は仮の胸郭の設計で決まる）。画像: `docs/images/phase3_occlusion.png`。

## 標準断面（11）
A4C, A2C, A3C, PLAX, PSAX（大動脈弁/僧帽弁/乳頭筋/心尖）、**SC4C（肝経由の肋骨弓下4腔）**、**IVC_LONG（下大静脈長軸）**、**IVC_RA（IVC–右房接合部）**。固定プローブで30位相中に基準を満たす位相数: A4C/A2C/A3C/PLAX/PSAX_AP/SC4C/IVC_LONG=30、PSAX_AV=22、PSAX_MV=20、PSAX_PM=24、IVC_RA=26。**PSAX_AV/MVとIVC_RAは固定プローブでは全位相を満たさない**（心臓の動きによる。Phase 2の心臓単体でも同様の限界）。画像: `docs/images/phase3_views_compare_*.png`、`phase3_subcostal_ivc.png`。

## 3D表示
体表・骨・肺・肝・血管・心臓を個別にON/OFF、カットアウェイ維持。弁・腱索の隠面処理は、カメラ光線が有効な層を通る透過率をCPUで計算し、隠れた三角形を除外/減光。**実GPUでは未検証**（ソフトウェアGLでの動作確認のみ）。

## 実CTの取り込み手順（s1404で実施済み。別症例に差し替える場合）
1. 軽量版（102例、3.2 GB、`https://zenodo.org/records/10047263/files/Totalsegmentator_dataset_small_v201.zip?download=1`）を**展開せず** `data_src/` に置く
2. `python3 preprocess/thorax/choose_totalseg_case.py --app app/data --zip data_src/<zip> --out build/ranking.json`（心臓の大きさ・形がDukeに近い順に順位付け）
3. `python3 preprocess/fetch_totalseg_case.py fetch --zip data_src/<zip> --case sXXXX --out data_src/case`（必要クラスだけ抽出）
4. `python3 preprocess/thorax/ingest_totalseg.py --case data_src/case/sXXXX --app app/data --out build/thorax_real --case-id sXXXX`
5. `python3 preprocess/thorax/verify_registration.py app/data build/thorax_real build/thorax_real/registration.json`（連続性を確認。`*_slices.png` を目視。※心臓領域は縦隔組織で上書きされるため、この指標の「重なり0」は実CTでは意味がなく、食い込みは取り込みログとmanifestの `registration.overlap_points_after` を見る）
6. 既存の `app/data/thorax*` を退避したうえで `build/thorax_real/thorax.u8.gz` と `thorax_manifest.json` を `app/data/` へコピー → `node preprocess/search_views_thorax.mjs app/data build/views_real.json`（標準断面ポーズを再探索。約10〜15分）→ `python3 preprocess/apply_thorax_views.py app/data build/views_real.json`（ポーズを manifest に書き戻す。**胸郭を再生成するたびに必要**）→ `./run_tests.sh`
**注意**: TS v2のCTクラスには皮膚クラスが無いので、体表・脂肪・筋は生CTのHU閾値から作る。登録は5つの心腔重心による相似変換（拡縮0.85–1.15）＋±12 mm並進探索。実症例では重なりが残りうるので、検証画像を必ず見ること（擬似症例での通し試験のみ実施済み。実症例は**未試験**）。

## ライセンス・出典 / License
TotalSegmentator v2 データセット: CC BY 4.0（Wasserthal J et al., *Radiology: Artificial Intelligence* 2023;5(5):e230024, doi:10.1148/ryai.230024; Zenodo 10047292）。実CTを組み込む場合は出典表示が必要（`DATA_SOURCES.md`）。
