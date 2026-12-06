# 心エコーシミュレーター（試作）

<table>
<tr>
<td valign="top" width="480">

English: [README.md](README.md)

**4D拍動心モデル**（Duke 4D Heart ラベルマップ、症例 pm0008）から、プローブの位置・チルト・回転に応じて断層像（Bモード風）を連続的に生成するブラウザ版の教育用シミュレーターです。同じ4D解剖を3Dでも表示し、走査面を同じ座標で重ねて見せます。

**公開デモ：** https://cardiac-ultrasound-simulator.onrender.com （無料プランで動かしているため、しばらく使われていないと最初の表示に1分ほどかかることがあります）

</td>
<td valign="top" width="320">

<img src="docs/images/poster_ja.jpeg" width="320" alt="心エコーシミュレーター - スマホがプローブ代わりに">

</td>
</tr>
</table>

> **開発中の教育用プロトタイプです（診断用ではありません）。** 弁尖の形と弁の開閉タイミングは模式的な補完（教科書的な形状による。CTからの実測ではありません）で、心臓と胸郭は2つのデータセットを組み合わせた合成モデルであり、特定の患者のものではありません。臨床的な妥当性の検証は行っていません。内部のユニットテストにも、まだ失敗しているものがあります（`docs/C4_MITRAL.md`、`docs/UNRESOLVED.md` 参照）。拍動や僧帽弁の開閉について、ご意見をお寄せください。

**不具合報告・ご意見:** アプリ上部の「📮 不具合報告」ボタン、または[こちらのフォーム](https://docs.google.com/forms/d/e/1FAIpQLSeFubPbCMs8x3hFxMKXE5KsN56Ke3uGzG4L-SAMbI5nE-nPog/viewform)から（個別のご返信はお約束できません）

> **合成解剖モデルであり、単一患者の実CTではありません。** 心臓はDuke 4D Heart（症例pm0008）、胸郭（皮膚・胸壁・肋骨・肋軟骨・胸骨・肺・横隔膜・肝・大動脈・下大静脈）は**TotalSegmentator v2データセットの実CT症例 `s0999` 1例**から作り、Duke心臓に位置合わせしています（心臓は移動も変形もしません）。位置合わせ後、Duke心臓（30位相の和）の3.6%（平均2.4%、最大3.1%）がCTの肺・骨・肝の領域に食い込みます。横隔膜は推定、体表・脂肪・筋はHU閾値、血管の連続は橋渡しチューブです。音響窓は教育的近似で、**この症例では、傍胸骨短軸像は、プローブを固定したままだと一部の心位相でしか得られません（割合は断面レベルによって異なり、直近の僧帽弁の変更後は再測定していません）。PLAX から連続的に回転・傾けることで、短軸の各レベルに到達できます。**症例選定と検証は `docs/PHASE3_2.md`。旧既定の症例は `?thorax=s1404`、人工の仮の胸郭は `?thorax=synthetic` で選べます。弁尖は教科書的な形状で補ったもの（CT由来ではない）。臨床的な妥当性の検証は行っていません。胸郭をOFF（チェックボックス／`?thorax=0`）にするとPhase 2の心臓単体表示に戻ります。

## ローカルで動かす
```bash
python3 app/serve.py          # ブラウザで http://127.0.0.1:8000/ を開く
```
（`file://` で `index.html` を直接開いても動きません。データを読み込むため。）3D表示にはWebGL2が必要です（エコー像は無くても動きます）。

## 機能
- 3D心臓表示（ラベル体積のWebGL2レイマーチ）、プローブ本体と走査扇形を同じRAS座標で表示
- プローブ操作：横移動・仰角方向・ビーム方向の平行移動、回転、チルト、ファン／扇形Bモード（距離で制限した弧状範囲、スペックル、減衰、TGC）
- 4Dモデルから任意断面をリアルタイム生成（固定画像ではありません）／拍動、停止・再開、心拍数変更、手動の位相操作
- 解剖ラベルのON/OFF、エコー／解剖断面の切替、弁輪オーバーレイ、弁尖（僧帽弁・大動脈弁・三尖弁・肺動脈弁）・腱索・乳頭筋（エコー像と3D表示で同じメッシュを使用、任意のプローブ位置で表示）、アプリ内ベンチマーク。WebGL2が使えなくても2Dエコーは動作
- **Phase 3 胸郭**：プローブは体表に拘束（体内に入らない。標準断面ボタンは体表上の姿勢へ移動）。肋骨・胸骨の後方陰影、肺によるビーム遮蔽、肝・横隔膜・下大静脈の描出。3D表示は体表／骨／肺／肝／血管／心臓を個別にON/OFF、カットアウェイ維持
- 標準断面（11）：A4C、A2C、A3C、PLAX、PSAX（心尖・乳頭筋・僧帽弁・大動脈弁レベル）、**肝経由の心窩部4腔像（SC4C）・下大静脈長軸・IVC–右房接合部**。固定プローブでは全30位相を満たさない断面あり（`docs/THORAX.md`）

キー：`Space` 拍動の停止/再開、`Q/E` 回転、`Shift+矢印` 横移動/仰角方向、`Shift+[ ]` ビーム方向、`1〜9` 標準断面、`R` 基準姿勢、`, .` 位相コマ送り、エコー像上で `Alt/Option＋ドラッグ` = チルト/ファン。

## スマホをプローブにする（任意）
PC画面とスマートフォンをペアリングし、スマホの向きセンサーをプローブとして使えます（QRコード＋6桁コード、PC側で承認）。スマホを立て、下の辺からビームが出るつもりで構えて上半分をタップすると、その向きが基準（0°）になり、以後チルト・回転・ファンが連動します。PC側の「ビーム軸」の図に、基準からの現在の角度が表示されます。向きの値はサーバー（`app/relay.py`）を経由して中継され、ペアリング情報はメモリ上にのみ保持され、サーバーの再起動で消えます。**実機のスマホでの確認は未実施**です。軸の向きや持ちやすさは調整が必要かもしれません。

## テスト
```bash
./run_tests.sh               # Python 52件 + JS 92件中89件が通過（engine 15 / structures 27 / thorax 20 / doppler 27。僧帽弁関連の既知の失敗3件は docs/UNRESOLVED.md）
E2E=1 ./run_tests.sh         # ＋ブラウザE2E（サーバー起動・playwright・Chromeが必要）
```
結果・実測と仮定の区別・限界： [docs/REVIEW_RESPONSE.md](docs/REVIEW_RESPONSE.md)、[docs/PERFORMANCE.md](docs/PERFORMANCE.md)、[docs/UNRESOLVED.md](docs/UNRESOLVED.md)。

## 文書
[ARCHITECTURE](docs/ARCHITECTURE.md) ・ [DATA_SOURCES](docs/DATA_SOURCES.md) ・ [REVIEW_RESPONSE](docs/REVIEW_RESPONSE.md) ・ [PERFORMANCE](docs/PERFORMANCE.md) ・ [STRUCTURES](docs/STRUCTURES.md) · [THORAX](docs/THORAX.md) · [UNRESOLVED](docs/UNRESOLVED.md) ・ [NEXT_PHASE](docs/NEXT_PHASE.md)

## データと出典
解剖：**Duke-Heart-4DLabelmaps**（PROMISE試験のCTから作成）、CC BY。著作者表示：Dr. W. Paul Segars, Center for Virtual Imaging Trials, Duke University。引用：Malin EJ ほか, *Med Phys* 2025;52(7):e17945, doi:10.1002/mp.17945。`app/data/` のバンドルは加工物（ROI切り出し、SDFによる時間補間 10→30位相、1 mmへのリサンプリング）です。元のCTデータと中間生成物はこのリポジトリに含みません。再取得・再ビルドは [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) を参照。

胸郭（既定）：**TotalSegmentator v2 データセット**、CC BY 4.0 — Wasserthal J ほか、*Radiology: Artificial Intelligence* 2023;5(5):e230024（Zenodo 10047292、コード github.com/wasserth/TotalSegmentator）。`?thorax=synthetic` の仮の胸郭にはこのデータは含まれません。

`app/vendor/` に同梱している外部コード：**qrcode.js**（davidshimjs、MIT。ライセンスは `app/vendor/LICENSE-qrcodejs`）。ペアリング用のQRコードを描くためだけに使っています。

## 関連ツール
- [abdominal-ultrasound-simulator](https://github.com/kariagepompadour/abdominal-ultrasound-simulator) — 同じ作者の教育用腹部エコーシミュレーター（本プロジェクトは操作体系・描画の考え方を踏襲。コードベースは別）
- [Echosim](https://github.com/peterdoubell/Echosim) — 符号付き距離場の心臓と閉ループ循環を持つブラウザ版の心エコートレーナー（MIT）。弁モデルの設計の参考（MIT。考え方のみ参照、コードは取り込んでいません。帰属表示は保持）

- [TotalSegmentator](https://github.com/wasserth/TotalSegmentator) — CT自動セグメンテーション（Apache-2.0）。本ツールで実胸郭を作る際の想定データ元

## Phase 4.1 / Phase 5（教育用・非診断）
- 心周期に同期する合成心電図（患者データではなく、電気と機械が同時とは仮定しない）、現在のプローブ姿勢からのライブMモード、キャリパー、LV径・壁厚・FS、IVC径、Simpson biplane EF（手動トレース優先、自動トレースは参照と明示）。2Dの結果は3Dモデル参照値に**意図的に一致させていません**。
- 合成の解剖モデル（Duke心臓＋CT胸郭）と合成心電図を使用。**臨床的な妥当性の検証は未実施**。大動脈の接続は未解決で、大動脈血流は表示しません。詳細は `docs/PHASE4_1.md`、`docs/PHASE5.md`、`docs/UNRESOLVED.md`。

## ライセンス
アプリのコード：MIT、Copyright (c) 2026 Kariage POMPADOUR Entertainment Corporation。外部コード・解剖データはそれぞれのライセンスに従います（上記）。

## Phase 5.1（計測の妥当性・教育用）
計測の判定に3D解剖を使います：IVSd/LVPWd（中隔と自由壁）の区別、対応するED/ESのペアのみFS、Simpsonトレースをモデルと比較して位置つきでフィードバック（自動修正なし）、A4C/A2Cをプローブ姿勢と解剖で判定、計測中の状態固定、音響経路の検証（CT未知・陰影）、M-modeの状態分離。自動参照輪郭は「モデルに基づく参照」で、臨床的に検証されたものではなく、**臨床的な妥当性の検証は未実施**です。2D対3Dの体積差は補正せずそのまま表示します。詳細は `docs/PHASE5_1.md`、`docs/PHASE5_1_SIMPSON.md`、未解決事項は `docs/UNRESOLVED.md`。

## カラードップラー（模式・教育用）
走査像の下の「カラードップラー（模式）」にチェックを入れると、拡張期の僧帽弁・三尖弁の流入ジェットに流れの色（赤＝プローブに向かう／青＝遠ざかる、BART）を重ねます。ナイキスト限界での折り返し、基線シフト、カラーゲインを調整できます。流量は心室ラベルの容積変化と弁の開閉タイミング（データ由来）から作りますが、**ジェットの形は説明用の仮定**で、実測でも流体計算でもありません。収縮期の駆出や弁逆流・狭窄などの異常血流は表現しておらず、**臨床的な妥当性の検証は未実施**です。詳細と限界は `docs/DOPPLER.md`。
