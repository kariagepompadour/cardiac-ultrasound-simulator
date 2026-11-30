# 性能測定 / Performance

**測定環境（重要）**：クラウドのLinuxサンドボックス上の **ヘッドレスChrome、ソフトウェアGL（SwiftShader）**。実GPU・実機（Mac/Windows PC）での測定は**未実施**。したがって：
- CPU側（エコー生成・走査変換）の数値は参考になる（実機のCPU性能が違うので目安）。
- 3D表示（WebGL2レイマーチ）とフレームレート全体は、ソフトウェアGLのため**実機を代表しない**（このサンドボックスでは約5–6 fps）。**暫定目標30 fpsのPCブラウザでの達成は未検証**。

| 項目 | 結果 | 区分 |
|------|------|------|
| 配布データ量 | 合計2.7 MB（labels4d.u8.gz 2.53 MB、manifest 0.19 MB）。展開後96.5 MB（30位相 × 177×142×128 voxel、uint8） | 実測 |
| 初回ロード（ローカルサーバー、ネットワーク遅延なし） | 合計約0.5 s：取得0.03–0.06 s、gzip展開0.25–0.32 s、SHA-256検証0.13 s | 実測（回線速度は含まない） |
| メモリ | JSヒープ約110 MB（ボリューム96.5 MBを含む）＋3Dテクスチャ約3.2 MB（GPU側） | 実測（JSヒープ）／推定（GPU側） |
| エコー生成（192線×300サンプル=57,600サンプル、通常画質） | 中央値 **17.4 ms**（約57 fps相当、CPU単独） | 実測（サンドボックスCPU） |
| 軽量画質（96線×約190サンプル） | 中央値 **7.1 ms** | 実測 |
| 2Dの1フレーム（エコー生成＋走査変換＋描画、3D除く） | 中央値 24.2 ms / p90 32.5 ms（通常）、15.2 / 23.9 ms（軽量） | 実測 |
| プローブ操作→次フレームの反映遅延 | このサンドボックスでは中央値約350 ms（3D含む。ソフトウェアGLで支配的）。**実機では未測定** | 実測だが代表性なし |
| 心周期の時間精度 | 120 bpmで設定R-R 500 msに対し、rAFサンプルの直線回帰による周期 = **500.0 ms**（フレーム間隔約174 msの遅い環境でも正確。時計は実時間駆動） | 実測 |
| ROI切り出し・圧縮・解像度 | ROI＝心臓＋14 mm余白（元512×512×64→177×142×128 @1 mm）。1 mm格子は元の面内0.378 mmより粗い（解剖精度とのトレードオフ。補間検証はこの前提） | 設計値 |
| 必要位相だけロード | 未実装（全30位相を一括ロード）。現状のデータ量では不要と判断。複数症例・胸郭統合で必要になる可能性 | 設計判断（推測） |

## 実機で測るには
`python3 app/serve.py` → ブラウザで `http://127.0.0.1:8000/?bench=1`（描画を毎フレーム実行）。画面下部のHUDに echo/draw/3D の各ms・fps・ロード時間が出ます。`?quality=low` または「軽量描画」、3D解像度セレクタ（0.5–1.0）で負荷を下げられます。

## アプリ内ベンチマーク（Phase 1.1-D）
ヘッダの **「性能測定 / Benchmark」** ボタン → 「測定開始」で、**通常画質／軽量画質 × 3Dあり／なし** の4条件を順に測定（各約4秒）。表に echo/描画/3D の各 ms と fps、GPU名（`WEBGL_debug_renderer_info`）が出る。ソフトウェアGLと判定された場合は警告を表示し、3D の値は参考にならない。「JSONを保存」で結果を保存できる。
**実GPUのMac等のブラウザで実行して結果を共有してください（未測定）。** 4–6 fps はソフトウェアGLの値で、不足とは結論していない。Phase 2で弁尖メッシュ生成＋薄い構造描画を追加した後の2D 1フレームは、サンドボックスで 通常24 ms／軽量13 ms（実測、3D除く）。


# Phase 3：胸郭統合の性能 / Thorax performance（実CT症例 s1404 の胸郭で測定。Phase 3.2で胸郭を s0999 に差し替えたが、格子サイズ・エンジンは同じで再測定はしていない。`tests/perf_thorax.mjs`、`docs/perf_thorax.json`）
**環境：ヘッドレスChrome＋ソフトウェアGL（SwiftShader）、2コアのクラウドサンドボックス。実GPU・実機は未測定。** ソフトウェアGLの値（3D込み）を実GPUの値と混ぜない。CPU側（エコー生成・走査変換）の値は目安。

| 項目 | 結果 | 区分 |
|---|---|---|
| 胸郭データ量（圧縮） | **0.33 MB**（`thorax.u8.gz`、実CT由来）＋manifest（標準断面ポーズ込み）。心臓データ2.7 MBは別 | 実測 |
| 展開後メモリ | **9.3 MB**（2 mm uint8 253×178×206）。JSヒープ全体 137.2 MB（心臓96.5 MB含む）。GPU側の胸郭3Dテクスチャ（9.3 MB）は推定 | 実測（JSヒープ）／推定（GPU） |
| 胸郭のロード時間 | **55 ms**（取得＋展開＋SHA-256検証。ローカルサーバー、回線は含まず）。ページ全体の起動 約0.9 s | 実測 |
| 2D 1フレーム（エコー生成＋走査変換＋描画）通常画質 | 心臓のみ 20.4 ms → 胸郭ON **27 ms**（p90 30）。胸郭ONは既定の深さが190 mm（心臓のみ160 mm）でサンプル数も増える | 実測（CPU） |
| 2D 軽量画質 | 心臓のみ 19.7 ms → 胸郭ON 14.9 ms（ばらつき範囲内） | 実測（CPU） |
| エコー生成のみ（通常） | 心臓のみ 12.4 ms → 胸郭ON **19.8 ms** | 実測（CPU） |
| プローブ操作→次フレーム（2Dのみ） | 心臓のみ 46.5 ms、胸郭ON **43.2 ms**（p90 54.9）。体表スナップを含む | 実測（CPU） |
| 3D込みの1フレームCPU時間（ソフトウェアGL） | 心臓のみ 46.1 ms、胸郭ON 65.4 ms（描画命令の発行時間。GPU側の実処理は含まない） | ソフトウェアGL・**実機を代表しない** |
| プローブ操作→反映（3D込み、ソフトウェアGL） | 心臓のみ 中央値263.4 ms、胸郭ON 中央値**1242.6 ms**（p90 8758.5） | ソフトウェアGL。胸郭ONで3Dレイマーチが重くなる傾向は確認。**実GPUでの値は未測定** |
| 3D速度（実GPU） | **未測定** | — |

所見：胸郭ONによる2Dの追加コストは小さい（通常画質の2Dフレームで 20.4→27 ms。深さ190 mmによるサンプル数増を含む）。操作の応答が遅いのは3D（ソフトウェアGL）が原因で、2Dのみなら約43 ms。**3Dの30 fps目標は実機で測るまで未検証**。重い場合の対策案（未実施）：3D側の胸郭層を低解像度ボリュームにする、レイマーチの刻みを粗くする、層ごとに別パスにする。アプリ内「性能測定」ボタンのベンチマークは維持。


## Phase 4: how to measure on a real Mac / Windows browser (not yet done)
1. `python3 app/serve.py`, open http://127.0.0.1:8000/ in Chrome/Safari/Edge with hardware acceleration ON.
2. Use the in-app 2D-first mode, then the 2D+3D mode; read the fps / render-time readout for PLAX, A4C, PSAX_AV for 30 s each.
3. Record browser, OS, GPU, fps (2D only / 2D+3D) here. Sandbox (SwiftShader) numbers are not representative.
Engine CPU time (node, 160 lines): PLAX 49 -> 32 ms, A3C 21 -> 19 ms (Phase 3.2 -> Phase 4 render path).


## Phase 4.1 / 5
- labelAtSmooth (8 labels): ~160 ns/call vs 74 ns nearest. A4C 160-line frame: 26.5 ms (Phase 3.2: 33.2 ms; no smoothing: 20.3 ms).
- M-mode full build (300 columns): ~2.6 s in software GL, built progressively. rAF ~23 fps while playing.
- Mac/Windows real-GPU performance: NOT measurable here (no GPU).

## Phase 5.1 (measurement logic, CPU/JS; headless Chrome with SwiftShader, no real GPU)

`node tests/tools/perf_phase5_1.mjs` — A4C end-diastole, 103-point trace. Run once per "Finish trace" / insert-reference action, never per frame:
evalTrace (distance transform, recall/leak, acoustic path and region validity): median 17.8 ms (max 29 ms); model-cut reference contour 4.2 ms; rendered-label reference contour 5.8 ms; caliper evaluation 0.1 ms.
The per-frame cost is the state-lock check (a pose/phase comparison) only. M-mode now builds with its own Structures instance: 300 columns, same cost as before (about 12 ms of work per 10-column step on this machine). Real-GPU frame rate is still unmeasured.
