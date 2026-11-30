# 使用データ・出典・ライセンス / Data sources, attribution and licenses

## 解剖データ / Anatomy data
| 項目 | 内容 |
|------|------|
| 名称 | Duke-Heart-4DLabelmaps（4D拍動心ラベルマップ＋ランドマーク） |
| 作成元 | PROMISE試験のCT（Duke大学）から、Simpleware ASCardioモジュールで作成されたラベルマップ |
| 著作者表示 (CC BY) | **Dr. W. Paul Segars, Center for Virtual Imaging Trials, Duke University** |
| ライセンス | Creative Commons Attribution (CC BY) |
| ライセンスの確認 | 配布元 Project-MONAI/monai-physio の `data/Duke-Heart-4DLabelmaps/README.md`（`## License` の節）で、CC BY と著作者表示・引用の指定を確認（2026-11-30、upstream main の commit 2a01c35 時点）。CC BYのバージョン番号は README に書かれていません。 / Verified in the dataset README of Project-MONAI/monai-physio (License section): CC BY, attribution and citation as stated above (checked 2026-11-30 at upstream main commit 2a01c35). The README does not give a CC BY version number. |
| 引用 | Malin EJ, Ceritoglu C, Abadi E, Ratnanather JT, Samei E, Segars WP. Library of realistic 4D digital beating heart models based on patient CT data. *Med Phys*. 2025;52(7):e17945. doi:10.1002/mp.17945. PMID 40660846 |
| 入手方法（再取得） | `monai-physio-download-data Duke-Heart-4DLabelmaps --directory data/Duke-Heart-4DLabelmaps`、または <https://github.com/Project-MONAI/monai-physio/releases/download/2026.07.1/Duke-Heart-4DLabelmaps.zip> を展開し `data_src/duke/` に置く（`pm00xx/` 症例フォルダ） |
| 使用症例 | **pm0008**（本試作）。pm0003/pm0021は補間検証にのみ使用。全29症例は取り込み監査（`phase0/data/audit_all_cases.json`）のみ |
| 入力ファイル | 10位相（0–90%、スライス間隔2.0 mm、512×512×64、0.378×0.378×2.0 mm）＋参照フレーム(75%、0.5 mm、未使用）。SHA-256は manifest の `source.files` |
| 元のCT画像 | 配布されておらず、本リポジトリにも含まれません |

注意（データ提供元の記載）: このラベルマップはSimpleware ASCardioで作られており、別のセグメンテーション手法の出力とは性質が異なる可能性があります。

### ラベル定義（formal label table）
| ID | 名称 | 日本語 | 時間補間 | 備考 |
|----|------|--------|----------|------|
| 0 | background | 背景（非解剖） | — | 描画では仮テクスチャ。実際の胸郭組織ではない |
| 1 | left_ventricle_cavity | 左室内腔 | SDF | |
| 2 | right_ventricle_cavity | 右室内腔 | SDF | |
| 3 | left_atrium | 左房 | SDF | |
| 4 | right_atrium | 右房 | SDF | |
| 5 | left_ventricle_myocardium | 左室心筋 | SDF | |
| 6 | heart_wall_other | 心臓壁・その他 | SDF | |
| 7 | aorta | 大動脈 | SDF | |
| 8 | pulmonary_artery | 肺動脈 | SDF | |
| 9, 10 | coronary arteries | 冠動脈 | **なし** | 約1–3 mLの断片的な細管（径が2 mmスライス厚以下）。SDF補間で体積・連続性を保てないため対象外。バンドルでは0 |

## 加工（このリポジトリが行うこと）
1. ROI切り出し（心臓＋余白14 mm）、2. ラベルごとの符号付き距離場（SDF；異方性ボクセル補正、面内2×2プール、float16キャッシュ）、3. 周期3次補間で10→30位相、4. ラベルをSDFのargminで復元、5. RAS軸平行の1 mm等方格子へリサンプリング、6. 隣接ラベルの接触面から弁輪（24点の3Dリング）を抽出、7. ランドマークから標準断面を計画。アルゴリズム版 `sdf4d-1.0`。
**配布バンドル** `app/data/{manifest.json, labels4d.u8.gz}`（約2.7 MB）はCC BY データの派生物です（出典表示を維持）。manifest に `attribution`・ファイルSHA-256・処理内容を記録。

## 再生成手順
```bash
python3 preprocess/build_bundle.py --case-dir data_src/duke/pm0008 --out build/bundle_h1.0_n30 --h 1.0 --nphase 30 --cache build/sdfcache --spacing-tag 2.000 --kind cubic
python3 preprocess/build_valves.py data_src/duke/pm0008 build/valves.json 30      # 弁輪リング -> build/valves.json
python3 preprocess/assemble.py build/bundle_h1.0_n30 build/valves.json app/data    # 弁・標準断面・注意書きを統合 -> app/data/
```
（Git管理外：`data_src/`, `build/`, SDFキャッシュ。SDFキャッシュを使うと再ビルドは約1分、無いと数分〜十数分）

## 胸郭データ / Thorax data (Phase 3)
| 項目 | 内容 |
|------|------|
| 既定の胸郭 | **TotalSegmentator v2 データセットの症例 s0999**（Phase 3.2で選定。旧既定 s1404 は `app/data_s1404_thorax/`、`?thorax=s1404`）（`totalsegmentator_v2`）を Duke 心臓に位置合わせ。`app/data/thorax.u8.gz`（2 mmに再標本化した派生ラベル。元のCT画像は同梱しない） |
| 比較用 | 人工の仮の胸郭（`synthetic_placeholder`、`?thorax=synthetic`、`app/data_synthetic_thorax/`）。外部データを含まない。生成: `preprocess/thorax/synthetic_thorax.py` |
| 出所 | **TotalSegmentator v2 dataset**（Zenodo 10047292、軽量版102例 Zenodo 10047263）。ライセンス **CC BY 4.0**。コード github.com/wasserth/TotalSegmentator（Apache-2.0） |
| 引用 | Wasserthal J, Breit HC, Meyer MT, et al. TotalSegmentator: Robust Segmentation of 104 Anatomic Structures in CT Images. *Radiol Artif Intell*. 2023;5(5):e230024. doi:10.1148/ryai.230024 |
| 注意 | 既定のモデルは、s0999のCT由来の胸郭と**別症例（Duke）の心臓**の合成。単一患者のCTではない。取り込んだ症例のID・登録パラメータは `thorax_manifest.json` に記録される |
| 入手 | 軽量版 `Totalsegmentator_dataset_small_v201.zip`（3.2 GB、102例）を `data_src/` に置く（Git管理外）。症例の選定: `choose_totalseg_case.py`、取得: `fetch_totalseg_case.py` |

## コード・外部コード
| 項目 | ライセンス |
|------|-----------|
| 本リポジトリのコード（`app/`, `preprocess/`, `tests/`） | MIT（Copyright (c) 2026 Kariage POMPADOUR Entertainment Corporation） |
| 外部ランタイム依存 | なし（ブラウザ側はバニラJS＋WebGL2。three.js等は使っていません） |
| 開発時依存 | numpy, scipy, nibabel（BSD系）、pytest（MIT）、Pillow（GIF作成のみ）、playwright（E2Eのみ、Apache-2.0） |
| 参考にした既存ツール（コードは取り込んでいません） | [peterdoubell/Echosim](https://github.com/peterdoubell/Echosim)（MIT, Copyright (c) 2026 Lasker Daemon）— 弁モデル等の設計参考。腹部エコーシミュレーター（自作）— 操作体系・描画手法の考え方 |

## Phase 0 の引き継ぎ物
`phase0/`：調査スクリプト（`scripts/`）、図（`figures/`）、全症例監査（`data/audit_all_cases.json`）、補間検証（`data/interp_validation.json`）。Phase 0 の元の調査コードは参照用で、Phase 0.1 で指摘された問題（座標系・符号など）を含むため、現行の実装は `preprocess/` と `app/js/` です。


## Phase 4 references (criteria text only; no third-party images bundled)
- ASE, Guidelines for performing a comprehensive transthoracic echocardiographic examination in adults: https://www.asecho.org/guideline/comprehensive-tte-in-adults/
- Japan Society of Echocardiography (JSE) educational material (view definitions)
- CAMUS dataset (view definitions only; no images used)
