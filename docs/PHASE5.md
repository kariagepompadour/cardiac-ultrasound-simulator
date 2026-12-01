# Phase 5：心電図同期・M-mode・計測 / ECG sync, M-mode, measurements

教育用・非診断。合成の解剖モデル（Duke心臓＋CT胸郭）と**合成心電図**を使用。臨床的な妥当性の検証は未実施。病態モデル・ドプラは範囲外。腹部エコーシミュレーターと既存の心電図アプリは未変更（ECGは本アプリ内に新規実装）。

## 構成
- `app/js/ecg.js`：合成ECG（P/QRS/T）、`ecgTimes`、`valveEvents`、`lvVolumeCurve`、3拍ストリップ（位相カーソル＋MVC/AVO/AVC/MVO目盛り）。心拍変更・停止・手動位相はアプリの時計（clock）と共有。電気と機械は同時と仮定せず、QRS開始−30 ms、PR 160 ms、T波ピーク＝AVC−75 ms、T波終末＝AVC＋20 ms（rr/0.8でスケール）。
- `app/js/mmode.js`：現在のプローブ姿勢と選択したBモード走査線から**ライブ生成**。R-R 1周期を300列、固定時間刻み（フレーム落ちに非依存）。5本の線で細い線を近似。深さ軸・時間軸をECGと共有。
- `app/js/measure.js`＋`app/js/phase5.js`：セクタ座標(mm)による計測（深度・ズーム不変）、キャリパー、LVIDd/LVIDs/IVSd/LVPWd、FS、IVC径、Simpson biplane（A4C＋A2C、ED/ES）。点の移動・削除、停止中に動作。位相・姿勢が変わると「別の位相・断面」として非表示。範囲外／不明経路の点は拒否。
- 妥当性判定：位相役割（ED/ES）、LV長軸に対する位置(5–75％)、断面種別（傾いた断面は無効）、組織内の線の割合、端点の境界。理由を表示。
- Simpson：手動トレース優先（僧帽弁輪の一端→心内膜→心尖→他端）。自動参照トレースは「auto（参照）」と明示。3Dラベル由来の参照EDV/ESV/EFを並列表示（強制一致なし）。
- UI：自由走査／Bモード計測／Mモード／Simpson EF、日英切替、教育・合成の注意書き。URL `?tool=`。

## 結果（tests/）
- `phase5.test.mjs` 21件（既知距離、深度・ズーム不変、3D距離一致、楕円体/回転楕円体のSimpson ±1％、EF/FS、無効トレース、ED/ES入替、ECG順序とHR変更・周期性、M-mode列＝Bモード線<1e-4、時間軸）。
- `e2e_phase5.mjs` 46/46（実クリック：キャリパー50 mm、深度変更で不変、範囲外拒否、ドラッグ・削除、停止/再開、HR 120でR-R 500 ms、手動位相同期、M-mode線選択と姿勢変更での再生成、LV径・FS、ED/ES取り違え検出、傾いた断面の無効化、IVC、Simpson自動/手動/自己交差/ED-ES入替、JA/EN）。
- 数値（auto参照、A4C＋A2C）：2D EDV 91.6／ESV 20.9 mL／EF 77.2％、3D参照 113.8／32.5 mL／71.4％。**一致させていない**。LV長軸：トレース約75 mm、3Dの僧帽弁輪面→心尖79 mm（プローブ短縮4％）。Dukeデータ自身の長軸短縮20–23％は別原因。
- PLAX計測例：LVIDd 49.7 mm（ED）、LVIDs 30.2 mm（ES）、FS 39.2％（モデル由来で、診断値ではない）。

## 画像
docs/images/phase5/：phase5_ecg_sync.gif、phase5_mmode.gif、p5_measure_lv.png、p5_measure_ivc.png、p5_simpson_result.png、p5_simpson_A4C_ES.png、p5_mmode.png、p5_ecg.png。

## 性能（サンドボックスのソフトウェアGL、実GPU未測定）
M-mode全300列の生成 約2.6 s（進行的に構築、操作はブロックしない）、再生中rAF約23 fps、エコー1フレーム約30 ms。Mac/Windowsの実GPU性能は**測定不可（環境にGPUなし）**。
