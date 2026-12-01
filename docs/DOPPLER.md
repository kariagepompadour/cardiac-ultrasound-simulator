# カラードップラー（模式・教育用） / Colour Doppler (schematic, educational)

**これは実測の血流ではありません。診断には使えません。心エコー専門医による妥当性確認は未実施です。**
**This is NOT measured flow. Not for diagnosis. It has not been reviewed by a cardiac-echo specialist.**

## 何を表示するか / What it shows
- 左室内の **僧帽弁流入（拡張期）** と **左室からの駆出（収縮期）** だけ。弁逆流・狭窄・シャントなどの異常血流は含みません。
- Only LV mitral inflow (diastole) and LV ejection (systole). No regurgitation, stenosis, shunts or other abnormal flow.
- 表示は拍動式パルスドプラ風：BART（赤＝プローブに向かう／青＝遠ざかる）、ナイキスト限界での折り返し、基線シフト、カラーゲイン（2 cm/s 相当の下限を調整）。B モードが明るい画素（弁尖・壁）は組織を優先して色を載せません。
- Pulsed-wave style display: BART (red toward / blue away), aliasing at the Nyquist limit, baseline shift, colour gain; bright B-mode pixels (leaflets, walls) keep the tissue.

## 作り方 / How the flow is built
1. 左室ラベル（1・11）を、僧帽弁輪→心尖の固定軸に直交する **1 mm 断面（71枚）** に切る（軸は `manifest.json` の `views_info`）。
2. 各位相の各断面を通る流量を `app/data/flow_model.json` から取る。これは左室ラベル容積の変化（連続の式）から作った表で、弁の開閉は manifest の弁イベント（MVO 43.33 / MVC 0.83 / AVO 4.83 / AVC 38.33 %R-R、基準 R-R 0.8 s）に従い、閉弁中の容積変化は開弁区間へ **1拍の総量を保って再配分** します（1拍の流入・流出は各 87.303 mL）。断面ごとの流量は全体の波形の縮小版（共同配分）で、スラブ容積が負にならないことをテストしています。
3. 断面内の軸方向速度はガウス分布（σ＝2×0.65×等価半径）で、その断面積分が断面流量に一致するよう正規化。
4. 弁輪に近い断面は左室ラベルの面積が小さく速度が非現実的に大きくなるため、**面積の下限 500 mm²（仮想面積）** を弁輪から5断面は一定、その後8断面で0へ漸減させて適用（仮想面積は収支計算用で、画面には描きません）。参照実装（Codex C9c）は最初の3断面のみに適用しますが、その場合 3〜5 mm 付近に最大 251 cm/s の局所ピークが残るため、このアプリでは範囲を広げました（局所ピーク約140 cm/s、断面平均の最大は約94 cm/s）。
5. 走査線方向の成分＝軸方向速度 × cos（走査線と軸の角度）。**入射角の影響を受けるため、プローブ位置で色が変わります。**

仕組みの詳細・数値の導出は `preprocess/flow_model/C9c_REPORT.md`（Codex による独立設計・検証）と、再生成スクリプト `c9c_reproduce.py` / `make_flow_model.py` を参照。JS 実装（`app/js/doppler.js`）は参照実装の数値と一致することを `tests/doppler.test.mjs` で確認しています（近弁の平均・ピーク、連続の式、弁ゲート）。

## 既知の限界 / Known limitations
- 速度は**ラベルの容積変化から導いた模式値**であり、拡張早期（E）・心房収縮（A）の相対的な大きさや減速時間は検証していません。ラベルは10位相の補間で、等容性収縮・弛緩の平坦部がなく、心周期の終わり近くの流入増加（A様）の波形に立ち下がりがありません（周期端の影響）。
- 流れは常に僧帽弁輪→心尖の軸方向に向かう単純化です。左室流出路（大動脈弁へ向かう曲がり）、心室内の渦、乳頭筋・腱索による乱れは表現していません。収縮期の駆出方向も同じ軸の逆向きです。
- 大動脈・肺動脈・右心系（三尖弁流入など）は未対応（大動脈はこのCTデータで心臓と胸部大血管が連結しておらず、肺動脈ラベルもありません）。
- 左室流入の速度は断面ごとの平均で決めるため、拡張早期の吸引や弁尖の影響などによる弁直下の速度分布は再現しません。
- 数値は教育用の妥当性範囲の目安に過ぎず、正常値の根拠文献との照合は一部未完了です（`docs/CODEX_REQUESTS.md` C9b/C9c の「Claude側で統合時に直すもの」参照）。
